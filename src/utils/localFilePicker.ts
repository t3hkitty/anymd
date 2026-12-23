import { loadStickyPrefs, saveStickyPrefs, saveLinkedExistingVault } from './stickyPrefs';
import { AnymdHookRegistry } from '../anymd-core/AnymdHooks';

export interface PickedVaultFile {
  name: string;
  relativePath: string;
  content: string;
  lastModified: number;
  size?: number;
  ext?: string;
  isAnymdDb?: boolean;
  anyzipCandidate?: boolean;
  anyzipRecordCreated?: boolean;
  altFileType?: string;
  previewUrl?: string;
}

export type SubfolderMode = 'separate_vaults' | 'linked_alt_types';
export const SUBFOLDER_MODE_KEY = 'anymd_subfolder_mode_v1';

export function loadSubfolderMode(): SubfolderMode {
  return loadStickyPrefs<SubfolderMode>(SUBFOLDER_MODE_KEY, 'separate_vaults');
}

export function saveSubfolderMode(mode: SubfolderMode): boolean {
  return saveStickyPrefs(SUBFOLDER_MODE_KEY, mode);
}

export function extractSubfolders(
  files: PickedVaultFile[],
  extraDirs: string[] = []
): string[] {
  const dirs = new Set<string>();
  for (const d of extraDirs) {
    const clean = (d || '').trim().replace(/^\/+|\/+$/g, '');
    if (clean) dirs.add(clean);
  }
  for (const f of files || []) {
    const parts = (f.relativePath || '').split(/[\\/]/).filter(Boolean);
    for (let i = 1; i < parts.length; i++) {
      dirs.add(parts.slice(0, i).join('/'));
    }
  }
  return Array.from(dirs).sort();
}

