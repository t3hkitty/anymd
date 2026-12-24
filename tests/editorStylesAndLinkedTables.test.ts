import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FsaDirectoryHandleLike } from '../src/extensions/atomicFlatFile';
import {
  DEFAULT_STYLE_PRESETS,
  applySelectionFormatAction,
  applyStylePresetToRange,
  buildScrollScriptHighlightSegments,
  clearStyleMarkersInRange,
  computeDocumentMetrics,
  computeHexContrastRatio,
  createStylePreset,
  deleteStylePreset,
  duplicateStylePreset,
  generateMarkdownTable,
  loadStylePresets,
  parseStyledPreviewBlocks,
  parseStylesYaml,
  saveStylePresetsAtomic,
  selectionOverlapsYamlFrontmatter,
  stringifyStylesYaml,
  updateStylePreset,
} from '../src/extensions/editorSurface';
import {
  ALIAS_ENTITY_TYPES,
  ALIAS_TYPE_FIELD_SCHEMAS,
  bakeScrollScriptDocument,
  buildLinkedTableMarkdown,
  detectBareRngAtCursor,
  evaluateBakeGate,
  extractMarkdownHeadingSection,
  filterRngPoolSuggestions,
  findAliasBacklinks,
  flattenLinkedCellsInMarkdown,
  formatRngToken,
  loadVaultRngPools,
  normalizeRngPoolInput,
  parseCsvTable,
  parseEntitiesYaml,
  parseLinkedCellTokens,
  parseMarkdownTables,
  parseScrollScript,
  replaceBareRngRange,
  replacePlusScopedAtomic,
  resolveAliasGloballyAtomic,
  rollRngPoolValue,
  saveAliasIndexCardAtomic,
  stringifyEntitiesYaml,
} from '../src/extensions/scrollScript';
import type { PickedVaultFile } from '../src/utils/localFilePicker';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (k: string) => store.get(k) ?? null,
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    removeItem: (k: string) => {
      store.delete(k);
    },
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
  };
}

interface MockDirNode {
  dirs: Map<string, MockDirNode>;
  files: Map<string, string>;
}

function createMockFsaFs(): {
  handle: FsaDirectoryHandleLike;
  root: MockDirNode;
  ops: string[];
} {
  const root: MockDirNode = { dirs: new Map(), files: new Map() };
  const ops: string[] = [];

  const wrap = (node: MockDirNode, prefix: string): FsaDirectoryHandleLike => ({
    async getDirectoryHandle(name: string, options?: { create?: boolean }) {
      const full = prefix ? `${prefix}/${name}` : name;
      let child = node.dirs.get(name);
      if (!child) {
        if (!options?.create) throw new Error(`Dir missing: ${full}`);
        child = { dirs: new Map(), files: new Map() };
        node.dirs.set(name, child);
        ops.push(`mkdir:${full}`);
      }
      return wrap(child, full);
    },
    async getFileHandle(name: string, options?: { create?: boolean }) {
      const full = prefix ? `${prefix}/${name}` : name;
      if (!node.files.has(name) && !options?.create) {
        throw new Error(`File missing: ${full}`);
      }
      return {
        async getFile() {
          const text = node.files.get(name);
          if (text === undefined) throw new Error(`File missing: ${full}`);
          return { text: async () => text };
        },
        async createWritable() {
          let buf = '';
          return {
            async write(chunk: string) {
              buf += chunk;
            },
            async close() {
              node.files.set(name, buf);
              ops.push(`write:${full}`);
            },
          };
        },
      };
    },
    async removeEntry(name: string) {
      const full = prefix ? `${prefix}/${name}` : name;
      node.files.delete(name);
      ops.push(`rm:${full}`);
    },
  });

  return { handle: wrap(root, ''), root, ops };
}

