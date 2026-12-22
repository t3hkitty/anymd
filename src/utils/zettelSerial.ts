const RENDITION_SUFFIX_RE = /(_thumb|_preview|_print|_300dpi|_web|_export|@2x)$/i;
const MASTER_EXTS = new Set(['.kra', '.psd', '.clip', '.afdesign', '.rnote', '.svg', '.eps', '.ai', '.excalidrawlib']);

/**
 * Formats a Date into canonical Pacific Time (America/Los_Angeles) `YYYYMMDD-HHMM`.
 */
export function formatPacificSerial(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);

  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  return `${map.year}${map.month}${map.day}-${map.hour}${map.minute}`;
}

/**
 * Validates a `YYYYMMDD-HHMM` Pacific Time anchor against real calendar dates and 24-hour times.
 */
export function isValidSerialAnchor(serial: string): boolean {
  if (!serial || typeof serial !== 'string') return false;
  const m = serial.match(/^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})$/);
  if (!m) return false;

  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hour = Number(m[4]);
  const minute = Number(m[5]);

  if (month < 1 || month > 12) return false;
  if (hour < 0 || hour > 23) return false;
  if (minute < 0 || minute > 59) return false;

  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return day >= 1 && day <= daysInMonth;
}

/**
 * Allocates a deterministic `id` from a `created_pt` anchor, appending `-001`, `-002`, ...
 * on same-minute collisions without mutating `created_pt`.
 */
export function allocateSerialId(anchor: string, existingIds: string[]): string {
  const safeExisting = new Set(Array.isArray(existingIds) ? existingIds : []);
  if (!safeExisting.has(anchor)) return anchor;

  let counter = 1;
  while (counter < 1000) {
    const candidate = `${anchor}-${String(counter).padStart(3, '0')}`;
    if (!safeExisting.has(candidate)) return candidate;
    counter++;
  }
  return `${anchor}-${Date.now()}`;
}

/**
 * Pillar V stem-grouped rendition normalization: strips extension and rendition suffixes
 * (`_thumb`, `_preview`, `_print`, `_300dpi`, `_web`, `_export`, `@2x`).
 */
export function normalizeAssetStem(filename: string): string {
  if (!filename || typeof filename !== 'string') return '';
  const base = filename.split(/[\\/]/).pop() ?? filename;
  const dotIdx = base.lastIndexOf('.');
  const withoutExt = dotIdx > 0 ? base.slice(0, dotIdx) : base;
  return withoutExt.replace(RENDITION_SUFFIX_RE, '');
}

/**
 * Returns true if two filenames belong to the same Pillar V rendition family
 * (e.g. `.kra`/`.psd`/`.svg` master + `_thumb.webp`, or `.md` + `.epub` sister rendition).
 */
export function isProtectedRenditionPair(fileA: string, fileB: string): boolean {
  const stemA = normalizeAssetStem(fileA);
  const stemB = normalizeAssetStem(fileB);
  if (!stemA || stemA !== stemB) return false;

  const extA = (fileA.match(/\.[^.]+$/)?.[0] ?? '').toLowerCase();
  const extB = (fileB.match(/\.[^.]+$/)?.[0] ?? '').toLowerCase();

  if (MASTER_EXTS.has(extA) || MASTER_EXTS.has(extB)) return true;
  if ((extA === '.md' && extB === '.epub') || (extA === '.epub' && extB === '.md')) {
    return true;
  }
  return false;
}
