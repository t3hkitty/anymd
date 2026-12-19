import { describe, expect, it } from 'vitest';
import {
  FractalShardIndex,
  createFractalEntry,
  decodeMorton3D,
  deterministicDigest,
  encodeHilbert2D,
  encodeMorton3D,
  goldenCompactionTierSize,
} from '../src/core/fractalIndex';
import { ShardIndexer } from '../src/core/shard_indexer';
import { LocalSearchEngine, parseSearchQuery } from '../src/core/searchEngine';
import {
  formatCellAddress,
  formatRecordUri,
  parseRecordAddress,
  resolveTableAddress,
} from '../src/core/recordAddress';
import { AnyMDQueryTranslator } from '../src/translators/query_translator';
import {
  buildRelationGraph,
  evaluateFormula,
  joinRecords,
} from '../src/core/relationsAndFormulas';
import { AtomicWalStore, LocalBloomFilter, MemoryStorageAdapter } from '../src/core/atomicJournal';
import { SidecarStore } from '../src/core/sidecar_store';

describe('M1 — Fractal Spatial-Key & Hilbert/Morton Sharding', () => {
  it('round-trips 3D Morton (Z-order) coordinates cleanly', () => {
    const pt = { mtimeBucket: 731, tagBucket: 192, sizeBucket: 888 };
    const key = encodeMorton3D(pt);
    expect(decodeMorton3D(key)).toEqual(pt);
  });

  it('produces deterministic Hilbert indices and golden-ratio compaction tiers', () => {
    const h1 = encodeHilbert2D(10, 20);
    const h2 = encodeHilbert2D(10, 20);
    const h3 = encodeHilbert2D(11, 20);
    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
    expect(goldenCompactionTierSize(0, 64)).toBe(64);
    expect(goldenCompactionTierSize(1, 64)).toBe(104);
    expect(goldenCompactionTierSize(2, 64)).toBe(168);
  });

  it('prunes untouched fractal quadrants on range queries and detects dirty Merkle leaves', () => {
    const baseMs = Date.UTC(2025, 0, 1);
    const entries = Array.from({ length: 400 }, (_, i) =>
      createFractalEntry({
        id: `rec-${i}`,
        relPath: `vault/note-${i}.md`,
        mtimeMs: baseMs + i * 5 * 86_400_000,
        sizeBytes: 1024 * (i + 1),
        primaryTag: `tag-${i % 8}`,
      })
    );

    const idxA = new FractalShardIndex({ splitThreshold: 24 });
    idxA.rebuild(entries);
    const stats = idxA.getStats();
    expect(stats.totalRecords).toBe(400);
    expect(stats.leafShards).toBeGreaterThan(4);
    expect(stats.fractalDimensionEstimate).toBeGreaterThan(0);

    const range = idxA.queryByMtimeRange(baseMs, baseMs + 40 * 86_400_000);
    expect(range.matches.length).toBeGreaterThan(0);
    expect(range.prunedShards).toBeGreaterThan(0);

    // Mutate exactly one record and confirm Merkle diff pinpoints a minimal dirty set
    const mutated = entries.map((e, i) =>
      i === 10 ? { ...e, contentHash: deterministicDigest('changed-body') } : e
    );
    const idxB = new FractalShardIndex({ splitThreshold: 24 });
    idxB.rebuild(mutated);
    const dirty = idxA.diffDirtyLeafAddresses(idxB);
    expect(dirty.length).toBe(1);
  });

  it('upgrades ShardIndexer with deterministic Merkle root checksums and shard diffing', () => {
    const sidecars = Array.from({ length: 60 }, (_, i) => ({
      fileId: `f-${i}`,
      originalFilename: `book-${i}.epub`,
      fileSize: 1000 + i,
      checksum: deterministicDigest(`book-${i}`),
      tags: [`genre-${i % 3}`],
      customFields: {},
      lastIndexed: new Date(Date.UTC(2026, 0, 1 + i)).toISOString(),
    }));
    const indexer = new ShardIndexer(20);
    const run1 = indexer.buildShards(sidecars);
    const run2 = indexer.buildShards(sidecars);
    expect(run1.manifest.rootChecksum).toBe(run2.manifest.rootChecksum);
    expect(run1.manifest.rootChecksum.startsWith('merkle-')).toBe(true);

    const changed = sidecars.map((s, i) => (i === 5 ? { ...s, checksum: 'updated-hash' } : s));
    const run3 = indexer.buildShards(changed);
    const diff = indexer.diffShards(run1.manifest, run3.manifest, run1.fractalIndex, run3.fractalIndex);
    expect(diff.dirtyShardIndices.length).toBeGreaterThanOrEqual(1);
    expect(diff.dirtyFractalAddresses.length).toBe(1);
  });
});

