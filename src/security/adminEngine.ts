/**
 * AnyMD Admin Control Plane (`adminEngine.ts`)
 *
 * Inspired by Oracle Enterprise Manager / `ANALYZE TABLE`, MS Access validation rules,
 * and SQLite `CHECK`/`UNIQUE`/`NOT NULL` constraints — 100% local-only:
 * - Declarative schema constraint validation (`required`, `type`, `min`, `max`, `pattern`, `enum`, `unique`)
 * - Dry-run batch schema migration planner (diff preview + `.bak` snapshot semantics)
 * - Hash-chained tamper-evident audit log (every entry commits `prevHash` -> `entryHash`)
 * - Vault health diagnostics, shard skew advisory & Pillar V-safe duplicate detector
 */

import { deterministicDigest } from '../core/fractalIndex';
import { isProtectedRenditionPair } from '../utils/zettelSerial';
import { isSafeFieldName } from '../core/recordAddress';

export type FieldTypeConstraint = 'string' | 'number' | 'boolean' | 'array' | 'date';

export interface FieldConstraintRule {
  field: string;
  required?: boolean;
  type?: FieldTypeConstraint;
  min?: number;
  max?: number;
  pattern?: string;
  enumValues?: string[];
  unique?: boolean;
  message?: string;
}

export interface ValidationViolation {
  recordId: string;
  field: string;
  rule: string;
  message: string;
}

export interface ValidationReport {
  valid: boolean;
  totalChecked: number;
  violations: ValidationViolation[];
}

export function validateRecordsAgainstConstraints(
  records: Array<Record<string, unknown>>,
  rules: FieldConstraintRule[]
): ValidationReport {
  const violations: ValidationViolation[] = [];
  const uniqueSeen = new Map<string, Set<string>>();

  for (const rule of rules) {
    if (rule.unique) uniqueSeen.set(rule.field, new Set());
  }

  for (let i = 0; i < records.length; i++) {
    const rec = records[i];
    const recId = String(rec.id ?? rec.relativePath ?? `row-${i + 1}`);

    for (const rule of rules) {
      if (!isSafeFieldName(rule.field)) continue;
      const val = rec[rule.field];
      const isEmpty = val === undefined || val === null || val === '';

      if (rule.required && isEmpty) {
        violations.push({
          recordId: recId,
          field: rule.field,
          rule: 'required',
          message: rule.message ?? `Field "${rule.field}" is required`,
        });
        continue;
      }

      if (isEmpty) continue;

      if (rule.type) {
        const okType =
          (rule.type === 'string' && typeof val === 'string') ||
          (rule.type === 'number' && typeof val === 'number' && Number.isFinite(val)) ||
          (rule.type === 'boolean' && typeof val === 'boolean') ||
          (rule.type === 'array' && Array.isArray(val)) ||
          (rule.type === 'date' && !Number.isNaN(Date.parse(String(val))));
        if (!okType) {
          violations.push({
            recordId: recId,
            field: rule.field,
            rule: `type:${rule.type}`,
            message: rule.message ?? `Field "${rule.field}" must be of type ${rule.type}`,
          });
        }
      }

      if (typeof val === 'number') {
        if (rule.min !== undefined && val < rule.min) {
          violations.push({
            recordId: recId,
            field: rule.field,
            rule: `min:${rule.min}`,
            message: rule.message ?? `Field "${rule.field}" (${val}) is below min ${rule.min}`,
          });
        }
        if (rule.max !== undefined && val > rule.max) {
          violations.push({
            recordId: recId,
            field: rule.field,
            rule: `max:${rule.max}`,
            message: rule.message ?? `Field "${rule.field}" (${val}) exceeds max ${rule.max}`,
          });
        }
      }

      if (typeof val === 'string') {
        if (rule.min !== undefined && val.length < rule.min) {
          violations.push({
            recordId: recId,
            field: rule.field,
            rule: `minLength:${rule.min}`,
            message: rule.message ?? `Field "${rule.field}" length < ${rule.min}`,
          });
        }
        if (rule.max !== undefined && val.length > rule.max) {
          violations.push({
            recordId: recId,
            field: rule.field,
            rule: `maxLength:${rule.max}`,
            message: rule.message ?? `Field "${rule.field}" length > ${rule.max}`,
          });
        }
        if (rule.pattern) {
          const re = new RegExp(rule.pattern);
          if (!re.test(val)) {
            violations.push({
              recordId: recId,
              field: rule.field,
              rule: `pattern:${rule.pattern}`,
              message: rule.message ?? `Field "${rule.field}" does not match pattern ${rule.pattern}`,
            });
          }
        }
      }

      if (rule.enumValues && rule.enumValues.length > 0) {
        if (!rule.enumValues.includes(String(val))) {
          violations.push({
            recordId: recId,
            field: rule.field,
            rule: 'enum',
            message:
              rule.message ??
              `Field "${rule.field}" value "${String(val)}" must be one of: ${rule.enumValues.join(', ')}`,
          });
        }
      }

      if (rule.unique) {
        const key = String(val);
        const bucket = uniqueSeen.get(rule.field)!;
        if (bucket.has(key)) {
          violations.push({
            recordId: recId,
            field: rule.field,
            rule: 'unique',
            message: rule.message ?? `Duplicate value "${key}" for unique field "${rule.field}"`,
          });
        } else {
          bucket.add(key);
        }
      }
    }
  }

  return {
    valid: violations.length === 0,
    totalChecked: records.length,
    violations,
  };
}

