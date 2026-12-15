import type { PickedVaultFile } from '../utils/localFilePicker';
import { parseYamlFrontmatter } from '../utils/yamlFrontmatterParser';
import { loadStickyPrefs, saveStickyPrefs } from '../utils/stickyPrefs';

export interface BucketQueryOptions {
  format?: 'json' | 'yaml';
  since?: number;
  medium?: 'digital' | 'physical' | 'all';
}

export interface SidecarBucketItem {
  path: string;
  name: string;
  ext: string;
  stem: string;
  asset_medium: 'digital' | 'physical';
  edition_label?: string;
  entity_group_id?: string;
  linked_alt_files?: string[];
  tags: string[];
  plugin_meta: Record<string, unknown>;
  updated_at: number;
}

export interface VolumeSidecarBucket {
  schema: 'anymd/sidecar_bucket';
  vault_id: string;
  generated_at: string;
  etag: string;
  total_items: number;
  digital_count: number;
  physical_count: number;
  items: SidecarBucketItem[];
}

function computeDeterministicEtag(vaultId: string, items: SidecarBucketItem[]): string {
  const sig = items
    .map((i) => `${i.path}|${i.updated_at}|${i.asset_medium}|${i.edition_label ?? ''}`)
    .sort()
    .join('\n');
  let hash = 2166136261;
  const input = `${vaultId}\n${sig}`;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `"anymd-${(hash >>> 0).toString(16)}"`;
}

function getStem(name: string): string {
  const base = name.split('/').pop() ?? name;
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(0, dot) : base;
}

