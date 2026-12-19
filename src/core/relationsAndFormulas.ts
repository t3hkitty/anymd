/**
 * AnyMD Relational Graph, Joins, Backlinks & Sandboxed Formulas (`relationsAndFormulas.ts`)
 *
 * Inspired by MS Access relationships/referential integrity, SQLite FOREIGN KEY / JOIN,
 * and spreadsheet formulas — 100% local-only with zero `eval()` / `new Function()`:
 * - Reverse `[[wikilink]]` and foreign-key (`parent_id`, `related_ids`) backlink index
 * - Referential integrity checker (orphan FKs, broken wikilinks, hierarchy cycles)
 * - In-memory INNER / LEFT JOIN between any two record collections
 * - Safe recursive-descent formula evaluator (`=SUM(...)`, `=IF(...)`, `=CONCAT(...)`,
 *   `=UPPER(...)`, `=LOWER(...)`, `=LEN(...)`, `=AVG(...)`, `=MIN(...)`, `=MAX(...)`,
 *   `=COALESCE(...)`, arithmetic `+ - * /`) with custom extension UDF support
 */

import { isSafeFieldName } from './recordAddress';

export interface LinkableRecord {
  id: string;
  title: string;
  body?: string;
  parent_id?: string | null;
  related_ids?: string[];
  [key: string]: unknown;
}

export interface IntegrityIssue {
  kind: 'orphan_parent' | 'broken_related_id' | 'broken_wikilink' | 'hierarchy_cycle';
  recordId: string;
  target: string;
  message: string;
}

export interface RelationGraph {
  /** targetId -> sourceIds that reference it */
  backlinks: Record<string, string[]>;
  /** sourceId -> targetIds it references */
  forwardLinks: Record<string, string[]>;
  issues: IntegrityIssue[];
}

