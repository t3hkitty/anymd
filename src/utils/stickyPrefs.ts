/**
 * Strips non-serializable browser handles (File, Blob, FileSystemHandle, functions)
 * and circular references before JSON.stringify / localStorage.setItem.
 */
export function sanitizeForStorage<T>(value: T, seen = new WeakSet<object>()): T {
  if (value === null || value === undefined) return value;
  const t = typeof value;
  if (t === 'string' || t === 'number' || t === 'boolean') return value;
  if (t === 'function' || t === 'symbol' || t === 'bigint') return undefined as unknown as T;

  if (typeof File !== 'undefined' && value instanceof File) return undefined as unknown as T;
  if (typeof Blob !== 'undefined' && value instanceof Blob) return undefined as unknown as T;

  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if (
      ('kind' in obj && (obj.kind === 'file' || obj.kind === 'directory')) &&
      (typeof obj.getFile === 'function' || typeof obj.entries === 'function')
    ) {
      return undefined as unknown as T;
    }
    if (seen.has(obj)) return undefined as unknown as T;
    seen.add(obj);

    if (Array.isArray(value)) {
      return value
        .map((item) => sanitizeForStorage(item, seen))
        .filter((item) => item !== undefined) as unknown as T;
    }

    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      const clean = sanitizeForStorage(v, seen);
      if (clean !== undefined) out[k] = clean;
    }
    return out as T;
  }

  return value;
}

/**
 * Safe sticky-preference persistence helper with nullish/array guards
 * and an in-memory fallback when localStorage is restricted or throws.
 */
const memoryFallback = new Map<string, string>();

export function loadStickyPrefs<T>(key: string, fallback: T): T {
  try {
    if (!key) return fallback;
    let raw: string | null = null;
    if (typeof localStorage !== 'undefined') {
      try {
        raw = localStorage.getItem(key);
      } catch {
        raw = null;
      }
    }
    if (raw === null || raw === '') {
      raw = memoryFallback.get(key) ?? null;
    }
    if (raw === null || raw === '') return fallback;
    const parsed = JSON.parse(raw) as T;
    if (parsed === null || parsed === undefined) return fallback;
    if (Array.isArray(fallback) && !Array.isArray(parsed)) return fallback;
    return parsed;
  } catch {
    return fallback;
  }
}

export function saveStickyPrefs<T>(key: string, value: T): boolean {
  try {
    if (!key) return false;
    const clean = sanitizeForStorage(value);
    const serialized = JSON.stringify(clean);
    memoryFallback.set(key, serialized);
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(key, serialized);
      } catch {
        // Keep in-memory fallback when localStorage is unavailable or quota-exceeded
      }
    }
    return true;
  } catch {
    return false;
  }
}

export function notifyPrefsUpdated(): void {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent('anymd:prefs-updated'));
  }
}

export const NIGHT_MODE_KEY = 'anymd_night_mode_v1';

export function loadNightMode(): boolean {
  return loadStickyPrefs<boolean>(NIGHT_MODE_KEY, true);
}

export function saveNightMode(enabled: boolean): boolean {
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.dataset.theme = enabled ? 'night' : 'light';
  }
  return saveStickyPrefs<boolean>(NIGHT_MODE_KEY, enabled);
}

export const ACKNOWLEDGED_NOTICES_KEY = 'anymd_acknowledged_notices_v1';

export function isNoticeAcknowledged(id: string): boolean {
  const map = loadStickyPrefs<Record<string, boolean>>(ACKNOWLEDGED_NOTICES_KEY, {});
  return Boolean(map[id]);
}

export function acknowledgeNotice(id: string): boolean {
  const map = loadStickyPrefs<Record<string, boolean>>(ACKNOWLEDGED_NOTICES_KEY, {});
  return saveStickyPrefs<Record<string, boolean>>(ACKNOWLEDGED_NOTICES_KEY, {
    ...map,
    [id]: true,
  });
}

export function resetAcknowledgedNotices(): boolean {
  return saveStickyPrefs<Record<string, boolean>>(ACKNOWLEDGED_NOTICES_KEY, {});
}

export const VAULT_ALT_FOLDERS_KEY = 'anymd_vault_alt_filetype_folders_v1';

