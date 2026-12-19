/**
 * AnyMD Atomic Write-Ahead Journal (WAL), Snapshot Rollback & Bloom Filter (`atomicJournal.ts`)
 *
 * Inspired by SQLite WAL + `PRAGMA integrity_check`, Oracle redo logs/flashback,
 * and Excel AutoRecover — 100% local-only:
 * - Probabilistic Bloom Filter for O(1) negative lookups (avoids wasted disk/WebDAV reads)
 * - Write-Ahead Delta Journal (`BEGIN` / `PUT` / `DELETE` / `COMMIT` / `ROLLBACK`)
 * - Optimistic Concurrency Control (`expectedChecksum` conflict rejection)
 * - Crash recovery replay of committed transactions + rollback of dangling writes
 * - Point-in-time snapshot capture & restore
 */

import { deterministicDigest } from './fractalIndex';

/**
 * Compact deterministic Bloom filter for fast O(1) "definitely not present" checks.
 */
export class LocalBloomFilter {
  private readonly bitCount: number;
  private readonly hashCount: number;
  private readonly bits: Uint8Array;

  constructor(expectedItems = 1024, falsePositiveRate = 0.01) {
    const n = Math.max(16, expectedItems);
    const p = Math.max(0.0001, Math.min(0.5, falsePositiveRate));
    const m = Math.ceil((-n * Math.log(p)) / (Math.LN2 * Math.LN2));
    this.bitCount = Math.max(64, m);
    this.hashCount = Math.max(2, Math.min(10, Math.round((this.bitCount / n) * Math.LN2)));
    this.bits = new Uint8Array(Math.ceil(this.bitCount / 8));
  }

  private positions(key: string): number[] {
    const d1 = parseInt(deterministicDigest(`a:${key}`).slice(0, 8), 16) >>> 0;
    const d2 = parseInt(deterministicDigest(`b:${key}`).slice(0, 8), 16) >>> 0;
    const out: number[] = [];
    for (let i = 0; i < this.hashCount; i++) {
      // Double hashing: h_i(x) = (h1 + i * h2) mod m
      out.push(((d1 + Math.imul(i, d2)) >>> 0) % this.bitCount);
    }
    return out;
  }

  public add(key: string): void {
    for (const pos of this.positions(key)) {
      this.bits[pos >> 3] |= 1 << (pos & 7);
    }
  }

  /**
   * Returns `false` if key is GUARANTEED absent, or `true` if it may be present.
   */
  public mightContain(key: string): boolean {
    for (const pos of this.positions(key)) {
      if ((this.bits[pos >> 3] & (1 << (pos & 7))) === 0) return false;
    }
    return true;
  }

  public getStats(): { bitCount: number; byteSize: number; hashCount: number } {
    return {
      bitCount: this.bitCount,
      byteSize: this.bits.byteLength,
      hashCount: this.hashCount,
    };
  }
}

export interface StorageAdapter {
  read(path: string): string | null;
  write(path: string, content: string): void;
  delete(path: string): void;
  list(): string[];
}

export class MemoryStorageAdapter implements StorageAdapter {
  private files = new Map<string, string>();

  public read(path: string): string | null {
    return this.files.has(path) ? this.files.get(path)! : null;
  }

  public write(path: string, content: string): void {
    this.files.set(path, content);
  }

  public delete(path: string): void {
    this.files.delete(path);
  }

  public list(): string[] {
    return Array.from(this.files.keys()).sort();
  }
}

export type WalOpKind = 'BEGIN' | 'PUT' | 'DELETE' | 'COMMIT' | 'ROLLBACK';

export interface WalEntry {
  seq: number;
  txId: string;
  op: WalOpKind;
  path?: string;
  content?: string;
  prevChecksum?: string | null;
  nextChecksum?: string | null;
  ts: string;
  entryHash: string;
}

export interface SnapshotRecord {
  id: string;
  createdAt: string;
  label: string;
  files: Record<string, string>;
  rootChecksum: string;
}

export interface WalCommitResult {
  txId: string;
  appliedOps: number;
  checksum: string;
}

