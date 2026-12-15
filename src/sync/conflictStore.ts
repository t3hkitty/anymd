export type ConflictResolutionChoice = 'keep_local' | 'keep_remote' | 'keep_both';

export interface SyncConflictRecord {
  id: string;
  filePath: string;
  localContent: string;
  remoteContent: string;
  localUpdatedAt: string;
  remoteUpdatedAt: string;
  detectedAt: string;
  status: 'pending' | 'resolved';
  resolution?: ConflictResolutionChoice;
}

const CONFLICT_STORAGE_KEY = 'anymd_sync_conflicts_v1';

function readConflicts(): SyncConflictRecord[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(CONFLICT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeConflicts(records: SyncConflictRecord[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(CONFLICT_STORAGE_KEY, JSON.stringify(records));
  } catch {
    // Ignore storage quota / private-mode errors
  }
}

/**
 * Records a sync conflict non-destructively, preserving both local and remote versions.
 */
export function recordConflict(
  input: Omit<SyncConflictRecord, 'id' | 'detectedAt' | 'status'>
): SyncConflictRecord {
  const existing = readConflicts();
  const record: SyncConflictRecord = {
    ...input,
    id: `conflict-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    detectedAt: new Date().toISOString(),
    status: 'pending',
  };
  writeConflicts([...existing, record]);
  return record;
}

export function listPendingConflicts(): SyncConflictRecord[] {
  return readConflicts().filter((r) => r && r.status === 'pending');
}

export function resolveConflict(
  id: string,
  resolution: ConflictResolutionChoice
): SyncConflictRecord | null {
  const records = readConflicts();
  let updated: SyncConflictRecord | null = null;
  const next = records.map((r) => {
    if (r.id === id) {
      updated = { ...r, status: 'resolved', resolution };
      return updated;
    }
    return r;
  });
  writeConflicts(next);
  return updated;
}

export function clearResolvedConflicts(): void {
  const pending = listPendingConflicts();
  writeConflicts(pending);
}
