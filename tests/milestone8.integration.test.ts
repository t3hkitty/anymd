import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  recordConflict,
  listPendingConflicts,
  resolveConflict,
  clearResolvedConflicts,
} from '../src/sync/conflictStore';
import {
  probeLocalBridge,
  buildProbeCandidates,
  detectRcloneBridge,
  recordConnectedWebdavHost,
  wasWebdavHostConnected,
  removeRecentRcloneHost,
  probeRemoteSidecars,
  listRcloneRemoteFiles,
  listRcloneTopLevelDirs,
  normalizeRemoteSubpath,
  normalizeRemoteName,
  RCLONE_QUICKSTART_COMMAND,
  DEFAULT_RCLONE_HOST_PREFS,
} from '../src/utils/offlineBridge';
import { summarizeScannedFiles } from '../src/utils/localFilePicker';
import { AnyZipDock } from '../src/anymd-core/anyzipDock';

function createMockLocalStorage(): Storage {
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

describe('Milestone 8 Integration Tests', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMockLocalStorage());
  });

  it('preserves both local and remote versions on mocked GitHub/WebDAV/IndexedDB sync conflict', () => {
    const conflict = recordConflict({
      filePath: 'notes/20261214-1400.md',
      localContent: '---\ntitle: "Local"\n---\nLocal edit',
      remoteContent: '---\ntitle: "Remote"\n---\nRemote edit',
      localUpdatedAt: '2026-12-14T14:00:00Z',
      remoteUpdatedAt: '2026-12-14T14:01:00Z',
    });

    const pending = listPendingConflicts();
    expect(pending).toHaveLength(1);
    expect(pending[0].localContent).toContain('Local edit');
    expect(pending[0].remoteContent).toContain('Remote edit');

    const resolved = resolveConflict(conflict.id, 'keep_both');
    expect(resolved?.status).toBe('resolved');
    expect(resolved?.resolution).toBe('keep_both');
    expect(listPendingConflicts()).toHaveLength(0);

    clearResolvedConflicts();
    expect(listPendingConflicts()).toHaveLength(0);
  });

  it('falls back gracefully to static-offline when local bridges are unreachable', async () => {
    const fetchSpy = vi.fn().mockRejectedValue(new Error('ECONNREFUSED'));
    vi.stubGlobal('fetch', fetchSpy);

    const probe = await probeLocalBridge('http://127.0.0.1:3050/api/status', 500);
    expect(probe.available).toBe(false);
    expect(probe.mode).toBe('static-offline');

    const dock = new AnyZipDock();
    expect(dock.getMode()).toBe('static-offline');
    const adapter = dock.getAdapter();
    await adapter.writeEntry('records/20261214-1400.md', '---\nid: "20261214-1400"\n---\nHi');
    expect(await adapter.listEntries()).toEqual(['records/20261214-1400.md']);
    expect(await adapter.readEntry('records/20261214-1400.md')).toContain('20261214-1400');
  });

  it('probes custom/selected LAN host and current hostname:8080 before localhost', async () => {
    const candidates = buildProbeCandidates(
      {
        ...DEFAULT_RCLONE_HOST_PREFS,
        selectedHost: '192.168.1.129',
        port: 8080,
        recentHosts: ['192.168.1.50'],
      },
      '192.168.1.200'
    );
    expect(candidates).toEqual([
      'http://192.168.1.129:8080',
      'http://192.168.1.50:8080',
      'http://192.168.1.200:8080',
      'http://127.0.0.1:8080',
      'http://localhost:8080',
    ]);

    const fetchSpy = vi.fn().mockImplementation(async (url: string) => {
      if (url.startsWith('http://192.168.1.129:8080')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ sidecarCount: 4 }),
        } as unknown as Response;
      }
      throw new Error('ECONNREFUSED');
    });
    vi.stubGlobal('fetch', fetchSpy);

    const res = await detectRcloneBridge(
      { ...DEFAULT_RCLONE_HOST_PREFS, selectedHost: '192.168.1.129', port: 8080 },
      '192.168.1.200',
      500
    );
    expect(res.available).toBe(true);
    expect(res.connectedOrigin).toBe('http://192.168.1.129:8080');

    // WebDAV history checkmark + localCacheOnly default + automatic sidecar check
    expect(DEFAULT_RCLONE_HOST_PREFS.localCacheOnly).toBe(true);
    const updated = recordConnectedWebdavHost(DEFAULT_RCLONE_HOST_PREFS, res.connectedOrigin!);
    expect(wasWebdavHostConnected(updated, '192.168.1.129')).toBe(true);

    const sc = await probeRemoteSidecars(res.connectedOrigin!, 500);
    expect(sc.count).toBe(4);
    expect(sc.message).toBe('Sidecar check: 4 AnyMD sidecars detected');
  });

  it('detects rclone serve webdav (207 PROPFIND) and populates listremotes from :5572', async () => {
    const fetchSpy = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === 'http://127.0.0.1:8080/' && init?.method === 'OPTIONS') {
        return { ok: false, status: 405 } as Response;
      }
      if (url === 'http://127.0.0.1:5572/config/listremotes') {
        return {
          ok: true,
          status: 200,
          json: async () => ({ remotes: ['davjump:', 'Koofr:'] }),
        } as unknown as Response;
      }
      throw new Error('ECONNREFUSED');
    });
    vi.stubGlobal('fetch', fetchSpy);

    const res = await detectRcloneBridge(DEFAULT_RCLONE_HOST_PREFS, '', 500);
    expect(res.available).toBe(true);
    expect(res.connectedOrigin).toBe('http://127.0.0.1:8080');
    expect(res.remotes).toEqual(['davjump:', 'Koofr:']);

    const removed = removeRecentRcloneHost(
      { ...DEFAULT_RCLONE_HOST_PREFS, selectedHost: '192.168.1.129', recentHosts: ['192.168.1.129', '127.0.0.1'] },
      '192.168.1.129'
    );
    expect(removed.selectedHost).toBe('');
    expect(removed.recentHosts).toEqual(['127.0.0.1']);
    expect(RCLONE_QUICKSTART_COMMAND).toContain('--allow-origin=*');
    expect(RCLONE_QUICKSTART_COMMAND).toContain('--rc-addr 0.0.0.0:5572');
    expect(RCLONE_QUICKSTART_COMMAND).toContain('<your-vault-folder>');
    expect(RCLONE_QUICKSTART_COMMAND).not.toContain('M:\\meow-vault');
  });

  it('hydrates live .md/.yaml files from rclone operations/list with zero mock seed entries', async () => {
    const fetchSpy = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/rclone-rc/operations/list') {
        const body = JSON.parse(String(init?.body ?? '{}')) as { remote?: string };
        if (body.remote === 'notes/subdir') {
          return { ok: true, status: 200, json: async () => ({ list: [] }) } as unknown as Response;
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            list: [
              { Name: 'real-note.md', Path: 'notes/real-note.md', IsDir: false },
              { Name: 'sidecar.yaml', Path: 'notes/sidecar.yaml', IsDir: false },
              { Name: 'subdir', Path: 'notes/subdir', IsDir: true },
            ],
          }),
        } as unknown as Response;
      }
      if (url === '/rclone-rc/[davjump:]/notes/real-note.md') {
        return { ok: true, status: 200, text: async () => '# Real Note' } as Response;
      }
      if (url === '/rclone-rc/[davjump:]/notes/sidecar.yaml') {
        return { ok: true, status: 200, text: async () => 'id: "20261214-1545"' } as Response;
      }
      throw new Error(`Unexpected URL: ${url}`);
    });
    vi.stubGlobal('fetch', fetchSpy);

    const files = await listRcloneRemoteFiles('davjump:', 'notes');
    expect(files.map((f) => f.name)).toEqual(['real-note.md', 'sidecar.yaml']);
    expect(files.some((f) => /StoryCraft Lore|1420 LCMD|Somatic & Spatial/i.test(f.name))).toBe(false);
  });

  it('normalizes leading slashes and auto-lists top-level remote folders', async () => {
    expect(normalizeRemoteSubpath('/')).toBe('');
    expect(normalizeRemoteSubpath('')).toBe('');
    expect(normalizeRemoteSubpath('/blueprints/')).toBe('blueprints');

    const fetchSpy = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/rclone-rc/operations/list') {
        const body = JSON.parse(String(init?.body ?? '{}'));
        expect(body).toEqual({ fs: 'm_vault:', remote: '' });
        return {
          ok: true,
          status: 200,
          json: async () => ({
            list: [
              { Name: 'Dosan-sama', IsDir: true },
              { Name: 'No-kun', IsDir: true },
              { Name: 'readme.md', IsDir: false },
            ],
          }),
        } as unknown as Response;
      }
      throw new Error(`Unexpected URL: ${url}`);
    });
    vi.stubGlobal('fetch', fetchSpy);

    const dirs = await listRcloneTopLevelDirs('m_vault:');
    expect(dirs).toEqual(['Dosan-sama', 'No-kun']);
  });

  it('normalizes davjump + meow-vault with colon and scans .epub/.pdf/.zip with AnyMD DB: 0', async () => {
    expect(normalizeRemoteName('davjump')).toBe('davjump:');
    expect(normalizeRemoteName('davjump:')).toBe('davjump:');

    const fetchSpy = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/rclone-rc/operations/list') {
        const body = JSON.parse(String(init?.body ?? '{}'));
        expect(body).toEqual({
          fs: 'davjump:',
          remote: 'meow-vault',
        });
        return {
          ok: true,
          status: 200,
          json: async () => ({
            list: [
              { Name: 'novel.epub', Path: 'meow-vault/novel.epub', IsDir: false, Size: 1024 },
              { Name: 'manual.pdf', Path: 'meow-vault/manual.pdf', IsDir: false, Size: 2048 },
              { Name: 'archive.zip', Path: 'meow-vault/archive.zip', IsDir: false, Size: 4096 },
            ],
          }),
        } as unknown as Response;
      }
      throw new Error(`Unexpected URL: ${url}`);
    });
    vi.stubGlobal('fetch', fetchSpy);

    const files = await listRcloneRemoteFiles('davjump', 'meow-vault');
    const summary = summarizeScannedFiles(files);
    expect(summary.totalFiles).toBe(3);
    expect(summary.anymdDbCount).toBe(0);
    expect(summary.unindexedAssetCount).toBe(3);
    expect(summary.extCounts).toEqual({ '.epub': 1, '.pdf': 1, '.zip': 1 });
  });
});
