/**
 * AnyMD Deterministic Record & Cell Addressing (`recordAddress.ts`)
 *
 * Unifies SQL primary/composite key addressing, MS Access record bookmarks,
 * and Spreadsheet A1 / range addressing into a single local-only URI scheme:
 * - `anymd://<vault>/<relPath>#<serialId>@<field>`
 * - Short addresses: `@row:12`, `@id:20261219-0953`, `C3`, `B2:D10`
 * - Strict path traversal & prototype-key protection
 */

export interface ParsedRecordAddress {
  kind: 'uri' | 'row' | 'id' | 'cell' | 'range';
  raw: string;
  vault?: string;
  relPath?: string;
  serialId?: string;
  field?: string;
  rowIndex?: number; // 0-based
  colIndex?: number; // 0-based
  rangeEndRow?: number; // 0-based
  rangeEndCol?: number; // 0-based
}

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function isSafeFieldName(field: string): boolean {
  if (!field || typeof field !== 'string') return false;
  return !UNSAFE_KEYS.has(field.toLowerCase()) && /^[A-Za-z0-9_.-]+$/.test(field);
}

/**
 * Converts a spreadsheet column label ("A", "B", ..., "Z", "AA") to 0-based index.
 */
export function colLabelToIndex(label: string): number {
  const up = (label || '').trim().toUpperCase();
  if (!/^[A-Z]+$/.test(up)) return -1;
  let idx = 0;
  for (let i = 0; i < up.length; i++) {
    idx = idx * 26 + (up.charCodeAt(i) - 64);
  }
  return idx - 1;
}

/**
 * Converts a 0-based column index to spreadsheet column label (0 -> "A", 25 -> "Z", 26 -> "AA").
 */
