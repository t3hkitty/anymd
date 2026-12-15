import { loadStickyPrefs, saveStickyPrefs } from '../utils/stickyPrefs';
import { logQaEvent } from '../utils/qaLogger';

export interface FolderAclConfig {
  exposed_folders: string[];
  client_folder_locks: Record<string, string[]>;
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