export function loadVaultAltFiletypeFolders(): Record<string, string> {
  return loadStickyPrefs<Record<string, string>>(VAULT_ALT_FOLDERS_KEY, {});
}

export function saveVaultAltFiletypeFolder(
  vaultKey: string,
  altFolder: string | null
): Record<string, string> {
  const current = loadVaultAltFiletypeFolders();
  const next = { ...current };
  if (!altFolder || !altFolder.trim()) {
    delete next[vaultKey];
  } else {
    next[vaultKey] = altFolder.trim();
  }
  saveStickyPrefs<Record<string, string>>(VAULT_ALT_FOLDERS_KEY, next);
  return next;
}

export const LINKED_VAULTS_KEY = 'anymd_linked_existing_vaults_v1';
export const ACTIVE_LINKED_VAULT_KEY = 'anymd_active_linked_vault_v1';

export function loadLinkedExistingVaults(): string[] {
  return loadStickyPrefs<string[]>(LINKED_VAULTS_KEY, []);
}

export function loadActiveLinkedVault(): string {
  return loadStickyPrefs<string>(ACTIVE_LINKED_VAULT_KEY, '');
}

export function saveLinkedExistingVault(vaultPath: string): {
  active: string;
  recent: string[];
} {
  const trimmed = vaultPath.trim();
  const current = loadLinkedExistingVaults();
  if (!trimmed) {
    saveStickyPrefs<string>(ACTIVE_LINKED_VAULT_KEY, '');
    return { active: '', recent: current };
  }
  const next = [trimmed, ...current.filter((v) => v !== trimmed)].slice(0, 10);
  saveStickyPrefs<string[]>(LINKED_VAULTS_KEY, next);
  saveStickyPrefs<string>(ACTIVE_LINKED_VAULT_KEY, trimmed);
  return { active: trimmed, recent: next };
}

export type AssetMediumFilter = 'digital' | 'physical' | 'all';
export const ASSET_MEDIUM_KEY = 'anymd_asset_medium_filter_v1';

export function loadAssetMediumFilter(): AssetMediumFilter {
  return loadStickyPrefs<AssetMediumFilter>(ASSET_MEDIUM_KEY, 'all');
}

export function saveAssetMediumFilter(mode: AssetMediumFilter): boolean {
  return saveStickyPrefs<AssetMediumFilter>(ASSET_MEDIUM_KEY, mode);
}

export type ScanStrategyPreference = 'unknown' | 'under_10k' | 'over_10k';
export type ResolvedScanMode = 'fast_recurse' | 'multi_pass_frontier';
export const SCAN_STRATEGY_KEY = 'anymd_scan_strategy_pref_v1';

export function loadScanStrategyPreference(): ScanStrategyPreference {
  return loadStickyPrefs<ScanStrategyPreference>(SCAN_STRATEGY_KEY, 'unknown');
}

export function saveScanStrategyPreference(pref: ScanStrategyPreference): boolean {
  return saveStickyPrefs<ScanStrategyPreference>(SCAN_STRATEGY_KEY, pref);
}

export function resolveScanMode(pref: ScanStrategyPreference): ResolvedScanMode {
  return pref === 'under_10k' ? 'fast_recurse' : 'multi_pass_frontier';
}

export const OUTBOUND_WEBHOOKS_KEY = 'anymd_outbound_webhooks_v1';

export function loadOutboundWebhooks(): string[] {
  return loadStickyPrefs<string[]>(OUTBOUND_WEBHOOKS_KEY, []);
}

export function saveOutboundWebhooks(urls: string[]): boolean {
  return saveStickyPrefs<string[]>(
    OUTBOUND_WEBHOOKS_KEY,
    urls.map((u) => u.trim()).filter(Boolean)
  );
}

export const FUN_ICONS_KEY = 'anymd_fun_icons_v1';

export function loadFunIconsEnabled(): boolean {
  return loadStickyPrefs<boolean>(FUN_ICONS_KEY, true);
}

export function saveFunIconsEnabled(enabled: boolean): boolean {
  return saveStickyPrefs<boolean>(FUN_ICONS_KEY, enabled);
}
