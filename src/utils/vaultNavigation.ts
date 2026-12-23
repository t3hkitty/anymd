/**
 * Vault Navigation, Default Scan Ignore List, `vaultr://` URI Helpers,
 * Hierarchical Folder Tree & Tag Virtual Folders (`src/utils/vaultNavigation.ts`).
 */

import type { PickedVaultFile } from './localFilePicker';
import { loadStickyPrefs, saveStickyPrefs } from './stickyPrefs';
import { parseYamlFrontmatter } from './yamlFrontmatterParser';

/* -------------------------------------------------------------------------- */
/*  1. Default Scan Ignore List & Path Normalization                          */
/* -------------------------------------------------------------------------- */

export const DEFAULT_SCAN_IGNORE_DIRS = ['kittlib', '.vaultr', 'sidecars', 'Archives'] as const;
export const SCAN_IGNORE_DIRS_KEY = 'anymd_scan_ignore_dirs_v1';

export interface ScanIgnoreOptions {
  ignoreDirs?: readonly string[];
  explicitScope?: string;
  includeIgnored?: readonly string[];
  disableDefaultIgnores?: boolean;
  isDirectory?: boolean;
}

export function normalizeVaultRelPath(raw: string): string {
  return String(raw || '')
    .replace(/\\/g, '/')
    .replace(/\/+/g, '/')
    .replace(/^\/+|\/+$/g, '');
}

