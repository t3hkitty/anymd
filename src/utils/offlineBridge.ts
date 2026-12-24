import { loadStickyPrefs, saveStickyPrefs } from './stickyPrefs';
import { selectFolderCanarySamples } from './rcloneIndexParser';
import {
  isAcceptedVaultFile,
  isAnymdDbFile,
  getFileExtension,
  type PickedVaultFile,
} from './localFilePicker';
import {
  loadScanIgnoreDirs,
  shouldIgnoreScanPath,
  type ScanIgnoreOptions,
} from './vaultNavigation';
import { AnymdHookRegistry } from '../anymd-core/AnymdHooks';

export const DEFAULT_VAULT_ID = 'anymd-local';

export const DOWNSIZED_M_ROOTS = [
  'M:\\Dosan-sama',
  'M:\\No-kun',
  'M:\\code-kun',
  'M:\\App-kun',
] as const;

export const RCLONE_HOST_PREFS_KEY = 'anymd_rclone_hosts_v1';
export const DEFAULT_RCLONE_PORT = 8080;
export const RCLONE_QUICKSTART_COMMAND =
  'rclone serve webdav "<your-vault-folder>" --addr 127.0.0.1:8080 --addr 192.168.1.129:8080 --allow-origin=* --rc --rc-addr 0.0.0.0:5572 --rc-no-auth --rc-allow-origin=*';

export interface RcloneHostPrefs {
  selectedHost: string;
  port: number;
  recentHosts: string[];
  connectedWebdavHosts: string[];
  localCacheOnly: boolean;
}

export const DEFAULT_RCLONE_HOST_PREFS: RcloneHostPrefs = {
  selectedHost: '',
  port: DEFAULT_RCLONE_PORT,
  recentHosts: [],
  connectedWebdavHosts: [],
  localCacheOnly: true,
};

export interface BridgeProbeResult {
  available: boolean;
  mode: 'live' | 'static-offline';
  reason?: string;
}

export function loadRcloneHostPrefs(): RcloneHostPrefs {
  return loadStickyPrefs<RcloneHostPrefs>(RCLONE_HOST_PREFS_KEY, DEFAULT_RCLONE_HOST_PREFS);
}

export function saveRcloneHostPrefs(prefs: RcloneHostPrefs): boolean {
  return saveStickyPrefs(RCLONE_HOST_PREFS_KEY, prefs);
}

export function addRecentRcloneHost(prefs: RcloneHostPrefs, host: string): RcloneHostPrefs {
  const clean = host.trim();
  if (!clean) return prefs;
  const nextRecent = [clean, ...(prefs.recentHosts || []).filter((h) => h !== clean)].slice(0, 6);
  return {
    ...prefs,
    selectedHost: clean,
    recentHosts: nextRecent,
  };
}

export function removeRecentRcloneHost(prefs: RcloneHostPrefs, host: string): RcloneHostPrefs {
  const clean = host.trim();
  return {
    ...prefs,
    selectedHost: prefs.selectedHost === clean ? '' : prefs.selectedHost,
    recentHosts: (prefs.recentHosts || []).filter((h) => h !== clean),
  };
}

export function recordConnectedWebdavHost(
  prefs: RcloneHostPrefs,
  originOrHost: string
): RcloneHostPrefs {
  const clean = originOrHost.trim().replace(/\/+$/, '');
  if (!clean) return prefs;
  const nextConnected = [
    clean,
    ...(prefs.connectedWebdavHosts || []).filter((h) => h !== clean),
  ].slice(0, 10);
  return {
    ...prefs,
    connectedWebdavHosts: nextConnected,
  };
}

export function wasWebdavHostConnected(
  prefs: RcloneHostPrefs,
  hostOrOrigin: string
): boolean {
  const clean = (hostOrOrigin || '').trim().replace(/\/+$/, '');
  if (!clean) return false;
  return (prefs.connectedWebdavHosts || []).some(
    (h) => h === clean || h.includes(clean) || clean.includes(h)
  );
}

export function countAnymdSidecars(fileNames: string[]): number {
  if (!Array.isArray(fileNames)) return 0;
  return fileNames.filter((name) => {
    if (!name || typeof name !== 'string') return false;
    const lower = name.toLowerCase();
    return (
      lower.endsWith('.yaml') ||
      lower.endsWith('.yml') ||
      lower.endsWith('.agv-sidecar.yaml')
    );
  }).length;
}