describe('M2 — Local Inverted Token + Trigram Search Engine', () => {
  it('parses scoped filters, quoted phrases, negations, size and recency bounds', () => {
    const q = parseSearchQuery('title:magic "hard system" tags:litrpg -draft size:>1mb modified:7d');
    expect(q.phrases).toEqual(['hard system']);
    expect(q.negativeTerms).toEqual(['draft']);
    expect(q.fieldFilters.length).toBe(2);
    expect(q.sizeFilters[0]).toEqual({ op: '>', bytes: 1024 * 1024 });
    expect(q.modifiedWithinMs).toBe(7 * 86_400_000);
  });

  it('ranks exact matches with BM25 title boost and supports trigram fuzzy fallback', () => {
    const engine = new LocalSearchEngine();
    const now = Date.now();
    engine.bulkIndex([
      {
        id: '1',
        title: 'Arcane Guild Compendium',
        body: 'Comprehensive guide to mana theory and enchanting.',
        tags: ['litrpg', 'magic'],
        status: 'active',
        ext: '.md',
        sizeBytes: 2048,
        mtimeMs: now - 1000,
      },
      {
        id: '2',
        title: 'Grocery List',
        body: 'Apples, bread, and arcane cheese.',
        tags: ['personal'],
        status: 'draft',
        ext: '.md',
        sizeBytes: 512,
        mtimeMs: now - 90 * 86_400_000,
      },
    ]);

    const ranked = engine.search('arcane');
    expect(ranked.length).toBe(2);
    expect(ranked[0].id).toBe('1'); // title boost wins
    expect(ranked[0].fuzzyMatched).toBe(false);

    // Fuzzy typo match
    const fuzzy = engine.search('compendim');
    expect(fuzzy.length).toBe(1);
    expect(fuzzy[0].id).toBe('1');
    expect(fuzzy[0].fuzzyMatched).toBe(true);

    // Exclusion + field filter
    const filtered = engine.search('status:active -grocery');
    expect(filtered.map((h) => h.id)).toEqual(['1']);
  });
});