const WIKILINK_RE = /\[\[([^\]|#]+)(?:\|[^\]]+)?\]\]/g;

export function extractWikiLinks(text: string): string[] {
  if (!text) return [];
  const links: string[] = [];
  WIKILINK_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = WIKILINK_RE.exec(text)) !== null) {
    const clean = m[1].trim();
    if (clean) links.push(clean);
  }
  return Array.from(new Set(links));
}

/**
 * Builds an O(n) forward/reverse backlink graph and checks referential integrity.
 */
export function buildRelationGraph(records: LinkableRecord[]): RelationGraph {
  const byId = new Set<string>();
  const titleToId = new Map<string, string>();

  for (const r of records) {
    byId.add(r.id);
    if (r.title) titleToId.set(r.title.trim().toLowerCase(), r.id);
  }

  const backlinksMap = new Map<string, Set<string>>();
  const forwardMap = new Map<string, Set<string>>();
  const issues: IntegrityIssue[] = [];

  const addEdge = (from: string, to: string) => {
    if (!forwardMap.has(from)) forwardMap.set(from, new Set());
    forwardMap.get(from)!.add(to);
    if (!backlinksMap.has(to)) backlinksMap.set(to, new Set());
    backlinksMap.get(to)!.add(from);
  };

  for (const r of records) {
    if (r.parent_id) {
      if (!byId.has(r.parent_id)) {
        issues.push({
          kind: 'orphan_parent',
          recordId: r.id,
          target: r.parent_id,
          message: `Record "${r.id}" references missing parent_id "${r.parent_id}"`,
        });
      } else {
        addEdge(r.id, r.parent_id);
      }
    }

    if (Array.isArray(r.related_ids)) {
      for (const rel of r.related_ids) {
        if (!byId.has(rel)) {
          issues.push({
            kind: 'broken_related_id',
            recordId: r.id,
            target: rel,
            message: `Record "${r.id}" references missing related_id "${rel}"`,
          });
        } else {
          addEdge(r.id, rel);
        }
      }
    }

    if (r.body) {
      for (const targetTitle of extractWikiLinks(r.body)) {
        const targetId = titleToId.get(targetTitle.toLowerCase()) ?? (byId.has(targetTitle) ? targetTitle : undefined);
        if (!targetId) {
          issues.push({
            kind: 'broken_wikilink',
            recordId: r.id,
            target: targetTitle,
            message: `Record "${r.id}" contains broken wikilink [[${targetTitle}]]`,
          });
        } else {
          addEdge(r.id, targetId);
        }
      }
    }
  }

  // Detect parent_id hierarchy cycles
  const parentOf = new Map<string, string>();
  for (const r of records) {
    if (r.parent_id && byId.has(r.parent_id)) parentOf.set(r.id, r.parent_id);
  }
  const reportedCycleNodes = new Set<string>();
  for (const r of records) {
    const visited = new Set<string>();
    let cur: string | undefined = r.id;
    while (cur) {
      if (visited.has(cur)) {
        if (!reportedCycleNodes.has(cur)) {
          reportedCycleNodes.add(cur);
          issues.push({
            kind: 'hierarchy_cycle',
            recordId: cur,
            target: cur,
            message: `Detected parent_id cycle involving "${cur}"`,
          });
        }
        break;
      }
      visited.add(cur);
      cur = parentOf.get(cur);
    }
  }

  const backlinks: Record<string, string[]> = {};
  for (const [k, v] of backlinksMap.entries()) backlinks[k] = Array.from(v).sort();
  const forwardLinks: Record<string, string[]> = {};
  for (const [k, v] of forwardMap.entries()) forwardLinks[k] = Array.from(v).sort();

  return { backlinks, forwardLinks, issues };
}

/**
 * Hash-based in-memory INNER or LEFT JOIN between two record arrays (zero SQL runtime).
 */
export function joinRecords<
  L extends Record<string, unknown>,
  R extends Record<string, unknown>,
>(
  left: L[],
  right: R[],
  options: {
    leftKey: string;
    rightKey: string;
    type?: 'inner' | 'left';
    rightPrefix?: string;
  }
): Array<Record<string, unknown>> {
  const joinType = options.type ?? 'left';
  const prefix = options.rightPrefix ?? 'joined_';
  const rightIndex = new Map<string, R[]>();

  for (const r of right) {
    const key = String(r[options.rightKey] ?? '');
    if (!key) continue;
    const bucket = rightIndex.get(key);
    if (bucket) bucket.push(r);
    else rightIndex.set(key, [r]);
  }

  const out: Array<Record<string, unknown>> = [];
  for (const l of left) {
    const key = String(l[options.leftKey] ?? '');
    const matches = key ? rightIndex.get(key) : undefined;
    if (matches && matches.length > 0) {
      for (const m of matches) {
        const merged: Record<string, unknown> = { ...l };
        for (const [rk, rv] of Object.entries(m)) {
          if (isSafeFieldName(rk)) merged[`${prefix}${rk}`] = rv;
        }
        out.push(merged);
      }
    } else if (joinType === 'left') {
      out.push({ ...l });
    }
  }
  return out;
}

export type FormulaUdf = (args: unknown[]) => unknown;

type FToken =
  | { type: 'NUM'; value: number }
  | { type: 'STR'; value: string }
  | { type: 'IDENT'; value: string }
  | { type: 'OP'; value: string }
  | { type: 'LP' }
  | { type: 'RP' }
  | { type: 'COMMA' }
  | { type: 'EOF' };

function tokenizeFormula(expr: string): FToken[] {
  const tokens: FToken[] = [];
  const src = expr.startsWith('=') ? expr.slice(1) : expr;
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (ch === '(') { tokens.push({ type: 'LP' }); i++; continue; }
    if (ch === ')') { tokens.push({ type: 'RP' }); i++; continue; }
    if (ch === ',') { tokens.push({ type: 'COMMA' }); i++; continue; }
    if (ch === '"' || ch === "'") {
      const q = ch;
      i++;
      let s = '';
      while (i < src.length && src[i] !== q) s += src[i++];
      if (src[i] === q) i++;
      tokens.push({ type: 'STR', value: s });
      continue;
    }
    const two = src.slice(i, i + 2);
    if (two === '!=' || two === '<=' || two === '>=' || two === '==' || two === '<>') {
      tokens.push({ type: 'OP', value: two });
      i += 2;
      continue;
    }
    if ('+-*/=<>'.includes(ch)) {
      tokens.push({ type: 'OP', value: ch });
      i++;
      continue;
    }
    if (/\d/.test(ch)) {
      let n = '';
      while (i < src.length && /[\d.]/.test(src[i])) n += src[i++];
      tokens.push({ type: 'NUM', value: Number(n) });
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let id = '';
      while (i < src.length && /[A-Za-z0-9_.]/.test(src[i])) id += src[i++];
      tokens.push({ type: 'IDENT', value: id });
      continue;
    }
    throw new Error(`Unsupported character "${ch}" in formula`);
  }
  tokens.push({ type: 'EOF' });
  return tokens;
}

const BUILTIN_UDFS: Record<string, FormulaUdf> = {
  SUM: (args) => args.flat().reduce<number>((s, v) => s + (Number(v) || 0), 0),
  AVG: (args) => {
    const nums = args.flat().map(Number).filter(Number.isFinite);
    return nums.length === 0 ? 0 : nums.reduce((a, b) => a + b, 0) / nums.length;
  },
  MIN: (args) => {
    const nums = args.flat().map(Number).filter(Number.isFinite);
    return nums.length === 0 ? 0 : Math.min(...nums);
  },
  MAX: (args) => {
    const nums = args.flat().map(Number).filter(Number.isFinite);
    return nums.length === 0 ? 0 : Math.max(...nums);
  },
  COUNT: (args) => args.flat().filter((v) => v !== null && v !== undefined && v !== '').length,
  CONCAT: (args) => args.map((v) => String(v ?? '')).join(''),
  UPPER: (args) => String(args[0] ?? '').toUpperCase(),
  LOWER: (args) => String(args[0] ?? '').toLowerCase(),
  LEN: (args) => {
    const v = args[0];
    if (Array.isArray(v)) return v.length;
    return String(v ?? '').length;
  },
  ROUND: (args) => {
    const n = Number(args[0]) || 0;
    const digits = Math.max(0, Math.min(10, Math.floor(Number(args[1]) || 0)));
    const mult = Math.pow(10, digits);
    return Math.round(n * mult) / mult;
  },
  COALESCE: (args) => args.find((v) => v !== null && v !== undefined && v !== '') ?? '',
  IF: (args) => (args[0] ? args[1] : args[2]),
};