export async function probeRemoteSidecars(
  origin: string,
  timeoutMs = 2000
): Promise<{ count: number; message: string }> {
  if (!origin || typeof origin !== 'string') {
    return { count: 0, message: 'Sidecar check: No sidecars in remote — using local cache' };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${origin.replace(/\/+$/, '')}/api/status`, {
      method: 'GET',
      signal: controller.signal,
    });
    if (res.ok) {
      const data = (await res.json().catch(() => ({}))) as {
        sidecarCount?: number;
        sidecars?: unknown[];
      };
      const count =
        typeof data.sidecarCount === 'number'
          ? data.sidecarCount
          : Array.isArray(data.sidecars)
            ? data.sidecars.length
            : 0;
      if (count > 0) {
        return {
          count,
          message: `Sidecar check: ${count} AnyMD sidecar${count === 1 ? '' : 's'} detected`,
        };
      }
    }
  } catch {
    // Non-blocking fallback
  } finally {
    clearTimeout(timer);
  }
  return { count: 0, message: 'Sidecar check: No sidecars in remote — using local cache' };
}

function normalizeOrigin(hostOrUrl: string, port: number): string {
  const trimmed = hostOrUrl.trim().replace(/\/+$/, '');
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  const safePort = Number.isFinite(port) && port > 0 ? port : DEFAULT_RCLONE_PORT;
  return `http://${trimmed}:${safePort}`;
}

/**
 * Builds deduplicated probe origins in priority order:
 * 1. Currently selected/custom host
 * 2. Saved recent hosts
 * 3. Current window.location.hostname:8080
 * 4. 127.0.0.1:8080 and localhost:8080
 */
export function buildProbeCandidates(
  prefs: RcloneHostPrefs,
  currentHostname?: string
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];

  const push = (origin: string) => {
    if (origin && !seen.has(origin)) {
      seen.add(origin);
      out.push(origin);
    }
  };

  if (prefs.selectedHost && prefs.selectedHost.trim()) {
    push(normalizeOrigin(prefs.selectedHost, prefs.port));
  }

  for (const h of prefs.recentHosts || []) {
    if (h && h.trim()) {
      push(normalizeOrigin(h, prefs.port));
    }
  }

  const host =
    currentHostname ??
    (typeof window !== 'undefined' && window.location ? window.location.hostname : '');
  if (host && host.trim()) {
    push(normalizeOrigin(host, DEFAULT_RCLONE_PORT));
  }

  push(`http://127.0.0.1:${DEFAULT_RCLONE_PORT}`);
  push(`http://localhost:${DEFAULT_RCLONE_PORT}`);

  return out;
}

/**
 * Probes a single bridge endpoint (e.g. /api/status).
 * Gracefully falls back to 'static-offline' when running on static hosting (GitHub Pages).
 */
export async function probeLocalBridge(
  url: string,
  timeoutMs = 2500
): Promise<BridgeProbeResult> {
  if (!url || typeof url !== 'string') {
    return { available: false, mode: 'static-offline', reason: 'No bridge URL configured' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
    });
    if (res.ok) {
      return { available: true, mode: 'live' };
    }
    return {
      available: false,
      mode: 'static-offline',
      reason: `Bridge returned HTTP ${res.status}`,
    };
  } catch (err) {
    return {
      available: false,
      mode: 'static-offline',
      reason: err instanceof Error ? err.message : 'Local bridge unreachable',
    };
  } finally {
    clearTimeout(timer);
  }
}

