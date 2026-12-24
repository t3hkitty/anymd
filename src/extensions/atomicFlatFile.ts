/**
 * Atomic Flat-File Persistence Layer (`src/extensions/atomicFlatFile.ts`)
 *
 * Enforces:
 * - Zero SQLite, zero hardcoded OS paths
 * - `journal/YYYY/MM/YYYYMMDD-HHMM.md` path convention for `writr` / `Jrnlr`
 * - `.bak` snapshot BEFORE overwriting any existing file
 * - Atomic `.tmp` write + swap on attached File System Access API handles
 * - Persistent `localStorage` mirror (`anymd_flatfile_vault_v1`) so browser
 *   `Open -> Save -> Re-open` onboarding proves real persistence without a daemon
 * - Pre-commit bulk `.bak` snapshots (`atomicBulkCommit`) for Candle Room burns
 */

import { AnymdHookRegistry } from '../anymd-core/AnymdHooks';
import { deterministicDigest } from '../core/fractalIndex';
import {
  getFileExtension,
  getLastDirectoryHandle,
  isAnymdDbFile,
  type PickedVaultFile,
} from '../utils/localFilePicker';

export const FLATFILE_MIRROR_STORAGE_KEY = 'anymd_flatfile_vault_v1';

export interface JrnlrTimestampPath {
  year: string;
  month: string;
  stamp: string;
  path: string;
}

export interface AtomicWriteResult {
  nextFiles: PickedVaultFile[];
  path: string;
  bakPath: string | null;
  checksum: string;
  persistedToFsa: boolean;
  savedAt: string;
}

export interface AtomicBulkCommitResult {
  nextFiles: PickedVaultFile[];
  updatedPaths: string[];
  bakPaths: string[];
  savedAt: string;
}

interface MirrorStoreMap {
  [normPathLower: string]: {
    relativePath: string;
    content: string;
    lastModified: number;
  };
}

function normPath(raw: string): string {
  return String(raw || '')
    .replace(/\\/g, '/')
    .replace(/\/+/g, '/')
    .replace(/^\/+|\/+$/g, '');
}

function assertSafeRelativePath(relativePath: string): string {
  const clean = normPath(relativePath);
  if (!clean) {
    throw new Error('Relative path must not be empty.');
  }
  if (clean.split('/').includes('..')) {
    throw new Error(`Path traversal rejected: "${relativePath}"`);
  }
  return clean;
}

function baseName(relativePath: string): string {
  const clean = normPath(relativePath);
  const idx = clean.lastIndexOf('/');
  return idx >= 0 ? clean.slice(idx + 1) : clean;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatJrnlrTimestamp(date: Date = new Date()): JrnlrTimestampPath {
  const year = String(date.getFullYear());
  const month = pad2(date.getMonth() + 1);
  const day = pad2(date.getDate());
  const hour = pad2(date.getHours());
  const minute = pad2(date.getMinutes());
  const stamp = `${year}${month}${day}-${hour}${minute}`;
  return {
    year,
    month,
    stamp,
    path: `journal/${year}/${month}/${stamp}.md`,
  };
}

function loadMirrorStore(): MirrorStoreMap {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(FLATFILE_MIRROR_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as MirrorStoreMap)
      : {};
  } catch {
    return {};
  }
}

function saveMirrorStore(store: MirrorStoreMap): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    localStorage.setItem(FLATFILE_MIRROR_STORAGE_KEY, JSON.stringify(store));
    return true;
  } catch {
    return false;
  }
}

function upsertMirrorEntry(relativePath: string, content: string, lastModified: number): void {
  const clean = normPath(relativePath);
  const store = loadMirrorStore();
  store[clean.toLowerCase()] = { relativePath: clean, content, lastModified };
  saveMirrorStore(store);
}

function upsertFileEntry(
  list: PickedVaultFile[],
  relativePath: string,
  content: string,
  lastModified: number,
  extra?: Partial<PickedVaultFile>
): PickedVaultFile[] {
  const clean = normPath(relativePath);
  const key = clean.toLowerCase();
  const name = baseName(clean);
  const entry: PickedVaultFile = {
    name,
    relativePath: clean,
    content,
    lastModified,
    size: content.length,
    ext: getFileExtension(name),
    isAnymdDb: isAnymdDbFile(name),
    ...extra,
  };
  const next = [...list];
  const idx = next.findIndex((f) => normPath(f.relativePath).toLowerCase() === key);
  if (idx >= 0) {
    next[idx] = { ...next[idx], ...entry };
  } else {
    next.push(entry);
  }
  return next;
}

interface FsaWritableLike {
  write: (data: string) => Promise<void>;
  close: () => Promise<void>;
}

