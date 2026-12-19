/**
 * AnyMD Local-Only Inverted Token + Trigram Search Engine (`searchEngine.ts`)
 *
 * Inspired by SQLite FTS5 (BM25 ranking, prefix & phrase matching), Oracle Text,
 * and spreadsheet instant search — 100% local, zero external dependencies:
 * - Field-scoped tokens (`title:foo`, `tags:litrpg`, `status:active`, `ext:.epub`)
 * - Negation (`-archived`, `-tags:draft`)
 * - Quoted exact phrases (`"magic system"`)
 * - Numeric/size/date filters (`size:>10mb`, `size:<500kb`, `modified:7d`)
 * - BM25-lite relevance scoring with title boost
 * - Trigram fuzzy fallback for typo tolerance
 * - Incremental add/update/remove indexing
 */

export interface SearchableRecord {
  id: string;
  title: string;
  body: string;
  tags: string[];
  status: string;
  ext?: string;
  relPath?: string;
  sizeBytes?: number;
  mtimeMs?: number;
  extraFields?: Record<string, string | number | boolean | null | undefined>;
}

export interface SearchHit {
  id: string;
  score: number;
  matchedTerms: string[];
  snippet: string;
  fuzzyMatched: boolean;
}

export interface ParsedSearchQuery {
  positiveTerms: string[];
  negativeTerms: string[];
  phrases: string[];
  fieldFilters: Array<{ field: string; value: string; negated: boolean }>;
  sizeFilters: Array<{ op: '>' | '>=' | '<' | '<='; bytes: number }>;
  modifiedWithinMs?: number;
}

interface IndexedDoc {
  record: SearchableRecord;
  titleLower: string;
  bodyLower: string;
  fullTextLower: string;
  termFreqs: Map<string, number>;
  titleTerms: Set<string>;
  docLength: number;
  trigrams: Set<string>;
}

const SIZE_UNIT_MULT: Record<string, number> = {
  b: 1,
  kb: 1024,
  mb: 1024 * 1024,
  gb: 1024 * 1024 * 1024,
};

function tokenize(text: string): string[] {
  if (!text) return [];
  return text
    .toLowerCase()
    .split(/[^a-z0-9_#-]+/)
    .filter((t) => t.length >= 1);
}

function buildTrigrams(text: string): Set<string> {
  const out = new Set<string>();
  const clean = `  ${text.toLowerCase().replace(/\s+/g, ' ').trim()}  `;
  for (let i = 0; i <= clean.length - 3; i++) {
    out.add(clean.slice(i, i + 3));
  }
  return out;
}

function parseByteSize(raw: string): number | null {
  const m = raw.toLowerCase().match(/^(\d+(?:\.\d+)?)(gb|mb|kb|b)?$/);
  if (!m) return null;
  const num = Number(m[1]);
  const unit = m[2] ?? 'b';
  return Math.round(num * (SIZE_UNIT_MULT[unit] ?? 1));
}

function parseDurationMs(raw: string): number | null {
  const m = raw.toLowerCase().match(/^(\d+)(m|h|d|w)$/);
  if (!m) return null;
  const n = Number(m[1]);
  const mult =
    m[2] === 'm' ? 60_000 : m[2] === 'h' ? 3_600_000 : m[2] === 'd' ? 86_400_000 : 604_800_000;
  return n * mult;
}

/**
 * Parses a human-friendly search query into structured terms, phrases, field filters,
 * negations, size bounds, and recency bounds.
 */
export function parseSearchQuery(rawQuery: string): ParsedSearchQuery {
  const out: ParsedSearchQuery = {
    positiveTerms: [],
    negativeTerms: [],
    phrases: [],
    fieldFilters: [],
    sizeFilters: [],
  };

  if (!rawQuery || typeof rawQuery !== 'string') return out;

  // Extract quoted phrases first
  const withoutPhrases = rawQuery.replace(/"([^"]+)"/g, (_, phrase: string) => {
    const clean = phrase.trim().toLowerCase();
    if (clean) out.phrases.push(clean);
    return ' ';
  });

  const parts = withoutPhrases.trim().split(/\s+/).filter(Boolean);
  for (const rawPart of parts) {
    const negated = rawPart.startsWith('-') && rawPart.length > 1;
    const part = negated ? rawPart.slice(1) : rawPart;
    const colonIdx = part.indexOf(':');

    if (colonIdx > 0 && colonIdx < part.length - 1) {
      const field = part.slice(0, colonIdx).toLowerCase();
      const val = part.slice(colonIdx + 1);

      if (field === 'size') {
        const sm = val.match(/^(>=|<=|>|<)(.+)$/);
        if (sm) {
          const bytes = parseByteSize(sm[2]);
          if (bytes !== null) {
            out.sizeFilters.push({ op: sm[1] as '>' | '>=' | '<' | '<=', bytes });
            continue;
          }
        }
      }
      if (field === 'modified') {
        const ms = parseDurationMs(val);
        if (ms !== null) {
          out.modifiedWithinMs = ms;
          continue;
        }
      }

      out.fieldFilters.push({ field, value: val.toLowerCase(), negated });
      continue;
    }

    const tok = part.toLowerCase();
    if (!tok) continue;
    if (negated) out.negativeTerms.push(tok);
    else out.positiveTerms.push(tok);
  }

  return out;
}