const WEBDAV_LIVE_STATUSES = new Set([200, 204, 207, 401, 405]);

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchRcloneRemotes(
  host: string,
  port = 5572,
  timeoutMs = 2000
): Promise<string[]> {
  const cleanHost = host.replace(/^https?:\/\//i, '').split(':')[0] || '127.0.0.1';
  const urls = [`http://${cleanHost}:5572/config/listremotes`];
  if (port !== 5572) {
    urls.push(`http://${cleanHost}:${port}/config/listremotes`);
  }
  if (typeof window !== 'undefined') {
    urls.push('/rclone-rc/config/listremotes');
  }

  for (const url of urls) {
    try {
      const res = await fetchWithTimeout(url, { method: 'POST' }, timeoutMs);
      if (res.ok) {
        const data = (await res.json().catch(() => ({}))) as { remotes?: unknown };
        if (Array.isArray(data.remotes)) {
          return data.remotes.filter((r): r is string => typeof r === 'string');
        }
      }
    } catch {
      // Try next RC URL
    }
  }
  return [];
}

export async function detectRcloneBridge(
  prefs: RcloneHostPrefs,
  currentHostname?: string,
  timeoutMs = 2000
): Promise<
  BridgeProbeResult & { connectedOrigin?: string; remotes: string[]; probedUrls: string[] }
> {
  const candidates = buildProbeCandidates(prefs, currentHostname);
  const probedUrls: string[] = [];
  let corsHint: string | undefined;

  for (const origin of candidates) {
    const hostOnly = origin.replace(/^https?:\/\//i, '').split(':')[0] || '127.0.0.1';
    const portNum = Number(origin.split(':').pop()) || DEFAULT_RCLONE_PORT;

    const checks: Array<{ url: string; init: RequestInit; isWebdav?: boolean }> = [
      { url: `${origin}/`, init: { method: 'OPTIONS' }, isWebdav: true },
      { url: `${origin}/`, init: { method: 'PROPFIND', headers: { Depth: '0' } }, isWebdav: true },
      { url: `${origin}/`, init: { method: 'GET' }, isWebdav: true },
      { url: `${origin}/api/status`, init: { method: 'GET' } },
      { url: `http://${hostOnly}:5572/rc/noop`, init: { method: 'POST' } },
      { url: `${origin}/rc/noop`, init: { method: 'POST' } },
    ];
    if (typeof window !== 'undefined') {
      checks.push({ url: '/rclone-rc/rc/noop', init: { method: 'POST' } });
    }

    for (const check of checks) {
      probedUrls.push(check.url);
      try {
        const res = await fetchWithTimeout(check.url, check.init, timeoutMs);
        const isLive = check.isWebdav ? WEBDAV_LIVE_STATUSES.has(res.status) : res.ok;
        if (isLive) {
          const remotes = await fetchRcloneRemotes(hostOnly, portNum, timeoutMs);
          return {
            available: true,
            mode: 'live',
            connectedOrigin: origin,
            remotes,
            probedUrls,
          };
        }
      } catch (err) {
        if (err instanceof TypeError && !corsHint) {
          corsHint = `rclone port responded or blocked by CORS on ${hostOnly}:${portNum} — include --allow-origin=*`;
        }
      }
    }
  }

  return {
    available: false,
    mode: 'static-offline',
    reason: corsHint ?? 'No rclone daemon responded',
    remotes: [],
    probedUrls,
  };
}

export const RECENT_REMOTE_FOLDERS_KEY = 'anymd_recent_remote_folders_v1';
export const ACTIVE_REMOTE_SOURCE_KEY = 'anymd_active_remote_source_v1';

export interface ActiveRemoteSource {
  remote: string;
  subpath: string;
  dirs?: string[];
  ignoredDirs?: string[];
}

export function loadActiveRemoteSource(): ActiveRemoteSource | null {
  return loadStickyPrefs<ActiveRemoteSource | null>(ACTIVE_REMOTE_SOURCE_KEY, null);
}

export function saveActiveRemoteSource(source: ActiveRemoteSource): boolean {
  return saveStickyPrefs(ACTIVE_REMOTE_SOURCE_KEY, source);
}

export function normalizeRemoteName(remote: string): string {
  if (!remote || typeof remote !== 'string') return '';
  const trimmed = remote.trim();
  if (!trimmed) return '';
  return trimmed.endsWith(':') ? trimmed : `${trimmed}:`;
}

export function normalizeRemoteSubpath(subpath: string): string {
  if (!subpath || typeof subpath !== 'string') return '';
  return subpath.trim().replace(/^\/+|\/+$/g, '');
}

export function loadRecentRemoteFolders(): Record<string, string[]> {
  return loadStickyPrefs<Record<string, string[]>>(RECENT_REMOTE_FOLDERS_KEY, {});
}

export function saveRecentRemoteFolder(
  remote: string,
  folder: string
): Record<string, string[]> {
  const cleanFolder = normalizeRemoteSubpath(folder);
  const current = loadRecentRemoteFolders();
  if (!remote || !cleanFolder) return current;
  const prevList = Array.isArray(current[remote]) ? current[remote] : [];
  const next = {
    ...current,
    [remote]: [cleanFolder, ...prevList.filter((f) => f !== cleanFolder)].slice(0, 6),
  };
  saveStickyPrefs(RECENT_REMOTE_FOLDERS_KEY, next);
  return next;
}

export async function listRcloneTopLevelDirs(
  remote: string,
  rcBase = '/rclone-rc',
  timeoutMs = 4000
): Promise<string[]> {
  const fsName = normalizeRemoteName(remote);
  if (!fsName) return [];
  const base = rcBase.replace(/\/+$/, '');
  try {
    const res = await fetchWithTimeout(
      `${base}/operations/list`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fs: fsName, remote: '' }),
      },
      timeoutMs
    );
    if (!res.ok) return [];
    const data = (await res.json().catch(() => ({}))) as {
      list?: Array<{ Name?: string; Path?: string; IsDir?: boolean }>;
    };
    const items = Array.isArray(data.list) ? data.list : [];
    return items
      .filter((item) => item.IsDir)
      .map((item) => item.Name || item.Path || '')
      .filter(Boolean);
  } catch {
    return [];
  }
}