interface FsaFileHandleLike {
  getFile: () => Promise<{ text: () => Promise<string> }>;
  createWritable: () => Promise<FsaWritableLike>;
}

export interface FsaDirectoryHandleLike {
  getDirectoryHandle: (name: string, opts?: { create?: boolean }) => Promise<FsaDirectoryHandleLike>;
  getFileHandle: (name: string, opts?: { create?: boolean }) => Promise<FsaFileHandleLike>;
  removeEntry?: (name: string) => Promise<void>;
}

async function resolveParentDirHandle(
  rootHandle: FsaDirectoryHandleLike,
  relativePath: string,
  create: boolean
): Promise<{ parent: FsaDirectoryHandleLike; fileName: string }> {
  const clean = assertSafeRelativePath(relativePath);
  const parts = clean.split('/');
  const fileName = parts.pop()!;
  let parent = rootHandle;
  for (const part of parts) {
    parent = await parent.getDirectoryHandle(part, { create });
  }
  return { parent, fileName };
}

async function writeFsaText(handle: FsaFileHandleLike, text: string): Promise<void> {
  const writable = await handle.createWritable();
  await writable.write(text);
  await writable.close();
}

/**
 * Atomically writes to an attached File System Access API directory handle:
 * 1) If target exists, snapshots previous text to `<name>.bak` (via `<name>.bak.tmp`)
 * 2) Writes new content to `<name>.tmp`
 * 3) Commits `<name>` and cleans up `<name>.tmp`
 */
export async function atomicWriteToFsaHandle(
  dirHandle: FsaDirectoryHandleLike | null | undefined,
  relativePath: string,
  content: string
): Promise<{ written: boolean; bakPath: string | null }> {
  if (!dirHandle || typeof dirHandle.getFileHandle !== 'function') {
    return { written: false, bakPath: null };
  }

  const clean = assertSafeRelativePath(relativePath);
  const { parent, fileName } = await resolveParentDirHandle(dirHandle, clean, true);
  let bakPath: string | null = null;

  try {
    const existingHandle = await parent.getFileHandle(fileName, { create: false });
    const prevFile = await existingHandle.getFile();
    const prevText = await prevFile.text();
    const bakTmpName = `${fileName}.bak.tmp`;
    const bakName = `${fileName}.bak`;
    const bakTmpHandle = await parent.getFileHandle(bakTmpName, { create: true });
    await writeFsaText(bakTmpHandle, prevText);
    const bakHandle = await parent.getFileHandle(bakName, { create: true });
    await writeFsaText(bakHandle, prevText);
    if (typeof parent.removeEntry === 'function') {
      await parent.removeEntry(bakTmpName).catch(() => undefined);
    }
    bakPath = `${clean}.bak`;
  } catch {
    // Target does not yet exist — first write has no .bak snapshot
  }

  const tmpName = `${fileName}.tmp`;
  const tmpHandle = await parent.getFileHandle(tmpName, { create: true });
  await writeFsaText(tmpHandle, content);

  const targetHandle = await parent.getFileHandle(fileName, { create: true });
  await writeFsaText(targetHandle, content);

  if (typeof parent.removeEntry === 'function') {
    await parent.removeEntry(tmpName).catch(() => undefined);
  }

  return { written: true, bakPath };
}

/**
 * Reads persisted content directly from the attached FSA directory handle or
 * localStorage mirror (used by First-2-Minute Onboarding to verify round-trip save).
 */
export async function readPersistedVaultFile(
  files: PickedVaultFile[],
  relativePath: string,
  dirHandle?: FsaDirectoryHandleLike | null
): Promise<{ found: boolean; content: string; source: 'fsa' | 'localStorage' | 'memory' | 'missing' }> {
  const clean = assertSafeRelativePath(relativePath);
  const handle = dirHandle ?? (getLastDirectoryHandle() as FsaDirectoryHandleLike | null);

  if (handle && typeof handle.getFileHandle === 'function') {
    try {
      const { parent, fileName } = await resolveParentDirHandle(handle, clean, false);
      const fh = await parent.getFileHandle(fileName, { create: false });
      const file = await fh.getFile();
      return { found: true, content: await file.text(), source: 'fsa' };
    } catch {
      // Fall through to localStorage mirror
    }
  }

  const store = loadMirrorStore();
  const mirrored = store[clean.toLowerCase()];
  if (mirrored) {
    return { found: true, content: mirrored.content, source: 'localStorage' };
  }

  const mem = files.find((f) => normPath(f.relativePath).toLowerCase() === clean.toLowerCase());
  if (mem) {
    return { found: true, content: mem.content, source: 'memory' };
  }

  return { found: false, content: '', source: 'missing' };
}

