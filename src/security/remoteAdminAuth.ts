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