function buildSnippet(doc: IndexedDoc, terms: string[]): string {
  const text = (doc.record.body || doc.record.title || '').replace(/\s+/g, ' ').trim();
  if (!text) return '';
  if (terms.length === 0) return text.slice(0, 140);
  const lower = text.toLowerCase();
  let bestPos = -1;
  for (const t of terms) {
    const idx = lower.indexOf(t);
    if (idx !== -1 && (bestPos === -1 || idx < bestPos)) bestPos = idx;
  }
  if (bestPos === -1) return text.slice(0, 140);
  const start = Math.max(0, bestPos - 40);
  const end = Math.min(text.length, bestPos + 100);
  return `${start > 0 ? '...' : ''}${text.slice(start, end)}${end < text.length ? '...' : ''}`;
}

export class LocalSearchEngine {
  private docs = new Map<string, IndexedDoc>();
  private inverted = new Map<string, Set<string>>();
  private totalDocLength = 0;

  public size(): number {
    return this.docs.size;
  }

  public clear(): void {
    this.docs.clear();
    this.inverted.clear();
    this.totalDocLength = 0;
  }

  public upsert(record: SearchableRecord): void {
    if (this.docs.has(record.id)) {
      this.remove(record.id);
    }

    const titleTokens = tokenize(record.title);
    const bodyTokens = tokenize(record.body);
    const tagTokens = record.tags.flatMap((t) => tokenize(t));
    const pathTokens = record.relPath ? tokenize(record.relPath) : [];
    const allTokens = [...titleTokens, ...bodyTokens, ...tagTokens, ...pathTokens];

    const termFreqs = new Map<string, number>();
    for (const tok of allTokens) {
      termFreqs.set(tok, (termFreqs.get(tok) ?? 0) + 1);
      let posting = this.inverted.get(tok);
      if (!posting) {
        posting = new Set();
        this.inverted.set(tok, posting);
      }
      posting.add(record.id);
    }

    const titleLower = (record.title || '').toLowerCase();
    const bodyLower = (record.body || '').toLowerCase();
    const fullTextLower = [
      titleLower,
      bodyLower,
      record.tags.join(' ').toLowerCase(),
      (record.relPath ?? '').toLowerCase(),
    ].join(' ');

    const doc: IndexedDoc = {
      record,
      titleLower,
      bodyLower,
      fullTextLower,
      termFreqs,
      titleTerms: new Set(titleTokens),
      docLength: Math.max(1, allTokens.length),
      trigrams: buildTrigrams(`${titleLower} ${record.tags.join(' ')}`),
    };

    this.docs.set(record.id, doc);
    this.totalDocLength += doc.docLength;
  }

  public bulkIndex(records: SearchableRecord[]): void {
    this.clear();
    for (const r of records) this.upsert(r);
  }

  public remove(id: string): boolean {
    const existing = this.docs.get(id);
    if (!existing) return false;
    for (const tok of existing.termFreqs.keys()) {
      const posting = this.inverted.get(tok);
      if (posting) {
        posting.delete(id);
        if (posting.size === 0) this.inverted.delete(tok);
      }
    }
    this.totalDocLength = Math.max(0, this.totalDocLength - existing.docLength);
    this.docs.delete(id);
    return true;
  }