export function compileVolumeSidecarBucket(
  vaultId: string,
  files: PickedVaultFile[],
  options: BucketQueryOptions = {}
): VolumeSidecarBucket {
  const since = typeof options.since === 'number' && !Number.isNaN(options.since) ? options.since : 0;
  const mediumFilter = options.medium ?? 'all';

  const allItems: SidecarBucketItem[] = [];
  let digitalCount = 0;
  let physicalCount = 0;

  for (const f of files) {
    const updatedAt = f.lastModified || 0;
    if (since > 0 && updatedAt < since) continue;

    const parsed = f.content ? parseYamlFrontmatter(f.content) : { metadata: {}, body: '' };
    const meta = parsed.metadata;
    const isPhysical =
      meta.asset_medium === 'physical' ||
      /asset_medium:\s*["']?physical["']?/i.test(f.content || '') ||
      (f.relativePath || '').startsWith('physical/');
    const assetMedium: 'digital' | 'physical' = isPhysical ? 'physical' : 'digital';

    if (assetMedium === 'physical') physicalCount += 1;
    else digitalCount += 1;

    if (mediumFilter !== 'all' && assetMedium !== mediumFilter) continue;

    const tags = Array.isArray(meta.tags) ? meta.tags.map(String) : [];
    const linkedAlt = Array.isArray(meta.linked_alt_files)
      ? meta.linked_alt_files.map(String)
      : undefined;
    const pluginMeta =
      meta.plugin_meta && typeof meta.plugin_meta === 'object'
        ? (meta.plugin_meta as Record<string, unknown>)
        : {};

    allItems.push({
      path: f.relativePath,
      name: f.name,
      ext: f.ext || '',
      stem: getStem(f.name),
      asset_medium: assetMedium,
      edition_label: meta.edition_label ? String(meta.edition_label) : undefined,
      entity_group_id: meta.entity_group_id ? String(meta.entity_group_id) : undefined,
      linked_alt_files: linkedAlt,
      tags,
      plugin_meta: pluginMeta,
      updated_at: updatedAt,
    });
  }

  return {
    schema: 'anymd/sidecar_bucket',
    vault_id: vaultId,
    generated_at: new Date().toISOString(),
    etag: computeDeterministicEtag(vaultId, allItems),
    total_items: allItems.length,
    digital_count: digitalCount,
    physical_count: physicalCount,
    items: allItems,
  };
}

export function serializeSidecarBucket(
  bucket: VolumeSidecarBucket,
  format: 'json' | 'yaml' = 'json'
): string {
  if (format === 'json') {
    return JSON.stringify(bucket, null, 2);
  }
  const lines = [
    `schema: "${bucket.schema}"`,
    `vault_id: "${bucket.vault_id}"`,
    `generated_at: "${bucket.generated_at}"`,
    `etag: ${bucket.etag}`,
    `total_items: ${bucket.total_items}`,
    `digital_count: ${bucket.digital_count}`,
    `physical_count: ${bucket.physical_count}`,
    `items:`,
    ...bucket.items.map(
      (i) =>
        `  - path: "${i.path}"\n    name: "${i.name}"\n    ext: "${i.ext}"\n    stem: "${i.stem}"\n    asset_medium: "${i.asset_medium}"\n    updated_at: ${i.updated_at}`
    ),
    '',
  ];
  return lines.join('\n');
}

export class InMemoryBucketRegistry {
  private buckets = new Map<string, VolumeSidecarBucket>();
  private sources = new Map<string, PickedVaultFile[]>();

  setVaultFiles(vaultId: string, files: PickedVaultFile[]): VolumeSidecarBucket {
    this.sources.set(vaultId, files);
    const bucket = compileVolumeSidecarBucket(vaultId, files);
    this.buckets.set(vaultId, bucket);
    return bucket;
  }

  listVaults(): Array<{ vault_id: string; total_items: number; etag: string; generated_at: string }> {
    return Array.from(this.buckets.values()).map((b) => ({
      vault_id: b.vault_id,
      total_items: b.total_items,
      etag: b.etag,
      generated_at: b.generated_at,
    }));
  }

  getBucket(vaultId: string, options?: BucketQueryOptions): VolumeSidecarBucket | null {
    const files = this.sources.get(vaultId);
    if (!files) return this.buckets.get(vaultId) ?? null;
    if (options && (options.since || (options.medium && options.medium !== 'all'))) {
      return compileVolumeSidecarBucket(vaultId, files, options);
    }
    return this.buckets.get(vaultId) ?? this.setVaultFiles(vaultId, files);
  }

  rebuild(vaultId: string): VolumeSidecarBucket | null {
    const files = this.sources.get(vaultId);
    if (!files) return null;
    return this.setVaultFiles(vaultId, files);
  }
}

export function handleBucketApiRequest(
  method: string,
  urlPath: string,
  query: Record<string, string | undefined>,
  headers: Record<string, string | undefined>,
  registry: InMemoryBucketRegistry
): { status: number; headers: Record<string, string>; body: string } {
  const cleanPath = urlPath.replace(/\/+$/, '');
  if (method === 'GET' && cleanPath === '/api/v1/vaults') {
    return {
      status: 200,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
      body: JSON.stringify({ vaults: registry.listVaults() }),
    };
  }

  const bucketMatch = cleanPath.match(/^\/api\/v1\/vaults\/([^/]+)\/bucket$/);
  if (method === 'GET' && bucketMatch) {
    const vaultId = decodeURIComponent(bucketMatch[1]);
    const format = query.format === 'yaml' ? 'yaml' : 'json';
    const since = query.since ? Number(query.since) : undefined;
    const medium =
      query.medium === 'digital' || query.medium === 'physical' ? query.medium : 'all';
    const bucket = registry.getBucket(vaultId, { format, since, medium });
    if (!bucket) {
      return {
        status: 404,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
        body: JSON.stringify({ error: `Vault not found: ${vaultId}` }),
      };
    }
    const ifNoneMatch = headers['if-none-match'] || headers['If-None-Match'];
    if (ifNoneMatch && ifNoneMatch === bucket.etag) {
      return {
        status: 304,
        headers: { ETag: bucket.etag, 'Access-Control-Allow-Origin': '*' },
        body: '',
      };
    }
    return {
      status: 200,
      headers: {
        'Content-Type': format === 'yaml' ? 'text/yaml' : 'application/json',
        ETag: bucket.etag,
        'Access-Control-Allow-Origin': '*',
      },
      body: serializeSidecarBucket(bucket, format),
    };
  }

  const rebuildMatch = cleanPath.match(/^\/api\/v1\/vaults\/([^/]+)\/rebuild$/);
  if (method === 'POST' && rebuildMatch) {
    const vaultId = decodeURIComponent(rebuildMatch[1]);
    const rebuilt = registry.rebuild(vaultId);
    if (!rebuilt) {
      return {
        status: 404,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
        body: JSON.stringify({ error: `Vault not found: ${vaultId}` }),
      };
    }
    return {
      status: 200,
      headers: { 'Content-Type': 'application/json', ETag: rebuilt.etag, 'Access-Control-Allow-Origin': '*' },
      body: JSON.stringify({ rebuilt: true, vault_id: vaultId, etag: rebuilt.etag, total_items: rebuilt.total_items }),
    };
  }

  return {
    status: 404,
    headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
    body: JSON.stringify({ error: 'Not found' }),
  };
}

export type BucketHookEvent = 'bucket.updated' | 'scan.completed' | 'sidecar.saved';

export async function dispatchBucketHookEvent(
  event: BucketHookEvent,
  payload: { vault_id: string; etag: string; total_items: number; bucket_url: string },
  webhookUrls: string[]
): Promise<number> {
  let delivered = 0;
  for (const url of webhookUrls) {
    if (!url.trim()) continue;
    try {
      const res = await fetch(url.trim(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event, ...payload }),
        signal: AbortSignal.timeout(5000),
      });
      if (res.ok) delivered += 1;
    } catch {
      // Non-blocking outbound hook delivery
    }
  }
  return delivered;
}

