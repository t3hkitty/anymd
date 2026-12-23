/**
 * ScrollScript (`{[]}`) Parser, Entities YAML Store, Slash Commands & Bake Gate
 * (`src/extensions/scrollScript.ts`)
 *
 * Extends commit `763808b` (`src/plugins/pretentiousBujoBundle.js`) without
 * duplicating or breaking `{[key]}` / `{[key|hint]}` Bujo placeholder support:
 * - `/cmd` actions: `/ts`, `/scene`, `/toc`, `/peek`, `/focus`, `/snap`, `/rng`, `/candle`
 * - `@alias` defined entities (email-safe trigger; `live_until_bake` vs `instant_tab_expand`)
 * - `+name` on-the-fly placeholders (word-start + letter only; ignores math `+` & phones `+1`)
 * - `{[text]}` / `{[key|hint]}` draft-only inline scroll notes & Flying Carpet hooks
 * - `$rng:<pool>$` roll placeholders
 * - Bake / Export Gate flagging or blocking unresolved tokens before `.docx`/`.epub`/`.pdf`/`.md`
 */

import { AnymdHookRegistry } from '../anymd-core/AnymdHooks';
import {
  parseBujoPlaceholders,
  type ParsedBujoPlaceholder,
} from '../plugins/pretentiousBujoBundle.js';
import type { PickedVaultFile } from '../utils/localFilePicker';
import { formatJrnlrTimestamp } from './atomicFlatFile';

export interface ScrollEntity {
  alias: string;
  name: string;
  role: string;
  summary: string;
  traits: string[];
  worldBiblePath?: string;
}

export type AliasExpansionMode = 'live_until_bake' | 'instant_tab_expand';

export type ScrollSlashCommandName =
  | 'ts'
  | 'scene'
  | 'toc'
  | 'peek'
  | 'focus'
  | 'snap'
  | 'rng'
  | 'candle';

export const SCROLL_SLASH_COMMANDS: readonly ScrollSlashCommandName[] = [
  'ts',
  'scene',
  'toc',
  'peek',
  'focus',
  'snap',
  'rng',
  'candle',
] as const;

export interface ParsedSlashCommand {
  command: ScrollSlashCommandName;
  args: string;
  raw: string;
  lineIndex: number;
  startOffset: number;
  endOffset: number;
}

export interface ParsedAliasToken {
  alias: string;
  raw: string;
  startOffset: number;
  endOffset: number;
  lineIndex: number;
  resolved: boolean;
  entity: ScrollEntity | null;
}

export interface ParsedPlusToken {
  name: string;
  raw: string;
  startOffset: number;
  endOffset: number;
  lineIndex: number;
}

export interface ParsedScrollNote {
  raw: string;
  inner: string;
  kind: 'bujo_placeholder' | 'flying_carpet_todo' | 'scroll_note';
  key?: string;
  hint?: string;
  startOffset: number;
  endOffset: number;
  lineIndex: number;
}

export interface ParsedRngToken {
  pool: string;
  raw: string;
  startOffset: number;
  endOffset: number;
  lineIndex: number;
}

export interface ScrollScriptParseResult {
  commands: ParsedSlashCommand[];
  aliases: ParsedAliasToken[];
  plusTokens: ParsedPlusToken[];
  uniquePlusTokenNames: string[];
  scrollNotes: ParsedScrollNote[];
  bujoPlaceholders: ParsedBujoPlaceholder[];
  rngTokens: ParsedRngToken[];
}

export interface BakeGateIssue {
  kind: 'unresolved_alias' | 'unresolved_plus' | 'unresolved_rng' | 'scroll_note';
  token: string;
  lineIndex: number;
  message: string;
}

export interface BakeGateReport {
  ready: boolean;
  blockingCount: number;
  warningCount: number;
  issues: BakeGateIssue[];
}

export interface BakeResult {
  ok: boolean;
  blocked: boolean;
  output: string;
  report: BakeGateReport;
  rolledPools: Array<{ pool: string; value: string }>;
  strippedNoteCount: number;
  resolvedAliasCount: number;
}

export interface SlashCommandResult {
  command: ScrollSlashCommandName;
  insertText?: string;
  action?: 'toggle_focus' | 'manual_snap' | 'open_candle' | 'peek_results';
  peekMatches?: Array<{ source: string; title: string; snippet: string }>;
  message: string;
}

