import { logQaEvent } from '../utils/qaLogger';

export const REGISTERED_WRITERS = new Set<string>([
  'ext.metadata_autofill',
  'ext.entity_linker',
  'ext.feed_ingester',
  'ext.sidecar_writer',
  'ext.diff_guard',
  'ext.text_extractor',
  'ext.yield_calculator',
  'user.manual',
]);

export interface FieldBlameEntry {
  written_by: string;
  marker: string;
  updated_at: string;
  bak: unknown;
  sensitive: boolean;
}

const SENSITIVE_FIELD_RE = /(token|password|secret|apikey|api_key|authorization|ssn|credit_card)/i;

export function formatPacificSerial(date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  const hh = get('hour') === '24' ? '00' : get('hour');
  return `${get('year')}${get('month')}${get('day')}-${hh}${get('minute')}`;
}

export function assertValidWriterId(writerId: string): void {
  if (!writerId || !REGISTERED_WRITERS.has(writerId)) {
    logQaEvent('error', 'ext.diff_guard', `Rejected unregistered or missing writerId: "${writerId}"`);
    throw new Error(`Unregistered or missing writerId: "${writerId}"`);
  }
}

export function stampFieldBlame(
  prevMeta: Record<string, unknown>,
  nextMeta: Record<string, unknown>,
  writerId: string,
  updatedAt = formatPacificSerial()
): Record<string, unknown> {
  assertValidWriterId(writerId);

  const prevLastUpdated =
    prevMeta.last_updated && typeof prevMeta.last_updated === 'object'
      ? (prevMeta.last_updated as Record<string, unknown>)
      : {};
  const prevByExt =
    prevLastUpdated.by_extension && typeof prevLastUpdated.by_extension === 'object'
      ? { ...(prevLastUpdated.by_extension as Record<string, string>) }
      : {};
  const prevFields =
    prevLastUpdated.fields && typeof prevLastUpdated.fields === 'object'
      ? { ...(prevLastUpdated.fields as Record<string, FieldBlameEntry>) }
      : {};

  const nextFields: Record<string, FieldBlameEntry> = { ...prevFields };

  for (const [key, val] of Object.entries(nextMeta)) {
    if (key === 'plugin_meta' || key === 'last_updated' || key === 'access') continue;
    const prevVal = prevMeta[key];
    if (JSON.stringify(prevVal) !== JSON.stringify(val)) {
      nextFields[key] = {
        written_by: writerId,
        marker: `@anymd:${writerId}`,
        updated_at: updatedAt,
        bak: prevVal ?? null,
        sensitive: SENSITIVE_FIELD_RE.test(key),
      };
    }
  }

  prevByExt[writerId] = updatedAt;

  const existingPluginMeta =
    nextMeta.plugin_meta && typeof nextMeta.plugin_meta === 'object'
      ? { ...(nextMeta.plugin_meta as Record<string, unknown>) }
      : {};
  existingPluginMeta.diff_guard = {
    fields: nextFields,
  };

  // Order keys: access first (if present), body keys, plugin_meta, last_updated last
  const ordered: Record<string, unknown> = {};
  if ('access' in nextMeta) {
    ordered.access = nextMeta.access;
  }
  for (const [k, v] of Object.entries(nextMeta)) {
    if (k === 'access' || k === 'plugin_meta' || k === 'last_updated') continue;
    ordered[k] = v;
  }
  ordered.plugin_meta = existingPluginMeta;
  ordered.last_updated = {
    at: updatedAt,
    by: `@anymd:${writerId}`,
    by_extension: prevByExt,
    fields: nextFields,
  };

  return ordered;
}

export function getFieldsByWriter(
  meta: Record<string, unknown>,
  writerId: string
): string[] {
  const lastUpdated =
    meta.last_updated && typeof meta.last_updated === 'object'
      ? (meta.last_updated as Record<string, unknown>)
      : null;
  const fields =
    lastUpdated?.fields && typeof lastUpdated.fields === 'object'
      ? (lastUpdated.fields as Record<string, FieldBlameEntry>)
      : {};
  return Object.entries(fields)
    .filter(([, entry]) => entry?.written_by === writerId)
    .map(([field]) => field);
}

export function getFieldBlame(
  meta: Record<string, unknown>,
  fieldPath: string
): FieldBlameEntry | null {
  const lastUpdated =
    meta.last_updated && typeof meta.last_updated === 'object'
      ? (meta.last_updated as Record<string, unknown>)
      : null;
  const fields =
    lastUpdated?.fields && typeof lastUpdated.fields === 'object'
      ? (lastUpdated.fields as Record<string, FieldBlameEntry>)
      : {};
  return fields[fieldPath] ?? null;
}

export function restoreFieldFromBak(
  meta: Record<string, unknown>,
  fieldPath: string
): Record<string, unknown> {
  const blame = getFieldBlame(meta, fieldPath);
  if (!blame) return meta;
  const next = { ...meta };
  if (blame.bak === null || blame.bak === undefined) {
    delete next[fieldPath];
  } else {
    next[fieldPath] = blame.bak;
  }
  return next;
}