describe('M3 — Compiled SQL Query Engine & Deterministic Addressing', () => {
  const sample = [
    { id: '20261201-1000', title: 'Alpha', status: 'active', category: 'book', sizeBytes: 500, tags: ['litrpg', 'fav'], relPath: 'books/alpha.md' },
    { id: '20261202-1100', title: 'Beta', status: 'draft', category: 'book', sizeBytes: 1500, tags: ['scifi'], relPath: 'books/beta.md' },
    { id: '20261203-1200', title: 'Gamma', status: 'active', category: 'note', sizeBytes: 3000, tags: ['litrpg'], relPath: 'notes/gamma.md' },
    { id: '20261204-1300', title: 'Delta', status: 'archived', category: 'note', sizeBytes: 100, tags: [], relPath: 'notes/delta.md' },
  ];

  it('executes compound SQL WHERE, IN, BETWEEN, LIKE, ORDER BY, LIMIT/OFFSET', () => {
    const qt = new AnyMDQueryTranslator();
    const res = qt.queryRecords(
      sample,
      'SELECT title, sizeBytes FROM vault WHERE status IN ("active", "draft") AND sizeBytes BETWEEN 400 AND 2000 ORDER BY sizeBytes DESC LIMIT 2'
    );
    expect(res.rows.map((r) => r.title)).toEqual(['Beta', 'Alpha']);
    expect(Object.keys(res.rows[0])).toEqual(['title', 'sizeBytes']);

    const likeRes = qt.queryRecords(sample, 'title LIKE "%et%"');
    expect(likeRes.rows.map((r) => r.title)).toEqual(['Beta']);
  });

  it('supports GROUP BY with COUNT/SUM/AVG/MAX aggregations', () => {
    const qt = new AnyMDQueryTranslator();
    const res = qt.queryRecords(
      sample,
      'SELECT category, COUNT(*) AS total, SUM(sizeBytes) AS bytes FROM vault GROUP BY category ORDER BY bytes DESC'
    );
    expect(res.rows[0]).toEqual({ category: 'note', total: 2, bytes: 3100 });
    expect(res.rows[1]).toEqual({ category: 'book', total: 2, bytes: 2000 });
  });

  it('blocks unsafe prototype-pollution field names', () => {
    const qt = new AnyMDQueryTranslator();
    expect(() => qt.compile('__proto__ = "bad"')).toThrow();
    expect(parseRecordAddress('anymd://vault/../etc/passwd')).toBeNull();
    expect(parseRecordAddress('anymd://vault/a.md@__proto__')).toBeNull();
  });

  it('formats and resolves anymd:// URIs, @row, @id, and A1/range addresses', () => {
    const uri = formatRecordUri({ vault: 'main', relPath: 'books/alpha.md', serialId: '20261201-1000', field: 'title' });
    expect(uri).toBe('anymd://main/books/alpha.md#20261201-1000@title');
    expect(formatCellAddress(2, 0)).toBe('A3');
    expect(formatCellAddress(0, 26)).toBe('AA1');

    const cell = resolveTableAddress('B2', sample, ['id', 'title', 'sizeBytes']);
    expect(cell.ok && cell.values).toEqual([['Beta']]);

    const range = resolveTableAddress('B1:C2', sample, ['id', 'title', 'sizeBytes']);
    expect(range.ok && range.values).toEqual([
      ['Alpha', 500],
      ['Beta', 1500],
    ]);

    const byUri = resolveTableAddress(uri, sample, ['id', 'title']);
    expect(byUri.ok && byUri.values).toEqual([['Alpha']]);
  });

  it('executes 10,000-record local query + fractal build smoothly under budget', () => {
    const big = Array.from({ length: 10_000 }, (_, i) => ({
      id: `r-${i}`,
      title: `Item ${i}`,
      status: i % 3 === 0 ? 'active' : 'draft',
      sizeBytes: (i * 137) % 50_000,
    }));
    const qt = new AnyMDQueryTranslator();
    const res = qt.queryRecords(big, 'status = "active" AND sizeBytes >= 25000 ORDER BY sizeBytes DESC LIMIT 20');
    expect(res.rows.length).toBe(20);
    expect(res.executionTimeMs).toBeLessThan(1500);
  });
});