/**
 * Lists and reads accepted .md / .yaml files from a configured rclone remote
 * via POST /rclone-rc/operations/list and GET /rclone-rc/[<remote>]/<path>.
 */
export async function listRcloneRemoteFiles(
  remote: string,
  subpath = '',
  rcBase = '/rclone-rc',
  timeoutMs = 15000,
  ignoreOpts?: ScanIgnoreOptions
): Promise<PickedVaultFile[]> {
  const fsName = normalizeRemoteName(remote);
  if (!fsName) return [];
  const base = rcBase.replace(/\/+$/, '');
  const normalizedSubpath = normalizeRemoteSubpath(subpath);
  const effectiveIgnoreOpts: ScanIgnoreOptions = {
    ignoreDirs: ignoreOpts?.ignoreDirs ?? loadScanIgnoreDirs(),
    explicitScope: ignoreOpts?.explicitScope ?? normalizedSubpath,
    includeIgnored: ignoreOpts?.includeIgnored,
    disableDefaultIgnores: ignoreOpts?.disableDefaultIgnores,
  };

  type RcloneListItem = { Path?: string; Name?: string; IsDir?: boolean; Size?: number; ModTime?: string };

  const fetchList = async (targetRemote: string): Promise<RcloneListItem[]> => {
    const res = await fetchWithTimeout(
      `${base}/operations/list`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fs: fsName, remote: targetRemote }),
      },
      timeoutMs
    );
    if (!res.ok) return [];
    const data = (await res.json().catch(() => ({}))) as { list?: RcloneListItem[] };
    return Array.isArray(data.list) ? data.list : [];
  };

  const toVaultFile = async (item: RcloneListItem): Promise<PickedVaultFile | null> => {
    const name = item.Name || item.Path || '';
    if (!name) return null;
    const relPath = item.Path || name;
    const lower = name.toLowerCase();
    const isVectorText = lower.endsWith('.svg') || lower.endsWith('.excalidrawlib');
    const isImagePreview = /\.(png|webp|jpe?g|gif|svg)$/i.test(lower);
    const isText = isAcceptedVaultFile(name) || isVectorText;
    const remoteFileUrl = `${base}/[${fsName}]/${relPath.replace(/^\/+/, '')}`;
    let content = '';
    if (isText) {
      try {
        const fileRes = await fetchWithTimeout(
          remoteFileUrl,
          { method: 'GET' },
          timeoutMs
        );
        if (fileRes.ok) {
          content = await fileRes.text();
        }
      } catch {
        // Keep metadata entry even if text fetch fails
      }
    }
    return {
      name,
      relativePath: relPath,
      content,
      lastModified: item.ModTime ? Date.parse(item.ModTime) || Date.now() : Date.now(),
      size: typeof item.Size === 'number' ? item.Size : undefined,
      ext: getFileExtension(name),
      isAnymdDb: isAnymdDbFile(name),
      previewUrl: isImagePreview ? remoteFileUrl : undefined,
    };
  };

  // Stage 1: Fast top-level non-recursive listing
  const topItems = await fetchList(normalizedSubpath);
  const out: PickedVaultFile[] = [];
  const dirs: string[] = [];
  const ignoredDirs: string[] = [];

  for (const item of topItems) {
    if (item.IsDir) {
      const dirPath = item.Path || item.Name || '';
      if (!dirPath) continue;
      if (shouldIgnoreScanPath(dirPath, { ...effectiveIgnoreOpts, isDirectory: true })) {
        ignoredDirs.push(dirPath);
      } else {
        dirs.push(dirPath);
      }
      continue;
    }
    const vf = await toVaultFile(item);
    if (vf) out.push(vf);
  }

  // Stage 2: Bounded incremental subfolder expansion (concurrency 3, max 25 subfolders)
  const boundedDirs = dirs.slice(0, 25);
  for (let i = 0; i < boundedDirs.length; i += 3) {
    const batch = boundedDirs.slice(i, i + 3);
    const batchResults = await Promise.all(
      batch.map(async (dirPath) => {
        try {
          const subItems = await fetchList(dirPath);
          const subFiles: PickedVaultFile[] = [];
          for (const item of subItems) {
            if (item.IsDir) continue;
            const vf = await toVaultFile(item);
            if (vf) subFiles.push(vf);
          }
          return subFiles;
        } catch {
          return [];
        }
      })
    );
    for (const subFiles of batchResults) {
      out.push(...subFiles);
    }
  }

  saveActiveRemoteSource({ remote: fsName, subpath: normalizedSubpath, dirs, ignoredDirs });
  return out;
}