export class AtomicWalStore {
  private adapter: StorageAdapter;
  private journal: WalEntry[] = [];
  private snapshots: SnapshotRecord[] = [];
  private bloom = new LocalBloomFilter(2048, 0.01);
  private nextSeq = 1;
  private activeTx: {
    txId: string;
    staged: Array<{ op: 'PUT' | 'DELETE'; path: string; content?: string; expectedChecksum?: string | null }>;
  } | null = null;

  constructor(adapter: StorageAdapter = new MemoryStorageAdapter()) {
    this.adapter = adapter;
    this.rebuildBloom();
  }

  private rebuildBloom(): void {
    const keys = this.adapter.list();
    this.bloom = new LocalBloomFilter(Math.max(256, keys.length * 2), 0.01);
    for (const k of keys) this.bloom.add(k);
  }

  private appendEntry(entry: Omit<WalEntry, 'seq' | 'ts' | 'entryHash'>): WalEntry {
    const prevHash = this.journal.length > 0 ? this.journal[this.journal.length - 1].entryHash : 'GENESIS';
    const seq = this.nextSeq++;
    const ts = new Date().toISOString();
    const entryHash = deterministicDigest(
      `${prevHash}|${seq}|${entry.txId}|${entry.op}|${entry.path ?? ''}|${entry.nextChecksum ?? ''}`
    );
    const full: WalEntry = { ...entry, seq, ts, entryHash };
    this.journal.push(full);
    return full;
  }

  public getChecksum(path: string): string | null {
    if (!this.bloom.mightContain(path)) return null;
    const raw = this.adapter.read(path);
    return raw === null ? null : deterministicDigest(raw);
  }

  public read(path: string): string | null {
    if (!this.bloom.mightContain(path)) return null;
    return this.adapter.read(path);
  }

  public beginTransaction(customTxId?: string): string {
    if (this.activeTx) {
      throw new Error(`Transaction "${this.activeTx.txId}" is already active`);
    }
    const txId = customTxId ?? `tx-${this.nextSeq}-${Date.now().toString(36)}`;
    this.activeTx = { txId, staged: [] };
    this.appendEntry({ txId, op: 'BEGIN' });
    return txId;
  }

  public stagePut(path: string, content: string, expectedChecksum?: string | null): void {
    if (!this.activeTx) throw new Error('No active transaction (call beginTransaction first)');
    this.activeTx.staged.push({ op: 'PUT', path, content, expectedChecksum });
  }

  public stageDelete(path: string, expectedChecksum?: string | null): void {
    if (!this.activeTx) throw new Error('No active transaction (call beginTransaction first)');
    this.activeTx.staged.push({ op: 'DELETE', path, expectedChecksum });
  }

  public commitTransaction(): WalCommitResult {
    if (!this.activeTx) throw new Error('No active transaction to commit');
    const tx = this.activeTx;

    // 1. Optimistic Concurrency Control check BEFORE applying any write
    for (const item of tx.staged) {
      if (item.expectedChecksum !== undefined) {
        const current = this.getChecksum(item.path);
        if (current !== item.expectedChecksum) {
          this.rollbackTransaction();
          throw new Error(
            `Optimistic concurrency conflict on "${item.path}": expected checksum ${item.expectedChecksum ?? 'null'}, got ${current ?? 'null'}`
          );
        }
      }
    }

    // 2. Write redo records into WAL first
    for (const item of tx.staged) {
      const prevChecksum = this.getChecksum(item.path);
      if (item.op === 'PUT') {
        const nextChecksum = deterministicDigest(item.content ?? '');
        this.appendEntry({
          txId: tx.txId,
          op: 'PUT',
          path: item.path,
          content: item.content,
          prevChecksum,
          nextChecksum,
        });
      } else {
        this.appendEntry({
          txId: tx.txId,
          op: 'DELETE',
          path: item.path,
          prevChecksum,
          nextChecksum: null,
        });
      }
    }

    // 3. Record COMMIT marker and then materialize to storage adapter
    const commitEntry = this.appendEntry({ txId: tx.txId, op: 'COMMIT' });

    for (const item of tx.staged) {
      if (item.op === 'PUT') {
        this.adapter.write(item.path, item.content ?? '');
        this.bloom.add(item.path);
      } else {
        this.adapter.delete(item.path);
      }
    }

    this.activeTx = null;
    return {
      txId: tx.txId,
      appliedOps: tx.staged.length,
      checksum: commitEntry.entryHash,
    };
  }

