import { loadStickyPrefs, saveStickyPrefs } from './stickyPrefs';

export type QaLogLevel = 'info' | 'warn' | 'error';
export type LogCategory = 'access' | 'microlog' | 'permission' | 'qa';

export interface ClientInfo {
  fingerprint?: string;
  label?: string;
  plugin_id?: string;
  extension_id?: string;
}

export interface QaLogEntry {
  ts: string;
  level: QaLogLevel;
  category?: LogCategory;
  source: string;
  message: string;
  ip?: string;
  client_info?: ClientInfo;
  data?: Record<string, unknown>;
}

export const QA_LOGS_KEY = 'anymd_qa_logs_v1';
export const MICROLOGGING_KEY = 'anymd_micrologging_enabled_v1';
const MAX_QA_LOGS = 500;

export function loadMicrologgingEnabled(): boolean {
  return loadStickyPrefs<boolean>(MICROLOGGING_KEY, false);
}

export function saveMicrologgingEnabled(enabled: boolean): boolean {
  return saveStickyPrefs<boolean>(MICROLOGGING_KEY, enabled);
}
const SENSITIVE_KEY_RE = /(token|password|secret|apikey|api_key|authorization)/i;

function redactData(obj?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!obj) return undefined;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (SENSITIVE_KEY_RE.test(k)) {
      out[k] = '[REDACTED]';
    } else if (v && typeof v === 'object' && !Array.isArray(v)) {
      out[k] = redactData(v as Record<string, unknown>);
    } else {
      out[k] = v;
    }
  }
  return out;
}

export function getQaLogs(): QaLogEntry[] {
  return loadStickyPrefs<QaLogEntry[]>(QA_LOGS_KEY, []);
}

export function logQaEvent(
  level: QaLogLevel,
  source: string,
  message: string,
  data?: Record<string, unknown>,
  meta?: { category?: LogCategory; ip?: string; client_info?: ClientInfo }
): QaLogEntry {
  const entry: QaLogEntry = {
    ts: new Date().toISOString(),
    level,
    category: meta?.category ?? 'qa',
    source,
    message,
    ip: meta?.ip,
    client_info: meta?.client_info,
    data: redactData(data),
  };
  const next = [...getQaLogs(), entry].slice(-MAX_QA_LOGS);
  saveStickyPrefs<QaLogEntry[]>(QA_LOGS_KEY, next);
  return entry;
}

export function logAccessEvent(
  source: string,
  message: string,
  opts: { ip?: string; client_info?: ClientInfo; data?: Record<string, unknown> } = {}
): QaLogEntry {
  return logQaEvent('info', source, message, opts.data, {
    category: 'access',
    ip: opts.ip ?? 'local-ui',
    client_info: opts.client_info ?? { label: 'anymd-ui' },
  });
}

export function logMicroEvent(
  source: string,
  fieldPath: string,
  message: string,
  opts: { ip?: string; client_info?: ClientInfo; data?: Record<string, unknown> } = {}
): QaLogEntry | null {
  if (!loadMicrologgingEnabled()) return null;
  return logQaEvent(
    'info',
    source,
    `${fieldPath}: ${message}`,
    opts.data,
    {
      category: 'microlog',
      ip: opts.ip ?? 'local-ui',
      client_info: opts.client_info,
    }
  );
}

export function purgeMicrologsOnly(): number {
  const current = getQaLogs();
  const kept = current.filter((e) => e.category !== 'microlog');
  saveStickyPrefs<QaLogEntry[]>(QA_LOGS_KEY, kept);
  return current.length - kept.length;
}

export function purgeLogsBefore(cutoffMs: number): number {
  const current = getQaLogs();
  const kept = current.filter((e) => {
    const t = Date.parse(e.ts);
    return Number.isNaN(t) || t >= cutoffMs;
  });
  saveStickyPrefs<QaLogEntry[]>(QA_LOGS_KEY, kept);
  return current.length - kept.length;
}

export function purgeAllLogsWithAudit(
  ip = 'local-ui',
  clientInfo: ClientInfo = { label: 'anymd-ui' }
): QaLogEntry {
  const audit: QaLogEntry = {
    ts: new Date().toISOString(),
    level: 'warn',
    category: 'access',
    source: 'qaLogger',
    message: '[LOG-PURGED] All logs purged by admin',
    ip,
    client_info: clientInfo,
  };
  saveStickyPrefs<QaLogEntry[]>(QA_LOGS_KEY, [audit]);
  return audit;
}

export function clearQaLogs(): void {
  saveStickyPrefs<QaLogEntry[]>(QA_LOGS_KEY, []);
}

export function formatQaLogsAsText(): string {
  return getQaLogs()
    .map((e) => {
      const extra = e.data ? ` ${JSON.stringify(e.data)}` : '';
      return `[${e.ts}] [${e.level.toUpperCase()}] [${e.source}] ${e.message}${extra}`;
    })
    .join('\n');
}
