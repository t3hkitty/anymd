import { loadStickyPrefs, saveStickyPrefs } from '../utils/stickyPrefs';
import { logQaEvent } from '../utils/qaLogger';

export type PendingTargetType =
  | 'server_config'
  | 'folder_acl'
  | 'folder_schema'
  | 'admin_registry'
  | 'extension_code';

export interface PendingAdminChange {
  change_id: string;
  target_type: PendingTargetType;
  target_path: string;
  proposed_by_pubkey: string;
  proposed_at: string;
  expires_at: string;
  diff_summary: string;
  before_snapshot: string;
  staged_payload: string;
}

const PENDING_QUEUE_KEY = 'anymd_dual_approval_pending_v1';

export function isDualApprovalRequired(
  activeAdminsCount: number,
  requireDualApproval = true
): boolean {
  if (!requireDualApproval) return false;
  // Solo-admin deadlock safeguard: fall back to single-admin commit when < 2 admins exist
  return activeAdminsCount >= 2;
}

export function listPendingChanges(): PendingAdminChange[] {
  const now = Date.now();
  return loadStickyPrefs<PendingAdminChange[]>(PENDING_QUEUE_KEY, []).filter(
    (c) => new Date(c.expires_at).getTime() > now
  );
}

export function stagePendingChange(input: {
  target_type: PendingTargetType;
  target_path: string;
  proposed_by_pubkey: string;
  diff_summary: string;
  before_snapshot: string;
  staged_payload: string;
}): PendingAdminChange {
  const now = new Date();
  const expires = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const change: PendingAdminChange = {
    change_id: `chg-${now.getTime()}-${Math.random().toString(36).slice(2, 7)}`,
    target_type: input.target_type,
    target_path: input.target_path,
    proposed_by_pubkey: input.proposed_by_pubkey,
    proposed_at: now.toISOString(),
    expires_at: expires.toISOString(),
    diff_summary: input.diff_summary,
    before_snapshot: input.before_snapshot,
    staged_payload: input.staged_payload,
  };
  const next = [...listPendingChanges(), change];
  saveStickyPrefs(PENDING_QUEUE_KEY, next);
  logQaEvent(
    'info',
    'dual-approval',
    `Staged ${change.change_id} (${change.target_type}) by ${change.proposed_by_pubkey}`
  );
  return change;
}

export function approvePendingChange(
  changeId: string,
  approverPubkey: string
): {
  ok: boolean;
  statusCode: 200 | 403 | 404;
  error?: string;
  committed?: PendingAdminChange;
  bakSnapshot?: string;
} {
  const queue = listPendingChanges();
  const target = queue.find((c) => c.change_id === changeId);
  if (!target) {
    return { ok: false, statusCode: 404, error: 'Pending change not found or expired.' };
  }
  if (target.proposed_by_pubkey === approverPubkey) {
    logQaEvent(
      'warn',
      'dual-approval',
      `403 Forbidden: ${approverPubkey} attempted self-approval on ${changeId}`
    );
    return {
      ok: false,
      statusCode: 403,
      error: '403 Forbidden: Dual approval requires a distinct second admin',
    };
  }
  const remaining = queue.filter((c) => c.change_id !== changeId);
  saveStickyPrefs(PENDING_QUEUE_KEY, remaining);
  logQaEvent(
    'info',
    'dual-approval',
    `Committed ${changeId}: proposed_by=${target.proposed_by_pubkey}, approved_by=${approverPubkey}`
  );
  return {
    ok: true,
    statusCode: 200,
    committed: target,
    bakSnapshot: target.before_snapshot,
  };
}

export function rejectPendingChange(
  changeId: string,
  rejectorPubkey: string
): { ok: boolean; removed: boolean } {
  const queue = listPendingChanges();
  const next = queue.filter((c) => c.change_id !== changeId);
  const removed = next.length < queue.length;
  if (removed) {
    saveStickyPrefs(PENDING_QUEUE_KEY, next);
    logQaEvent('info', 'dual-approval', `Rejected ${changeId} by ${rejectorPubkey}`);
  }
  return { ok: true, removed };
}

export function clearPendingChanges(): void {
  saveStickyPrefs(PENDING_QUEUE_KEY, []);
}
