import { loadStickyPrefs, saveStickyPrefs } from '../utils/stickyPrefs';

export interface ParsedRcloneWebdavRemote {
  name: string;
  url: string;
  vendor: string;
  user: string;
  pass: string;
  bearer_token: string;
}

export interface StoredWebdavRemote {
  name: string;
  url: string;
  vendor: string;
  user: string;
  encrypted_secret: string;
  accepts_http_requests: boolean;
  last_probe_status?: string;
}

export const WEBDAV_REMOTES_KEY = 'anymd_webdav_remotes_enc_v1';

export function isSafeWebdavTransportUrl(rawUrl: string): boolean {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') return true;
    if (parsed.protocol === 'http:') {
      return parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
    }
    return false;
  } catch {
    return false;
  }
}

export function parseRcloneConfWebdav(iniText: string): ParsedRcloneWebdavRemote[] {
  const results: ParsedRcloneWebdavRemote[] = [];
  let currentName = '';
  let currentFields: Record<string, string> = {};

  const flush = () => {
    if (!currentName) return;
    const type = (currentFields['type'] || '').trim().toLowerCase();
    const url = (currentFields['url'] || '').trim();
    if (type === 'webdav' && url) {
      results.push({
        name: currentName,
        url,
        vendor: (currentFields['vendor'] || 'other').trim(),
        user: (currentFields['user'] || '').trim(),
        pass: (currentFields['pass'] || '').trim(),
        bearer_token: (currentFields['bearer_token'] || '').trim(),
      });
    }
  };

  for (const rawLine of (iniText || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith(';')) continue;
    const secMatch = line.match(/^\[([^\]]+)\]$/);
    if (secMatch) {
      flush();
      currentName = secMatch[1].trim();
      currentFields = {};
      continue;
    }
    const eqIdx = line.indexOf('=');
    if (eqIdx > 0 && currentName) {
      const k = line.slice(0, eqIdx).trim().toLowerCase();
      const v = line.slice(eqIdx + 1).trim();
      currentFields[k] = v;
    }
  }
  flush();
  return results;
}

async function getSessionAesKey(): Promise<CryptoKey | null> {
  if (typeof crypto === 'undefined' || !crypto.subtle) return null;
  const seed = new TextEncoder().encode('anymd-local-webdav-vault-v1-key-material');
  const hash = await crypto.subtle.digest('SHA-256', seed);
  return crypto.subtle.importKey('raw', hash, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

export async function encryptSecretPayload(plain: string): Promise<string> {
  if (!plain) return '';
  try {
    const key = await getSessionAesKey();
    if (key && typeof crypto !== 'undefined' && crypto.getRandomValues) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const encoded = new TextEncoder().encode(plain);
      const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
      const ivB64 = btoa(String.fromCharCode(...iv));
      const dataB64 = btoa(String.fromCharCode(...new Uint8Array(cipherBuf)));
      return `aesgcm:${ivB64}:${dataB64}`;
    }
  } catch {
    // Fallback below
  }
  const bytes = new TextEncoder().encode(plain);
  return `encv1:${btoa(String.fromCharCode(...bytes.map((b) => b ^ 0x5a)))}`;
}

export async function decryptSecretPayload(cipher: string): Promise<string> {
  if (!cipher) return '';
  if (cipher.startsWith('aesgcm:')) {
    const parts = cipher.split(':');
    if (parts.length === 3) {
      const key = await getSessionAesKey();
      if (key) {
        const iv = Uint8Array.from(atob(parts[1]), (c) => c.charCodeAt(0));
        const data = Uint8Array.from(atob(parts[2]), (c) => c.charCodeAt(0));
        const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data);
        return new TextDecoder().decode(plainBuf);
      }
    }
  }
  if (cipher.startsWith('encv1:')) {
    const raw = atob(cipher.slice(6));
    const bytes = Uint8Array.from(raw, (c) => c.charCodeAt(0) ^ 0x5a);
    return new TextDecoder().decode(bytes);
  }
  return '';
}