export const DEFAULT_RNG_POOLS: Record<string, readonly string[]> = {
  weather: ['salt drizzle', 'crisp copper fog', 'high amber wind', 'steady slate rain'],
  twist: ['a missing ledger page', 'an uninvited courier', 'a sudden bell curfew', 'a borrowed key'],
  rumor: ['the canal locks stalled at midnight', 'a guild clerk vanished with the wax seal', 'the baker doubled salt rations'],
  mood: ['restless', 'lantern-warm', 'wary', 'buoyant'],
};

interface Segment {
  protected: boolean;
  start: number;
  value: string;
}

function splitProtectedCode(text: string): Segment[] {
  const out: Segment[] = [];
  const re = /```[\s\S]*?```|`[^`\n]*`/g;
  let cursor = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m.index > cursor) {
      out.push({ protected: false, start: cursor, value: text.slice(cursor, m.index) });
    }
    out.push({ protected: true, start: m.index, value: m[0] });
    cursor = m.index + m[0].length;
  }
  if (cursor < text.length) {
    out.push({ protected: false, start: cursor, value: text.slice(cursor) });
  }
  return out;
}

function buildLineStarts(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\n') starts.push(i + 1);
  }
  return starts;
}

function offsetToLine(lineStarts: number[], offset: number): number {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lineStarts[mid] <= offset) lo = mid + 1;
    else hi = mid - 1;
  }
  return Math.max(0, hi);
}

function isTokenBoundaryChar(ch: string | undefined): boolean {
  if (!ch) return true;
  return /[\s([{"'—–-]/.test(ch);
}

function unquoteYaml(raw: string): string {
  const t = String(raw || '').trim();
  if (
    (t.startsWith('"') && t.endsWith('"') && t.length >= 2) ||
    (t.startsWith("'") && t.endsWith("'") && t.length >= 2)
  ) {
    const inner = t.slice(1, -1);
    return t.startsWith('"')
      ? inner.replace(/\\"/g, '"').replace(/\\\\/g, '\\').replace(/\\n/g, '\n')
      : inner.replace(/''/g, "'");
  }
  return t;
}

/**
 * Parses flat `entities.yaml` into a map keyed by lowercase alias.
 */
export function parseEntitiesYaml(yamlText: string): Record<string, ScrollEntity> {
  const out: Record<string, ScrollEntity> = {};
  const lines = String(yamlText || '').split(/\r?\n/);
  let current: ScrollEntity | null = null;
  let inTraits = false;

  const commit = () => {
    if (current && current.alias) {
      out[current.alias.toLowerCase()] = current;
    }
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed === '---') continue;
    if (trimmed === 'entities:' || trimmed === 'entities: []') continue;

    if (/^-\s*alias:/.test(trimmed)) {
      commit();
      const aliasVal = unquoteYaml(trimmed.replace(/^-\s*alias:/, ''));
      current = {
        alias: aliasVal.replace(/^@/, '').trim(),
        name: aliasVal.replace(/^@/, '').trim(),
        role: 'character',
        summary: '',
        traits: [],
      };
      inTraits = false;
      continue;
    }

    // Also accept map-style: `  lyra:` under `entities:`
    const indent = rawLine.length - rawLine.trimStart().length;
    if (indent === 2 && /^[A-Za-z][A-Za-z0-9_-]*:\s*$/.test(trimmed)) {
      commit();
      const aliasVal = trimmed.slice(0, -1).trim();
      current = {
        alias: aliasVal,
        name: aliasVal,
        role: 'character',
        summary: '',
        traits: [],
      };
      inTraits = false;
      continue;
    }

    if (!current) continue;

    if (inTraits && trimmed.startsWith('- ')) {
      const trait = unquoteYaml(trimmed.slice(2));
      if (trait) current.traits.push(trait);
      continue;
    }
    inTraits = false;

    const colon = trimmed.indexOf(':');
    if (colon <= 0) continue;
    const key = trimmed.slice(0, colon).trim();
    const rawVal = trimmed.slice(colon + 1).trim();

    if (key === 'alias') current.alias = unquoteYaml(rawVal).replace(/^@/, '').trim();
    else if (key === 'name') current.name = unquoteYaml(rawVal);
    else if (key === 'role') current.role = unquoteYaml(rawVal);
    else if (key === 'summary') current.summary = unquoteYaml(rawVal);
    else if (key === 'world_bible' || key === 'worldBiblePath') {
      current.worldBiblePath = unquoteYaml(rawVal);
    } else if (key === 'traits') {
      if (rawVal.startsWith('[') && rawVal.endsWith(']')) {
        const inner = rawVal.slice(1, -1).trim();
        current.traits = inner
          ? inner.split(',').map((s) => unquoteYaml(s)).filter(Boolean)
          : [];
      } else {
        inTraits = true;
      }
    }
  }

  commit();
  return out;
}

export function stringifyEntitiesYaml(entities: Record<string, ScrollEntity>): string {
  const list = Object.values(entities).sort((a, b) => a.alias.localeCompare(b.alias));
  if (list.length === 0) {
    return 'entities: []\n';
  }
  const lines = ['entities:'];
  for (const ent of list) {
    lines.push(`  - alias: ${JSON.stringify(ent.alias)}`);
    lines.push(`    name: ${JSON.stringify(ent.name || ent.alias)}`);
    lines.push(`    role: ${JSON.stringify(ent.role || 'character')}`);
    lines.push(`    summary: ${JSON.stringify(ent.summary || '')}`);
    if (ent.worldBiblePath) {
      lines.push(`    world_bible: ${JSON.stringify(ent.worldBiblePath)}`);
    }
    const traits = Array.isArray(ent.traits) ? ent.traits.filter(Boolean) : [];
    lines.push(`    traits: [${traits.map((t) => JSON.stringify(t)).join(', ')}]`);
  }
  lines.push('');
  return lines.join('\n');
}

export function upsertEntity(
  entities: Record<string, ScrollEntity>,
  entity: ScrollEntity
): Record<string, ScrollEntity> {
  const cleanAlias = entity.alias.replace(/^@/, '').trim();
  if (!cleanAlias) return { ...entities };
  return {
    ...entities,
    [cleanAlias.toLowerCase()]: {
      ...entity,
      alias: cleanAlias,
      name: entity.name || cleanAlias,
      traits: Array.isArray(entity.traits) ? entity.traits.filter(Boolean) : [],
    },
  };
}

/**
 * Parses ScrollScript tokens alongside existing Bujo `{[key]}` / `{[key|hint]}`
 * placeholders from `pretentiousBujoBundle.js`.
 */
export function parseScrollScript(
  markdown: string,
  entities: Record<string, ScrollEntity> = {}
): ScrollScriptParseResult {
  const src = String(markdown ?? '');
  const lineStarts = buildLineStarts(src);
  const segments = splitProtectedCode(src);

  const bujoResult = parseBujoPlaceholders(src);
  const commands: ParsedSlashCommand[] = [];
  const aliases: ParsedAliasToken[] = [];
  const plusTokens: ParsedPlusToken[] = [];
  const uniquePlusSet = new Set<string>();
  const scrollNotes: ParsedScrollNote[] = [];
  const rngTokens: ParsedRngToken[] = [];

  const cmdSet = new Set<string>(SCROLL_SLASH_COMMANDS);
  const aliasRe = /@([A-Za-z][A-Za-z0-9_-]*)/g;
  const plusRe = /\+([A-Za-z][A-Za-z0-9_-]*)/g;
  const noteRe = /\{\[([\s\S]*?)\]\}/g;
  const rngRe = /\$rng:([A-Za-z0-9_-]+)\$/g;

  for (const seg of segments) {
    if (seg.protected) continue;

    // 1. Slash commands at start of line
    const lineChunks = seg.value.split('\n');
    let relCursor = 0;
    for (const chunk of lineChunks) {
      const mCmd = /^(\s*)\/(ts|scene|toc|peek|focus|snap|rng|candle)(?:\s+(.*))?$/.exec(
        chunk.replace(/\r$/, '')
      );
      if (mCmd && cmdSet.has(mCmd[2])) {
        const leading = mCmd[1].length;
        const startOffset = seg.start + relCursor + leading;
        const raw = chunk.replace(/\r$/, '').slice(leading);
        commands.push({
          command: mCmd[2] as ScrollSlashCommandName,
          args: (mCmd[3] || '').trim(),
          raw,
          lineIndex: offsetToLine(lineStarts, startOffset),
          startOffset,
          endOffset: startOffset + raw.length,
        });
      }
      relCursor += chunk.length + 1;
    }

    // 2. Email-safe @alias tokens (must sit at start of string or after boundary char)
    aliasRe.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = aliasRe.exec(seg.value)) !== null) {
      const startOffset = seg.start + m.index;
      const prevChar = startOffset > 0 ? src[startOffset - 1] : undefined;
      if (!isTokenBoundaryChar(prevChar)) continue;
      const alias = m[1];
      const entity = entities[alias.toLowerCase()] ?? null;
      aliases.push({
        alias,
        raw: m[0],
        startOffset,
        endOffset: startOffset + m[0].length,
        lineIndex: offsetToLine(lineStarts, startOffset),
        resolved: entity !== null,
        entity,
      });
    }

    // 3. Word-start + letter +name placeholders (ignores math `2 + 2`, `a+b`, `+1`, `+1-555-0199`)
    plusRe.lastIndex = 0;
    while ((m = plusRe.exec(seg.value)) !== null) {
      const startOffset = seg.start + m.index;
      const prevChar = startOffset > 0 ? src[startOffset - 1] : undefined;
      if (!isTokenBoundaryChar(prevChar)) continue;
      const name = m[1];
      plusTokens.push({
        name,
        raw: m[0],
        startOffset,
        endOffset: startOffset + m[0].length,
        lineIndex: offsetToLine(lineStarts, startOffset),
      });
      uniquePlusSet.add(name);
    }

    // 4. Inline Scroll Notes `{[...]}`, Flying Carpet TODO hooks, and Bujo placeholders
    noteRe.lastIndex = 0;
    while ((m = noteRe.exec(seg.value)) !== null) {
      const startOffset = seg.start + m.index;
      const inner = (m[1] || '').trim();
      const lineIndex = offsetToLine(lineStarts, startOffset);
      if (/^Flying Carpet TODO:/i.test(inner)) {
        scrollNotes.push({
          raw: m[0],
          inner,
          kind: 'flying_carpet_todo',
          startOffset,
          endOffset: startOffset + m[0].length,
          lineIndex,
        });
      } else {
        const bujoMatch = bujoResult.placeholders.find((p) => p.startOffset === startOffset);
        if (bujoMatch) {
          scrollNotes.push({
            raw: m[0],
            inner,
            kind: 'bujo_placeholder',
            key: bujoMatch.key,
            hint: bujoMatch.resolvedHint || bujoMatch.rawHint,
            startOffset,
            endOffset: startOffset + m[0].length,
            lineIndex,
          });
        } else {
          scrollNotes.push({
            raw: m[0],
            inner,
            kind: 'scroll_note',
            startOffset,
            endOffset: startOffset + m[0].length,
            lineIndex,
          });
        }
      }
    }

    // 5. $rng:<pool>$ tokens (disjoint from LaTeX `$x$` and Bujo `$date$`)
    rngRe.lastIndex = 0;
    while ((m = rngRe.exec(seg.value)) !== null) {
      const startOffset = seg.start + m.index;
      rngTokens.push({
        pool: m[1],
        raw: m[0],
        startOffset,
        endOffset: startOffset + m[0].length,
        lineIndex: offsetToLine(lineStarts, startOffset),
      });
    }
  }

  return {
    commands,
    aliases,
    plusTokens,
    uniquePlusTokenNames: Array.from(uniquePlusSet),
    scrollNotes,
    bujoPlaceholders: bujoResult.placeholders,
    rngTokens,
  };
}

/**
 * Generates a Markdown heading Table of Contents from document headings.
 */
export function buildMarkdownToc(markdown: string): string {
  const lines = String(markdown || '').split(/\r?\n/);
  const tocLines: string[] = [];
  let inFence = false;
  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const m = /^(#{1,6})\s+(.+?)\s*$/.exec(line);
    if (!m) continue;
    const level = m[1].length;
    const title = m[2].trim();
    const slug = title
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, '')
      .trim()
      .replace(/\s+/g, '-');
    tocLines.push(`${'  '.repeat(Math.max(0, level - 1))}- [${title}](#${slug})`);
  }
  return tocLines.length > 0 ? tocLines.join('\n') : '- (No headings yet)';
}

