import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { atomicUpsertVaultFile } from '../src/extensions/atomicFlatFile';
import { parseRecordAddress } from '../src/core/recordAddress';
import {
  pickVaultFolder,
  readFilesFromInputList,
  scanSkippedSubfolderHandle,
  type PickedVaultFile,
} from '../src/utils/localFilePicker';
import { listRcloneRemoteFiles, runMultiPassFrontierScan } from '../src/utils/offlineBridge';
import {
  DEFAULT_SCAN_IGNORE_DIRS,
  buildFolderTree,
  extractVaultrTagVirtualFolders,
  filterFilesByVaultrTag,
  filterFolderTree,
  formatVaultrUri,
  normalizeVaultrAddress,
  parseVaultrUri,
  shouldIgnoreScanPath,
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

function makeFakeFile(
  name: string,
  webkitRelativePath: string,
  content: string
): File {
  return {
    name,
    webkitRelativePath,
    size: content.length,
    lastModified: 1700000000000,
    text: async () => content,
  } as unknown as File;
}

function makeMockDirHandle(
  name: string,
  entries: Array<[string, any]>
): { kind: 'directory'; name: string; entries: () => AsyncGenerator<[string, any]> } {
  return {
    kind: 'directory',
    name,
    async *entries() {
      for (const pair of entries) {
        yield pair;
      }
    },
  };
}

function makeMockFileHandle(name: string, content: string) {
  return {
    kind: 'file' as const,
    name,
    getFile: async () => ({
      name,
      size: content.length,
      lastModified: 1700000000000,
      text: async () => content,
    }),
  };
}

describe('Blocker 1 & 2: writr Surface + Vault Folder/Tag Discovery', () => {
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

  it('surfaces always-clickable writr / Jrnlr launchers in VaultWorkspaceLayout and empty LiveVaultWorkspace', async () => {
    const { VaultWorkspaceLayout } = await import('../src/components/VaultWorkspaceLayout');
    const { LiveVaultWorkspace } = await import('../src/components/LiveVaultWorkspace');

    const fullHtml = renderToStaticMarkup(React.createElement(VaultWorkspaceLayout));
    expect(fullHtml).toContain('data-testid="top-writr-launcher"');
    expect(fullHtml).toContain('data-testid="nav-writr-launcher"');
    expect(fullHtml).toContain('writr / Jrnlr');
    expect(fullHtml).toContain('Admin Login');
    expect(fullHtml).toContain('anyMD Control Center Dashboard');

    const emptyHtml = renderToStaticMarkup(
      React.createElement(LiveVaultWorkspace, {
        files: [],
        onOpenOnboarding: () => {},
        onOpenSettings: () => {},
        onFilesLoaded: () => {},
      })
    );
    expect(emptyHtml).toContain('data-testid="nav-writr-launcher"');
    expect(emptyHtml).toContain('Open writr / Jrnlr');
    expect(emptyHtml).toContain('flex-wrap');
    const navMatch = emptyHtml.match(/<button[^>]*data-testid="nav-writr-launcher"[^>]*>/);
    expect(navMatch).not.toBeNull();
    expect(navMatch![0]).not.toMatch(/\bdisabled\b/);
  });

  it('builds and filters a collapsible hierarchical folder tree mirroring disk structure', () => {
    const files: PickedVaultFile[] = [
      { name: 'a.md', relativePath: 'No-kun/keep/a.md', content: '# A', lastModified: 1 },
      { name: 'b.md', relativePath: 'No-kun/mbb/b.md', content: '# B', lastModified: 1 },
      { name: 'c.md', relativePath: 'No-kun/resonance/c.md', content: '# C', lastModified: 1 },
    ];

    const tree = buildFolderTree(files, [], ['kittlib']);
    expect(tree.map((n) => n.name)).toEqual(['kittlib', 'No-kun']);

    const kittlib = tree.find((n) => n.name === 'kittlib')!;
    expect(kittlib.isIgnored).toBe(true);
    expect(kittlib.totalFileCount).toBe(0);

    const noKun = tree.find((n) => n.name === 'No-kun')!;
    expect(noKun.totalFileCount).toBe(3);
    expect(noKun.totalMdCount).toBe(3);
    expect(noKun.children.map((c) => c.name)).toEqual(['keep', 'mbb', 'resonance']);

    const filtered = filterFolderTree(tree, 'resonance');
    expect(filtered.map((n) => n.name)).toEqual(['No-kun']);
    expect(filtered[0].children.map((c) => c.name)).toEqual(['resonance']);
  });

  it('extracts Vaultr tag virtual folders across nesting depths, preserves vaultr:// URIs, and writes .bak atomically', async () => {
    const files: PickedVaultFile[] = [
      {
        name: 'a.md',
        relativePath: 'No-kun/resonance/a.md',
        content: '---\ntags: [lore, world]\n---\n\nMentions #resonance and `#code-ignored`:\n```\n#fenced\n```\nColor #fff000',
        lastModified: 1,
      },
      {
        name: 'b.md',
        relativePath: 'deep/nested/dir/b.md',
        content: '---\nvirtual_folders: [lore, research]\nplugin_meta:\n  vaultr:\n    tags: [canon]\n---\n\nBody text.',
        lastModified: 1,
      },
      {
        name: 'c.md',
        relativePath: 'root.md',
        content: '---\ntags: [lore]\n---\n\nRoot doc.',
        lastModified: 1,
      },
      {
        name: 'asset.epub',
        relativePath: 'No-kun/keep/asset.epub',
        content: '',
        lastModified: 1,
      },
      {
        name: 'asset.agv-sidecar.yaml',
        relativePath: 'No-kun/keep/asset.agv-sidecar.yaml',
        content:
          'canonical_uri: "vaultr://meow-vault/No-kun/keep/asset.epub"\ntags: [lore, ebook]\n',
        lastModified: 1,
      },
    ];

    const vfs = extractVaultrTagVirtualFolders(files);
    const lore = vfs.find((v) => v.tag === 'lore')!;
    expect(lore.sourceKind).toBe('both');
    expect(lore.filePaths).toEqual([
      'deep/nested/dir/b.md',
      'No-kun/keep/asset.agv-sidecar.yaml',
      'No-kun/keep/asset.epub',
      'No-kun/resonance/a.md',
      'root.md',
    ]);
    expect(vfs.some((v) => v.tag === 'fenced')).toBe(false);
    expect(vfs.some((v) => v.tag === 'fff000')).toBe(false);
    expect(vfs.some((v) => v.tag === 'resonance')).toBe(true);
    expect(vfs.some((v) => v.tag === 'canon')).toBe(true);
    expect(vfs.some((v) => v.tag === 'ebook')).toBe(true);

    const matched = filterFilesByVaultrTag(files, 'lore', vfs);
    expect(matched.map((f) => f.relativePath)).toEqual([
      'No-kun/resonance/a.md',
      'deep/nested/dir/b.md',
      'root.md',
      'No-kun/keep/asset.epub',
      'No-kun/keep/asset.agv-sidecar.yaml',
    ]);

    // vaultr:// normalization & traversal rejection
    expect(normalizeVaultrAddress('VAULTR://meow-vault//No-kun\\keep/a.md/')).toBe(
      'vaultr://meow-vault/No-kun/keep/a.md'
    );
    expect(normalizeVaultrAddress('vaultr://meow-vault/../secret.md')).toBe('');
    expect(formatVaultrUri('meow-vault:', 'No-kun/keep/a.md')).toBe(
      'vaultr://meow-vault/No-kun/keep/a.md'
    );
    expect(parseVaultrUri('vaultr://meow-vault/No-kun/keep/a.md')).toEqual({
      raw: 'vaultr://meow-vault/No-kun/keep/a.md',
      volume: 'meow-vault',
      relPath: 'No-kun/keep/a.md',
      canonical: 'vaultr://meow-vault/No-kun/keep/a.md',
    });
    expect(parseRecordAddress('VAULTR://meow-vault//No-kun/keep/a.md')).toEqual({
      kind: 'uri',
      raw: 'VAULTR://meow-vault//No-kun/keep/a.md',
      vault: 'meow-vault',
      relPath: 'No-kun/keep/a.md',
      serialId: undefined,
      field: undefined,
    });
    expect(parseRecordAddress('vaultr://meow-vault/../escape.md')).toBeNull();

    // Atomic .bak persistence keeps tags updated cleanly
    const updatedContent = '---\ntags: [lore, updated]\n---\n\nRoot doc v2.';
    const res = await atomicUpsertVaultFile(files, 'root.md', updatedContent);
    expect(res.bakPath).toBe('root.md.bak');
    expect(res.nextFiles.find((f) => f.relativePath === 'root.md.bak')?.content).toContain(
      'Root doc.'
    );
    const updatedVfs = extractVaultrTagVirtualFolders(res.nextFiles);
    expect(updatedVfs.find((v) => v.tag === 'updated')?.filePaths).toEqual(['root.md']);
  });

  it('skips kittlib, .vaultr, sidecars, and Archives by default and allows explicit selection override', async () => {
    expect([...DEFAULT_SCAN_IGNORE_DIRS]).toEqual(['kittlib', '.vaultr', 'sidecars', 'Archives']);
    expect(shouldIgnoreScanPath('kittlib/book.epub')).toBe(true);
    expect(shouldIgnoreScanPath('.vaultr/cache.json')).toBe(true);
    expect(shouldIgnoreScanPath('sidecars/a.yaml')).toBe(true);
    expect(shouldIgnoreScanPath('Archives/old.md')).toBe(true);
    expect(shouldIgnoreScanPath('Archives.md')).toBe(false);
    expect(shouldIgnoreScanPath('kittlib/book.epub', { explicitScope: 'kittlib' })).toBe(false);
    expect(shouldIgnoreScanPath('kittlib/book.epub', { includeIgnored: ['kittlib'] })).toBe(false);

    // readFilesFromInputList: picking meow-vault skips ignored subtrees
    const meowVaultInput = [
      makeFakeFile('a.md', 'meow-vault/No-kun/keep/a.md', '# Keep'),
      makeFakeFile('book.epub', 'meow-vault/kittlib/book.epub', ''),
      makeFakeFile('idx.yaml', 'meow-vault/.vaultr/idx.yaml', 'k: v'),
      makeFakeFile('s.yaml', 'meow-vault/sidecars/s.yaml', 'k: v'),
      makeFakeFile('old.md', 'meow-vault/Archives/old.md', '# Old'),
    ];
    const progressCalls: number[] = [];
    const scannedMeow = await readFilesFromInputList(meowVaultInput, (p) => progressCalls.push(p));
    expect(scannedMeow.map((f) => f.relativePath)).toEqual(['meow-vault/No-kun/keep/a.md']);
    expect(progressCalls).toEqual([1, 2, 3, 4, 5]);

    // readFilesFromInputList: picking kittlib directly scans it
    const directKittlib = [
      makeFakeFile('novel.md', 'kittlib/novel.md', '# Novel'),
      makeFakeFile('nested.md', 'kittlib/sub/nested.md', '# Nested'),
    ];
    const scannedKittlib = await readFilesFromInputList(directKittlib);
    expect(scannedKittlib.map((f) => f.relativePath)).toEqual([
      'kittlib/novel.md',
      'kittlib/sub/nested.md',
    ]);

    // pickVaultFolder: skips ignored handles without calling entries() on them, then scans on demand
    const kittlibEntriesSpy = vi.fn(async function* () {
      yield ['book.md', makeMockFileHandle('book.md', '# Book')] as [string, any];
    });
    const ignoredKittlib = { kind: 'directory', name: 'kittlib', entries: kittlibEntriesSpy };
    const dotVaultrEntriesSpy = vi.fn(async function* () {
      yield ['cache.json', makeMockFileHandle('cache.json', '{}')] as [string, any];
    });
    const ignoredDotVaultr = { kind: 'directory', name: '.vaultr', entries: dotVaultrEntriesSpy };
    const sidecarsSpy = vi.fn(async function* () {
      yield ['x.yaml', makeMockFileHandle('x.yaml', 'a: 1')] as [string, any];
    });
    const archivesSpy = vi.fn(async function* () {
      yield ['old.md', makeMockFileHandle('old.md', '# Old')] as [string, any];
    });

    const mockRoot = makeMockDirHandle('meow-vault', [
      ['No-kun', makeMockDirHandle('No-kun', [['keep', makeMockDirHandle('keep', [['a.md', makeMockFileHandle('a.md', '# Kept')]])]])],
      ['kittlib', ignoredKittlib],
      ['.vaultr', ignoredDotVaultr],
      ['sidecars', { kind: 'directory', name: 'sidecars', entries: sidecarsSpy }],
      ['Archives', { kind: 'directory', name: 'Archives', entries: archivesSpy }],
    ]);

    vi.stubGlobal('window', {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
      location: { hostname: 'localhost', href: 'http://localhost:5173/' },
      showDirectoryPicker: vi.fn().mockResolvedValue(mockRoot),
    });

    const picked = await pickVaultFolder(null);
    expect(picked.mode).toBe('fsa');
    expect(picked.rootName).toBe('meow-vault');
    expect(picked.files.map((f) => f.relativePath)).toEqual(['No-kun/keep/a.md']);
    expect(picked.skippedDirs).toEqual(['kittlib', '.vaultr', 'sidecars', 'Archives']);
    expect(kittlibEntriesSpy).not.toHaveBeenCalled();
    expect(dotVaultrEntriesSpy).not.toHaveBeenCalled();
    expect(sidecarsSpy).not.toHaveBeenCalled();
    expect(archivesSpy).not.toHaveBeenCalled();

    const onDemand = await scanSkippedSubfolderHandle('kittlib');
    expect(onDemand?.map((f) => f.relativePath)).toEqual(['kittlib/book.md']);
    expect(kittlibEntriesSpy).toHaveBeenCalledTimes(1);

    // listRcloneRemoteFiles & runMultiPassFrontierScan ignore defaults + explicit subpath bypass
    const fetchedRemotes: string[] = [];
    vi.stubGlobal('fetch', async (_url: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { remote?: string };
      const r = body.remote ?? '';
      fetchedRemotes.push(r);
      if (r === 'meow-vault') {
        return new Response(
          JSON.stringify({
            list: [
              { Path: 'meow-vault/No-kun', Name: 'No-kun', IsDir: true },
              { Path: 'meow-vault/kittlib', Name: 'kittlib', IsDir: true },
              { Path: 'meow-vault/Archives', Name: 'Archives', IsDir: true },
            ],
          }),
          { status: 200 }
        );
      }
      if (r === 'meow-vault/No-kun') {
        return new Response(
          JSON.stringify({
            list: [{ Path: 'meow-vault/No-kun/note.md', Name: 'note.md', IsDir: false }],
          }),
          { status: 200 }
        );
      }
      if (r === 'kittlib') {
        return new Response(
          JSON.stringify({
            list: [{ Path: 'kittlib/ebook.epub', Name: 'ebook.epub', IsDir: false }],
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ list: [] }), { status: 200 });
    });

    const remoteFiles = await listRcloneRemoteFiles('davjump:', 'meow-vault');
    expect(remoteFiles.map((f) => f.relativePath)).toEqual(['meow-vault/No-kun/note.md']);
    expect(fetchedRemotes).not.toContain('meow-vault/kittlib');
    expect(fetchedRemotes).not.toContain('meow-vault/Archives');

    const frontier = await runMultiPassFrontierScan('davjump:', 'kittlib');
    expect(frontier.files.map((f) => f.relativePath)).toEqual(['kittlib/ebook.epub']);
  });
});
