import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  atomicCreateVaultFile,
  createVaultFolderOnFsa,
  type FsaDirectoryHandleLike,
} from '../src/extensions/atomicFlatFile';
import {
  convertScrollScriptToken,
  deleteScrollScriptToken,
  findScrollScriptTokenAtOffset,
  type ScrollEntity,
} from '../src/extensions/scrollScript';
import type { PickedVaultFile } from '../src/utils/localFilePicker';
import {
  buildDefaultNewFileContent,
  buildFolderTree,
  extractVaultrTagVirtualFolders,
  validateNewVaultFilePath,
  validateNewVaultFolderPath,
} from '../src/utils/vaultNavigation';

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
        if (!options?.create) {
          throw new Error(`Directory not found: ${full}`);
        }
        child = { dirs: new Map(), files: new Map() };
        node.dirs.set(name, child);
        ops.push(`mkdir:${full}`);
      }
      return wrap(child, full);
    },
    async getFileHandle(name: string, options?: { create?: boolean }) {
      const full = prefix ? `${prefix}/${name}` : name;
      if (!node.files.has(name) && !options?.create) {
        throw new Error(`File not found: ${full}`);
      }
      return {
        async getFile() {
          const text = node.files.get(name);
          if (text === undefined) {
            throw new Error(`File missing: ${full}`);
          }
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

describe('New File & New Folder workflow', () => {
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

  it('validates safe root/scoped paths, extensions, traversal guards, and case-insensitive duplicates', () => {
    const existing: PickedVaultFile[] = [
      { name: 'Notes.md', relativePath: 'No-kun/keep/Notes.md', content: '# Notes', lastModified: 1 },
    ];

    expect(
      validateNewVaultFilePath({
        rawName: 'chapter-01',
        targetDir: '',
        kind: 'md',
        existingFiles: existing,
      })
    ).toEqual({ ok: true, relativePath: 'chapter-01.md', exists: false });

    expect(
      validateNewVaultFilePath({
        rawName: 'entities',
        targetDir: 'No-kun/keep',
        kind: 'yaml',
        existingFiles: existing,
      })
    ).toEqual({ ok: true, relativePath: 'No-kun/keep/entities.yaml', exists: false });

    expect(
      validateNewVaultFilePath({
        rawName: 'data.json',
        targetDir: 'No-kun',
        kind: 'custom',
        existingFiles: existing,
      })
    ).toEqual({ ok: true, relativePath: 'No-kun/data.json', exists: false });

    // Case-insensitive duplicate detection
    expect(
      validateNewVaultFilePath({
        rawName: 'notes.md',
        targetDir: 'no-kun/keep',
        kind: 'md',
        existingFiles: existing,
      })
    ).toEqual({ ok: true, relativePath: 'no-kun/keep/notes.md', exists: true });

    // Rejected unsafe names
    for (const bad of [
      '',
      '../escape.md',
      './dot.md',
      '/abs.md',
      'C:\\win.md',
      'bad:name.md',
      'file.bak',
      'file.tmp',
    ]) {
      expect(
        validateNewVaultFilePath({
          rawName: bad,
          targetDir: '',
          kind: 'md',
          existingFiles: existing,
        }).ok
      ).toBe(false);
    }

    // Folder validation
    expect(
      validateNewVaultFolderPath({
        rawName: 'resonance/drafts',
        parentDir: 'No-kun',
        existingFolders: ['No-kun', 'No-kun/keep'],
      })
    ).toEqual({ ok: true, folderPath: 'No-kun/resonance/drafts', exists: false });

    expect(
      validateNewVaultFolderPath({
        rawName: 'KEEP',
        parentDir: 'No-kun',
        existingFolders: ['No-kun/keep'],
      })
    ).toEqual({ ok: true, folderPath: 'No-kun/KEEP', exists: true });

    expect(
      validateNewVaultFolderPath({
        rawName: '../bad',
        parentDir: '',
        existingFolders: [],
      }).ok
    ).toBe(false);

    // Default templates
    const md = buildDefaultNewFileContent('No-kun/chapter-01.md', { tags: ['lore', 'draft'] });
    expect(md).toContain('title: "chapter 01"');
    expect(md).toContain('tags: ["lore", "draft"]');
    expect(md).toContain('# chapter 01');

    const yaml = buildDefaultNewFileContent('No-kun/entities.yaml', { tags: ['canon'] });
    expect(yaml).toContain('schema: "anymd/core_file"');
    expect(yaml).toContain('tags: ["canon"]');
    expect(buildDefaultNewFileContent('data.json')).toBe('{}\n');
  });

  it('creates files atomically in root and scope, refreshes tree/tags, enforces duplicate guard, and writes .bak + .tmp on overwrite', async () => {
    const mockFs = createMockFsaFs();
    const initial: PickedVaultFile[] = [];

    // Root creation
    const rootRes = await atomicCreateVaultFile(
      initial,
      'inbox-note.md',
      buildDefaultNewFileContent('inbox-note.md', { tags: ['inbox'] }),
      { dirHandle: mockFs.handle }
    );
    expect(rootRes.ok).toBe(true);
    if (!rootRes.ok) return;
    expect(rootRes.write.path).toBe('inbox-note.md');
    expect(rootRes.write.bakPath).toBeNull();
    expect(rootRes.write.persistedToFsa).toBe(true);
    expect(mockFs.root.files.get('inbox-note.md')).toContain('# inbox note');
    expect(mockFs.ops).toContain('write:inbox-note.md.tmp');
    expect(mockFs.ops).toContain('write:inbox-note.md');
    expect(mockFs.ops).toContain('rm:inbox-note.md.tmp');

    // Scoped creation + tree & tag virtual folder refresh
    const scopedRes = await atomicCreateVaultFile(
      rootRes.write.nextFiles,
      'No-kun/keep/scene-01.md',
      buildDefaultNewFileContent('No-kun/keep/scene-01.md', { tags: ['lore', 'scene'] }),
      { dirHandle: mockFs.handle }
    );
    expect(scopedRes.ok).toBe(true);
    if (!scopedRes.ok) return;

    const tree = buildFolderTree(scopedRes.write.nextFiles, [], []);
    expect(tree.map((n) => n.name)).toEqual(['No-kun']);
    expect(tree[0].children.map((c) => c.name)).toEqual(['keep']);
    expect(tree[0].totalFileCount).toBe(1);

    const vfs = extractVaultrTagVirtualFolders(scopedRes.write.nextFiles);
    expect(vfs.find((v) => v.tag === 'inbox')?.filePaths).toEqual(['inbox-note.md']);
    expect(vfs.find((v) => v.tag === 'lore')?.filePaths).toEqual(['No-kun/keep/scene-01.md']);

    // Duplicate guard refuses overwrite without allowOverwrite
    const blocked = await atomicCreateVaultFile(
      scopedRes.write.nextFiles,
      'No-kun/keep/scene-01.md',
      'SHOULD NOT OVERWRITE',
      { dirHandle: mockFs.handle }
    );
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.duplicatePath).toBe('No-kun/keep/scene-01.md');
    }

    // Confirmed overwrite snapshots .bak.tmp -> .bak, then .tmp -> target, then removes .tmp
    mockFs.ops.length = 0;
    const overwrite = await atomicCreateVaultFile(
      scopedRes.write.nextFiles,
      'No-kun/keep/scene-01.md',
      'Updated scene body.',
      { allowOverwrite: true, dirHandle: mockFs.handle }
    );
    expect(overwrite.ok).toBe(true);
    if (!overwrite.ok) return;
    expect(overwrite.write.bakPath).toBe('No-kun/keep/scene-01.md.bak');
    expect(
      overwrite.write.nextFiles.find((f) => f.relativePath === 'No-kun/keep/scene-01.md.bak')
        ?.content
    ).toContain('# scene 01');
    expect(mockFs.ops).toEqual([
      'write:No-kun/keep/scene-01.md.bak.tmp',
      'write:No-kun/keep/scene-01.md.bak',
      'rm:No-kun/keep/scene-01.md.bak.tmp',
      'write:No-kun/keep/scene-01.md.tmp',
      'write:No-kun/keep/scene-01.md',
      'rm:No-kun/keep/scene-01.md.tmp',
    ]);

    // Folder creation with and without FSA handle
    const dirOnDisk = await createVaultFolderOnFsa('world-bible/factions', mockFs.handle);
    expect(dirOnDisk).toEqual({ createdOnFsa: true, folderPath: 'world-bible/factions' });
    expect(mockFs.root.dirs.get('world-bible')?.dirs.has('factions')).toBe(true);

    const dirVirtual = await createVaultFolderOnFsa('scratch/ideas', null);
    expect(dirVirtual).toEqual({ createdOnFsa: false, folderPath: 'scratch/ideas' });
  });
});

describe('Smart ScrollScript token hit-testing, conversion & deletion', () => {
  const entities: Record<string, ScrollEntity> = {
    maya: {
      alias: 'maya',
      name: 'Maya Lin',
      role: 'Scout',
      summary: 'Tracks signal anomalies.',
      traits: ['alert'],
    },
  };

  it('hits {[...]}, resolved/unresolved @alias, +name, and $rng:<pool>$ at every inner offset and ignores prose/emails/+1/math/commands/fences', () => {
    const doc = [
      'Intro {[note to self]} met @maya and @ghost near +harbor for $rng:weather$.',
      'Email alice@example.com or call +1-555-0199 because 2 + 2 = 4.',
      '/scene dockside',
      '```md',
      '{[inside fence]} @maya +ignored $rng:nope$',
      '```',
    ].join('\n');

    const tokens = [
      { raw: '{[note to self]}', kind: 'note', label: 'note to self' },
      { raw: '@maya', kind: 'alias', label: 'maya', resolved: true },
      { raw: '@ghost', kind: 'alias', label: 'ghost', resolved: false },
      { raw: '+harbor', kind: 'plus', label: 'harbor' },
      { raw: '$rng:weather$', kind: 'rng', label: 'weather' },
    ] as const;

    for (const expected of tokens) {
      const start = doc.indexOf(expected.raw);
      expect(start).toBeGreaterThanOrEqual(0);
      const mid = start + Math.floor(expected.raw.length / 2);
      const last = start + expected.raw.length - 1;
      const end = start + expected.raw.length;

      for (const offset of [start, mid, last]) {
        const hit = findScrollScriptTokenAtOffset(doc, offset, entities);
        expect(hit).not.toBeNull();
        expect(hit!.kind).toBe(expected.kind);
        expect(hit!.raw).toBe(expected.raw);
        expect(hit!.start).toBe(start);
        expect(hit!.end).toBe(end);
        expect(hit!.label).toBe(expected.label);
        if ('resolved' in expected) {
          expect(hit!.resolved).toBe(expected.resolved);
        }
      }

      // Half-open [start, end) excludes trailing boundary
      expect(findScrollScriptTokenAtOffset(doc, end, entities)).toBeNull();
    }

    // Normal prose and ignored constructs return null
    for (const nonToken of [
      'Intro',
      'alice@example.com',
      '+1-555-0199',
      '+ 2',
      '/scene',
      '{[inside fence]}',
      '+ignored',
      '$rng:nope$',
    ]) {
      const idx = doc.indexOf(nonToken);
      expect(idx).toBeGreaterThanOrEqual(0);
      const sample = nonToken === 'alice@example.com' ? idx + 5 : idx + 1;
      expect(findScrollScriptTokenAtOffset(doc, sample, entities)).toBeNull();
    }
  });

  it('converts and deletes interactive ScrollScript tokens cleanly', () => {
    const noteLine = 'Check {[note to self]} soon.';
    const noteTok = findScrollScriptTokenAtOffset(noteLine, 8, entities)!;
    expect(convertScrollScriptToken(noteLine, noteTok, 'alias')).toEqual({
      nextText: 'Check @note_to_self soon.',
      replacement: '@note_to_self',
      start: 6,
      end: 19,
    });
    expect(convertScrollScriptToken(noteLine, noteTok, 'plus')).toEqual({
      nextText: 'Check +note_to_self soon.',
      replacement: '+note_to_self',
      start: 6,
      end: 19,
    });
    expect(deleteScrollScriptToken(noteLine, noteTok)).toEqual({
      nextText: 'Check soon.',
      caretOffset: 6,
    });

    const plusLine = 'Ask +charA about the map.';
    const plusTok = findScrollScriptTokenAtOffset(plusLine, 6, entities)!;
    expect(convertScrollScriptToken(plusLine, plusTok, 'alias')).toEqual({
      nextText: 'Ask @charA about the map.',
      replacement: '@charA',
      start: 4,
      end: 10,
    });
    expect(convertScrollScriptToken(plusLine, plusTok, 'note')).toEqual({
      nextText: 'Ask {[charA]} about the map.',
      replacement: '{[charA]}',
      start: 4,
      end: 13,
    });
  });
});

describe('SSR checks for Explorer New File/Folder, writr toolbar & Full Screen, and CSS parity', () => {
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

  it('renders New File / New Folder in empty and populated LiveVaultWorkspace and folder rows', async () => {
    const { LiveVaultWorkspace } = await import('../src/components/LiveVaultWorkspace');

    const emptyHtml = renderToStaticMarkup(
      React.createElement(LiveVaultWorkspace, {
        files: [],
        onOpenOnboarding: () => {},
        onOpenSettings: () => {},
        onFilesLoaded: () => {},
      })
    );
    expect(emptyHtml).toContain('data-testid="explorer-new-file-btn"');
    expect(emptyHtml).toContain('data-testid="explorer-new-folder-btn"');

    const populatedHtml = renderToStaticMarkup(
      React.createElement(LiveVaultWorkspace, {
        files: [
          {
            name: 'draft.md',
            relativePath: 'No-kun/draft.md',
            content: '# Draft',
            lastModified: 1,
          },
        ],
        onOpenOnboarding: () => {},
        onOpenSettings: () => {},
        onFilesLoaded: () => {},
      })
    );
    expect(populatedHtml).toContain('aria-label="New file in No-kun"');
    expect(populatedHtml).toContain('aria-label="New subfolder in No-kun"');
  });

  it('renders writr + New File, separate Journal Entry, Save (.bak), and Full Screen * (hide gui) after Zoom +', async () => {
    const { WritrWorkspace } = await import('../src/extensions/writrWorkspace');

    const html = renderToStaticMarkup(
      React.createElement(WritrWorkspace, {
        files: [],
        onFilesChange: () => {},
      })
    );
    expect(html).toContain('data-testid="writr-new-file-btn"');
    expect(html).toContain('+ New Journal Entry');
    expect(html).toContain('Save (.bak)');
    expect(html).toContain('data-testid="writr-fullscreen-toggle"');
    expect(html).toContain('Full Screen');
    expect(html).toContain('* (hide gui)');
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain('writr-no-print');

    const zoomInIdx = html.indexOf('aria-label="Zoom in"');
    const fsIdx = html.indexOf('data-testid="writr-fullscreen-toggle"');
    expect(zoomInIdx).toBeGreaterThan(-1);
    expect(fsIdx).toBeGreaterThan(zoomInIdx);

    const scopedHtml = renderToStaticMarkup(
      React.createElement(WritrWorkspace, {
        files: [
          {
            name: 'a.md',
            relativePath: 'No-kun/keep/a.md',
            content: 'Older doc body ALPHA',
            lastModified: 1,
          },
          {
            name: 'new-scene.md',
            relativePath: 'No-kun/keep/new-scene.md',
            content: 'Freshly created scene OMEGA',
            lastModified: 2,
          },
        ],
        activeScopeDir: 'No-kun/keep',
        initialPath: 'No-kun/keep/new-scene.md',
        onFilesChange: () => {},
      })
    );
    expect(scopedHtml).toContain('No-kun/keep/new-scene.md');
    expect(scopedHtml).toContain('Freshly created scene OMEGA');
  });

  it('defines offline-only print-safe styles for Full Screen exit button and token popover in editorSurface.css', () => {
    const cssPath = path.resolve(process.cwd(), 'src/extensions/editorSurface.css');
    const css = fs.readFileSync(cssPath, 'utf8');
    expect(css).toContain('.writr-exit-fullscreen-btn');
    expect(css).toContain('.writr-token-popover');
    expect(css).toMatch(/@media print[\s\S]*\.writr-focus-box/);
    expect(css).not.toMatch(/https?:\/\//i);
  });
});
