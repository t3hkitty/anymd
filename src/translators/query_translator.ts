/**
 * AnyMD SQL-Subset & Calibre Boolean Query Compiler (`query_translator.ts`)
 *
 * Replaces the earlier naive substring stub with a real recursive-descent lexer,
 * parser, AST evaluator, multi-column sorter, paginator, and GROUP BY aggregator.
 * - Zero `eval()` / zero `new Function()` / zero prototype-pollution risk
 * - Supports SQL-like: `SELECT ... WHERE ... ORDER BY ... LIMIT ... OFFSET ...`
 * - Supports standalone boolean expressions: `status = "active" AND NOT tag = "archived"`
 * - Operators: `=`, `!=`, `<>`, `<`, `<=`, `>`, `>=`, `CONTAINS`, `LIKE`, `IN (...)`,
 *   `BETWEEN a AND b`, `IS NULL`, `IS NOT NULL`, `AND`, `OR`, `NOT`, parentheses
 * - Supports custom extension query operators (`registerCustomOperator`)
 */

import { type VaultNote } from '../core/md-vault-engine/vaultEngine';
import { isSafeFieldName } from '../core/recordAddress';

export type SortDirection = 'ASC' | 'DESC';

export interface SortSpec {
  field: string;
  direction: SortDirection;
}

export interface AggregateSpec {
  fn: 'COUNT' | 'SUM' | 'AVG' | 'MIN' | 'MAX';
  field: string; // '*' allowed for COUNT
  alias: string;
}

export interface QueryPlan {
  selectFields: string[] | '*';
  aggregates: AggregateSpec[];
  whereAst: ExprNode | null;
  groupBy: string[];
  orderBy: SortSpec[];
  limit?: number;
  offset?: number;
}

export interface QueryExecutionResult<T = Record<string, unknown>> {
  rows: T[];
  totalMatched: number;
  executionTimeMs: number;
  plan: QueryPlan;
}

export type CustomQueryOperatorFn = (fieldValue: unknown, targetValue: unknown) => boolean;

type TokenType = 'IDENT' | 'STRING' | 'NUMBER' | 'OP' | 'LPAREN' | 'RPAREN' | 'COMMA' | 'STAR' | 'EOF';

interface Token {
  type: TokenType;
  value: string;
}

type ExprNode =
  | { kind: 'and'; left: ExprNode; right: ExprNode }
  | { kind: 'or'; left: ExprNode; right: ExprNode }
  | { kind: 'not'; operand: ExprNode }
  | { kind: 'cmp'; field: string; op: string; value: unknown }
  | { kind: 'in'; field: string; values: unknown[]; negated: boolean }
  | { kind: 'between'; field: string; low: unknown; high: unknown; negated: boolean }
  | { kind: 'null'; field: string; negated: boolean }
  | { kind: 'ext'; name: string; field: string; value: unknown };

const KEYWORDS = new Set([
  'SELECT', 'FROM', 'WHERE', 'ORDER', 'BY', 'GROUP', 'LIMIT', 'OFFSET',
  'AND', 'OR', 'NOT', 'IN', 'BETWEEN', 'IS', 'NULL', 'TRUE', 'FALSE',
  'LIKE', 'CONTAINS', 'ASC', 'DESC', 'AS',
]);