export interface MultiPassScanProgress {
  pass: number;
  maxPasses: number;
  activeFolder: string;
  foldersScanned: number;
  pendingBookmarks: number;
  filesDiscovered: number;
  percent: number;
}

export async function listSingleRcloneFolder(
  remote: string,
  folderPath: string,
  rcBase = '/rclone-rc',
  timeoutMs = 15000
): Promise<{ files: PickedVaultFile[]; dirs: string[] }> {
  const fsName = normalizeRemoteName(remote);
  if (!fsName) return { files: [], dirs: [] };
  const base = rcBase.replace(/\/+$/, '');
  const target = normalizeRemoteSubpath(folderPath);

  type RcloneListItem = { Path?: string; Name?: string; IsDir?: boolean; Size?: number; ModTime?: string };

  const res = await fetchWithTimeout(
    `${base}/operations/list`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fs: fsName, remote: target }),
    },
    timeoutMs
  );
  if (!res.ok) return { files: [], dirs: [] };

  const data = (await res.json().catch(() => ({}))) as { list?: RcloneListItem[] };
  const items = Array.isArray(data.list) ? data.list : [];
  const files: PickedVaultFile[] = [];
  const dirs: string[] = [];

  for (const item of items) {
    if (item.IsDir) {
      const rawDir = item.Path
        ? item.Path
        : item.Name
          ? target
            ? `${target}/${item.Name}`
            : item.Name
          : '';
      const dirPath = normalizeRemoteSubpath(rawDir);
      if (dirPath) dirs.push(dirPath);
      continue;
    }
    const name = item.Name || item.Path || '';
    if (!name) continue;
    const relPath = normalizeRemoteSubpath(
      item.Path || (target ? `${target}/${name}` : name)
    );
    files.push({
      name,
      relativePath: relPath,
      content: '',
      lastModified: item.ModTime ? Date.parse(item.ModTime) || Date.now() : Date.now(),
      size: typeof item.Size === 'number' ? item.Size : undefined,
      ext: getFileExtension(name),
      isAnymdDb: isAnymdDbFile(name),
    });
  }

  return { files, dirs };
}