export function indexToColLabel(index: number): string {
  if (!Number.isFinite(index) || index < 0) return 'A';
  let n = Math.floor(index) + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/**
 * Formats a canonical `anymd://` URI address for a record or specific field.
 */
export function formatRecordUri(parts: {
  vault: string;
  relPath: string;
  serialId?: string;
  field?: string;
}): string {
  const vault = encodeURIComponent((parts.vault || 'local').trim());
  const cleanPath = (parts.relPath || '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .split('/')
    .filter((seg) => seg.length > 0 && seg !== '.' && seg !== '..')
    .map((seg) => encodeURIComponent(seg))
    .join('/');

  let uri = `anymd://${vault}/${cleanPath}`;
  if (parts.serialId) {
    uri += `#${encodeURIComponent(parts.serialId)}`;
  }
  if (parts.field && isSafeFieldName(parts.field)) {
    uri += `@${encodeURIComponent(parts.field)}`;
  }
  return uri;
}

/**
 * Formats a spreadsheet A1 cell address from 0-based row and column indices.
 */
export function formatCellAddress(rowIndex: number, colIndex: number): string {
  const safeRow = Math.max(0, Math.floor(rowIndex));
  return `${indexToColLabel(colIndex)}${safeRow + 1}`;
}

/**
 * Parses any AnyMD address format (`anymd://...`, `@row:N`, `@id:...`, `C3`, `B2:D10`).
 * Rejects path traversal (`..`) and unsafe field identifiers.
 */
export function parseRecordAddress(rawInput: string): ParsedRecordAddress | null {
  const raw = (rawInput || '').trim();
  if (!raw) return null;

  // anymd://<vault>/<path>[#<serialId>][@<field>] or vaultr://<volume>/<path>[#<serialId>][@<field>]
  const uriPrefixMatch = raw.match(/^(anymd|vaultr):\/\//i);
  if (uriPrefixMatch) {
    const rest = raw
      .slice(uriPrefixMatch[0].length)
      .replace(/\\/g, '/')
      .replace(/\/{2,}/g, '/')
      .replace(/^\/+/, '');
    const slashIdx = rest.indexOf('/');
    if (slashIdx <= 0) return null;
    const vault = decodeURIComponent(rest.slice(0, slashIdx));
    let tail = rest.slice(slashIdx + 1);

    let field: string | undefined;
    const atIdx = tail.lastIndexOf('@');
    if (atIdx !== -1) {
      const candidate = decodeURIComponent(tail.slice(atIdx + 1));
      if (!isSafeFieldName(candidate)) return null;
      field = candidate;
      tail = tail.slice(0, atIdx);
    }

    let serialId: string | undefined;
    const hashIdx = tail.indexOf('#');
    if (hashIdx !== -1) {
      serialId = decodeURIComponent(tail.slice(hashIdx + 1));
      tail = tail.slice(0, hashIdx);
    }

    const segments = tail
      .split('/')
      .map((s) => decodeURIComponent(s))
      .filter((s) => s.length > 0);
    if (segments.some((s) => s === '..' || s === '.')) return null;

    return {
      kind: 'uri',
      raw,
      vault,
      relPath: segments.join('/'),
      serialId,
      field,
    };
  }

  // @row:12 (1-based user-facing)
  const rowMatch = raw.match(/^@row:(\d+)$/i);
  if (rowMatch) {
    const rowNum = Number(rowMatch[1]);
    if (rowNum < 1) return null;
    return { kind: 'row', raw, rowIndex: rowNum - 1 };
  }

  // @id:20261219-0953
  const idMatch = raw.match(/^@id:([A-Za-z0-9_.:-]+)$/);
  if (idMatch) {
    return { kind: 'id', raw, serialId: idMatch[1] };
  }

  // Spreadsheet range B2:D10
  const rangeMatch = raw.toUpperCase().match(/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/);
  if (rangeMatch) {
    const c1 = colLabelToIndex(rangeMatch[1]);
    const r1 = Number(rangeMatch[2]) - 1;
    const c2 = colLabelToIndex(rangeMatch[3]);
    const r2 = Number(rangeMatch[4]) - 1;
    if (r1 < 0 || r2 < 0 || c1 < 0 || c2 < 0) return null;
    return {
      kind: 'range',
      raw,
      colIndex: Math.min(c1, c2),
      rowIndex: Math.min(r1, r2),
      rangeEndCol: Math.max(c1, c2),
      rangeEndRow: Math.max(r1, r2),
    };
  }

  // Single spreadsheet cell C3
  const cellMatch = raw.toUpperCase().match(/^([A-Z]+)(\d+)$/);
  if (cellMatch) {
    const c = colLabelToIndex(cellMatch[1]);
    const r = Number(cellMatch[2]) - 1;
    if (r < 0 || c < 0) return null;
    return { kind: 'cell', raw, colIndex: c, rowIndex: r };
  }

  return null;
}

/**
 * Resolves a cell or range address against a 2D table of records + ordered column names.
 */
export function resolveTableAddress<T extends Record<string, unknown>>(
  address: string,
  rows: T[],
  columns: string[]
): { ok: true; values: unknown[][]; matchedRows: T[] } | { ok: false; error: string } {
  const parsed = parseRecordAddress(address);
  if (!parsed) return { ok: false, error: `Invalid address: "${address}"` };

  if (parsed.kind === 'row') {
    const row = rows[parsed.rowIndex ?? -1];
    if (!row) return { ok: false, error: `Row out of bounds: ${address}` };
    return {
      ok: true,
      values: [columns.map((c) => row[c])],
      matchedRows: [row],
    };
  }

  if (parsed.kind === 'id') {
    const found = rows.find(
      (r) => String(r.id ?? r.created_pt ?? '') === parsed.serialId
    );
    if (!found) return { ok: false, error: `Record ID not found: ${parsed.serialId}` };
    return {
      ok: true,
      values: [columns.map((c) => found[c])],
      matchedRows: [found],
    };
  }

  if (parsed.kind === 'cell') {
    const row = rows[parsed.rowIndex ?? -1];
    const col = columns[parsed.colIndex ?? -1];
    if (!row || !col) return { ok: false, error: `Cell out of bounds: ${address}` };
    return { ok: true, values: [[row[col]]], matchedRows: [row] };
  }

  if (parsed.kind === 'range') {
    const rStart = parsed.rowIndex ?? 0;
    const rEnd = Math.min(rows.length - 1, parsed.rangeEndRow ?? rStart);
    const cStart = parsed.colIndex ?? 0;
    const cEnd = Math.min(columns.length - 1, parsed.rangeEndCol ?? cStart);
    if (rStart > rEnd || cStart > cEnd) {
      return { ok: false, error: `Range out of bounds: ${address}` };
    }
    const values: unknown[][] = [];
    const matchedRows: T[] = [];
    for (let r = rStart; r <= rEnd; r++) {
      const row = rows[r];
      matchedRows.push(row);
      const line: unknown[] = [];
      for (let c = cStart; c <= cEnd; c++) {
        line.push(row[columns[c]]);
      }
      values.push(line);
    }
    return { ok: true, values, matchedRows };
  }

  if (parsed.kind === 'uri') {
    const found = rows.find((r) => {
      const rp = String(r.relPath ?? r.relativePath ?? r.filename ?? '');
      if (parsed.serialId && String(r.id ?? r.created_pt ?? '') === parsed.serialId) return true;
      return parsed.relPath ? rp === parsed.relPath || rp.endsWith(`/${parsed.relPath}`) : false;
    });
    if (!found) return { ok: false, error: `URI target not found: ${address}` };
    if (parsed.field) {
      return { ok: true, values: [[found[parsed.field]]], matchedRows: [found] };
    }
    return { ok: true, values: [columns.map((c) => found[c])], matchedRows: [found] };
  }

  return { ok: false, error: `Unsupported address kind: ${parsed.kind}` };
}