function dedupeIgnoreDirs(dirs: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of dirs) {
    const clean = normalizeVaultRelPath(raw);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

export function loadScanIgnoreDirs(): string[] {
  const saved = loadStickyPrefs<string[] | null>(SCAN_IGNORE_DIRS_KEY, null);
  if (!Array.isArray(saved)) {
    return [...DEFAULT_SCAN_IGNORE_DIRS];
  }
  return dedupeIgnoreDirs(saved);
}

export function saveScanIgnoreDirs(dirs: readonly string[]): string[] {
  const cleaned = dedupeIgnoreDirs(dirs);
  saveStickyPrefs<string[]>(SCAN_IGNORE_DIRS_KEY, cleaned);
  return cleaned;
}

export function resetScanIgnoreDirs(): string[] {
  const defaults = [...DEFAULT_SCAN_IGNORE_DIRS];
  saveStickyPrefs<string[]>(SCAN_IGNORE_DIRS_KEY, defaults);
  return defaults;
}

export function shouldIgnoreScanPath(
  relativePath: string,
  options?: ScanIgnoreOptions
): boolean {
  if (options?.disableDefaultIgnores) return false;
  const rel = normalizeVaultRelPath(relativePath);
  if (!rel) return false;

  let tail = rel;
  let scopePrefixLower = '';
  if (options?.explicitScope) {
    const scope = normalizeVaultRelPath(options.explicitScope);
    if (scope) {
      const relLower = rel.toLowerCase();
      const scopeLower = scope.toLowerCase();
      if (relLower === scopeLower) return false;
      if (relLower.startsWith(`${scopeLower}/`)) {
        tail = rel.slice(scope.length + 1);
        scopePrefixLower = scopeLower;
      }
    }
  }

  const includeSet = new Set(
    (options?.includeIgnored ?? [])
      .map((d) => normalizeVaultRelPath(d).toLowerCase())
      .filter(Boolean)
  );
  if (includeSet.has(rel.toLowerCase()) || includeSet.has(tail.toLowerCase())) {
    return false;
  }

  const rawIgnores = options?.ignoreDirs ?? loadScanIgnoreDirs();
  const ignoreSet = new Set(
    rawIgnores
      .map((d) => normalizeVaultRelPath(d).toLowerCase())
      .filter(Boolean)
  );
  if (ignoreSet.size === 0) return false;

  const segments = tail.split('/').filter(Boolean);
  const dirSegments = options?.isDirectory ? segments : segments.slice(0, -1);

  for (let i = 0; i < dirSegments.length; i++) {
    const segLower = dirSegments[i].toLowerCase();
    const cumTailLower = dirSegments.slice(0, i + 1).join('/').toLowerCase();
    const cumRelLower = scopePrefixLower ? `${scopePrefixLower}/${cumTailLower}` : cumTailLower;

    const matchesIgnore =
      ignoreSet.has(segLower) || ignoreSet.has(cumTailLower) || ignoreSet.has(cumRelLower);
    if (!matchesIgnore) continue;

    const explicitlyIncluded =
      includeSet.has(segLower) || includeSet.has(cumTailLower) || includeSet.has(cumRelLower);
    if (!explicitlyIncluded) {
      return true;
    }
  }

  return false;
}

/* -------------------------------------------------------------------------- */
/*  2. `vaultr://` Path Normalization & Preservation                          */
/* -------------------------------------------------------------------------- */

export interface ParsedVaultrUri {
  raw: string;
  volume: string;
  relPath: string;
  canonical: string;
}

export function normalizeVaultrAddress(raw: string): string {
  const trimmed = String(raw || '').trim().replace(/\\/g, '/');
  if (!/^vaultr:\/\//i.test(trimmed)) return '';
  const body = trimmed.slice('vaultr://'.length).replace(/\/{2,}/g, '/').replace(/^\/+|\/+$/g, '');
  if (!body) return '';
  const segments = body.split('/').filter(Boolean);
  if (segments.some((s) => s === '..')) return '';
  const safeSegments = segments.filter((s) => s !== '.');
  if (safeSegments.length === 0) return '';
  return `vaultr://${safeSegments.join('/')}`;
}

export function formatVaultrUri(volume: string, relPath: string): string {
  const cleanVol =
    String(volume || '')
      .trim()
      .replace(/\\/g, '/')
      .replace(/^vaultr:\/\//i, '')
      .replace(/^\/+|\/+$/g, '')
      .replace(/:+$/, '')
      .replace(/\s+/g, '_') || 'local';
  const cleanRel = normalizeVaultRelPath(relPath)
    .split('/')
    .filter((seg) => seg.length > 0 && seg !== '.' && seg !== '..')
    .join('/');
  return cleanRel ? `vaultr://${cleanVol}/${cleanRel}` : `vaultr://${cleanVol}`;
}

export function parseVaultrUri(raw: string): ParsedVaultrUri | null {
  const canonical = normalizeVaultrAddress(raw);
  if (!canonical) return null;
  const body = canonical.slice('vaultr://'.length);
  const slashIdx = body.indexOf('/');
  if (slashIdx <= 0) return null;
  const volume = body.slice(0, slashIdx);
  const relPath = body.slice(slashIdx + 1);
  if (!volume || !relPath) return null;
  const segments = relPath.split('/');
  if (segments.some((s) => s === '..' || s === '.')) return null;
  return { raw, volume, relPath, canonical };
}

export function resolveVaultrTargetPath(rawRef: string): string {
  const trimmed = String(rawRef || '').trim();
  if (!trimmed) return '';
  if (/^vaultr:\/\//i.test(trimmed)) {
    const parsed = parseVaultrUri(trimmed);
    return parsed ? parsed.relPath : '';
  }
  const strippedRoot = trimmed.replace(/^\$\{LOCAL_ROOT\}[\\/]?/i, '');
  const clean = normalizeVaultRelPath(strippedRoot);
  if (!clean) return '';
  if (clean.split('/').some((seg) => seg === '..')) return '';
  return clean.split('/').filter((seg) => seg !== '.').join('/');
}

/* -------------------------------------------------------------------------- */
/*  3. Hierarchical Collapsible Folder Tree                                   */
/* -------------------------------------------------------------------------- */

export interface FolderTreeNode {
  name: string;
  path: string;
  depth: number;
  directFileCount: number;
  totalFileCount: number;
  directMdCount: number;
  totalMdCount: number;
  isIgnored: boolean;
  children: FolderTreeNode[];
}

interface MutableFolderNode extends FolderTreeNode {
  childMap: Map<string, MutableFolderNode>;
}

function isMarkdownFile(relPath: string): boolean {
  const lower = relPath.toLowerCase();
  return (lower.endsWith('.md') || lower.endsWith('.markdown')) && !lower.endsWith('.bak');
}

function ensureFolderNode(
  rootMap: Map<string, MutableFolderNode>,
  dirPath: string
): MutableFolderNode | null {
  const clean = normalizeVaultRelPath(dirPath);
  if (!clean) return null;
  const parts = clean.split('/').filter(Boolean);
  let currentMap = rootMap;
  let currentNode: MutableFolderNode | null = null;
  let cumPath = '';

  for (let i = 0; i < parts.length; i++) {
    const name = parts[i];
    cumPath = cumPath ? `${cumPath}/${name}` : name;
    let node = currentMap.get(name);
    if (!node) {
      node = {
        name,
        path: cumPath,
        depth: i,
        directFileCount: 0,
        totalFileCount: 0,
        directMdCount: 0,
        totalMdCount: 0,
        isIgnored: false,
        children: [],
        childMap: new Map(),
      };
      currentMap.set(name, node);
    }
    currentNode = node;
    currentMap = node.childMap;
  }
  return currentNode;
}

function finalizeFolderNode(node: MutableFolderNode): FolderTreeNode {
  const sortedChildren = Array.from(node.childMap.values())
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
    .map(finalizeFolderNode);

  const totalFileCount =
    node.directFileCount + sortedChildren.reduce((sum, c) => sum + c.totalFileCount, 0);
  const totalMdCount =
    node.directMdCount + sortedChildren.reduce((sum, c) => sum + c.totalMdCount, 0);

  return {
    name: node.name,
    path: node.path,
    depth: node.depth,
    directFileCount: node.directFileCount,
    totalFileCount,
    directMdCount: node.directMdCount,
    totalMdCount,
    isIgnored: node.isIgnored && totalFileCount === 0,
    children: sortedChildren,
  };
}

export function buildFolderTree(
  files: PickedVaultFile[],
  extraDirs: readonly string[] = [],
  ignoredDirs: readonly string[] = []
): FolderTreeNode[] {
  const rootMap = new Map<string, MutableFolderNode>();

  for (const dir of extraDirs) {
    ensureFolderNode(rootMap, dir);
  }

  for (const ignored of ignoredDirs) {
    const node = ensureFolderNode(rootMap, ignored);
    if (node) node.isIgnored = true;
  }

  for (const f of files || []) {
    const norm = normalizeVaultRelPath(f.relativePath || f.name);
    if (!norm) continue;
    const parts = norm.split('/').filter(Boolean);
    if (parts.length <= 1) continue;
    const dirPath = parts.slice(0, -1).join('/');
    const node = ensureFolderNode(rootMap, dirPath);
    if (!node) continue;
    node.directFileCount += 1;
    if (isMarkdownFile(norm)) {
      node.directMdCount += 1;
    }
  }

  return Array.from(rootMap.values())
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
    .map(finalizeFolderNode);
}

export function filterFolderTree(nodes: FolderTreeNode[], query: string): FolderTreeNode[] {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return nodes;

  const out: FolderTreeNode[] = [];
  for (const node of nodes) {
    const matchesSelf =
      node.name.toLowerCase().includes(q) || node.path.toLowerCase().includes(q);
    if (matchesSelf) {
      out.push(node);
      continue;
    }
    const filteredChildren = filterFolderTree(node.children, q);
    if (filteredChildren.length > 0) {
      out.push({ ...node, children: filteredChildren });
    }
  }
  return out;
}

export function collectAllFolderPaths(nodes: FolderTreeNode[]): string[] {
  const out: string[] = [];
  for (const node of nodes) {
    out.push(node.path);
    if (node.children.length > 0) {
      out.push(...collectAllFolderPaths(node.children));
    }
  }
  return out;
}

/* -------------------------------------------------------------------------- */
/*  4. Vaultr Tag Virtual Folders (Any Nesting Depth)                         */
/* -------------------------------------------------------------------------- */

export interface VaultrTagVirtualFolder {
  tag: string;
  displayLabel: string;
  sourceKind: 'tag' | 'virtual_folder' | 'both';
  filePaths: string[];
  count: number;
}

function normalizeTagToken(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/^#+/, '')
    .trim();
}

function toStringList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map((v) => String(v ?? '').trim()).filter(Boolean);
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return [];
    if (trimmed.includes(',')) {
      return trimmed
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    }
    return [trimmed];
  }
  return [];
}

function extractInlineHashtags(body: string): string[] {
  const out: string[] = [];
  const lines = body.split(/\r?\n/);
  let inFence = false;
  const tagRe = /(?:^|\s)#([A-Za-z][A-Za-z0-9_/-]{1,40})\b/g;

  for (const line of lines) {
    const trimmed = line.trim();
    if (/^```/.test(trimmed)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;

    tagRe.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = tagRe.exec(line)) !== null) {
      const candidate = m[1];
      // Skip CSS hex colors such as #fff or #a1b2c3
      if (/^[0-9a-f]{3}([0-9a-f]{3})?$/i.test(candidate)) continue;
      out.push(candidate);
    }
  }
  return out;
}

function resolveSidecarCompanionPaths(
  file: PickedVaultFile,
  metadata: Record<string, unknown>,
  knownByLower: Map<string, string>
): string[] {
  const matched = new Set<string>();
  const norm = normalizeVaultRelPath(file.relativePath || file.name);
  const lower = norm.toLowerCase();

  const tryCandidate = (rawRef: unknown) => {
    if (typeof rawRef !== 'string' || !rawRef.trim()) return;
    const resolved = resolveVaultrTargetPath(rawRef);
    if (resolved) {
      const direct = knownByLower.get(resolved.toLowerCase());
      if (direct) matched.add(direct);
    }
    if (/^vaultr:\/\//i.test(rawRef.trim())) {
      const parsed = parseVaultrUri(rawRef.trim());
      if (parsed) {
        const withVol = knownByLower.get(`${parsed.volume}/${parsed.relPath}`.toLowerCase());
        if (withVol) matched.add(withVol);
      }
    }
  };

  tryCandidate(metadata.source_path);
  tryCandidate(metadata.canonical_uri);
  tryCandidate(metadata.local_uri);

  const pluginMeta = metadata.plugin_meta;
  if (pluginMeta && typeof pluginMeta === 'object' && !Array.isArray(pluginMeta)) {
    const vaultrMeta = (pluginMeta as Record<string, unknown>).vaultr;
    if (vaultrMeta && typeof vaultrMeta === 'object' && !Array.isArray(vaultrMeta)) {
      tryCandidate((vaultrMeta as Record<string, unknown>).canonical_uri);
    }
  }

  for (const suffix of ['.agv-sidecar.yaml', '.agv-sidecar.yml', '.anymd.yaml', '.anymd.yml']) {
    if (lower.endsWith(suffix)) {
      const stripped = norm.slice(0, norm.length - suffix.length);
      const hit = knownByLower.get(stripped.toLowerCase());
      if (hit) matched.add(hit);
    }
  }

  return Array.from(matched);
}

export function extractVaultrTagVirtualFolders(
  files: PickedVaultFile[]
): VaultrTagVirtualFolder[] {
  const knownByLower = new Map<string, string>();
  for (const f of files || []) {
    const norm = normalizeVaultRelPath(f.relativePath || f.name);
    if (!norm || norm.toLowerCase().endsWith('.bak')) continue;
    knownByLower.set(norm.toLowerCase(), norm);
  }

  interface TagAcc {
    displayLabel: string;
    hasTag: boolean;
    hasVf: boolean;
    filePaths: Set<string>;
  }

  const tagMap = new Map<string, TagAcc>();

  const record = (rawTag: string, kind: 'tag' | 'virtual_folder', paths: string[]) => {
    const display = normalizeTagToken(rawTag);
    if (!display) return;
    const key = display.toLowerCase();
    let acc = tagMap.get(key);
    if (!acc) {
      acc = { displayLabel: display, hasTag: false, hasVf: false, filePaths: new Set() };
      tagMap.set(key, acc);
    }
    if (kind === 'tag') acc.hasTag = true;
    else acc.hasVf = true;
    for (const p of paths) {
      acc.filePaths.add(p);
    }
  };

  for (const f of files || []) {
    const norm = normalizeVaultRelPath(f.relativePath || f.name);
    if (!norm) continue;
    const lower = norm.toLowerCase();
    if (lower.endsWith('.bak')) continue;
    const content = f.content || '';
    if (!content.trim()) continue;

    const isYamlSidecar = lower.endsWith('.yaml') || lower.endsWith('.yml');
    const isMd = lower.endsWith('.md') || lower.endsWith('.markdown');
    const parseInput =
      isYamlSidecar && !/^---\r?\n/.test(content) ? `---\n${content}\n---\n` : content;
    const { metadata, body } = parseYamlFrontmatter(parseInput);

    const targets = [norm, ...resolveSidecarCompanionPaths(f, metadata, knownByLower)];

    const metaTags = [...toStringList(metadata.tags)];
    const metaVfs = [...toStringList(metadata.virtual_folders)];

    const pluginMeta = metadata.plugin_meta;
    if (pluginMeta && typeof pluginMeta === 'object' && !Array.isArray(pluginMeta)) {
      const vaultrMeta = (pluginMeta as Record<string, unknown>).vaultr;
      if (vaultrMeta && typeof vaultrMeta === 'object' && !Array.isArray(vaultrMeta)) {
        const vm = vaultrMeta as Record<string, unknown>;
        metaTags.push(...toStringList(vm.tags));
        metaVfs.push(...toStringList(vm.virtual_folders));
      }
    }

    if (isMd && body) {
      metaTags.push(...extractInlineHashtags(body));
    }

    for (const t of metaTags) record(t, 'tag', targets);
    for (const vf of metaVfs) record(vf, 'virtual_folder', targets);
  }

  return Array.from(tagMap.entries())
    .map(([key, acc]) => {
      const filePaths = Array.from(acc.filePaths).sort((a, b) => a.localeCompare(b));
      const sourceKind: VaultrTagVirtualFolder['sourceKind'] =
        acc.hasTag && acc.hasVf ? 'both' : acc.hasVf ? 'virtual_folder' : 'tag';
      return {
        tag: key,
        displayLabel: acc.displayLabel,
        sourceKind,
        filePaths,
        count: filePaths.length,
      };
    })
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

export function filterFilesByVaultrTag(
  files: PickedVaultFile[],
  tag: string,
  precomputed?: VaultrTagVirtualFolder[]
): PickedVaultFile[] {
  const key = normalizeTagToken(tag).toLowerCase();
  if (!key) return files || [];
  const folders = precomputed ?? extractVaultrTagVirtualFolders(files);
  const match = folders.find((vf) => vf.tag === key);
  if (!match) return [];
  const allowed = new Set(match.filePaths.map((p) => p.toLowerCase()));
  return (files || []).filter((f) =>
    allowed.has(normalizeVaultRelPath(f.relativePath || f.name).toLowerCase())
  );
}

/* -------------------------------------------------------------------------- */
/*  5. Safe New File & New Folder Validation / Default Content Templates      */
/* -------------------------------------------------------------------------- */

export type QuickNewFileKind = 'md' | 'yaml' | 'custom';

export interface ValidateNewFileResult {
  ok: boolean;
  relativePath: string;
  exists: boolean;
  error?: string;
}

export interface ValidateNewFolderResult {
  ok: boolean;
  folderPath: string;
  exists: boolean;
  error?: string;
}

const FORBIDDEN_PATH_CHARS_RE = /[<>:"|?*\x00-\x1f]/;

function checkRawPathSafety(
  raw: string,
  label: 'file' | 'folder'
): string | null {
  if (/^[A-Za-z]:/.test(raw) || /^[\\/]/.test(raw)) {
    return `Absolute or drive-prefixed ${label} paths are not allowed.`;
  }
  const slashNorm = raw.replace(/\\/g, '/');
  const rawSegments = slashNorm.split('/');
  if (rawSegments.some((seg) => seg === '..')) {
    return 'Path traversal ("..") is not allowed.';
  }
  if (rawSegments.some((seg) => seg === '.')) {
    return 'Relative dot segment (".") is not allowed.';
  }
  if (FORBIDDEN_PATH_CHARS_RE.test(raw)) {
    return `Forbidden character in ${label} name (< > : " | ? * or control chars).`;
  }
  return null;
}

export function validateNewVaultFilePath(options: {
  rawName: string;
  targetDir?: string | null;
  kind?: QuickNewFileKind;
  existingFiles: PickedVaultFile[];
}): ValidateNewFileResult {
  const rawName = String(options.rawName || '').trim();
  if (!rawName) {
    return { ok: false, relativePath: '', exists: false, error: 'Enter a file name.' };
  }

  const nameSafetyErr = checkRawPathSafety(rawName, 'file');
  if (nameSafetyErr) {
    return { ok: false, relativePath: '', exists: false, error: nameSafetyErr };
  }

  if (/[\\/]$/.test(rawName)) {
    return {
      ok: false,
      relativePath: '',
      exists: false,
      error: 'File name must not end with a slash.',
    };
  }

  const kind: QuickNewFileKind = options.kind ?? 'md';
  if (kind === 'custom' && rawName.endsWith('.')) {
    return {
      ok: false,
      relativePath: '',
      exists: false,
      error: 'Custom file name must not end with a dot.',
    };
  }

  const rawDir =
    options.targetDir && options.targetDir !== 'all' ? String(options.targetDir).trim() : '';
  if (rawDir) {
    const dirSafetyErr = checkRawPathSafety(rawDir, 'folder');
    if (dirSafetyErr) {
      return { ok: false, relativePath: '', exists: false, error: dirSafetyErr };
    }
  }

  const cleanDir = rawDir ? normalizeVaultRelPath(rawDir) : '';
  const cleanNameParts = rawName
    .replace(/\\/g, '/')
    .replace(/\/+/g, '/')
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);

  if (cleanNameParts.length === 0) {
    return { ok: false, relativePath: '', exists: false, error: 'Enter a file name.' };
  }

  let baseName = cleanNameParts[cleanNameParts.length - 1];
  const baseLower = baseName.toLowerCase();

  if (/\.(bak|tmp)$/i.test(baseLower)) {
    return {
      ok: false,
      relativePath: '',
      exists: false,
      error: 'Reserved backup/temp suffix (.bak / .tmp) is not allowed.',
    };
  }

  if (kind === 'md') {
    if (!baseLower.endsWith('.md') && !baseLower.endsWith('.markdown')) {
      baseName = `${baseName}.md`;
    }
  } else if (kind === 'yaml') {
    if (!baseLower.endsWith('.yaml') && !baseLower.endsWith('.yml')) {
      baseName = `${baseName}.yaml`;
    }
  }

  if (/\.(bak|tmp)$/i.test(baseName)) {
    return {
      ok: false,
      relativePath: '',
      exists: false,
      error: 'Reserved backup/temp suffix (.bak / .tmp) is not allowed.',
    };
  }

  const nestedPrefix = cleanNameParts.slice(0, -1).join('/');
  const relParts = [cleanDir, nestedPrefix, baseName].filter(Boolean);
  const relativePath = normalizeVaultRelPath(relParts.join('/'));

  const targetLower = relativePath.toLowerCase();
  const exists = (options.existingFiles || []).some(
    (f) => normalizeVaultRelPath(f.relativePath).toLowerCase() === targetLower
  );

  return { ok: true, relativePath, exists };
}

export function validateNewVaultFolderPath(options: {
  rawName: string;
  parentDir?: string | null;
  existingFolders: readonly string[];
}): ValidateNewFolderResult {
  const rawName = String(options.rawName || '').trim();
  if (!rawName) {
    return { ok: false, folderPath: '', exists: false, error: 'Enter a folder name.' };
  }

  const nameSafetyErr = checkRawPathSafety(rawName, 'folder');
  if (nameSafetyErr) {
    return { ok: false, folderPath: '', exists: false, error: nameSafetyErr };
  }

  const rawParent =
    options.parentDir && options.parentDir !== 'all' ? String(options.parentDir).trim() : '';
  if (rawParent) {
    const parentSafetyErr = checkRawPathSafety(rawParent, 'folder');
    if (parentSafetyErr) {
      return { ok: false, folderPath: '', exists: false, error: parentSafetyErr };
    }
  }

  const cleanParent = rawParent ? normalizeVaultRelPath(rawParent) : '';
  const cleanName = normalizeVaultRelPath(
    rawName
      .replace(/\\/g, '/')
      .split('/')
      .map((s) => s.trim())
      .filter(Boolean)
      .join('/')
  );

  if (!cleanName) {
    return { ok: false, folderPath: '', exists: false, error: 'Enter a folder name.' };
  }

  const folderPath = normalizeVaultRelPath([cleanParent, cleanName].filter(Boolean).join('/'));
  const targetLower = folderPath.toLowerCase();
  const exists = (options.existingFolders || []).some(
    (d) => normalizeVaultRelPath(d).toLowerCase() === targetLower
  );

  return { ok: true, folderPath, exists };
}

export function buildDefaultNewFileContent(
  relativePath: string,
  options?: { tags?: readonly string[]; title?: string }
): string {
  const clean = normalizeVaultRelPath(relativePath);
  const fileName = clean.split('/').pop() || clean || 'untitled.md';
  const dotIdx = fileName.lastIndexOf('.');
  const stem = dotIdx > 0 ? fileName.slice(0, dotIdx) : fileName;
  const derivedTitle = (options?.title ?? stem.replace(/[-_]+/g, ' ').trim()) || 'Untitled';
  const lower = fileName.toLowerCase();

  const seenTags = new Set<string>();
  const cleanTags: string[] = [];
  for (const raw of options?.tags ?? []) {
    const t = normalizeTagToken(raw);
    if (!t) continue;
    const key = t.toLowerCase();
    if (seenTags.has(key)) continue;
    seenTags.add(key);
    cleanTags.push(t);
  }
  const tagsLiteral = cleanTags.map((t) => JSON.stringify(t)).join(', ');

  if (lower.endsWith('.yaml') || lower.endsWith('.yml')) {
    return [
      '---',
      'schema: "anymd/core_file"',
      `title: ${JSON.stringify(derivedTitle)}`,
      'status: "active"',
      `tags: [${tagsLiteral}]`,
      '---',
      '',
    ].join('\n');
  }

  if (lower.endsWith('.md') || lower.endsWith('.markdown')) {
    return [
      '---',
      `title: ${JSON.stringify(derivedTitle)}`,
      'status: "draft"',
      `tags: [${tagsLiteral}]`,
      '---',
      '',
      `# ${derivedTitle}`,
      '',
      '',
    ].join('\n');
  }

  if (lower.endsWith('.json')) {
    return '{}\n';
  }

  return `# ${derivedTitle}\n`;
}