export async function runMultiPassFrontierScan(
  remote: string,
  subpath = '',
  rcBase = '/rclone-rc',
  timeoutMs = 15000,
  maxPasses = 16,
  onProgress?: (p: MultiPassScanProgress) => void,
  ignoreOpts?: ScanIgnoreOptions
): Promise<{
  files: PickedVaultFile[];
  dirs: string[];
  passesCompleted: number;
  csvManifest: string;
}> {
  const fsName = normalizeRemoteName(remote);
  if (!fsName) {
    return { files: [], dirs: [], passesCompleted: 0, csvManifest: 'path,name,size,ext' };
  }
  const base = rcBase.replace(/\/+$/, '');
  const rootSub = normalizeRemoteSubpath(subpath);
  const effectiveIgnoreOpts: ScanIgnoreOptions = {
    ignoreDirs: ignoreOpts?.ignoreDirs ?? loadScanIgnoreDirs(),
    explicitScope: ignoreOpts?.explicitScope ?? rootSub,
    includeIgnored: ignoreOpts?.includeIgnored,
    disableDefaultIgnores: ignoreOpts?.disableDefaultIgnores,
  };

  const pendingFolderQueue: string[] = [rootSub];
  const visitedFolders = new Set<string>();
  const allDirs = new Set<string>();
  const ignoredDirs = new Set<string>();
  const fileMap = new Map<string, PickedVaultFile>();
  let passesCompleted = 0;

  while (pendingFolderQueue.length > 0 && visitedFolders.size < 5000) {
    const poppedFolderPath = pendingFolderQueue.shift()!;
    if (visitedFolders.has(poppedFolderPath)) continue;
    visitedFolders.add(poppedFolderPath);
    passesCompleted += 1;

    onProgress?.({
      pass: passesCompleted,
      maxPasses,
      activeFolder: poppedFolderPath || '/',
      foldersScanned: visitedFolders.size,
      pendingBookmarks: pendingFolderQueue.length,
      filesDiscovered: fileMap.size,
      percent: Math.min(95, Math.round((visitedFolders.size / Math.max(1, visitedFolders.size + pendingFolderQueue.length)) * 95)),
    });

    try {
      const { files, dirs } = await listSingleRcloneFolder(fsName, poppedFolderPath, base, timeoutMs);
      for (const f of files) {
        if (!fileMap.has(f.relativePath)) {
          fileMap.set(f.relativePath, f);
        }
      }
      for (const dirPath of dirs) {
        if (shouldIgnoreScanPath(dirPath, { ...effectiveIgnoreOpts, isDirectory: true })) {
          ignoredDirs.add(dirPath);
          continue;
        }
        if (!visitedFolders.has(dirPath) && allDirs.size < 5000) {
          allDirs.add(dirPath);
          pendingFolderQueue.push(dirPath);
        }
      }
    } catch {
      // Preserve partial frontier results on individual folder abort/timeout
    }

    onProgress?.({
      pass: passesCompleted,
      maxPasses,
      activeFolder: pendingFolderQueue[0] || poppedFolderPath || '/',
      foldersScanned: visitedFolders.size,
      pendingBookmarks: pendingFolderQueue.length,
      filesDiscovered: fileMap.size,
      percent: pendingFolderQueue.length === 0 ? 100 : Math.min(95, Math.round((visitedFolders.size / Math.max(1, visitedFolders.size + pendingFolderQueue.length)) * 95)),
    });

    if (pendingFolderQueue.length > 0) {
      await new Promise((r) => setTimeout(r, 10));
    }
  }

  const files = Array.from(fileMap.values());
  const dirs = Array.from(allDirs);
  const csvRows = [
    'path,name,size,ext',
    ...files.map((f) => `"${f.relativePath}","${f.name}",${f.size ?? 0},"${f.ext || ''}"`),
  ];
  saveActiveRemoteSource({
    remote: fsName,
    subpath: rootSub,
    dirs,
    ignoredDirs: Array.from(ignoredDirs),
  });

  return {
    files,
    dirs,
    passesCompleted,
    csvManifest: csvRows.join('\n'),
  };
}

export type FolderHealthStatus = 'verified' | 'rclone_fallback_ok' | 'unresponsive';

export interface FolderHealthReport {
  folder: string;
  status: FolderHealthStatus;
  smallestPath?: string;
  oldestPath?: string;
}

export async function verifyFolderCanaries(
  remote: string,
  files: PickedVaultFile[],
  rcBase = '/rclone-rc',
  timeoutMs = 2500
): Promise<FolderHealthReport[]> {
  const fsName = normalizeRemoteName(remote);
  if (!fsName) return [];
  const base = rcBase.replace(/\/+$/, '');

  const byFolder = new Map<string, PickedVaultFile[]>();
  for (const f of files) {
    const rel = (f.relativePath || f.name).replace(/\\/g, '/').replace(/^\/+/, '');
    const parts = rel.split('/');
    const folder = parts.length > 1 ? parts.slice(0, -1).join('/') : '';
    const list = byFolder.get(folder) ?? [];
    list.push(f);
    byFolder.set(folder, list);
  }

  const reports: FolderHealthReport[] = [];
  for (const [folder, folderFiles] of byFolder.entries()) {
    const { smallestNonEmpty, oldestAccessed } = selectFolderCanarySamples(folderFiles);
    const probes = [smallestNonEmpty, oldestAccessed].filter(
      (x, idx, arr): x is PickedVaultFile =>
        Boolean(x) && arr.findIndex((y) => y?.relativePath === x?.relativePath) === idx
    );

    let allOk = probes.length > 0;
    for (const sample of probes) {
      try {
        const rel = sample.relativePath.replace(/^\/+/, '');
        const res = await fetchWithTimeout(`${base}/[${fsName}]/${rel}`, { method: 'HEAD' }, timeoutMs);
        if (!res.ok) {
          allOk = false;
          break;
        }
      } catch {
        allOk = false;
        break;
      }
    }

    if (allOk) {
      reports.push({
        folder: folder || '/',
        status: 'verified',
        smallestPath: smallestNonEmpty?.relativePath,
        oldestPath: oldestAccessed?.relativePath,
      });
      continue;
    }

    try {
      await listSingleRcloneFolder(fsName, folder, base, timeoutMs);
      reports.push({
        folder: folder || '/',
        status: 'rclone_fallback_ok',
        smallestPath: smallestNonEmpty?.relativePath,
        oldestPath: oldestAccessed?.relativePath,
      });
    } catch {
      reports.push({
        folder: folder || '/',
        status: 'unresponsive',
        smallestPath: smallestNonEmpty?.relativePath,
        oldestPath: oldestAccessed?.relativePath,
      });
    }
  }

  return reports;
}