  public rollbackTransaction(): void {
    if (!this.activeTx) return;
    this.appendEntry({ txId: this.activeTx.txId, op: 'ROLLBACK' });
    this.activeTx = null;
  }

  /**
   * Replays only fully COMMITted transactions into a fresh adapter (crash recovery).
   */
  public recoverCommittedState(targetAdapter: StorageAdapter = new MemoryStorageAdapter()): {
    replayedTxCount: number;
    discardedTxCount: number;
    adapter: StorageAdapter;
  } {
    const txOps = new Map<string, WalEntry[]>();
    const committed = new Set<string>();
    const aborted = new Set<string>();

    for (const entry of this.journal) {
      if (entry.op === 'COMMIT') committed.add(entry.txId);
      else if (entry.op === 'ROLLBACK') aborted.add(entry.txId);
      else if (entry.op === 'PUT' || entry.op === 'DELETE') {
        const list = txOps.get(entry.txId) ?? [];
        list.push(entry);
        txOps.set(entry.txId, list);
      }
    }

    let replayedTxCount = 0;
    let discardedTxCount = 0;
    const seen = new Set<string>();

    for (const entry of this.journal) {
      if (entry.op !== 'COMMIT' || seen.has(entry.txId)) continue;
      seen.add(entry.txId);
      replayedTxCount += 1;
      for (const op of txOps.get(entry.txId) ?? []) {
        if (op.op === 'PUT' && op.path) targetAdapter.write(op.path, op.content ?? '');
        else if (op.op === 'DELETE' && op.path) targetAdapter.delete(op.path);
      }
    }

    for (const txId of txOps.keys()) {
      if (!committed.has(txId) || aborted.has(txId)) discardedTxCount += 1;
    }

    return { replayedTxCount, discardedTxCount, adapter: targetAdapter };
  }

  /**
   * Creates a point-in-time snapshot of all stored files for instant rollback.
   */
  public createSnapshot(label = 'auto'): SnapshotRecord {
    const files: Record<string, string> = {};
    const keys = this.adapter.list();
    for (const k of keys) {
      const val = this.adapter.read(k);
      if (val !== null) files[k] = val;
    }
    const rootChecksum = deterministicDigest(
      keys.map((k) => `${k}:${deterministicDigest(files[k] ?? '')}`).join('|')
    );
    const snap: SnapshotRecord = {
      id: `snap-${this.snapshots.length + 1}-${rootChecksum.slice(0, 8)}`,
      createdAt: new Date().toISOString(),
      label,
      files,
      rootChecksum,
    };
    this.snapshots.push(snap);
    return snap;
  }

  public restoreSnapshot(snapshotId: string): boolean {
    const snap = this.snapshots.find((s) => s.id === snapshotId);
    if (!snap) return false;
    const existing = this.adapter.list();
    for (const k of existing) {
      if (!Object.prototype.hasOwnProperty.call(snap.files, k)) {
        this.adapter.delete(k);
      }
    }
    for (const [k, v] of Object.entries(snap.files)) {
      this.adapter.write(k, v);
    }
    this.rebuildBloom();
    return true;
  }

  public listSnapshots(): SnapshotRecord[] {
    return [...this.snapshots];
  }

  public getJournalEntries(): WalEntry[] {
    return [...this.journal];
  }

  /**
   * Verifies the hash chain integrity of the WAL journal.
   */
  public verifyJournalIntegrity(): { valid: boolean; brokenAtSeq?: number } {
    let prevHash = 'GENESIS';
    for (const entry of this.journal) {
      const expected = deterministicDigest(
        `${prevHash}|${entry.seq}|${entry.txId}|${entry.op}|${entry.path ?? ''}|${entry.nextChecksum ?? ''}`
      );
      if (expected !== entry.entryHash) {
        return { valid: false, brokenAtSeq: entry.seq };
      }
      prevHash = entry.entryHash;
    }
    return { valid: true };
  }

  public getBloomStats() {
    return this.bloom.getStats();
  }
}