describe('M4 — Relations, Joins, Backlinks & Sandboxed Formulas', () => {
  it('builds backlinks and detects orphans, broken wikilinks, and cycles', () => {
    const graph = buildRelationGraph([
      { id: 'a', title: 'Root', parent_id: 'b', body: 'Links to [[Child]] and [[Ghost]]' },
      { id: 'b', title: 'Child', parent_id: 'a', related_ids: ['missing-id'] },
    ]);
    expect(graph.backlinks['b']).toContain('a');
    expect(graph.backlinks['a']).toContain('b');
    const kinds = new Set(graph.issues.map((i) => i.kind));
    expect(kinds.has('broken_wikilink')).toBe(true);
    expect(kinds.has('broken_related_id')).toBe(true);
    expect(kinds.has('hierarchy_cycle')).toBe(true);
  });

  it('performs INNER and LEFT joins cleanly', () => {
    const authors = [
      { id: 'a1', name: 'Ada' },
      { id: 'a2', name: 'Grace' },
    ];
    const books = [{ bookId: 'b1', authorId: 'a1', title: 'Engines' }];
    const left = joinRecords(authors, books, { leftKey: 'id', rightKey: 'authorId', type: 'left', rightPrefix: 'book_' });
    expect(left.length).toBe(2);
    expect(left[0].book_title).toBe('Engines');
    expect(left[1].book_title).toBeUndefined();

    const inner = joinRecords(authors, books, { leftKey: 'id', rightKey: 'authorId', type: 'inner', rightPrefix: 'book_' });
    expect(inner.length).toBe(1);
  });

  it('evaluates sandboxed formulas and blocks prototype/sandbox escape attempts', () => {
    const row = { price: 12, qty: 4, title: 'potion', status: 'active' };
    expect(evaluateFormula('=SUM(price * qty, 2)', row)).toBe(50);
    expect(evaluateFormula('=IF(qty > 2, UPPER(title), "low")', row)).toBe('POTION');
    expect(evaluateFormula('=CONCAT(title, ":", LEN(status))', row)).toBe('potion:6');
    expect(() => evaluateFormula('=__proto__.polluted', row)).toThrow();
    expect(() => evaluateFormula('=constructor("return 1")()', row)).toThrow();
  });
});

describe('M5 — Atomic WAL Journal, Bloom Filter & SidecarStore', () => {
  it('guarantees zero false negatives in LocalBloomFilter', () => {
    const bloom = new LocalBloomFilter(200, 0.01);
    for (let i = 0; i < 200; i++) bloom.add(`key-${i}`);
    for (let i = 0; i < 200; i++) {
      expect(bloom.mightContain(`key-${i}`)).toBe(true);
    }
  });

  it('commits, rejects OCC conflicts, recovers committed tx, and restores snapshots', () => {
    const wal = new AtomicWalStore(new MemoryStorageAdapter());
    wal.beginTransaction('tx-1');
    wal.stagePut('notes/a.md', 'v1', null);
    wal.commitTransaction();
    const v1Hash = wal.getChecksum('notes/a.md');
    const snap = wal.createSnapshot('after-v1');

    // Stale expectedChecksum must abort
    wal.beginTransaction('tx-conflict');
    wal.stagePut('notes/a.md', 'v2-bad', 'wrong-hash');
    expect(() => wal.commitTransaction()).toThrow(/Optimistic concurrency conflict/);
    expect(wal.read('notes/a.md')).toBe('v1');

    wal.beginTransaction('tx-2');
    wal.stagePut('notes/a.md', 'v2', v1Hash);
    wal.commitTransaction();
    expect(wal.read('notes/a.md')).toBe('v2');

    // Verify hash chain & crash recovery replay
    expect(wal.verifyJournalIntegrity().valid).toBe(true);
    const recovered = wal.recoverCommittedState();
    expect(recovered.replayedTxCount).toBe(2);
    expect(recovered.discardedTxCount).toBe(0);
    expect(recovered.adapter.read('notes/a.md')).toBe('v2');

    // Restore snapshot back to v1
    expect(wal.restoreSnapshot(snap.id)).toBe(true);
    expect(wal.read('notes/a.md')).toBe('v1');
  });

  it('persists SidecarStore writes atomically and rejects path traversal', async () => {
    const store = new SidecarStore({ mode: 'anymd-subfolder', rootPath: '/vault' });
    await store.atomicWriteSidecar('books/dune.epub', {
      filename: 'dune.epub.md',
      frontmatter: {
        title: 'Dune',
        created_pt: '20261219-0955',
        vault_area: 'library-senpai',
        tags: ['#scifi'],
        status: 'active',
      },
      body: 'Desert planet.',
      rawContent: '',
    });
    const readBack = store.readSidecar('books/dune.epub');
    expect(readBack.frontmatter.title).toBe('Dune');
    expect(() => store.getSidecarPath('../secret.txt')).toThrow(/Path traversal/);
  });
});
