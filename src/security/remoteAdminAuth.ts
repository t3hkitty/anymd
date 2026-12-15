import { loadStickyPrefs, saveStickyPrefs } from '../utils/stickyPrefs';
import type { QaLogEntry } from '../utils/qaLogger';

export interface AdminOperator {
  pubkey: string;
  label: string;
  role: 'creator' | 'it_crowd';
  added_at: string;
}

const ADMIN_OPERATORS_KEY = 'anymd_admin_operators_v1';

export const DEFAULT_ADMIN_OPERATORS: AdminOperator[] = [
  {
    pubkey: 'creator-primary-key',
    label: 'Primary Creator',
    role: 'creator',
    added_at: '2026-12-15T00:00:00Z',
  },
];

export function loadAdminOperators(): AdminOperator[] {
  return loadStickyPrefs<AdminOperator[]>(ADMIN_OPERATORS_KEY, DEFAULT_ADMIN_OPERATORS);
}

export function saveAdminOperators(ops: AdminOperator[]): boolean {
  return saveStickyPrefs<AdminOperator[]>(ADMIN_OPERATORS_KEY, ops);
}

export function addAdminOperator(
  actorRole: 'creator' | 'it_crowd',
  op: Omit<AdminOperator, 'added_at'>
): { ok: boolean; error?: string; operators: AdminOperator[] } {
  const current = loadAdminOperators();
  if (actorRole !== 'creator') {
    return { ok: false, error: 'Only a creator keypair can add admin operators.', operators: current };
  }
  if (!op.pubkey.trim()) {
    return { ok: false, error: 'Operator pubkey is required.', operators: current };
  }
  const filtered = current.filter((a) => a.pubkey !== op.pubkey.trim());
  const next: AdminOperator[] = [
    ...filtered,
    { ...op, pubkey: op.pubkey.trim(), added_at: new Date().toISOString() },
  ];
  saveAdminOperators(next);
  return { ok: true, operators: next };
}

export function revokeAdminOperator(
  actorRole: 'creator' | 'it_crowd',
  pubkey: string
): { ok: boolean; error?: string; operators: AdminOperator[] } {
  const current = loadAdminOperators();
  if (actorRole !== 'creator') {
    return { ok: false, error: 'Only a creator keypair can revoke admin operators.', operators: current };
  }
  const target = current.find((a) => a.pubkey === pubkey);
  if (!target) {
    return { ok: false, error: 'Admin operator not found.', operators: current };
  }
  const remainingCreators = current.filter((a) => a.role === 'creator' && a.pubkey !== pubkey);
  if (target.role === 'creator' && remainingCreators.length === 0) {
    return {
      ok: false,
      error: 'Cannot revoke the last remaining creator keypair.',
      operators: current,
    };
  }
  const next = current.filter((a) => a.pubkey !== pubkey);
  saveAdminOperators(next);
  return { ok: true, operators: next };
}

export type AdminLogFilter = 'all' | 'client_failures' | 'schema_yaml' | 'extension_runtime';

export function filterAdminLogs(logs: QaLogEntry[], filter: AdminLogFilter): QaLogEntry[] {
  if (filter === 'all') return logs;
  if (filter === 'client_failures') {
    return logs.filter(
      (l) =>
        l.level === 'warn' ||
        l.level === 'error' ||
        /401|403|5\d\d|forbidden/i.test(l.message)
    );
  }
  if (filter === 'schema_yaml') {
    return logs.filter((l) => /yaml|schema/i.test(`${l.source} ${l.message}`));
  }
  return logs.filter((l) => /ext\.|extension|sandbox/i.test(`${l.source} ${l.message}`));
}

export interface FtsHostIdentity {
  hostname: string;
  os_user: string;
  local_ips: string[];
  fts_completed: boolean;
  captured_at: string;
  fts_claim_token: string;
}

