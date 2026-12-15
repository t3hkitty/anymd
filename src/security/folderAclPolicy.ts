import { loadStickyPrefs, saveStickyPrefs } from '../utils/stickyPrefs';
import { logQaEvent } from '../utils/qaLogger';

export type FolderAccessMode = 'R' | 'RW';

export interface FolderAclConfig {
  exposed_folders: string[];
  client_folder_locks: Record<string, string[]>;
  client_folder_modes?: Record<string, Record<string, FolderAccessMode>>;
}

export const FOLDER_ACL_KEY = 'anymd_folder_acl_config_v1';

export const DEFAULT_FOLDER_ACL_CONFIG: FolderAclConfig = {
  exposed_folders: ['accounting', 'inventory', 'operations', 'general'],
  client_folder_locks: {
    accounting_client: ['accounting'],
    inventory_client: ['inventory'],
    admin_client: ['accounting', 'inventory', 'operations', 'general'],
  },
};

export function loadFolderAclConfig(): FolderAclConfig {
  return loadStickyPrefs<FolderAclConfig>(FOLDER_ACL_KEY, DEFAULT_FOLDER_ACL_CONFIG);
}

export function saveFolderAclConfig(config: FolderAclConfig): boolean {
  return saveStickyPrefs<FolderAclConfig>(FOLDER_ACL_KEY, config);
}

export function evaluateFolderAccess(
  clientId: string,
  requestedRelPath: string,
  config: FolderAclConfig
): { allowed: boolean; statusCode: 200 | 403; normalizedPath: string; reason: string } {
  const raw = (requestedRelPath || '').replace(/\\/g, '/').trim();
  const segments = raw.split('/').filter((s) => s.length > 0 && s !== '.');

  if (!raw || raw.startsWith('/') || segments.includes('..') || segments.length === 0) {
    logQaEvent('warn', 'folder-acl', `403 Forbidden: ${clientId} attempted traversal "${requestedRelPath}"`);
    return {
      allowed: false,
      statusCode: 403,
      normalizedPath: '',
      reason: 'Path traversal or empty path rejected (403 Forbidden)',
    };
  }

  const topFolder = segments[0];
  const normalizedPath = segments.join('/');

  if (!config.exposed_folders.includes(topFolder)) {
    logQaEvent('warn', 'folder-acl', `403 Forbidden: ${clientId} -> unexposed folder "${topFolder}"`);
    return {
      allowed: false,
      statusCode: 403,
      normalizedPath,
      reason: `Folder "${topFolder}" is not exposed to headless clients (403 Forbidden)`,
    };
  }

  const allowedForClient = config.client_folder_locks[clientId] || [];
  if (!allowedForClient.includes(topFolder)) {
    logQaEvent('warn', 'folder-acl', `403 Forbidden: ${clientId} locked out of "${topFolder}"`);
    return {
      allowed: false,
      statusCode: 403,
      normalizedPath,
      reason: `Client "${clientId}" is locked out of "${topFolder}" (403 Forbidden)`,
    };
  }

  return {
    allowed: true,
    statusCode: 200,
    normalizedPath,
    reason: 'Allowed',
  };
}

export function registerServerFolder(folderName: string, config: FolderAclConfig): FolderAclConfig {
  const clean = folderName.trim().replace(/^\/+|\/+$/g, '');
  if (!clean || clean.includes('..') || clean.includes('/')) return config;
  if (config.exposed_folders.includes(clean)) return config;
  const next = { ...config, exposed_folders: [...config.exposed_folders, clean] };
  saveFolderAclConfig(next);
  return next;
}

export function setClientFolderPermission(
  clientId: string,
  folder: string,
  mode: FolderAccessMode,
  config: FolderAclConfig
): FolderAclConfig {
  const locks = config.client_folder_locks[clientId] || [];
  const nextLocks = locks.includes(folder) ? locks : [...locks, folder];
  const prevModes = config.client_folder_modes?.[clientId] || {};
  const next: FolderAclConfig = {
    ...config,
    client_folder_locks: { ...config.client_folder_locks, [clientId]: nextLocks },
    client_folder_modes: {
      ...(config.client_folder_modes || {}),
      [clientId]: { ...prevModes, [folder]: mode },
    },
  };
  saveFolderAclConfig(next);
  return next;
}

export function evaluateFolderMutation(
  clientId: string,
  requestedRelPath: string,
  op: 'read' | 'write' | 'delete',
  config: FolderAclConfig
): { allowed: boolean; statusCode: 200 | 403; normalizedPath: string; reason: string } {
  const base = evaluateFolderAccess(clientId, requestedRelPath, config);
  if (!base.allowed) return base;
  const topFolder = base.normalizedPath.split('/')[0];
  const mode: FolderAccessMode = config.client_folder_modes?.[clientId]?.[topFolder] || 'RW';
  if ((op === 'write' || op === 'delete') && mode === 'R') {
    logQaEvent('warn', 'folder-acl', `403 Forbidden: ${clientId} attempted ${op} on Read-Only folder "${topFolder}"`);
    return {
      allowed: false,
      statusCode: 403,
      normalizedPath: base.normalizedPath,
      reason: `Client "${clientId}" has Read-Only (R) access to "${topFolder}" (403 Forbidden)`,
    };
  }
  return base;
}

export interface FolderSchemaRecord {
  folder: string;
  yaml: string;
  updated_at: string;
  snapshots: { ts: string; yaml: string }[];
}

const FOLDER_SCHEMAS_KEY = 'anymd_folder_schemas_v1';

export function loadFolderSchemas(): Record<string, FolderSchemaRecord> {
  return loadStickyPrefs<Record<string, FolderSchemaRecord>>(FOLDER_SCHEMAS_KEY, {});
}

export function saveFolderSchemaWithBak(
  folder: string,
  yaml: string
): { ok: boolean; error?: string; record?: FolderSchemaRecord } {
  const trimmed = (yaml || '').trim();
  if (!trimmed || !trimmed.includes(':')) {
    return { ok: false, error: 'Invalid YAML schema: must contain key: value pairs.' };
  }
  const all = loadFolderSchemas();
  const prev = all[folder];
  const now = new Date().toISOString();
  const snapshots = prev ? [...prev.snapshots, { ts: now, yaml: prev.yaml }] : [];
  const record: FolderSchemaRecord = {
    folder,
    yaml: trimmed,
    updated_at: now,
    snapshots,
  };
  saveStickyPrefs(FOLDER_SCHEMAS_KEY, { ...all, [folder]: record });
  return { ok: true, record };
}

export function revertFolderSchemaFromBak(
  folder: string
): { ok: boolean; error?: string; record?: FolderSchemaRecord } {
  const all = loadFolderSchemas();
  const cur = all[folder];
  if (!cur || cur.snapshots.length === 0) {
    return { ok: false, error: `No .bak snapshot available for "${folder}".` };
  }
  const last = cur.snapshots[cur.snapshots.length - 1];
  const record: FolderSchemaRecord = {
    folder,
    yaml: last.yaml,
    updated_at: new Date().toISOString(),
    snapshots: cur.snapshots.slice(0, -1),
  };
  saveStickyPrefs(FOLDER_SCHEMAS_KEY, { ...all, [folder]: record });
  return { ok: true, record };
}