export interface JournalRcloneSyncResult {
  ok: boolean;
  command: string;
  srcFs: string;
  dstFs: string;
  message: string;
}

/**
 * Triggers a live rclone RC sync against the `journal/` folder (zero dry-run modes).
 */
export async function syncJournalFolderViaRcloneRc(options: {
  remote: string;
  remoteSubpath?: string;
  localJournalDir?: string;
  direction?: 'push' | 'pull';
  rcBase?: string;
  timeoutMs?: number;
}): Promise<JournalRcloneSyncResult> {
  const fsName = normalizeRemoteName(options.remote);
  const subpath = normalizeRemoteSubpath(options.remoteSubpath || 'journal') || 'journal';
  const localDir = normalizeRemoteSubpath(options.localJournalDir || 'journal') || 'journal';
  const direction = options.direction === 'pull' ? 'pull' : 'push';
  const remoteTarget = fsName ? `${fsName}${subpath}` : `<remote>:${subpath}`;
  const srcFs = direction === 'pull' ? remoteTarget : localDir;
  const dstFs = direction === 'pull' ? localDir : remoteTarget;
  const command =
    direction === 'pull'
      ? `rclone copy "${remoteTarget}" "${localDir}" --transfers 4 --fast-list`
      : `rclone sync "${localDir}" "${remoteTarget}" --create-empty-src-dirs --transfers 4 --fast-list`;

  if (!fsName) {
    return {
      ok: false,
      command,
      srcFs,
      dstFs,
      message: 'Configure an rclone remote name first (e.g. myremote:).',
    };
  }

  const base = (options.rcBase || '/rclone-rc').replace(/\/+$/, '');
  const endpoint = direction === 'pull' ? '/sync/copy' : '/sync/sync';
  const timeoutMs = options.timeoutMs ?? 20000;

  try {
    const res = await fetchWithTimeout(
      `${base}${endpoint}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          srcFs,
          dstFs,
          createEmptySrcDirs: true,
        }),
      },
      timeoutMs
    );
    if (res.ok) {
      AnymdHookRegistry.trigger('onCloudSync', {
        remote: fsName,
        direction,
        srcFs,
        dstFs,
        ok: true,
      });
      return {
        ok: true,
        command,
        srcFs,
        dstFs,
        message: `Live ${direction} complete: ${srcFs} → ${dstFs}`,
      };
    }
    const errText = await res.text().catch(() => '');
    AnymdHookRegistry.trigger('onCloudSync', {
      remote: fsName,
      direction,
      srcFs,
      dstFs,
      ok: false,
      status: res.status,
    });
    return {
      ok: false,
      command,
      srcFs,
      dstFs,
      message: `rclone RC returned HTTP ${res.status}${errText ? `: ${errText.slice(0, 140)}` : ''}`,
    };
  } catch (err) {
    AnymdHookRegistry.trigger('onCloudSync', {
      remote: fsName,
      direction,
      srcFs,
      dstFs,
      ok: false,
      error: err instanceof Error ? err.message : 'unreachable',
    });
    return {
      ok: false,
      command,
      srcFs,
      dstFs,
      message:
        err instanceof Error
          ? `rclone RC unreachable (${err.message}). Run the live command directly in your shell.`
          : 'rclone RC unreachable. Run the live command directly in your shell.',
    };
  }
}