export function captureFtsHostIdentity(
  hostname: string,
  osUser: string,
  localIps: string[]
): FtsHostIdentity {
  const ips = Array.from(new Set(['127.0.0.1', ...localIps.filter(Boolean)]));
  return {
    hostname: hostname.trim() || 'localhost',
    os_user: osUser.trim() || 'local-user',
    local_ips: ips,
    fts_completed: false,
    captured_at: new Date().toISOString(),
    fts_claim_token: `fts-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
  };
}

export function evaluateFtsClaim(input: {
  remoteIp: string;
  providedToken: string;
  pubkey: string;
  ftsState: FtsHostIdentity;
  adminCount: number;
}): {
  ok: boolean;
  statusCode: 200 | 403 | 409;
  error?: string;
  updatedFts?: FtsHostIdentity;
  operator?: AdminOperator;
} {
  const ip = (input.remoteIp || '').trim();
  const isLoopback = ip === '127.0.0.1' || ip === '::1' || ip === 'localhost';
  if (!isLoopback) {
    return {
      ok: false,
      statusCode: 403,
      error: 'First-Time Admin Setup can only be claimed from the local host machine.',
    };
  }
  if (input.ftsState.fts_completed || input.adminCount > 0) {
    return {
      ok: false,
      statusCode: 409,
      error: 'First-Time Admin Setup already completed.',
    };
  }
  if (
    input.ftsState.fts_claim_token &&
    input.providedToken !== input.ftsState.fts_claim_token
  ) {
    return {
      ok: false,
      statusCode: 403,
      error: 'Invalid FTS claim token.',
    };
  }
  const pubkey = (input.pubkey || '').trim() || 'creator-primary-key';
  return {
    ok: true,
    statusCode: 200,
    updatedFts: {
      ...input.ftsState,
      fts_completed: true,
      fts_claim_token: '',
    },
    operator: {
      pubkey,
      label: `Primary Creator (${input.ftsState.hostname})`,
      role: 'creator',
      added_at: new Date().toISOString(),
    },
  };
}

export interface SavedLocalKeypair {
  id: string;
  label: string;
  role: 'creator' | 'it_crowd';
  pubkey: string;
  created_at: string;
}

const SAVED_KEYPAIRS_KEY = 'anymd_saved_local_keypairs_v1';

export function loadSavedLocalKeypairs(): SavedLocalKeypair[] {
  return loadStickyPrefs<SavedLocalKeypair[]>(SAVED_KEYPAIRS_KEY, []);
}

export function saveLocalKeypair(kp: SavedLocalKeypair): SavedLocalKeypair[] {
  const current = loadSavedLocalKeypairs().filter((k) => k.id !== kp.id);
  const next = [kp, ...current];
  saveStickyPrefs(SAVED_KEYPAIRS_KEY, next);
  return next;
}

export function generateAutoOperatorKeypair(
  hostname: string,
  osUser: string,
  role: 'creator' | 'it_crowd' = 'creator'
): SavedLocalKeypair {
  const cleanHost = (hostname || 'localhost').replace(/[^a-zA-Z0-9_-]/g, '-');
  const cleanUser = (osUser || 'operator').replace(/[^a-zA-Z0-9_-]/g, '-');
  const id = `${role}-${cleanHost}-${cleanUser}`;
  const kp: SavedLocalKeypair = {
    id,
    label: `${cleanUser} @ ${cleanHost}`,
    role,
    pubkey: `${id}-${Math.random().toString(36).slice(2, 10)}`,
    created_at: new Date().toISOString(),
  };
  saveLocalKeypair(kp);
  return kp;
}

export function exportKeypairBundleJson(kp: SavedLocalKeypair): string {
  return JSON.stringify({ kind: 'anymd-operator-keypair', version: 1, keypair: kp }, null, 2);
}

export function importKeypairBundleJson(raw: string): SavedLocalKeypair | null {
  try {
    const parsed = JSON.parse(raw) as { keypair?: SavedLocalKeypair };
    if (parsed?.keypair?.id && parsed.keypair.pubkey) {
      saveLocalKeypair(parsed.keypair);
      return parsed.keypair;
    }
    return null;
  } catch {
    return null;
  }
}