describe('Style Manager CRUD, YAML round-trip & atomic persistence', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
    vi.stubGlobal('window', {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
      location: { hostname: 'localhost', href: 'http://localhost:5173/' },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('ships sensible default presets and supports create, update, duplicate, delete, and YAML round-trip', () => {
    expect(DEFAULT_STYLE_PRESETS.map((p) => p.name)).toEqual([
      'Body',
      'Heading',
      'Blockquote',
      'Note',
      'Mono Code',
    ]);

    const added = createStylePreset(DEFAULT_STYLE_PRESETS, {
      name: 'Epigraph',
      fontFamily: 'literary-serif',
      fontSize: 1.05,
      fontSizeUnit: 'rem',
      lineHeight: 1.6,
      marginTopPx: 12,
      marginBottomPx: 16,
      indentLeft: 4,
      indentRight: 4,
      firstLineIndent: 2,
      indentUnit: 'ch',
      textColor: '#111827',
      highlightColor: '#fffbeb',
    });
    expect(added.created.id).toBe('epigraph');

    const updated = updateStylePreset(added.presets, 'epigraph', { fontSize: 1.1 });
    expect(updated.find((p) => p.id === 'epigraph')?.fontSize).toBe(1.1);

    const dup = duplicateStylePreset(updated, 'epigraph');
    expect(dup.created?.name).toBe('Epigraph Copy');
    expect(dup.presets.length).toBe(DEFAULT_STYLE_PRESETS.length + 2);

    const trimmed = deleteStylePreset(dup.presets, dup.created!.id);
    expect(trimmed.length).toBe(DEFAULT_STYLE_PRESETS.length + 1);

    const yaml = stringifyStylesYaml(trimmed);
    const parsed = parseStylesYaml(yaml);
    expect(parsed.find((p) => p.id === 'epigraph')).toEqual(
      updated.find((p) => p.id === 'epigraph')
    );

    expect(computeHexContrastRatio('#111827', '#ffffff')).toBeGreaterThan(15);
  });

  it('falls back to localStorage when unmounted and writes .bak + .tmp atomically when vault is mounted', async () => {
    const localSave = await saveStylePresetsAtomic([], DEFAULT_STYLE_PRESETS, {
      hasVaultMounted: false,
    });
    expect(localSave.savedLocal).toBe(true);
    expect(localSave.savedVault).toBe(false);
    expect(loadStylePresets([]).source).toBe('localStorage');

    const mockFs = createMockFsaFs();
    const firstSave = await saveStylePresetsAtomic([], DEFAULT_STYLE_PRESETS, {
      dirHandle: mockFs.handle,
      hasVaultMounted: true,
    });
    expect(firstSave.savedVault).toBe(true);
    expect(firstSave.stylesPath).toBe('.anymd/styles.yaml');
    expect(firstSave.bakPath).toBeNull();

    mockFs.ops.length = 0;
    const edited = updateStylePreset(DEFAULT_STYLE_PRESETS, 'body', { fontSize: 18 });
    const overwrite = await saveStylePresetsAtomic(firstSave.nextFiles, edited, {
      dirHandle: mockFs.handle,
      hasVaultMounted: true,
    });
    expect(overwrite.bakPath).toBe('.anymd/styles.yaml.bak');
    expect(mockFs.ops).toEqual([
      'write:.anymd/styles.yaml.bak.tmp',
      'write:.anymd/styles.yaml.bak',
      'rm:.anymd/styles.yaml.bak.tmp',
      'write:.anymd/styles.yaml.tmp',
      'write:.anymd/styles.yaml',
      'rm:.anymd/styles.yaml.tmp',
    ]);
    expect(loadStylePresets(overwrite.nextFiles).source).toBe('vault');
    expect(
      loadStylePresets(overwrite.nextFiles).presets.find((p) => p.id === 'body')?.fontSize
    ).toBe(18);
  });
});

describe('Selection formatting popover & YAML frontmatter guard', () => {
  it('blocks formatting selections overlapping YAML frontmatter by default and wraps/clears styles cleanly in body', () => {
    const doc = '---\ntitle: "Dockside"\ntags: [lore]\n---\n\nThe lantern blinked twice.\n';
    const titleStart = doc.indexOf('Dockside');
    const titleEnd = titleStart + 'Dockside'.length;

    expect(selectionOverlapsYamlFrontmatter(doc, titleStart, titleEnd)).toBe(true);
    const blocked = applySelectionFormatAction(doc, titleStart, titleEnd, 'bold');
    expect(blocked.ok).toBe(false);
    expect(blocked.blockedByFrontmatter).toBe(true);
    expect(blocked.warning).toMatch(/YAML frontmatter/i);
    expect(blocked.nextText).toBe(doc);

    const bodyStart = doc.indexOf('lantern');
    const bodyEnd = bodyStart + 'lantern'.length;
    expect(selectionOverlapsYamlFrontmatter(doc, bodyStart, bodyEnd)).toBe(false);

    const styled = applySelectionFormatAction(doc, bodyStart, bodyEnd, {
      kind: 'style',
      presetId: 'note',
    });
    expect(styled.ok).toBe(true);
    expect(styled.nextText).toContain('<!-- anymd:style id="note" -->lantern<!-- /anymd:style -->');

    // Swapping preset id does not nest markers
    const swapped = applyStylePresetToRange(
      styled.nextText,
      styled.nextSelectionStart,
      styled.nextSelectionEnd,
      'blockquote'
    );
    expect(swapped.nextText).toContain(
      '<!-- anymd:style id="blockquote" -->lantern<!-- /anymd:style -->'
    );
    expect(swapped.nextText).not.toContain('id="note"');

    // Metrics ignore style marker comments
    expect(computeDocumentMetrics(swapped.nextText).words).toBe(
      computeDocumentMetrics(doc).words
    );

    const blocks = parseStyledPreviewBlocks(swapped.nextText, DEFAULT_STYLE_PRESETS);
    expect(blocks.some((b) => b.kind === 'styled' && b.presetId === 'blockquote')).toBe(true);

    const cleared = clearStyleMarkersInRange(
      swapped.nextText,
      swapped.nextSelectionStart,
      swapped.nextSelectionEnd
    );
    expect(cleared.nextText).toBe(doc);

    expect(applySelectionFormatAction(doc, bodyStart, bodyEnd, 'note').nextText).toContain(
      '{[lantern]}'
    );
    expect(applySelectionFormatAction(doc, bodyStart, bodyEnd, 'link').nextText).toContain(
      '[lantern](https://)'
    );
    expect(applySelectionFormatAction(doc, bodyStart, bodyEnd, 'italic').nextText).toContain(
      '*lantern*'
    );
  });
});

describe('Markdown pipe table generator', () => {
  it('generates pipe tables with dimensions, headers, alignment, and escaped pipes', () => {
    const basic = generateMarkdownTable({
      rows: 2,
      cols: 3,
      includeHeader: true,
      align: ['left', 'center', 'right'],
      headers: ['Item', 'Qty', 'Note | Tag'],
      cells: [['Lantern', '2', 'A | B']],
    });
    expect(basic).toBe(
      [
        '| Item | Qty | Note \\| Tag |',
        '| :--- | :---: | ---: |',
        '| Lantern | 2 | A \\| B |',
        '| Cell 2,1 | Cell 2,2 | Cell 2,3 |',
      ].join('\n')
    );

    const headless = generateMarkdownTable({ rows: 1, cols: 2, includeHeader: false, align: 'center' });
    expect(headless.split('\n')[0]).toBe('|  |  |');
    expect(headless.split('\n')[1]).toBe('| :---: | :---: |');
  });
});

describe('Linked cells (.csv / .md) resolution & Bake flattening', () => {
  const vaultFiles: PickedVaultFile[] = [
    {
      name: 'budget.csv',
      relativePath: 'data/budget.csv',
      content: 'Item,Cost,Note\nLantern,"12,50",Brass|Oil\nRope,4,Hemp\n',
      lastModified: 1,
    },
    {
      name: 'city.md',
      relativePath: 'lore/city.md',
      content: [
        '---',
        'title: "Port Bell"',
        'meta:',
        '  tier: "Harbor"',
        '---',
        '',
        '## Summary',
        'Fog rolls off the locks at dusk.',
        '',
        '## Docks',
        '| Pier | Status |',
        '| --- | --- |',
        '| North | Open |',
        '| South | Closed |',
        '',
      ].join('\n'),
      lastModified: 1,
    },
  ];

  it('parses CSV/MD tables, resolves selectors, builds linked tables, and flattens/blocks Bake properly', () => {
    const csv = parseCsvTable(vaultFiles[0].content);
    expect(csv.headers).toEqual(['Item', 'Cost', 'Note']);
    expect(csv.rows[0]).toEqual(['Lantern', '12,50', 'Brass|Oil']);

    expect(extractMarkdownHeadingSection(vaultFiles[1].content, 'Summary')).toBe(
      'Fog rolls off the locks at dusk.'
    );
    expect(parseMarkdownTables(vaultFiles[1].content)[0].rows[1]).toEqual(['South', 'Closed']);

    const doc = [
      '| Label | Value |',
      '| --- | --- |',
      '| Cost | {{link:data/budget.csv#row=1,col=Cost}} |',
      '| Note | {{link:data/budget.csv#where=Item:Lantern,col=Note}} |',
      '| City | {{link:lore/city.md#yaml:meta.tier}} |',
      '| Blurb | {{link:lore/city.md#heading:Summary}} |',
      '| Pier | {{link:lore/city.md#table:row=2,col=Status}} |',
      '<!-- anymd:style id="note" -->Styled line.<!-- /anymd:style -->',
    ].join('\n');

    expect(parseLinkedCellTokens(doc).length).toBe(5);
    const segs = buildScrollScriptHighlightSegments(doc);
    expect(segs.filter((s) => s.kind === 'link').length).toBe(5);

    const flat = flattenLinkedCellsInMarkdown(doc, vaultFiles);
    expect(flat.missing).toEqual([]);
    expect(flat.resolvedCount).toBe(5);
    expect(flat.output).toContain('| Cost | 12,50 |');
    expect(flat.output).toContain('| Note | Brass\\|Oil |');
    expect(flat.output).toContain('| City | Harbor |');
    expect(flat.output).toContain('| Blurb | Fog rolls off the locks at dusk. |');
    expect(flat.output).toContain('| Pier | Closed |');

    const baked = bakeScrollScriptDocument(doc, {}, {
      strict: true,
      files: vaultFiles,
      stripStyleMarkers: true,
    });
    expect(baked.ok).toBe(true);
    expect(baked.resolvedLinkCount).toBe(5);
    expect(baked.strippedStyleMarkerCount).toBe(2);
    expect(baked.output).not.toContain('<!-- anymd:style');
    expect(baked.output).toContain('Styled line.');

    const keptMarkers = bakeScrollScriptDocument(doc, {}, {
      strict: true,
      files: vaultFiles,
      stripStyleMarkers: false,
    });
    expect(keptMarkers.output).toContain('<!-- anymd:style id="note" -->');

    // Missing source file ALWAYS blocks bake (even when strict: false)
    const broken = 'Value: {{link:data/missing.csv#row=1,col=A}}';
    expect(evaluateBakeGate(broken, {}, { files: vaultFiles }).issues[0].kind).toBe('missing_link');
    const blockedBake = bakeScrollScriptDocument(broken, {}, { strict: false, files: vaultFiles });
    expect(blockedBake.ok).toBe(false);
    expect(blockedBake.blocked).toBe(true);
    expect(blockedBake.report.issues.some((i) => i.kind === 'missing_link')).toBe(true);

    const linkedMd = buildLinkedTableMarkdown({
      sourcePath: 'data/budget.csv',
      sourceFile: vaultFiles[0],
      mode: 'csv',
      maxRows: 2,
    });
    expect(linkedMd).toContain('{{link:data/budget.csv#row=1,col=Item}}');
  });
});

describe('Bare $rng$ detection, colon normalization & pool suggestions', () => {
  it('detects bare $rng$, normalizes leading colons, allows free-text labels, and leaves $rng:existing$ untouched', () => {
    const typed = 'Next arrives $rng$';
    expect(detectBareRngAtCursor(typed, typed.length)).toEqual({
      start: 13,
      end: 18,
      raw: '$rng$',
    });
    expect(detectBareRngAtCursor('`$rng$`', 6)).toBeNull();
    expect(detectBareRngAtCursor('Keep $rng:existing$ safe', 19)).toBeNull();
    expect(normalizeRngPoolInput('  ::foo  ')).toBe('foo');
    expect(formatRngToken('foo')).toBe('$rng:foo$');
    expect(formatRngToken(':foo')).toBe('$rng:foo$');
    expect(formatRngToken('tavern rumor')).toBe('$rng:tavern rumor$');
    expect(formatRngToken('   ')).toBeNull();

    const replaced = replaceBareRngRange(typed, { start: 13, end: 18 }, ':foo');
    expect(replaced).toEqual({
      ok: true,
      nextText: 'Next arrives $rng:foo$',
      token: '$rng:foo$',
      caretOffset: 22,
    });

    const parsed = parseScrollScript('Prompt: $rng:tavern rumor$ and $rng:existing$');
    expect(parsed.rngTokens.map((r) => r.pool)).toEqual(['tavern rumor', 'existing']);

    const pools = loadVaultRngPools([
      {
        name: 'rng-pools.yaml',
        relativePath: 'rng-pools.yaml',
        content: 'omen:\n  - cracked bell\n  - green tide\n',
        lastModified: 1,
      },
    ]);
    expect(filterRngPoolSuggestions(':om', Object.keys(pools))).toEqual(['omen']);
    expect(rollRngPoolValue('omen', pools, () => 0)).toEqual({
      matchedPool: true,
      poolKey: 'omen',
      value: 'cracked bell',
    });
    expect(rollRngPoolValue('custom_free_text', pools).matchedPool).toBe(false);
  });
});

describe('@alias Index Card schemas, backlinks, atomic save & +placeholder scope rule', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('defines all 6 type-adaptive schemas and round-trips type/fields via entities.yaml', async () => {
    expect([...ALIAS_ENTITY_TYPES]).toEqual([
      'character',
      'location',
      'item',
      'faction',
      'concept',
      'custom',
    ]);
    expect(ALIAS_TYPE_FIELD_SCHEMAS.character.map((f) => f.key)).toContain('pronouns');
    expect(ALIAS_TYPE_FIELD_SCHEMAS.location.map((f) => f.key)).toContain('landmarks');
    expect(ALIAS_TYPE_FIELD_SCHEMAS.item.map((f) => f.key)).toContain('owner');
    expect(ALIAS_TYPE_FIELD_SCHEMAS.faction.map((f) => f.key)).toContain('territory');
    expect(ALIAS_TYPE_FIELD_SCHEMAS.concept.map((f) => f.key)).toContain('rules');

    const mockFs = createMockFsaFs();
    const saved = await saveAliasIndexCardAtomic(
      [{ name: 'entities.yaml', relativePath: 'entities.yaml', content: 'entities: []\n', lastModified: 1 }],
      {},
      {
        alias: 'belltower',
        name: 'Old Bell Tower',
        type: 'location',
        role: 'location',
        summary: 'Overlooks canal lock #3.',
        traits: ['weathered'],
        fields: { region: 'Lower Docks', landmarks: 'Iron vane' },
      },
      { syncWorldBible: true, dirHandle: mockFs.handle }
    );

    expect(saved.bakPaths).toContain('entities.yaml.bak');
    expect(saved.worldBiblePath).toBe('world-bible/belltower.md');
    const entYaml = saved.nextFiles.find((f) => f.relativePath === 'entities.yaml')!.content;
    const roundTrip = parseEntitiesYaml(entYaml);
    expect(roundTrip.belltower.type).toBe('location');
    expect(roundTrip.belltower.fields?.region).toBe('Lower Docks');
    expect(stringifyEntitiesYaml(roundTrip)).toContain('type: "location"');
  });

  it('finds email/code-safe backlinks across docs, replaces @alias atomically, and defaults +placeholder replace to current doc', async () => {
    const files: PickedVaultFile[] = [
      {
        name: 'ch1.md',
        relativePath: 'book/ch1.md',
        content: '# Opening\nMeet @lyra near +harbor.\nContact alice@example.com or +1-555-0199.\n```\n@lyra +harbor\n```\n',
        lastModified: 1,
      },
      {
        name: 'ch2.md',
        relativePath: 'book/ch2.md',
        content: '# Pier\nLater @lyra visited +harbor again.\n',
        lastModified: 1,
      },
    ];

    const backlinks = findAliasBacklinks(files, 'lyra');
    expect(backlinks.totalMatches).toBe(2);
    expect(backlinks.files.map((g) => g.filePath)).toEqual(['book/ch1.md', 'book/ch2.md']);
    expect(backlinks.files[0].occurrences[0].sectionHeading).toBe('Opening');
    expect(backlinks.files[0].occurrences[0].lineNumber).toBe(2);
    expect(findAliasBacklinks(files, 'example').totalMatches).toBe(0);

    // +placeholder default current-doc replace leaves ch2 untouched
    const curOnly = await replacePlusScopedAtomic(files, 'harbor', 'East Wharf', {
      scope: 'current',
      activePath: 'book/ch1.md',
    });
    expect(curOnly.totalReplacements).toBe(1);
    expect(curOnly.bakPaths).toEqual(['book/ch1.md.bak']);
    expect(curOnly.nextFiles.find((f) => f.relativePath === 'book/ch1.md')?.content).toContain('East Wharf');
    expect(curOnly.nextFiles.find((f) => f.relativePath === 'book/ch2.md')?.content).toContain('+harbor');

    // +placeholder vault-wide replace updates both docs with .bak snapshots
    const wholeVault = await replacePlusScopedAtomic(files, 'harbor', 'East Wharf', {
      scope: 'vault',
      activePath: 'book/ch1.md',
    });
    expect(wholeVault.totalReplacements).toBe(2);
    expect(wholeVault.bakPaths.sort()).toEqual(['book/ch1.md.bak', 'book/ch2.md.bak']);

    // @alias global replace keeps email and code fence intact
    const aliasReplaced = await resolveAliasGloballyAtomic(files, 'lyra', 'Lyra Vance', {
      scope: 'vault',
    });
    expect(aliasReplaced.totalReplacements).toBe(2);
    expect(aliasReplaced.bakPaths.sort()).toEqual(['book/ch1.md.bak', 'book/ch2.md.bak']);
    expect((await resolveAliasGloballyAtomic(files, 'example', 'REPLACED', { scope: 'vault' })).totalReplacements).toBe(0);
    const ch1 = aliasReplaced.nextFiles.find((f) => f.relativePath === 'book/ch1.md')!.content;
    expect(ch1).toContain('Meet Lyra Vance');
    expect(ch1).toContain('alice@example.com');
    expect(ch1).toContain('```\n@lyra +harbor\n```');
  });
});