/**
 * Executes a ScrollScript `/cmd` line.
 */
export function executeSlashCommand(
  rawCmd: string,
  context: {
    markdown: string;
    entities: Record<string, ScrollEntity>;
    files?: PickedVaultFile[];
    date?: Date;
  }
): SlashCommandResult {
  const trimmed = String(rawCmd || '').trim().replace(/^\//, '');
  const spaceIdx = trimmed.indexOf(' ');
  const cmd = (spaceIdx >= 0 ? trimmed.slice(0, spaceIdx) : trimmed).toLowerCase();
  const args = spaceIdx >= 0 ? trimmed.slice(spaceIdx + 1).trim() : '';
  const ts = formatJrnlrTimestamp(context.date).stamp;

  switch (cmd) {
    case 'ts':
      return { command: 'ts', insertText: ts, message: `Inserted timestamp ${ts}` };
    case 'scene':
      return {
        command: 'scene',
        insertText: `\n---\n## Scene — ${args || ts}\n\n`,
        message: `Inserted scene break (${args || ts})`,
      };
    case 'toc':
      return {
        command: 'toc',
        insertText: `${buildMarkdownToc(context.markdown)}\n`,
        message: 'Inserted Table of Contents',
      };
    case 'peek': {
      const q = args.toLowerCase();
      const matches: Array<{ source: string; title: string; snippet: string }> = [];
      for (const ent of Object.values(context.entities)) {
        const hay = `${ent.alias} ${ent.name} ${ent.role} ${ent.summary} ${ent.traits.join(' ')}`.toLowerCase();
        if (!q || hay.includes(q)) {
          matches.push({
            source: 'entities.yaml',
            title: `@${ent.alias} (${ent.name})`,
            snippet: ent.summary || ent.role,
          });
        }
      }
      for (const f of context.files ?? []) {
        const rel = f.relativePath.replace(/\\/g, '/').toLowerCase();
        if (!rel.includes('world-bible/') && !rel.endsWith('.md')) continue;
        if (q && f.content.toLowerCase().includes(q)) {
          const idx = f.content.toLowerCase().indexOf(q);
          const snippet = f.content.slice(Math.max(0, idx - 30), idx + 90).replace(/\s+/g, ' ').trim();
          matches.push({ source: f.relativePath, title: f.name, snippet });
        }
      }
      return {
        command: 'peek',
        action: 'peek_results',
        peekMatches: matches.slice(0, 8),
        message: `Found ${matches.length} lore match(es) for "${args || '*'}"`,
      };
    }
    case 'focus':
      return {
        command: 'focus',
        action: 'toggle_focus',
        message: 'Toggled Hide-Away Writing Box',
      };
    case 'snap':
      return {
        command: 'snap',
        action: 'manual_snap',
        message: 'Creating manual .bak snapshot',
      };
    case 'rng': {
      const pool = (args || 'twist').replace(/[^A-Za-z0-9_-]/g, '') || 'twist';
      return {
        command: 'rng',
        insertText: `$rng:${pool}$`,
        message: `Inserted $rng:${pool}$ token`,
      };
    }
    case 'candle':
      return {
        command: 'candle',
        action: 'open_candle',
        message: 'Opening Candle Room',
      };
    default:
      throw new Error(`Unknown ScrollScript command: "/${cmd}"`);
  }
}

/**
 * Expands `@alias` immediately before `cursorPos` when `instant_tab_expand` is enabled.
 */
export function expandAliasAtCursor(
  markdown: string,
  cursorPos: number,
  entities: Record<string, ScrollEntity>
): { expanded: boolean; nextText: string; nextCursor: number; entity: ScrollEntity | null } {
  const before = markdown.slice(0, cursorPos);
  const m = /(^|[\s([{"'—–-])@([A-Za-z][A-Za-z0-9_-]*)$/.exec(before);
  if (!m) {
    return { expanded: false, nextText: markdown, nextCursor: cursorPos, entity: null };
  }
  const alias = m[2];
  const ent = entities[alias.toLowerCase()];
  if (!ent) {
    return { expanded: false, nextText: markdown, nextCursor: cursorPos, entity: null };
  }
  const tokenStart = cursorPos - alias.length - 1;
  const replacement = ent.name || ent.alias;
  const nextText = `${markdown.slice(0, tokenStart)}${replacement}${markdown.slice(cursorPos)}`;
  return {
    expanded: true,
    nextText,
    nextCursor: tokenStart + replacement.length,
    entity: ent,
  };
}

/**
 * Replaces every valid word-start `+tokenName` across a single document, skipping code blocks.
 */
export function replacePlusTokenInText(
  text: string,
  tokenName: string,
  replacement: string
): { text: string; count: number } {
  const cleanName = tokenName.replace(/^\+/, '').trim();
  if (!/^[A-Za-z][A-Za-z0-9_-]*$/.test(cleanName)) {
    return { text, count: 0 };
  }
  const segments = splitProtectedCode(text);
  let count = 0;
  const escaped = cleanName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`\\+${escaped}(?![A-Za-z0-9_-])`, 'g');

  const out = segments
    .map((seg) => {
      if (seg.protected) return seg.value;
      return seg.value.replace(re, (match, offset: number, whole: string) => {
        const prevChar = offset > 0 ? whole[offset - 1] : undefined;
        if (!isTokenBoundaryChar(prevChar)) return match;
        count += 1;
        return replacement;
      });
    })
    .join('');

  return { text: out, count };
}

/**
 * Computes updates for renaming/burning `+tokenName` globally across vault `.md` / `.bujo.md` files.
 */
export function renamePlusTokenAcrossFiles(
  files: PickedVaultFile[],
  tokenName: string,
  replacement: string
): {
  updates: Array<{ relativePath: string; content: string }>;
  totalReplacements: number;
} {
  const updates: Array<{ relativePath: string; content: string }> = [];
  let totalReplacements = 0;
  for (const f of files) {
    const lower = f.relativePath.toLowerCase();
    if (!lower.endsWith('.md') || lower.endsWith('.bak')) continue;
    const res = replacePlusTokenInText(f.content || '', tokenName, replacement);
    if (res.count > 0) {
      updates.push({ relativePath: f.relativePath, content: res.text });
      totalReplacements += res.count;
    }
  }
  return { updates, totalReplacements };
}

/**
 * Evaluates the Bake / Export Gate for unresolved `@alias`, `+name`, `$rng:`, and `{[...]}` tokens.
 */
export function evaluateBakeGate(
  markdown: string,
  entities: Record<string, ScrollEntity> = {}
): BakeGateReport {
  const parsed = parseScrollScript(markdown, entities);
  const issues: BakeGateIssue[] = [];

  for (const al of parsed.aliases) {
    if (!al.resolved) {
      issues.push({
        kind: 'unresolved_alias',
        token: al.raw,
        lineIndex: al.lineIndex,
        message: `Unresolved entity alias "${al.raw}" (missing from entities.yaml).`,
      });
    }
  }

  for (const pl of parsed.plusTokens) {
    issues.push({
      kind: 'unresolved_plus',
      token: pl.raw,
      lineIndex: pl.lineIndex,
      message: `Unresolved placeholder "${pl.raw}" — burn it in Candle Room or rename globally.`,
    });
  }

  for (const rng of parsed.rngTokens) {
    issues.push({
      kind: 'unresolved_rng',
      token: rng.raw,
      lineIndex: rng.lineIndex,
      message: `Unrolled generator token "${rng.raw}".`,
    });
  }

  for (const note of parsed.scrollNotes) {
    issues.push({
      kind: 'scroll_note',
      token: note.raw,
      lineIndex: note.lineIndex,
      message:
        note.kind === 'flying_carpet_todo'
          ? `Draft Flying Carpet hook "${note.raw}" will be stripped on export.`
          : `Draft scroll note "${note.raw}" will be stripped on export.`,
    });
  }

  const blockingCount = issues.length;
  return {
    ready: blockingCount === 0,
    blockingCount,
    warningCount: parsed.scrollNotes.length,
    issues,
  };
}

/**
 * Bakes ScrollScript prose into export-ready Markdown (`.md`, or input for `pandoc`/`.docx`/`.epub`/`.pdf`).
 * - Blocks by default (`strict: true`) if unresolved `@`, `+`, `$rng:`, or `{[...]}` tokens remain.
 * - When `strict: false` (or when tokens are resolved), strips `{[...]}` notes, resolves `@alias` -> `entity.name`,
 *   and rolls `$rng:<pool>$` tokens locally.
 */
export function bakeScrollScriptDocument(
  markdown: string,
  entities: Record<string, ScrollEntity> = {},
  options?: {
    strict?: boolean;
    rollRng?: boolean;
    pools?: Record<string, readonly string[]>;
    rngFn?: () => number;
    targetFormat?: 'md' | 'docx' | 'epub' | 'pdf';
  }
): BakeResult {
  const strict = options?.strict ?? true;
  const rollRng = options?.rollRng ?? true;
  const pools = { ...DEFAULT_RNG_POOLS, ...(options?.pools ?? {}) };
  const rngFn = options?.rngFn ?? Math.random;

  AnymdHookRegistry.trigger('onPreBake', {
    targetFormat: options?.targetFormat ?? 'md',
    strict,
  });

  const report = evaluateBakeGate(markdown, entities);
  if (strict && !report.ready) {
    return {
      ok: false,
      blocked: true,
      output: markdown,
      report,
      rolledPools: [],
      strippedNoteCount: 0,
      resolvedAliasCount: 0,
    };
  }

  const segments = splitProtectedCode(markdown);
  let strippedNoteCount = 0;
  let resolvedAliasCount = 0;
  const rolledPools: Array<{ pool: string; value: string }> = [];

  const out = segments
    .map((seg) => {
      if (seg.protected) return seg.value;
      let chunk = seg.value;

      // Strip internal nested doc-tab markers so exported prose stays clean
      chunk = chunk.replace(
        /^<!--\s*anymd:tab\s+id="[^"]+"\s+title="[^"]*"(?:\s+parent="[^"]*")?\s*-->\r?\n?/gm,
        ''
      );

      // Strip draft-only `{[...]}` inline scroll notes (and Flying Carpet TODO hooks)
      chunk = chunk.replace(/\{\[[\s\S]*?\]\}/g, () => {
        strippedNoteCount += 1;
        return '';
      });

      // Resolve known `@alias` -> `entity.name` (email-safe boundary)
      chunk = chunk.replace(/@([A-Za-z][A-Za-z0-9_-]*)/g, (match, alias: string, offset: number, whole: string) => {
        const prevChar = offset > 0 ? whole[offset - 1] : undefined;
        if (!isTokenBoundaryChar(prevChar)) return match;
        const ent = entities[alias.toLowerCase()];
        if (!ent) return match;
        resolvedAliasCount += 1;
        return ent.name || ent.alias;
      });

      // Roll `$rng:<pool>$` tokens when requested
      if (rollRng) {
        chunk = chunk.replace(/\$rng:([A-Za-z0-9_-]+)\$/g, (_match, pool: string) => {
          const list = pools[pool] ?? pools.twist;
          const idx = Math.min(list.length - 1, Math.max(0, Math.floor(rngFn() * list.length)));
          const value = list[idx];
          rolledPools.push({ pool, value });
          return value;
        });
      }

      // Clean double spaces introduced by stripped inline margin notes on non-empty lines
      chunk = chunk
        .split('\n')
        .map((ln) => (ln.trim().length === 0 ? '' : ln.replace(/ {2,}/g, ' ').replace(/ ([.,;:!?])/g, '$1')))
        .join('\n');

      return chunk;
    })
    .join('');

  AnymdHookRegistry.trigger('onSidecarExport', {
    targetFormat: options?.targetFormat ?? 'md',
    strippedNoteCount,
    resolvedAliasCount,
    rolledCount: rolledPools.length,
  });

  return {
    ok: true,
    blocked: false,
    output: out,
    report,
    rolledPools,
    strippedNoteCount,
    resolvedAliasCount,
  };
}

/* -------------------------------------------------------------------------- */
/*  Interactive Token Hit-Testing, Conversion & Deletion Helpers              */
/* -------------------------------------------------------------------------- */

export type InteractiveScrollTokenKind = 'note' | 'alias' | 'plus' | 'rng';

export interface InteractiveScrollToken {
  kind: InteractiveScrollTokenKind;
  raw: string;
  start: number;
  end: number;
  innerStart: number;
  innerEnd: number;
  label: string;
  resolved?: boolean;
}

/**
 * Finds the interactive ScrollScript token (`{[...]}`, `$rng:<pool>$`, `@alias`, `+name`)
 * containing `offset` (half-open `[startOffset, endOffset)`). Uses `parseScrollScript`
 * so normal prose, emails, `+1` phone numbers, math `+`, slash commands, and fenced code
 * blocks safely return `null`.
 */
export function findScrollScriptTokenAtOffset(
  markdown: string,
  offset: number,
  entities: Record<string, ScrollEntity> = {},
  preParsed?: ScrollScriptParseResult
): InteractiveScrollToken | null {
  const src = String(markdown ?? '');
  if (!src || !Number.isFinite(offset) || offset < 0 || offset >= src.length) {
    return null;
  }

  const parsed = preParsed ?? parseScrollScript(src, entities);

  for (const n of parsed.scrollNotes) {
    if (offset >= n.startOffset && offset < n.endOffset) {
      const innerStart = Math.min(n.endOffset, n.startOffset + 2);
      const innerEnd = Math.max(innerStart, n.endOffset - 2);
      return {
        kind: 'note',
        raw: n.raw,
        start: n.startOffset,
        end: n.endOffset,
        innerStart,
        innerEnd,
        label: n.inner,
      };
    }
  }

  for (const r of parsed.rngTokens) {
    if (offset >= r.startOffset && offset < r.endOffset) {
      const innerStart = Math.min(r.endOffset, r.startOffset + 5);
      const innerEnd = Math.max(innerStart, r.endOffset - 1);
      return {
        kind: 'rng',
        raw: r.raw,
        start: r.startOffset,
        end: r.endOffset,
        innerStart,
        innerEnd,
        label: r.pool,
      };
    }
  }

  for (const a of parsed.aliases) {
    if (offset >= a.startOffset && offset < a.endOffset) {
      return {
        kind: 'alias',
        raw: a.raw,
        start: a.startOffset,
        end: a.endOffset,
        innerStart: Math.min(a.endOffset, a.startOffset + 1),
        innerEnd: a.endOffset,
        label: a.alias,
        resolved: a.resolved,
      };
    }
  }

  for (const p of parsed.plusTokens) {
    if (offset >= p.startOffset && offset < p.endOffset) {
      return {
        kind: 'plus',
        raw: p.raw,
        start: p.startOffset,
        end: p.endOffset,
        innerStart: Math.min(p.endOffset, p.startOffset + 1),
        innerEnd: p.endOffset,
        label: p.name,
      };
    }
  }

  return null;
}

export function toScrollIdentifier(raw: string): string {
  let clean = String(raw || '').trim();
  if (clean.startsWith('{[') && clean.endsWith(']}')) {
    clean = clean.slice(2, -2).trim();
  }
  if (clean.startsWith('$rng:') && clean.endsWith('$')) {
    clean = clean.slice(5, -1).trim();
  }
  clean = clean.replace(/^[@+]+/, '').trim();
  if (clean.includes('|')) {
    clean = clean.split('|')[0].trim();
  }
  clean = clean
    .replace(/[^A-Za-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!clean || !/^[A-Za-z]/.test(clean)) {
    return `token_${clean || 'item'}`;
  }
  return clean;
}

export function convertScrollScriptToken(
  markdown: string,
  token: InteractiveScrollToken,
  target: 'alias' | 'plus' | 'note'
): { nextText: string; replacement: string; start: number; end: number } {
  const src = String(markdown ?? '');
  const baseLabel = (token.label || token.raw).trim();
  let replacement: string;
  if (target === 'alias') {
    replacement = `@${toScrollIdentifier(baseLabel)}`;
  } else if (target === 'plus') {
    replacement = `+${toScrollIdentifier(baseLabel)}`;
  } else {
    const noteBody = baseLabel || toScrollIdentifier(token.raw);
    replacement = `{[${noteBody}]}`;
  }

  const nextText = `${src.slice(0, token.start)}${replacement}${src.slice(token.end)}`;
  return {
    nextText,
    replacement,
    start: token.start,
    end: token.start + replacement.length,
  };
}

export function deleteScrollScriptToken(
  markdown: string,
  token: InteractiveScrollToken
): { nextText: string; caretOffset: number } {
  const src = String(markdown ?? '');
  const before = src.slice(0, token.start);
  const after = src.slice(token.end);
  const collapseSpace = before.endsWith(' ') && after.startsWith(' ');
  const nextText = `${before}${collapseSpace ? after.slice(1) : after}`;
  return { nextText, caretOffset: token.start };
}