export interface MigrationPlan {
  dryRun: boolean;
  renameFields?: Record<string, string>;
  setDefaults?: Record<string, unknown>;
  dropFields?: string[];
}

export interface MigrationResult {
  dryRun: boolean;
  affectedRecords: number;
  diffs: Array<{ recordId: string; changes: string[] }>;
  migratedRecords: Array<Record<string, unknown>>;
}

/**
 * Dry-run-first schema migration planner. Never mutates input records.
 */
export function planOrApplyMigration(
  records: Array<Record<string, unknown>>,
  plan: MigrationPlan
): MigrationResult {
  const diffs: Array<{ recordId: string; changes: string[] }> = [];
  const migratedRecords: Array<Record<string, unknown>> = [];

  for (let i = 0; i < records.length; i++) {
    const src = records[i];
    const next: Record<string, unknown> = { ...src };
    const changes: string[] = [];
    const recId = String(src.id ?? src.relativePath ?? `row-${i + 1}`);

    for (const [from, to] of Object.entries(plan.renameFields ?? {})) {
      if (isSafeFieldName(from) && isSafeFieldName(to) && Object.prototype.hasOwnProperty.call(next, from)) {
        next[to] = next[from];
        delete next[from];
        changes.push(`rename ${from} -> ${to}`);
      }
    }

    for (const [k, defVal] of Object.entries(plan.setDefaults ?? {})) {
      if (isSafeFieldName(k) && (next[k] === undefined || next[k] === null || next[k] === '')) {
        next[k] = defVal;
        changes.push(`default ${k} = ${JSON.stringify(defVal)}`);
      }
    }

    for (const drop of plan.dropFields ?? []) {
      if (isSafeFieldName(drop) && Object.prototype.hasOwnProperty.call(next, drop)) {
        delete next[drop];
        changes.push(`drop ${drop}`);
      }
    }

    if (changes.length > 0) diffs.push({ recordId: recId, changes });
    migratedRecords.push(next);
  }

  return {
    dryRun: plan.dryRun,
    affectedRecords: diffs.length,
    diffs,
    migratedRecords: plan.dryRun ? records : migratedRecords,
  };
}

export interface AuditChainEntry {
  index: number;
  ts: string;
  actor: string;
  action: string;
  target: string;
  detail: string;
  prevHash: string;
  entryHash: string;
}

const REDACT_SECRET_RE = /(password|token|secret|api[_-]?key|pin|bearer)\s*[:=]\s*\S+/gi;

function scrubDetail(raw: string): string {
  return (raw || '').replace(REDACT_SECRET_RE, '$1=[REDACTED]');
}

/**
 * Tamper-evident hash-chained local audit log (zero network dependencies).
 */
export class TamperEvidentAuditLog {
  private entries: AuditChainEntry[] = [];