function tokenizeQuery(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const s = input || '';

  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '(') { tokens.push({ type: 'LPAREN', value: '(' }); i++; continue; }
    if (ch === ')') { tokens.push({ type: 'RPAREN', value: ')' }); i++; continue; }
    if (ch === ',') { tokens.push({ type: 'COMMA', value: ',' }); i++; continue; }
    if (ch === '*') { tokens.push({ type: 'STAR', value: '*' }); i++; continue; }

    // String literal '...' or "..."
    if (ch === '"' || ch === "'") {
      const quote = ch;
      i++;
      let buf = '';
      while (i < s.length) {
        if (s[i] === '\\' && i + 1 < s.length) {
          buf += s[i + 1];
          i += 2;
          continue;
        }
        if (s[i] === quote && s[i + 1] === quote) {
          buf += quote;
          i += 2;
          continue;
        }
        if (s[i] === quote) {
          i++;
          break;
        }
        buf += s[i++];
      }
      tokens.push({ type: 'STRING', value: buf });
      continue;
    }

    // Two-char comparison operators
    const two = s.slice(i, i + 2);
    if (two === '!=' || two === '<>' || two === '<=' || two === '>=') {
      tokens.push({ type: 'OP', value: two === '<>' ? '!=' : two });
      i += 2;
      continue;
    }
    if (ch === '=' || ch === '<' || ch === '>') {
      tokens.push({ type: 'OP', value: ch });
      i++;
      continue;
    }

    // Number (including negative numbers when followed by digit)
    if (/\d/.test(ch) || (ch === '-' && /\d/.test(s[i + 1] ?? ''))) {
      let num = ch;
      i++;
      while (i < s.length && /[\d.]/.test(s[i])) num += s[i++];
      tokens.push({ type: 'NUMBER', value: num });
      continue;
    }

    // Identifier or keyword (allow `:`, `.`, `_`, `#`, `-` inside identifiers for `ext:op` or `#tag`)
    if (/[A-Za-z_#]/.test(ch)) {
      let id = ch;
      i++;
      while (i < s.length && /[A-Za-z0-9_.:#-]/.test(s[i])) id += s[i++];
      tokens.push({ type: 'IDENT', value: id });
      continue;
    }

    throw new Error(`Unexpected character "${ch}" at position ${i} in query`);
  }

  tokens.push({ type: 'EOF', value: '' });
  return tokens;
}

class QueryParser {
  private tokens: Token[];
  private pos = 0;

  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  private peek(offset = 0): Token {
    return this.tokens[this.pos + offset] ?? { type: 'EOF', value: '' };
  }

  private next(): Token {
    const t = this.peek();
    this.pos += 1;
    return t;
  }

  private isKeyword(word: string, offset = 0): boolean {
    const t = this.peek(offset);
    return t.type === 'IDENT' && t.value.toUpperCase() === word;
  }

  public parseQuery(): QueryPlan {
    let selectFields: string[] | '*' = '*';
    const aggregates: AggregateSpec[] = [];
    let whereAst: ExprNode | null = null;
    const groupBy: string[] = [];
    const orderBy: SortSpec[] = [];
    let limit: number | undefined;
    let offset: number | undefined;

    if (this.isKeyword('SELECT')) {
      this.next();
      if (this.peek().type === 'STAR') {
        this.next();
        selectFields = '*';
      } else {
        const fields: string[] = [];
        while (this.peek().type !== 'EOF' && !this.isKeyword('FROM') && !this.isKeyword('WHERE') && !this.isKeyword('ORDER') && !this.isKeyword('GROUP') && !this.isKeyword('LIMIT')) {
          const tok = this.next();
          if (tok.type === 'COMMA') continue;
          if (
            tok.type === 'IDENT' &&
            ['COUNT', 'SUM', 'AVG', 'MIN', 'MAX'].includes(tok.value.toUpperCase()) &&
            this.peek().type === 'LPAREN'
          ) {
            const fn = tok.value.toUpperCase() as AggregateSpec['fn'];
            this.next(); // '('
            const argTok = this.next();
            if (this.peek().type === 'RPAREN') this.next();
            let alias = `${fn.toLowerCase()}_${argTok.value === '*' ? 'all' : argTok.value}`;
            if (this.isKeyword('AS')) {
              this.next();
              alias = this.next().value;
            }
            aggregates.push({ fn, field: argTok.value, alias });
          } else if (tok.type === 'IDENT') {
            fields.push(tok.value);
          }
        }
        selectFields = fields.length > 0 ? fields : '*';
      }

      if (this.isKeyword('FROM')) {
        this.next();
        this.next(); // table name (optional logical name)
      }

      if (this.isKeyword('WHERE')) {
        this.next();
        whereAst = this.parseOr();
      }
    } else if (
      this.peek().type !== 'EOF' &&
      !this.isKeyword('ORDER') &&
      !this.isKeyword('LIMIT') &&
      !this.isKeyword('GROUP')
    ) {
      whereAst = this.parseOr();
    }

    if (this.isKeyword('GROUP') && this.isKeyword('BY', 1)) {
      this.next();
      this.next();
      while (this.peek().type === 'IDENT' && !KEYWORDS.has(this.peek().value.toUpperCase())) {
        groupBy.push(this.next().value);
        if (this.peek().type === 'COMMA') this.next();
        else break;
      }
    }

    if (this.isKeyword('ORDER') && this.isKeyword('BY', 1)) {
      this.next();
      this.next();
      while (this.peek().type === 'IDENT') {
        const field = this.next().value;
        let direction: SortDirection = 'ASC';
        if (this.isKeyword('ASC')) {
          this.next();
          direction = 'ASC';
        } else if (this.isKeyword('DESC')) {
          this.next();
          direction = 'DESC';
        }
        orderBy.push({ field, direction });
        if (this.peek().type === 'COMMA') this.next();
        else break;
      }
    }

    if (this.isKeyword('LIMIT')) {
      this.next();
      const num = Number(this.next().value);
      if (Number.isFinite(num) && num >= 0) limit = Math.floor(num);
    }

    if (this.isKeyword('OFFSET')) {
      this.next();
      const num = Number(this.next().value);
      if (Number.isFinite(num) && num >= 0) offset = Math.floor(num);
    }

    return { selectFields, aggregates, whereAst, groupBy, orderBy, limit, offset };
  }

  private parseOr(): ExprNode {
    let left = this.parseAnd();
    while (this.isKeyword('OR')) {
      this.next();
      left = { kind: 'or', left, right: this.parseAnd() };
    }
    return left;
  }

  private parseAnd(): ExprNode {
    let left = this.parseNot();
    while (this.isKeyword('AND')) {
      this.next();
      left = { kind: 'and', left, right: this.parseNot() };
    }
    return left;
  }

  private parseNot(): ExprNode {
    if (this.isKeyword('NOT')) {
      this.next();
      return { kind: 'not', operand: this.parseNot() };
    }
    return this.parsePrimary();
  }

  private parseValue(): unknown {
    const t = this.next();
    if (t.type === 'NUMBER') return Number(t.value);
    if (t.type === 'STRING') return t.value;
    if (t.type === 'IDENT') {
      const upper = t.value.toUpperCase();
      if (upper === 'TRUE') return true;
      if (upper === 'FALSE') return false;
      if (upper === 'NULL') return null;
      return t.value;
    }
    throw new Error(`Expected value token, got "${t.value}"`);
  }

  private parsePrimary(): ExprNode {
    if (this.peek().type === 'LPAREN') {
      this.next();
      const expr = this.parseOr();
      if (this.peek().type === 'RPAREN') this.next();
      return expr;
    }

    const head = this.next();
    if (head.type !== 'IDENT') {
      throw new Error(`Expected field name or expression, got "${head.value}"`);
    }

    // Custom extension operator call: `ext:my_op(field, value)`
    if (head.value.startsWith('ext:') && this.peek().type === 'LPAREN') {
      this.next(); // '('
      const fieldTok = this.next();
      if (this.peek().type === 'COMMA') this.next();
      const val = this.parseValue();
      if (this.peek().type === 'RPAREN') this.next();
      return { kind: 'ext', name: head.value.slice(4), field: fieldTok.value, value: val };
    }

    // Calibre shorthand `tag:LitRPG` or `status:"=active"`
    if (head.value.includes(':') && !head.value.startsWith('ext:')) {
      const colonIdx = head.value.indexOf(':');
      const field = head.value.slice(0, colonIdx);
      const valRaw = head.value.slice(colonIdx + 1).replace(/^=/, '');
      return { kind: 'cmp', field, op: '=', value: valRaw };
    }

    const field = head.value;
    if (!isSafeFieldName(field)) {
      throw new Error(`Unsafe field name rejected: "${field}"`);
    }

    // IS [NOT] NULL
    if (this.isKeyword('IS')) {
      this.next();
      let negated = false;
      if (this.isKeyword('NOT')) {
        this.next();
        negated = true;
      }
      if (this.isKeyword('NULL')) this.next();
      return { kind: 'null', field, negated };
    }

    // [NOT] IN (...) / [NOT] BETWEEN a AND b
    let negated = false;
    if (this.isKeyword('NOT')) {
      this.next();
      negated = true;
    }

    if (this.isKeyword('IN')) {
      this.next();
      if (this.peek().type !== 'LPAREN') throw new Error('Expected "(" after IN');
      this.next();
      const values: unknown[] = [];
      while (this.peek().type !== 'RPAREN' && this.peek().type !== 'EOF') {
        values.push(this.parseValue());
        if (this.peek().type === 'COMMA') this.next();
      }
      if (this.peek().type === 'RPAREN') this.next();
      return { kind: 'in', field, values, negated };
    }

    if (this.isKeyword('BETWEEN')) {
      this.next();
      const low = this.parseValue();
      if (this.isKeyword('AND')) this.next();
      const high = this.parseValue();
      return { kind: 'between', field, low, high, negated };
    }

    if (this.isKeyword('CONTAINS') || this.isKeyword('LIKE')) {
      const kw = this.next().value.toUpperCase();
      const value = this.parseValue();
      const node: ExprNode = { kind: 'cmp', field, op: kw, value };
      return negated ? { kind: 'not', operand: node } : node;
    }

    const opTok = this.next();
    if (opTok.type !== 'OP') {
      throw new Error(`Expected comparison operator after "${field}", got "${opTok.value}"`);
    }
    const value = this.parseValue();
    return { kind: 'cmp', field, op: opTok.value, value };
  }
}

function getFieldValue(record: Record<string, unknown>, field: string): unknown {
  if (!isSafeFieldName(field)) return undefined;
  const parts = field.split('.');
  let cur: unknown = record;
  for (const p of parts) {
    if (!isSafeFieldName(p)) return undefined;
    if (!cur || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[p];
  }
  return cur;
}

function likeMatch(actual: string, pattern: string): boolean {
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/%/g, '.*')
    .replace(/_/g, '.');
  return new RegExp(`^${escaped}$`, 'i').test(actual);
}

function compareScalars(a: unknown, b: unknown): number {
  if (a === b) return 0;
  if (a == null) return -1;
  if (b == null) return 1;
  const na = Number(a);
  const nb = Number(b);
  if (Number.isFinite(na) && Number.isFinite(nb) && String(a).trim() !== '' && String(b).trim() !== '') {
    return na - nb;
  }
  return String(a).localeCompare(String(b), undefined, { sensitivity: 'base', numeric: true });
}

function equalsValue(actual: unknown, expected: unknown): boolean {
  if (Array.isArray(actual)) {
    const expStr = String(expected ?? '').toLowerCase().replace(/^#/, '');
    return actual.some((el) => String(el ?? '').toLowerCase().replace(/^#/, '') === expStr);
  }
  if (typeof actual === 'number' && typeof expected === 'number') return actual === expected;
  if (typeof actual === 'boolean' && typeof expected === 'boolean') return actual === expected;
  return String(actual ?? '').toLowerCase() === String(expected ?? '').toLowerCase();
}

export class AnyMDQueryTranslator {
  private customOperators = new Map<string, CustomQueryOperatorFn>();

  public registerCustomOperator(name: string, fn: CustomQueryOperatorFn): void {
    const clean = (name || '').trim().toLowerCase();
    if (!clean || !/^[a-z][a-z0-9_]*$/.test(clean)) {
      throw new Error(`Invalid custom operator name: "${name}"`);
    }
    this.customOperators.set(clean, fn);
  }

  public unregisterCustomOperator(name: string): void {
    this.customOperators.delete((name || '').trim().toLowerCase());
  }

  public compile(queryString: string): QueryPlan {
    const trimmed = (queryString || '').trim();
    if (!trimmed) {
      return { selectFields: '*', aggregates: [], whereAst: null, groupBy: [], orderBy: [] };
    }
    const tokens = tokenizeQuery(trimmed);
    return new QueryParser(tokens).parseQuery();
  }

  private evalExpr(node: ExprNode, record: Record<string, unknown>): boolean {
    if (node.kind === 'and') return this.evalExpr(node.left, record) && this.evalExpr(node.right, record);
    if (node.kind === 'or') return this.evalExpr(node.left, record) || this.evalExpr(node.right, record);
    if (node.kind === 'not') return !this.evalExpr(node.operand, record);

    const val = getFieldValue(record, node.field);

    if (node.kind === 'null') {
      const isNull = val === null || val === undefined || val === '';
      return node.negated ? !isNull : isNull;
    }

    if (node.kind === 'in') {
      const hit = node.values.some((cand) => equalsValue(val, cand));
      return node.negated ? !hit : hit;
    }

    if (node.kind === 'between') {
      const ok = compareScalars(val, node.low) >= 0 && compareScalars(val, node.high) <= 0;
      return node.negated ? !ok : ok;
    }

    if (node.kind === 'ext') {
      const fn = this.customOperators.get(node.name.toLowerCase());
      if (!fn) throw new Error(`Unknown extension operator: ext:${node.name}`);
      return Boolean(fn(val, node.value));
    }

    const op = node.op;
    if (op === '=') return equalsValue(val, node.value);
    if (op === '!=') return !equalsValue(val, node.value);
    if (op === '<') return val != null && compareScalars(val, node.value) < 0;
    if (op === '<=') return val != null && compareScalars(val, node.value) <= 0;
    if (op === '>') return val != null && compareScalars(val, node.value) > 0;
    if (op === '>=') return val != null && compareScalars(val, node.value) >= 0;
    if (op === 'CONTAINS') {
      const hay = Array.isArray(val) ? val.join(' ') : String(val ?? '');
      return hay.toLowerCase().includes(String(node.value ?? '').toLowerCase());
    }
    if (op === 'LIKE') {
      return likeMatch(String(val ?? ''), String(node.value ?? ''));
    }
    return false;
  }

  /**
   * Executes a SQL-subset or boolean query against arbitrary flat record objects.
   */
  public queryRecords<T extends Record<string, unknown>>(
    records: T[],
    queryString: string
  ): QueryExecutionResult<Record<string, unknown>> {
    const startMs = performance.now();
    const plan = this.compile(queryString);

    let filtered = plan.whereAst
      ? records.filter((r) => this.evalExpr(plan.whereAst!, r))
      : [...records];

    const totalMatched = filtered.length;

    let outputRows: Record<string, unknown>[];

    if (plan.groupBy.length > 0 || plan.aggregates.length > 0) {
      const groups = new Map<string, T[]>();
      for (const r of filtered) {
        const key = plan.groupBy.map((g) => String(getFieldValue(r, g) ?? '')).join('\u0000');
        const list = groups.get(key);
        if (list) list.push(r);
        else groups.set(key, [r]);
      }

      if (groups.size === 0 && plan.groupBy.length === 0) {
        groups.set('', []);
      }

      outputRows = Array.from(groups.values()).map((grp) => {
        const row: Record<string, unknown> = {};
        if (grp.length > 0) {
          for (const g of plan.groupBy) row[g] = getFieldValue(grp[0], g);
        }
        for (const agg of plan.aggregates) {
          if (agg.fn === 'COUNT') {
            row[agg.alias] =
              agg.field === '*'
                ? grp.length
                : grp.filter((item) => getFieldValue(item, agg.field) != null).length;
          } else {
            const nums = grp
              .map((item) => Number(getFieldValue(item, agg.field)))
              .filter((n) => Number.isFinite(n));
            if (nums.length === 0) {
              row[agg.alias] = null;
            } else if (agg.fn === 'SUM') {
              row[agg.alias] = nums.reduce((a, b) => a + b, 0);
            } else if (agg.fn === 'AVG') {
              row[agg.alias] = Number((nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(4));
            } else if (agg.fn === 'MIN') {
              row[agg.alias] = Math.min(...nums);
            } else if (agg.fn === 'MAX') {
              row[agg.alias] = Math.max(...nums);
            }
          }
        }
        return row;
      });
    } else {
      outputRows = filtered;
    }

    if (plan.orderBy.length > 0) {
      outputRows.sort((a, b) => {
        for (const spec of plan.orderBy) {
          const cmp = compareScalars(getFieldValue(a, spec.field), getFieldValue(b, spec.field));
          if (cmp !== 0) return spec.direction === 'DESC' ? -cmp : cmp;
        }
        return 0;
      });
    }

    const startIdx = plan.offset ?? 0;
    const endIdx = plan.limit !== undefined ? startIdx + plan.limit : outputRows.length;
    outputRows = outputRows.slice(startIdx, endIdx);

    if (plan.selectFields !== '*' && plan.aggregates.length === 0) {
      const fields = plan.selectFields;
      outputRows = outputRows.map((row) => {
        const projected: Record<string, unknown> = {};
        for (const f of fields) {
          if (isSafeFieldName(f)) projected[f] = getFieldValue(row, f);
        }
        return projected;
      });
    }

    return {
      rows: outputRows,
      totalMatched,
      executionTimeMs: Number((performance.now() - startMs).toFixed(3)),
      plan,
    };
  }

  /**
   * Backward-compatible VaultNote execution entry point.
   */
  public executeQuery(notes: VaultNote[], sqlOrBooleanQuery: string): VaultNote[] {
    const wrapped = notes.map((n) => ({
      __note: n,
      title: n.frontmatter.title,
      created_pt: n.frontmatter.created_pt,
      vault_area: n.frontmatter.vault_area,
      status: n.frontmatter.status,
      tags: n.frontmatter.tags,
      tag: n.frontmatter.tags,
      body: n.body,
      filename: n.filename,
    }));
    const res = this.queryRecords(wrapped, sqlOrBooleanQuery);
    return res.rows.map((r) => r.__note as VaultNote).filter(Boolean);
  }

  /**
   * Project shard indexes into an in-memory object_db.json projection view
   */
  public projectToObjectDb(notes: VaultNote[]): string {
    const projection = notes.map((n) => ({
      title: n.frontmatter.title,
      created_pt: n.frontmatter.created_pt,
      vault_area: n.frontmatter.vault_area,
      tags: n.frontmatter.tags,
      status: n.frontmatter.status,
    }));
    return JSON.stringify(projection, null, 2);
  }
}