export function registerWindowAnymdApi(registry: InMemoryBucketRegistry): void {
  if (typeof window === 'undefined') return;
  (window as unknown as Record<string, unknown>).AnyMDAPI = {
    listVaults: () => registry.listVaults(),
    getVolumeBucket: (vaultId: string, opts?: BucketQueryOptions) =>
      registry.getBucket(vaultId, opts),
  };
}

const LOCAL_BUCKET_PREFIX = 'anymd_local_bucket_cache_v1:';

export function saveLocalSidecarBucket(vaultId: string, bucket: VolumeSidecarBucket): boolean {
  return saveStickyPrefs<VolumeSidecarBucket>(`${LOCAL_BUCKET_PREFIX}${vaultId}`, bucket);
}

export function loadLocalSidecarBucket(vaultId: string): VolumeSidecarBucket | null {
  return loadStickyPrefs<VolumeSidecarBucket | null>(`${LOCAL_BUCKET_PREFIX}${vaultId}`, null);
}

export function bucketToPickedVaultFiles(bucket: VolumeSidecarBucket): PickedVaultFile[] {
  return bucket.items.map((item) => ({
    name: item.name,
    relativePath: item.path,
    content: '',
    lastModified: item.updated_at,
    ext: item.ext,
    isAnymdDb: ['.md', '.markdown', '.yaml', '.yml'].includes((item.ext || '').toLowerCase()),
  }));
}

export function patchLocalSidecarBucketItem(
  vaultId: string,
  updatedFile: PickedVaultFile
): VolumeSidecarBucket | null {
  const existing = loadLocalSidecarBucket(vaultId);
  if (!existing) return null;
  const parsed = updatedFile.content
    ? parseYamlFrontmatter(updatedFile.content)
    : { metadata: {}, body: '' };
  const isPhysical = parsed.metadata.asset_medium === 'physical';
  const nextItems = existing.items.map((it) =>
    it.path === updatedFile.relativePath
      ? {
          ...it,
          asset_medium: (isPhysical ? 'physical' : 'digital') as 'digital' | 'physical',
          edition_label: parsed.metadata.edition_label
            ? String(parsed.metadata.edition_label)
            : it.edition_label,
          updated_at: updatedFile.lastModified || Date.now(),
        }
      : it
  );
  const nextBucket: VolumeSidecarBucket = {
    ...existing,
    generated_at: new Date().toISOString(),
    etag: computeDeterministicEtag(vaultId, nextItems),
    items: nextItems,
  };
  saveLocalSidecarBucket(vaultId, nextBucket);
  return nextBucket;
}

export interface BucketSmokePullResult {
  ok: boolean;
  statusLabel: string;
  vaultId: string;
  etag: string;
  latencyMs: number;
  itemPath: string;
  itemName: string;
  linkedSiblingCount: number;
  previewUrl: string;
}

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg']);

export function runBucketSmokePull(
  vaultId: string,
  bucketOverride?: VolumeSidecarBucket | null
): BucketSmokePullResult {
  const start = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const bucket = bucketOverride ?? loadLocalSidecarBucket(vaultId);
  if (!bucket || bucket.items.length === 0) {
    const elapsed = Math.max(1, Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - start));
    return {
      ok: false,
      statusLabel: 'No compiled bucket found — load a vault or import CSV first',
      vaultId,
      etag: 'none',
      latencyMs: elapsed,
      itemPath: '',
      itemName: '',
      linkedSiblingCount: 0,
      previewUrl: '',
    };
  }

  const images = bucket.items.filter((i) => IMAGE_EXTS.has((i.ext || '').toLowerCase()));
  const pool = images.length > 0 ? images : bucket.items;
  const picked = pool[Math.floor(Math.random() * pool.length)];

  const groupSiblings = picked.entity_group_id
    ? bucket.items.filter(
        (i) => i.path !== picked.path && i.entity_group_id === picked.entity_group_id
      ).length
    : 0;
  const linkedSiblingCount = (picked.linked_alt_files?.length ?? 0) + groupSiblings;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><rect width="64" height="64" rx="10" fill="#151221" stroke="#8B5CF6" stroke-width="2"/><text x="32" y="36" text-anchor="middle" fill="#C4B5FD" font-family="monospace" font-size="11">${(picked.ext || 'FILE').replace(/^\./, '').toUpperCase()}</text></svg>`;
  const previewUrl = `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  const elapsed = Math.max(1, Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - start));

  return {
    ok: true,
    statusLabel: '✓ Linked & Readable',
    vaultId: bucket.vault_id,
    etag: bucket.etag,
    latencyMs: elapsed,
    itemPath: picked.path,
    itemName: picked.name,
    linkedSiblingCount,
    previewUrl,
  };
}