  public record(input: {
    actor: string;
    action: string;
    target: string;
    detail?: string;
  }): AuditChainEntry {
    const prevHash =
      this.entries.length > 0 ? this.entries[this.entries.length - 1].entryHash : 'GENESIS';
    const index = this.entries.length + 1;
    const ts = new Date().toISOString();
    const detail = scrubDetail(input.detail ?? '');
    const entryHash = deterministicDigest(
      `${prevHash}|${index}|${ts}|${input.actor}|${input.action}|${input.target}|${detail}`
    );
    const entry: AuditChainEntry = {
      index,
      ts,
      actor: input.actor,
      action: input.action,
      target: input.target,
      detail,
      prevHash,
      entryHash,
    };
    this.entries.push(entry);
    return entry;
  }

  public verify(): { valid: boolean; brokenAtIndex?: number; checkedCount: number } {
    let prevHash = 'GENESIS';
    for (const e of this.entries) {
      if (e.prevHash !== prevHash) {
        return { valid: false, brokenAtIndex: e.index, checkedCount: this.entries.length };
      }
      const expected = deterministicDigest(
        `${prevHash}|${e.index}|${e.ts}|${e.actor}|${e.action}|${e.target}|${e.detail}`
      );
      if (e.entryHash !== expected) {
        return { valid: false, brokenAtIndex: e.index, checkedCount: this.entries.length };
      }
      prevHash = e.entryHash;
    }
    return { valid: true, checkedCount: this.entries.length };
  }

  public list(): AuditChainEntry[] {
    return [...this.entries];
  }
}

export interface VaultHealthReport {
  totalRecords: number;
  totalBytes: number;
  duplicateGroups: Array<{ checksum: string; paths: string[] }>;
  protectedRenditionPairs: Array<[string, string]>;
  missingTitleCount: number;
  missingTagsCount: number;
  vacuumRecommended: boolean;
  recommendations: string[];
}

/**
 * Generates an Oracle/SQLite-style health & storage optimization report,
 * strictly honoring Pillar V rendition immunity (never flags master+thumb or .md+.epub as dupes).
 */
export function analyzeVaultHealth(
  records: Array<{ path: string; checksum: string; sizeBytes: number; title?: string; tags?: string[] }>
): VaultHealthReport {
  const byHash = new Map<string, string[]>();
  let totalBytes = 0;
  let missingTitleCount = 0;
  let missingTagsCount = 0;

  for (const r of records) {
    totalBytes += Math.max(0, r.sizeBytes || 0);
    if (!r.title || !r.title.trim()) missingTitleCount += 1;
    if (!r.tags || r.tags.length === 0) missingTagsCount += 1;
    if (r.checksum) {
      const list = byHash.get(r.checksum) ?? [];
      list.push(r.path);
      byHash.set(r.checksum, list);
    }
  }

  const duplicateGroups: Array<{ checksum: string; paths: string[] }> = [];
  const protectedRenditionPairs: Array<[string, string]> = [];

  for (const [checksum, paths] of byHash.entries()) {
    if (paths.length <= 1) continue;
    let allProtected = true;
    for (let i = 0; i < paths.length; i++) {
      for (let j = i + 1; j < paths.length; j++) {
        if (isProtectedRenditionPair(paths[i], paths[j])) {
          protectedRenditionPairs.push([paths[i], paths[j]]);
        } else {
          allProtected = false;
        }
      }
    }
    if (!allProtected) {
      duplicateGroups.push({ checksum, paths });
    }
  }

  const recommendations: string[] = [];
  if (duplicateGroups.length > 0) {
    recommendations.push(`Review ${duplicateGroups.length} true duplicate group(s) (Pillar V pairs excluded).`);
  }
  if (missingTitleCount > 0) {
    recommendations.push(`Backfill titles on ${missingTitleCount} record(s) via metadata autofill.`);
  }
  if (missingTagsCount > 0) {
    recommendations.push(`Add tags to ${missingTagsCount} untagged record(s) to improve fractal shard balance.`);
  }

  const vacuumRecommended = duplicateGroups.length > 0 || records.length >= 500;
  if (vacuumRecommended) {
    recommendations.push('Run fractal shard compaction to rebalance Hilbert leaf buckets.');
  }

  return {
    totalRecords: records.length,
    totalBytes,
    duplicateGroups,
    protectedRenditionPairs,
    missingTitleCount,
    missingTagsCount,
    vacuumRecommended,
    recommendations,
  };
}