/**
 * Safe sandboxed formula evaluator (strict recursive-descent parser — ZERO `eval()`).
 * Blocks prototype-chain lookups (`__proto__`, `constructor`, `prototype`).
 */
export function evaluateFormula(
  formula: string,
  row: Record<string, unknown>,
  customUdfs?: Record<string, FormulaUdf>
): unknown {
  const tokens = tokenizeFormula(formula);
  let pos = 0;
  const peek = () => tokens[pos] ?? { type: 'EOF' as const };
  const next = () => tokens[pos++] ?? { type: 'EOF' as const };

  const resolveField = (name: string): unknown => {
    const upper = name.toUpperCase();
    if (upper === 'TRUE') return true;
    if (upper === 'FALSE') return false;
    if (upper === 'NULL') return null;
    if (!isSafeFieldName(name)) {
      throw new Error(`Unsafe identifier blocked in formula: "${name}"`);
    }
    const parts = name.split('.');
    let cur: unknown = row;
    for (const p of parts) {
      if (!isSafeFieldName(p)) throw new Error(`Unsafe identifier blocked: "${p}"`);
      if (!cur || typeof cur !== 'object') return undefined;
      if (!Object.prototype.hasOwnProperty.call(cur, p)) return undefined;
      cur = (cur as Record<string, unknown>)[p];
    }
    return cur;
  };

  const parseComparison = (): unknown => {
    let left = parseAddSub();
    while (peek().type === 'OP' && ['=', '==', '!=', '<>', '<', '<=', '>', '>='].includes((peek() as { value: string }).value)) {
      const op = (next() as { value: string }).value;
      const right = parseAddSub();
      if (op === '=' || op === '==') left = left === right || String(left ?? '') === String(right ?? '');
      else if (op === '!=' || op === '<>') left = left !== right;
      else if (op === '<') left = Number(left) < Number(right);
      else if (op === '<=') left = Number(left) <= Number(right);
      else if (op === '>') left = Number(left) > Number(right);
      else if (op === '>=') left = Number(left) >= Number(right);
    }
    return left;
  };

  const parseAddSub = (): unknown => {
    let left = parseMulDiv();
    while (peek().type === 'OP' && ['+', '-'].includes((peek() as { value: string }).value)) {
      const op = (next() as { value: string }).value;
      const right = parseMulDiv();
      if (op === '+') left = (Number(left) || 0) + (Number(right) || 0);
      else left = (Number(left) || 0) - (Number(right) || 0);
    }
    return left;
  };

  const parseMulDiv = (): unknown => {
    let left = parsePrimary();
    while (peek().type === 'OP' && ['*', '/'].includes((peek() as { value: string }).value)) {
      const op = (next() as { value: string }).value;
      const right = parsePrimary();
      if (op === '*') left = (Number(left) || 0) * (Number(right) || 0);
      else {
        const denom = Number(right) || 0;
        left = denom === 0 ? 0 : (Number(left) || 0) / denom;
      }
    }
    return left;
  };

  const parsePrimary = (): unknown => {
    const t = next();
    if (t.type === 'NUM') return t.value;
    if (t.type === 'STR') return t.value;
    if (t.type === 'OP' && t.value === '-') return -Number(parsePrimary());
    if (t.type === 'LP') {
      const val = parseComparison();
      if (peek().type === 'RP') next();
      return val;
    }
    if (t.type === 'IDENT') {
      if (peek().type === 'LP') {
        next(); // '('
        const args: unknown[] = [];
        while (peek().type !== 'RP' && peek().type !== 'EOF') {
          args.push(parseComparison());
          if (peek().type === 'COMMA') next();
        }
        if (peek().type === 'RP') next();
        const fnName = t.value.toUpperCase();
        const customKey = Object.keys(customUdfs ?? {}).find((k) => k.toUpperCase() === fnName);
        if (customKey && customUdfs) return customUdfs[customKey](args);
        if (Object.prototype.hasOwnProperty.call(BUILTIN_UDFS, fnName)) {
          return BUILTIN_UDFS[fnName](args);
        }
        throw new Error(`Unknown formula function: "${t.value}"`);
      }
      return resolveField(t.value);
    }
    throw new Error(`Unexpected token in formula`);
  };

  return parseComparison();
}