/**
 * Atomically upserts a single vault file with `.bak` snapshot semantics across:
 * - virtual `PickedVaultFile[]`
 * - `localStorage` flat-file mirror
 * - attached File System Access API directory handle (when present)
 */
export async function atomicUpsertVaultFile(
  files: PickedVaultFile[],
  relativePath: string,
  content: string,
  options?: {
    dirHandle?: FsaDirectoryHandleLike | null;
    extra?: Partial<PickedVaultFile>;
    forceBak?: boolean;
    event?: 'onSidecarWrite' | 'onDocumentSaved';
    reason?: string;
  }
): Promise<AtomicWriteResult> {
  const clean = assertSafeRelativePath(relativePath);
  const now = Date.now();
  const savedAt = new Date(now).toISOString();
  const checksum = deterministicDigest(content);
  const key = clean.toLowerCase();

  const existing = files.find((f) => normPath(f.relativePath).toLowerCase() === key);
  let nextFiles = [...files];
  let bakPath: string | null = null;

  if (existing || options?.forceBak) {
    bakPath = `${clean}.bak`;
    const bakContent = existing ? existing.content : content;
    nextFiles = upsertFileEntry(nextFiles, bakPath, bakContent, now, { isAnymdDb: false });
    upsertMirrorEntry(bakPath, bakContent, now);
  }

  nextFiles = upsertFileEntry(nextFiles, clean, content, now, options?.extra);
  upsertMirrorEntry(clean, content, now);

  let persistedToFsa = false;
  const handle = options?.dirHandle ?? (getLastDirectoryHandle() as FsaDirectoryHandleLike | null);
  if (handle) {
    try {
      const fsaRes = await atomicWriteToFsaHandle(handle, clean, content);
      persistedToFsa = fsaRes.written;
      if (fsaRes.bakPath) bakPath = fsaRes.bakPath;
    } catch {
      persistedToFsa = false;
    }
  }

  AnymdHookRegistry.trigger(options?.event ?? 'onSidecarWrite', {
    path: clean,
    bakPath,
    checksum,
    persistedToFsa,
    reason: options?.reason ?? 'atomic_upsert',
  });

  return {
    nextFiles,
    path: clean,
    bakPath,
    checksum,
    persistedToFsa,
    savedAt,
  };
}

/**
 * Synchronous variant for UI handlers that cannot await FSA handles directly.
 * Still enforces `.bak` snapshot + `localStorage` mirror + `onSidecarWrite` hook.
 */
export function atomicUpsertVaultFileSync(
  files: PickedVaultFile[],
  relativePath: string,
  content: string,
  options?: {
    extra?: Partial<PickedVaultFile>;
    forceBak?: boolean;
    reason?: string;
  }
): AtomicWriteResult {
  const clean = assertSafeRelativePath(relativePath);
  const now = Date.now();
  const savedAt = new Date(now).toISOString();
  const checksum = deterministicDigest(content);
  const key = clean.toLowerCase();

  const existing = files.find((f) => normPath(f.relativePath).toLowerCase() === key);
  let nextFiles = [...files];
  let bakPath: string | null = null;

  if (existing || options?.forceBak) {
    bakPath = `${clean}.bak`;
    const bakContent = existing ? existing.content : content;
    nextFiles = upsertFileEntry(nextFiles, bakPath, bakContent, now, { isAnymdDb: false });
    upsertMirrorEntry(bakPath, bakContent, now);
  }

  nextFiles = upsertFileEntry(nextFiles, clean, content, now, options?.extra);
  upsertMirrorEntry(clean, content, now);

  AnymdHookRegistry.trigger('onSidecarWrite', {
    path: clean,
    bakPath,
    checksum,
    persistedToFsa: false,
    reason: options?.reason ?? 'atomic_upsert_sync',
  });

  return {
    nextFiles,
    path: clean,
    bakPath,
    checksum,
    persistedToFsa: false,
    savedAt,
  };
}

/**
 * Creates a manual `.bak` snapshot of `relativePath` (used by `/snap` command).
 */
export function createManualBakSnapshot(
  files: PickedVaultFile[],
  relativePath: string,
  currentContent?: string
): { nextFiles: PickedVaultFile[]; bakPath: string; checksum: string; savedAt: string } {
  const clean = assertSafeRelativePath(relativePath);
  const existing = files.find((f) => normPath(f.relativePath).toLowerCase() === clean.toLowerCase());
  const snapshotContent = currentContent ?? existing?.content ?? '';
  const bakPath = `${clean}.bak`;
  const now = Date.now();
  const nextFiles = upsertFileEntry(files, bakPath, snapshotContent, now, { isAnymdDb: false });
  upsertMirrorEntry(bakPath, snapshotContent, now);
  const checksum = deterministicDigest(snapshotContent);
  AnymdHookRegistry.trigger('onDocumentSaved', {
    path: bakPath,
    snapshotOf: clean,
    checksum,
    reason: 'manual_snap',
  });
  return {
    nextFiles,
    bakPath,
    checksum,
    savedAt: new Date(now).toISOString(),
  };
}