describe('SSR & CSS checks for Styles, Tables, Linked Preview & Popovers', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
    vi.stubGlobal('window', {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
      location: { hostname: 'localhost', href: 'http://localhost:5173/' },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders toolbar controls and resolves live CSV link + styled block preview', async () => {
    const { WritrWorkspace } = await import('../src/extensions/writrWorkspace');
    const html = renderToStaticMarkup(
      React.createElement(WritrWorkspace, {
        files: [
          {
            name: 'stats.csv',
            relativePath: 'data/stats.csv',
            content: 'Key,Value\nSpeed,42\n',
            lastModified: 1,
          },
          {
            name: 'scene.md',
            relativePath: 'scene.md',
            content: 'Speed: {{link:data/stats.csv#row=1,col=Value}}\n<!-- anymd:style id="note" -->Cue<!-- /anymd:style -->',
            lastModified: 2,
          },
        ],
        initialPath: 'scene.md',
        onFilesChange: () => {},
      })
    );

    expect(html).toContain('data-testid="writr-styles-btn"');
    expect(html).toContain('data-testid="writr-insert-table-btn"');
    expect(html).toContain('data-testid="writr-refresh-links-btn"');
    expect(html).toContain('data-testid="writr-preview-toggle"');
    expect(html).toContain('data-testid="writr-preview-panel"');
    expect(html).toContain('42');
    expect(html).toContain('data-style-id="note"');
  });

  it('defines offline-only styles for all new popovers, modals, and preview classes', () => {
    const css = fs.readFileSync(
      path.resolve(process.cwd(), 'src/extensions/editorSurface.css'),
      'utf8'
    );
    for (const cls of [
      '.writr-tok-link',
      '.writr-selection-popover',
      '.writr-preview-panel',
      '.writr-rng-popover',
      '.writr-alias-card-modal',
      '.writr-plus-replace-popover',
      '.writr-backlink-item',
    ]) {
      expect(css).toContain(cls);
    }
    expect(css).not.toMatch(/https?:\/\//i);
  });
});