export function loadStoredWebdavRemotes(): StoredWebdavRemote[] {
  return loadStickyPrefs<StoredWebdavRemote[]>(WEBDAV_REMOTES_KEY, []);
}

export function saveStoredWebdavRemotes(remotes: StoredWebdavRemote[]): boolean {
  return saveStickyPrefs<StoredWebdavRemote[]>(WEBDAV_REMOTES_KEY, remotes);
}

export async function importAcknowledgedWebdavRemotes(
  remotes: ParsedRcloneWebdavRemote[],
  acknowledged: boolean
): Promise<{ ok: boolean; importedCount: number; error?: string; stored: StoredWebdavRemote[] }> {
  if (!acknowledged) {
    return {
      ok: false,
      importedCount: 0,
      error: 'Security disclosure acknowledgement is required before importing rclone.conf',
      stored: loadStoredWebdavRemotes(),
    };
  }

  const existing = loadStoredWebdavRemotes();
  const byName = new Map<string, StoredWebdavRemote>();
  for (const item of existing) {
    byName.set(item.name, item);
  }

  let importedCount = 0;
  for (const r of remotes) {
    if (!isSafeWebdavTransportUrl(r.url)) continue;
    const secretJson = JSON.stringify({
      pass: r.pass || '',
      bearer_token: r.bearer_token || '',
    });
    const encrypted_secret = await encryptSecretPayload(secretJson);
    const prev = byName.get(r.name);
    byName.set(r.name, {
      name: r.name,
      url: r.url,
      vendor: r.vendor,
      user: r.user,
      encrypted_secret,
      accepts_http_requests: prev ? prev.accepts_http_requests : false,
      last_probe_status: prev?.last_probe_status,
    });
    importedCount += 1;
  }

  const stored = Array.from(byName.values());
  saveStoredWebdavRemotes(stored);
  return { ok: true, importedCount, stored };
}

export function updateRemoteAcceptsHttp(name: string, acceptsHttp: boolean): StoredWebdavRemote[] {
  const updated = loadStoredWebdavRemotes().map((r) =>
    r.name === name ? { ...r, accepts_http_requests: acceptsHttp } : r
  );
  saveStoredWebdavRemotes(updated);
  return updated;
}

export function purgeStoredWebdavRemotes(): void {
  saveStoredWebdavRemotes([]);
}

export async function probeWebdavHeadlessHttp(
  remote: StoredWebdavRemote,
  fetchImpl: typeof fetch = fetch
): Promise<{ ok: boolean; corsBlocked: boolean; statusLabel: string }> {
  if (!isSafeWebdavTransportUrl(remote.url)) {
    return {
      ok: false,
      corsBlocked: false,
      statusLabel: 'Blocked: Headless HTTP requires HTTPS or 127.0.0.1 loopback',
    };
  }
  try {
    const res = await fetchImpl(remote.url, { method: 'OPTIONS' });
    if ([200, 204, 207, 401, 405].includes(res.status)) {
      return {
        ok: true,
        corsBlocked: false,
        statusLabel: `Headless HTTP ready (OPTIONS HTTP ${res.status})`,
      };
    }
    const propRes = await fetchImpl(remote.url, {
      method: 'PROPFIND',
      headers: { Depth: '0' },
    });
    if ([200, 204, 207, 401, 405].includes(propRes.status)) {
      return {
        ok: true,
        corsBlocked: false,
        statusLabel: `Headless HTTP ready (PROPFIND HTTP ${propRes.status})`,
      };
    }
    return {
      ok: false,
      corsBlocked: false,
      statusLabel: `Headless HTTP failed (HTTP ${propRes.status})`,
    };
  } catch {
    return {
      ok: false,
      corsBlocked: true,
      statusLabel:
        'Remote blocked browser CORS — keep Accepts HTTP Requests OFF and route via local anyMD server',
    };
  }
}