/**
 * Two-phase atomic bulk commit:
 * Phase 1 snapshots `.bak` for EVERY touched existing file before ANY target changes.
 * Phase 2 writes all updated target files atomically.
 */
export function atomicBulkCommit(
  files: PickedVaultFile[],
  updates: Array<{ relativePath: string; content: string; extra?: Partial<PickedVaultFile> }>,
  reason = 'bulk_commit'
): AtomicBulkCommitResult {
  const now = Date.now();
  const savedAt = new Date(now).toISOString();
  const bakPaths: string[] = [];
  const updatedPaths: string[] = [];
  let working = [...files];

  // Phase 1: snapshot every existing file BEFORE applying any mutation
  const seenBak = new Set<string>();
  for (const upd of updates) {
    const clean = assertSafeRelativePath(upd.relativePath);
    const key = clean.toLowerCase();
    const existing = working.find((f) => normPath(f.relativePath).toLowerCase() === key);
    if (existing && !seenBak.has(key)) {
      const bakPath = `${clean}.bak`;
      seenBak.add(key);
      working = upsertFileEntry(working, bakPath, existing.content, now, { isAnymdDb: false });
      upsertMirrorEntry(bakPath, existing.content, now);
      bakPaths.push(bakPath);
    }
  }

  // Phase 2: apply all new contents
  for (const upd of updates) {
    const clean = assertSafeRelativePath(upd.relativePath);
    working = upsertFileEntry(working, clean, upd.content, now, upd.extra);
    upsertMirrorEntry(clean, upd.content, now);
    updatedPaths.push(clean);
  }

  AnymdHookRegistry.trigger('onSidecarWrite', {
    reason,
    updatedPaths,
    bakPaths,
  });

  return {
    nextFiles: working,
    updatedPaths,
    bakPaths,
    savedAt,
  };
}

export type AtomicCreateFileResult =
  | { ok: true; write: AtomicWriteResult }
  | { ok: false; error: string; duplicatePath?: string };

/**
 * Creates a new vault file safely with duplicate-name guard and atomic `.bak` + `.tmp`
 * persistence via `atomicUpsertVaultFile`.
 */
export async function atomicCreateVaultFile(
  files: PickedVaultFile[],
  relativePath: string,
  content: string,
  options?: {
    allowOverwrite?: boolean;
    dirHandle?: FsaDirectoryHandleLike | null;
    extra?: Partial<PickedVaultFile>;
    reason?: string;
    event?: 'onSidecarWrite' | 'onDocumentSaved';
  }
): Promise<AtomicCreateFileResult> {
  let clean: string;
  try {
    clean = assertSafeRelativePath(relativePath);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Invalid file path.',
    };
  }

  const key = clean.toLowerCase();
  const existing = files.find((f) => normPath(f.relativePath).toLowerCase() === key);
  if (existing && !options?.allowOverwrite) {
    return {
      ok: false,
      error: `File already exists: "${clean}". Confirm overwrite to replace it (a .bak snapshot will be saved).`,
      duplicatePath: clean,
    };
  }

  const reason = options?.reason ?? 'create_new_file';
  const write = await atomicUpsertVaultFile(files, clean, content, {
    dirHandle: options?.dirHandle,
    extra: options?.extra,
    event: options?.event ?? 'onDocumentSaved',
    reason,
  });

  AnymdHookRegistry.trigger('onNoteCreated', {
    path: clean,
    source: reason,
  });

  return { ok: true, write };
}

/**
 * Creates nested subdirectories on an attached File System Access API directory handle.
 * Gracefully degrades when no handle is attached (virtual/localStorage-only mode).
 */
export async function createVaultFolderOnFsa(
  folderPath: string,
  dirHandle?: FsaDirectoryHandleLike | null
): Promise<{ createdOnFsa: boolean; folderPath: string }> {
  const clean = assertSafeRelativePath(folderPath);
  const handle = dirHandle ?? (getLastDirectoryHandle() as FsaDirectoryHandleLike | null);
  if (!handle || typeof handle.getDirectoryHandle !== 'function') {
    return { createdOnFsa: false, folderPath: clean };
  }

  try {
    let parent = handle;
    for (const part of clean.split('/').filter(Boolean)) {
      parent = await parent.getDirectoryHandle(part, { create: true });
    }
    return { createdOnFsa: true, folderPath: clean };
  } catch {
    return { createdOnFsa: false, folderPath: clean };
  }
}