  private matchesFieldFilter(
    doc: IndexedDoc,
    filter: { field: string; value: string; negated: boolean }
  ): boolean {
    const { field, value } = filter;
    const r = doc.record;
    let rawHit = false;

    if (field === 'title') {
      rawHit = doc.titleLower.includes(value);
    } else if (field === 'status') {
      rawHit = (r.status || '').toLowerCase() === value || (r.status || '').toLowerCase().includes(value);
    } else if (field === 'tag' || field === 'tags') {
      rawHit = r.tags.some((t) => t.toLowerCase().replace(/^#/, '') === value.replace(/^#/, '') || t.toLowerCase().includes(value));
    } else if (field === 'ext') {
      const want = value.startsWith('.') ? value : `.${value}`;
      rawHit = (r.ext ?? '').toLowerCase() === want;
    } else if (field === 'path') {
      rawHit = (r.relPath ?? '').toLowerCase().includes(value);
    } else if (r.extraFields && Object.prototype.hasOwnProperty.call(r.extraFields, field)) {
      rawHit = String(r.extraFields[field] ?? '').toLowerCase().includes(value);
    }

    return filter.negated ? !rawHit : rawHit;
  }

  private bm25Score(doc: IndexedDoc, term: string, avgDocLen: number): number {
    const n = this.docs.size;
    if (n === 0) return 0;
    const k1 = 1.2;
    const b = 0.75;

    // Exact + prefix matching inside posting list
    let tf = doc.termFreqs.get(term) ?? 0;
    if (tf === 0 && term.length >= 2) {
      for (const [k, count] of doc.termFreqs.entries()) {
        if (k.startsWith(term)) tf += count * 0.75;
      }
    }
    if (tf === 0) return 0;

    const df = this.inverted.get(term)?.size ?? 1;
    const idf = Math.log(1 + (n - df + 0.5) / (df + 0.5));
    const norm = tf + k1 * (1 - b + b * (doc.docLength / Math.max(1, avgDocLen)));
    const base = idf * ((tf * (k1 + 1)) / norm);
    const titleBoost = doc.titleTerms.has(term) || doc.titleLower.includes(term) ? 1.8 : 1.0;
    return base * titleBoost;
  }

  /**
   * Executes a local search returning ranked `SearchHit[]`.
   * Falls back to trigram fuzzy matching if strict term search finds zero hits.
   */
  public search(
    rawQuery: string,
    options?: { limit?: number; fuzzy?: boolean; nowMs?: number }
  ): SearchHit[] {
    const limit = Math.max(1, options?.limit ?? 100);
    const allowFuzzy = options?.fuzzy !== false;
    const nowMs = options?.nowMs ?? Date.now();
    const parsed = parseSearchQuery(rawQuery);
    const avgDocLen = this.docs.size > 0 ? this.totalDocLength / this.docs.size : 1;

    const hits: SearchHit[] = [];

    for (const doc of this.docs.values()) {
      // Field filters
      if (parsed.fieldFilters.some((f) => !this.matchesFieldFilter(doc, f))) continue;

      // Size filters
      if (parsed.sizeFilters.length > 0) {
        const size = doc.record.sizeBytes ?? 0;
        const okSize = parsed.sizeFilters.every((sf) => {
          if (sf.op === '>') return size > sf.bytes;
          if (sf.op === '>=') return size >= sf.bytes;
          if (sf.op === '<') return size < sf.bytes;
          return size <= sf.bytes;
        });
        if (!okSize) continue;
      }

      // Modified recency filter
      if (parsed.modifiedWithinMs !== undefined) {
        const mtime = doc.record.mtimeMs ?? 0;
        if (nowMs - mtime > parsed.modifiedWithinMs) continue;
      }

      // Negative terms
      if (parsed.negativeTerms.some((nt) => doc.fullTextLower.includes(nt))) continue;

      // Exact phrases
      if (parsed.phrases.some((ph) => !doc.fullTextLower.includes(ph))) continue;

      // Positive terms with BM25 scoring
      let score = parsed.phrases.length * 2.5;
      const matchedTerms: string[] = [...parsed.phrases];
      let allTermsMatched = true;

      for (const term of parsed.positiveTerms) {
        const s = this.bm25Score(doc, term, avgDocLen);
        if (s <= 0 && !doc.fullTextLower.includes(term)) {
          allTermsMatched = false;
          break;
        }
        score += s > 0 ? s : 0.25;
        matchedTerms.push(term);
      }

      if (!allTermsMatched) continue;

      // Base score when query is filter-only
      if (score === 0) score = 1;

      hits.push({
        id: doc.record.id,
        score: Number(score.toFixed(4)),
        matchedTerms,
        snippet: buildSnippet(doc, matchedTerms),
        fuzzyMatched: false,
      });
    }

    // Trigram fuzzy fallback when strict positive term matching returns 0 hits
    if (hits.length === 0 && allowFuzzy && parsed.positiveTerms.length > 0) {
      const qTrigrams = buildTrigrams(parsed.positiveTerms.join(' '));
      if (qTrigrams.size > 0) {
        for (const doc of this.docs.values()) {
          if (parsed.fieldFilters.some((f) => !this.matchesFieldFilter(doc, f))) continue;
          if (parsed.negativeTerms.some((nt) => doc.fullTextLower.includes(nt))) continue;

          let overlap = 0;
          for (const g of qTrigrams) {
            if (doc.trigrams.has(g)) overlap += 1;
          }
          const similarity = overlap / qTrigrams.size;
          if (similarity >= 0.35) {
            hits.push({
              id: doc.record.id,
              score: Number((similarity * 0.8).toFixed(4)),
              matchedTerms: parsed.positiveTerms,
              snippet: buildSnippet(doc, parsed.positiveTerms),
              fuzzyMatched: true,
            });
          }
        }
      }
    }

    hits.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
    return hits.slice(0, limit);
  }
}