export function applySubfolderScope(
  files: PickedVaultFile[],
  selectedSubfolder: string,
  mode: SubfolderMode,
  activeVaultPath?: string,
  linkedAltFolder?: string
): PickedVaultFile[] {
  const list = files || [];
  if (mode === 'linked_alt_types') {
    return list.map((f) => {
      const parts = (f.relativePath || '').split(/[\\/]/);
      const alt = parts.length > 1 && parts[0] ? parts[0] : undefined;
      return alt ? { ...f, altFileType: alt } : f;
    });
  }

  const cleanSub = (selectedSubfolder || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  const cleanVault = (activeVaultPath || '')
    .replace(/^[^:]+:/, '')
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '');
  const cleanAlt = (linkedAltFolder || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');

  let scopePrefix = '';
  if (cleanSub && cleanSub !== 'all') {
    scopePrefix = cleanSub;
  } else if (
    cleanVault &&
    list.some((f) => {
      const p = (f.relativePath || '').replace(/\\/g, '/').replace(/^\/+/, '');
      return p.startsWith(`${cleanVault}/`) || p === cleanVault;
    })
  ) {
    scopePrefix = cleanVault;
  }

  if (!scopePrefix) {
    return list;
  }

  return list.filter((f) => {
    const normPath = (f.relativePath || '').replace(/\\/g, '/').replace(/^\/+/, '');
    if (normPath.startsWith(`${scopePrefix}/`) || normPath === scopePrefix) {
      return true;
    }
    if (cleanAlt && (normPath.startsWith(`${cleanAlt}/`) || normPath === cleanAlt)) {
      return true;
    }
    return false;
  });
}

export const ACCEPTED_VAULT_EXTS = ['.md', '.markdown', '.yaml', '.yml', '.txt'] as const;

export function getFileExtension(name: string): string {
  if (!name || typeof name !== 'string') return '(no ext)';
  const idx = name.lastIndexOf('.');
  if (idx <= 0 || idx === name.length - 1) return '(no ext)';
  return name.slice(idx).toLowerCase();
}

export function isAcceptedVaultFile(name: string): boolean {
  if (!name || typeof name !== 'string') return false;
  const lower = name.toLowerCase();
  return ACCEPTED_VAULT_EXTS.some((ext) => lower.endsWith(ext));
}

export function isAnymdDbFile(name: string): boolean {
  if (!name || typeof name !== 'string') return false;
  const lower = name.toLowerCase();
  return (
    lower.endsWith('.md') ||
    lower.endsWith('.markdown') ||
    lower.endsWith('.yaml') ||
    lower.endsWith('.yml')
  );
}

export interface ScannedFileSummary {
  totalFiles: number;
  anymdDbCount: number;
  unindexedAssetCount: number;
  extCounts: Record<string, number>;
}

export function summarizeScannedFiles(files: PickedVaultFile[]): ScannedFileSummary {
  const extCounts: Record<string, number> = {};
  let anymdDbCount = 0;

  for (const f of files || []) {
    const ext = f.ext || getFileExtension(f.name);
    extCounts[ext] = (extCounts[ext] ?? 0) + 1;
    if (f.isAnymdDb ?? isAnymdDbFile(f.name)) {
      anymdDbCount++;
    }
  }

  const totalFiles = (files || []).length;
  return {
    totalFiles,
    anymdDbCount,
    unindexedAssetCount: Math.max(0, totalFiles - anymdDbCount),
    extCounts,
  };
}

function isImagePreviewExt(name: string): boolean {
  if (!name || typeof name !== 'string') return false;
  return /\.(png|webp|jpe?g|gif)$/i.test(name);
}

function isVectorTextExt(name: string): boolean {
  if (!name || typeof name !== 'string') return false;
  const lower = name.toLowerCase();
  return lower.endsWith('.svg') || lower.endsWith('.excalidrawlib');
}

function makePreviewUrlForFile(file: File, name: string, vectorContent: string): string | undefined {
  const lower = name.toLowerCase();
  if (lower.endsWith('.svg') && vectorContent && /<svg[\s>]/i.test(vectorContent)) {
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(vectorContent)}`;
  }
  if (
    isImagePreviewExt(name) &&
    (file.size ?? 0) < 25 * 1024 * 1024 &&
    typeof URL !== 'undefined' &&
    typeof URL.createObjectURL === 'function'
  ) {
    try {
      return URL.createObjectURL(file);
    } catch {
      return undefined;
    }
  }
  return undefined;
}

export async function readFilesFromInputList(
  files: FileList | File[] | null | undefined,
  onProgress?: (parsed: number, total: number, errorCount: number) => void
): Promise<PickedVaultFile[]> {
  if (!files) return [];
  const all = Array.from(files);
  const total = all.length;
  const out: PickedVaultFile[] = [];
  let errorCount = 0;

  for (let idx = 0; idx < total; idx++) {
    const file = all[idx];
    try {
      const fileSize = file.size ?? 0;
      const isMassive = fileSize >= 200 * 1024 * 1024;
      const isVector = isVectorTextExt(file.name) && fileSize < 10 * 1024 * 1024;
      const isText = (!isMassive && isAcceptedVaultFile(file.name)) || isVector;
      const content = isText ? await file.text() : '';
      const previewUrl = makePreviewUrlForFile(file, file.name, isVector ? content : '');
      const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
      out.push({
        name: file.name,
        relativePath: rel,
        content,
        lastModified: file.lastModified || Date.now(),
        size: file.size,
        ext: getFileExtension(file.name),
        isAnymdDb: isAnymdDbFile(file.name),
        anyzipCandidate: isMassive,
        anyzipRecordCreated: false,
        previewUrl,
      });
    } catch {
      errorCount++;
    } finally {
      onProgress?.(idx + 1, total, errorCount);
    }
  }
  AnymdHookRegistry.trigger('onFileDiscovered', {
    count: out.length,
    source: 'input-list',
    files: out.map((f) => f.relativePath),
  });
  return out;
}

async function readDirectoryHandleRecursive(
  dirHandle: any,
  prefix = ''
): Promise<PickedVaultFile[]> {
  const out: PickedVaultFile[] = [];
  for await (const [name, handle] of dirHandle.entries()) {
    const relPath = prefix ? `${prefix}/${name}` : name;
    if (handle.kind === 'file') {
      const file: File = await handle.getFile();
      const fileSize = file.size ?? 0;
      const isVector = isVectorTextExt(name) && fileSize < 10 * 1024 * 1024;
      const isText = isAcceptedVaultFile(name) || isVector;
      const content = isText ? await file.text() : '';
      const previewUrl = makePreviewUrlForFile(file, name, isVector ? content : '');
      out.push({
        name,
        relativePath: relPath,
        content,
        lastModified: file.lastModified || Date.now(),
        size: file.size,
        ext: getFileExtension(name),
        isAnymdDb: isAnymdDbFile(name),
        previewUrl,
      });
    } else if (handle.kind === 'directory' && !name.startsWith('.')) {
      const nested = await readDirectoryHandleRecursive(handle, relPath);
      out.push(...nested);
    }
  }
  return out;
}

let lastDirectoryHandle: any = null;

export function getLastDirectoryHandle(): any {
  return lastDirectoryHandle;
}

export function setLastDirectoryHandleForTests(handle: any): void {
  lastDirectoryHandle = handle;
}

export async function rescanLastDirectoryHandle(): Promise<PickedVaultFile[] | null> {
  if (!lastDirectoryHandle) return null;
  try {
    const files = await readDirectoryHandleRecursive(lastDirectoryHandle);
    AnymdHookRegistry.trigger('onFileDiscovered', {
      count: files.length,
      source: 'fsa-rescan',
      files: files.map((f) => f.relativePath),
    });
    return files;
  } catch {
    return null;
  }
}

/**
 * Picks a vault folder using File System Access API when available,
 * falling back cleanly to a mounted `<input type="file" webkitdirectory multiple />`
 * on mobile browsers or when `showDirectoryPicker` throws SecurityError/NotAllowedError.
 */
export async function pickVaultFolder(
  fallbackInput: HTMLInputElement | null
): Promise<{ mode: 'fsa' | 'input-fallback' | 'cancelled'; files: PickedVaultFile[] }> {
  const hasFsa =
    typeof window !== 'undefined' &&
    typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function';

  if (hasFsa) {
    try {
      const picker = (window as unknown as {
        showDirectoryPicker: (opts?: { mode?: string }) => Promise<any>;
      }).showDirectoryPicker;
      const dirHandle = await picker({ mode: 'readwrite' });
      lastDirectoryHandle = dirHandle;
      const files = await readDirectoryHandleRecursive(dirHandle);
      AnymdHookRegistry.trigger('onFileDiscovered', {
        count: files.length,
        source: 'fsa',
        files: files.map((f) => f.relativePath),
      });
      return { mode: 'fsa', files };
    } catch (err: unknown) {
      const errName = err instanceof Error ? err.name : '';
      if (errName === 'AbortError') {
        return { mode: 'cancelled', files: [] };
      }
      // Fall through to mounted <input webkitdirectory> on SecurityError / NotAllowedError / unsupported
    }
  }

  if (fallbackInput) {
    fallbackInput.click();
  }
  return { mode: 'input-fallback', files: [] };
}

function getFileStem(fileName: string): string {
  const base = fileName.split('/').pop() ?? fileName;
  const dotIdx = base.lastIndexOf('.');
  return (dotIdx > 0 ? base.slice(0, dotIdx) : base).toLowerCase();
}

export function linkAltFiletypeFiles(
  primaryFiles: PickedVaultFile[],
  allFiles: PickedVaultFile[],
  altFolder: string
): Map<string, string[]> {
  const result = new Map<string, string[]>();
  const normalizedAlt = altFolder.replace(/^\/+|\/+$/g, '').toLowerCase();
  if (!normalizedAlt) return result;

  const altByStem = new Map<string, string[]>();
  for (const f of allFiles) {
    const rel = f.relativePath.replace(/^\/+/, '').toLowerCase();
    if (!rel.startsWith(`${normalizedAlt}/`) && rel !== normalizedAlt) continue;
    const stem = getFileStem(f.name);
    const list = altByStem.get(stem) ?? [];
    list.push(f.relativePath);
    altByStem.set(stem, list);
  }

  for (const pf of primaryFiles) {
    const stem = getFileStem(pf.name);
    const matches = altByStem.get(stem);
    if (matches && matches.length > 0) {
      result.set(pf.relativePath, matches);
    }
  }
  return result;
}

export function runFullScanAndGenerateSidecars(
  files: PickedVaultFile[],
  remotePrefix?: string
): {
  nextFiles: PickedVaultFile[];
  foldersScanned: number;
  vaultsRegistered: number;
  sidecarsGenerated: number;
  sidecarsSkipped: number;
} {
  const dirs = extractSubfolders(files);
  for (const dir of dirs) {
    const label = remotePrefix ? `${remotePrefix}${dir}` : dir;
    saveLinkedExistingVault(label);
  }

  const existingPaths = new Set(
    files.map((f) => (f.relativePath || '').replace(/\\/g, '/').toLowerCase())
  );

  const generated: PickedVaultFile[] = [];
  let sidecarsSkipped = 0;
  for (const f of files) {
    if (f.isAnymdDb) {
      sidecarsSkipped += 1;
      continue;
    }
    const normRel = (f.relativePath || f.name).replace(/\\/g, '/');
    const sidecarPath = `${normRel}.agv-sidecar.yaml`;
    if (existingPaths.has(sidecarPath.toLowerCase())) {
      sidecarsSkipped += 1;
      continue;
    }

    existingPaths.add(sidecarPath.toLowerCase());
    const content = [
      `schema: "anymd/core_file"`,
      `file_name: "${f.name}"`,
      `ext: "${f.ext || getFileExtension(f.name)}"`,
      `source_path: "${normRel}"`,
      '',
    ].join('\n');

    generated.push({
      name: `${f.name}.agv-sidecar.yaml`,
      relativePath: sidecarPath,
      content,
      lastModified: Date.now(),
      size: content.length,
      ext: '.yaml',
      isAnymdDb: true,
    });
  }

  return {
    nextFiles: [...files, ...generated],
    foldersScanned: dirs.length,
    vaultsRegistered: dirs.length,
    sidecarsGenerated: generated.length,
    sidecarsSkipped,
  };
}

export function getLeafSubfolders(subfolders: string[]): string[] {
  const norm = subfolders.map((s) => s.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')).filter(Boolean);
  return norm.filter((d) => !norm.some((other) => other !== d && other.startsWith(`${d}/`)));
}

export function groupAndSortSubfolders(
  subfolders: string[]
): Array<{ group: string; folders: string[] }> {
  const map = new Map<string, string[]>();
  for (const raw of subfolders) {
    const clean = raw.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    if (!clean) continue;
    const parts = clean.split('/');
    const group = parts[parts.length - 1] || clean;
    const list = map.get(group) ?? [];
    list.push(clean);
    map.set(group, list);
  }
  return Array.from(map.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([group, folders]) => ({
      group,
      folders: folders.sort((a, b) => a.localeCompare(b)),
    }));
}
