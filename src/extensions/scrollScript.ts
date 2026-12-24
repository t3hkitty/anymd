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
import { parseYamlFrontmatter } from '../utils/yamlFrontmatterParser';
import {
  atomicBulkCommit,
  atomicUpsertVaultFile,
  formatJrnlrTimestamp,
  type FsaDirectoryHandleLike,
} from './atomicFlatFile';

export type AliasEntityType =
  | 'character'
  | 'location'
  | 'item'
  | 'faction'
  | 'concept'
  | 'custom';

export const ALIAS_ENTITY_TYPES: readonly AliasEntityType[] = [
  'character',
  'location',
  'item',
  'faction',
  'concept',
  'custom',
] as const;

export interface AliasFieldDefinition {
  key: string;
  label: string;
  placeholder: string;
  multiline?: boolean;
}

export const ALIAS_TYPE_FIELD_SCHEMAS: Record<AliasEntityType, readonly AliasFieldDefinition[]> = {
  character: [
    { key: 'role', label: 'Role', placeholder: 'e.g. Scout, Archivist, Rival' },
    { key: 'pronouns', label: 'Pronouns', placeholder: 'e.g. she/her, they/them' },
    { key: 'traits', label: 'Traits (comma-separated)', placeholder: 'alert, stubborn, dry wit' },
    { key: 'relationships', label: 'Relationships', placeholder: 'Allied with @maya; owes @kellan' },
    { key: 'notes', label: 'Notes', placeholder: 'Voice cues, arc notes, secrets...', multiline: true },
  ],
  location: [
    { key: 'region', label: 'Region / Parent', placeholder: 'e.g. Lower Docks, North Ridge' },
    { key: 'climate', label: 'Climate / Vibe', placeholder: 'Salt mist, lantern-lit, bustling' },
    { key: 'landmarks', label: 'Landmarks', placeholder: 'Old bell tower, canal lock #3' },
    { key: 'notes', label: 'Notes', placeholder: 'Sensory details, transit links...', multiline: true },
  ],
  item: [
    { key: 'category', label: 'Category', placeholder: 'e.g. Relic, Tool, Document' },
    { key: 'owner', label: 'Owner / Location', placeholder: 'Held by @lyra / Vault shelf B' },
    { key: 'properties', label: 'Properties', placeholder: 'Brass-bound, warm to the touch' },
    { key: 'notes', label: 'Notes', placeholder: 'Origin, limits, story role...', multiline: true },
  ],
  faction: [
    { key: 'leaders', label: 'Leader / Members', placeholder: 'Led by @warden; dock clerks' },
    { key: 'goals', label: 'Goals', placeholder: 'Control night-ferry charters' },
    { key: 'territory', label: 'Territory', placeholder: 'East Wharf and Customs Hall' },
    { key: 'notes', label: 'Notes', placeholder: 'Alliances, rivalries, emblems...', multiline: true },
  ],
  concept: [
    { key: 'category', label: 'Category', placeholder: 'e.g. Law, Magic Rule, Custom' },
    { key: 'rules', label: 'Rules / Constraints', placeholder: 'Cannot cross running salt water' },
    { key: 'related_terms', label: 'Related Terms', placeholder: '@bell_curfew, @wax_seal' },
    { key: 'notes', label: 'Notes', placeholder: 'Implications, edge cases...', multiline: true },
  ],
  custom: [
    { key: 'notes', label: 'Notes', placeholder: 'General notes for this entry...', multiline: true },
  ],
};

export interface ScrollEntity {
  alias: string;
  name: string;
  role: string;
  summary: string;
  traits: string[];
  worldBiblePath?: string;
  type?: AliasEntityType;
  fields?: Record<string, string>;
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
  kind: 'unresolved_alias' | 'unresolved_plus' | 'unresolved_rng' | 'scroll_note' | 'missing_link';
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
  resolvedLinkCount: number;
  strippedStyleMarkerCount: number;
}

export type LinkedCellSourceKind = 'csv' | 'md';

export interface ParsedLinkedCellToken {
  raw: string;
  sourcePath: string;
  selector: string;
  sourceKind: LinkedCellSourceKind;
  startOffset: number;
  endOffset: number;
  lineIndex: number;
}

export interface ResolvedLinkedCell {
  token: ParsedLinkedCellToken;
  ok: boolean;
  value: string;
  sourcePath: string;
  error?: string;
  errorKind?: 'missing_file' | 'invalid_selector' | 'missing_value';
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
  let inFields = false;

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
      inFields = false;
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
      inFields = false;
      continue;
    }

    if (!current) continue;

    if (inFields) {
      if (indent >= 6) {
        const fColon = trimmed.indexOf(':');
        if (fColon > 0) {
          const fKey = trimmed.slice(0, fColon).trim();
          const fVal = unquoteYaml(trimmed.slice(fColon + 1).trim());
          if (fKey) {
            if (!current.fields) current.fields = {};
            current.fields[fKey] = fVal;
          }
        }
        continue;
      }
      inFields = false;
    }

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
    else if (key === 'type') {
      const cand = unquoteYaml(rawVal).toLowerCase() as AliasEntityType;
      if ((ALIAS_ENTITY_TYPES as readonly string[]).includes(cand)) {
        current.type = cand;
      }
    } else if (key === 'fields') {
      if (!rawVal) {
        inFields = true;
      } else if (rawVal === '{}') {
        current.fields = {};
      }
    } else if (key === 'world_bible' || key === 'worldBiblePath') {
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
    if (ent.type && (ALIAS_ENTITY_TYPES as readonly string[]).includes(ent.type)) {
      lines.push(`    type: ${JSON.stringify(ent.type)}`);
    }
    lines.push(`    role: ${JSON.stringify(ent.role || 'character')}`);
    lines.push(`    summary: ${JSON.stringify(ent.summary || '')}`);
    if (ent.worldBiblePath) {
      lines.push(`    world_bible: ${JSON.stringify(ent.worldBiblePath)}`);
    }
    const traits = Array.isArray(ent.traits) ? ent.traits.filter(Boolean) : [];
    lines.push(`    traits: [${traits.map((t) => JSON.stringify(t)).join(', ')}]`);
    const fieldEntries = ent.fields
      ? Object.entries(ent.fields).filter(([k, v]) => k.trim() && String(v ?? '').length > 0)
      : [];
    if (fieldEntries.length > 0) {
      lines.push('    fields:');
      for (const [k, v] of fieldEntries) {
        lines.push(`      ${k.trim()}: ${JSON.stringify(String(v))}`);
      }
    }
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
  const rngRe = /\$rng:([^$\r\n]+)\$/g;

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
      const pool = m[1].trim();
      if (!pool) continue;
      const startOffset = seg.start + m.index;
      rngTokens.push({
        pool,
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

/* -------------------------------------------------------------------------- */
/*  Linked Cells (`.csv` & `.md` Live Data Sources) & Table Builder           */
/* -------------------------------------------------------------------------- */

function normalizeLinkRelPath(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/\/+/g, '/')
    .replace(/^\.\//, '')
    .replace(/\/$/, '');
}

function isUnsafeLinkPath(raw: string): boolean {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return true;
  if (/^[A-Za-z]:/.test(trimmed) || /^[\\/]/.test(trimmed)) return true;
  const parts = trimmed.replace(/\\/g, '/').split('/');
  return parts.some((seg) => seg === '..');
}

function dirnameRelPath(relPath: string): string {
  const clean = normalizeLinkRelPath(relPath);
  const idx = clean.lastIndexOf('/');
  return idx >= 0 ? clean.slice(0, idx) : '';
}

function stripLeadingFrontmatter(markdown: string): string {
  return String(markdown || '').replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
}

function splitPipeRow(line: string): string[] {
  const trimmed = line.trim();
  const inner = trimmed.replace(/^\|/, '').replace(/\|$/, '');
  const cells: string[] = [];
  let cur = '';
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (ch === '\\' && i + 1 < inner.length && inner[i + 1] === '|') {
      cur += '|';
      i += 1;
      continue;
    }
    if (ch === '|') {
      cells.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  cells.push(cur.trim());
  return cells;
}

function isPipeSeparatorRow(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|') && !trimmed.includes('-')) return false;
  const cells = splitPipeRow(trimmed);
  return cells.length > 0 && cells.every((c) => /^:?-{3,}:?$/.test(c.replace(/\s+/g, '')));
}

function sanitizePipeTableCell(value: string): string {
  return String(value ?? '')
    .replace(/\r?\n+/g, ' ')
    .replace(/(?<!\\)\|/g, '\\|')
    .trim();
}

/**
 * RFC-4180-safe CSV parser handling quoted commas, escaped `""`, CRLF/LF, and UTF-8 BOM.
 */
export function parseCsvTable(csvText: string): { headers: string[]; rows: string[][] } {
  const src = String(csvText ?? '').replace(/^\uFEFF/, '');
  if (!src.trim()) {
    return { headers: [], rows: [] };
  }

  const allRows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r') {
      row.push(field.trim());
      field = '';
      allRows.push(row);
      row = [];
      if (src[i + 1] === '\n') i += 1;
    } else if (ch === '\n') {
      row.push(field.trim());
      field = '';
      allRows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    allRows.push(row);
  }

  const nonEmpty = allRows.filter((r) => r.some((cell) => cell.length > 0));
  if (nonEmpty.length === 0) {
    return { headers: [], rows: [] };
  }

  return {
    headers: nonEmpty[0],
    rows: nonEmpty.slice(1),
  };
}

/**
 * Extracts GFM pipe tables from Markdown, skipping YAML frontmatter and fenced code blocks.
 */
export function parseMarkdownTables(
  markdown: string
): Array<{ headers: string[]; rows: string[][] }> {
  const body = stripLeadingFrontmatter(markdown);
  const lines = body.split(/\r?\n/);
  const tables: Array<{ headers: string[]; rows: string[][] }> = [];
  let inFence = false;

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (/^```/.test(trimmed)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;

    if (
      i + 1 < lines.length &&
      trimmed.includes('|') &&
      isPipeSeparatorRow(lines[i + 1])
    ) {
      const headers = splitPipeRow(lines[i]);
      const rows: string[][] = [];
      let j = i + 2;
      while (j < lines.length) {
        const rowTrim = lines[j].trim();
        if (!rowTrim || !rowTrim.includes('|') || /^```/.test(rowTrim)) break;
        const parsedRow = splitPipeRow(lines[j]);
        while (parsedRow.length < headers.length) parsedRow.push('');
        rows.push(parsedRow.slice(0, headers.length));
        j += 1;
      }
      tables.push({ headers, rows });
      i = j - 1;
    }
  }

  return tables;
}

/**
 * Extracts the trimmed text under a matching Markdown heading (`#`..`######`, case-insensitive)
 * up to the next heading of equal or higher level, ignoring frontmatter and fenced code blocks.
 */
export function extractMarkdownHeadingSection(
  markdown: string,
  headingQuery: string
): string | null {
  const query = String(headingQuery || '').trim().toLowerCase();
  if (!query) return null;

  const body = stripLeadingFrontmatter(markdown);
  const lines = body.split(/\r?\n/);
  let inFence = false;
  let targetLevel: number | null = null;
  const collected: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (/^```/.test(trimmed)) {
      inFence = !inFence;
      if (targetLevel !== null) collected.push(line);
      continue;
    }

    if (!inFence) {
      const hm = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(trimmed);
      if (hm) {
        const level = hm[1].length;
        const title = hm[2].trim();
        if (targetLevel !== null) {
          if (level <= targetLevel) break;
        } else if (title.toLowerCase() === query) {
          targetLevel = level;
          continue;
        }
      }
    }

    if (targetLevel !== null) {
      collected.push(line);
    }
  }

  if (targetLevel === null) return null;
  return collected.join('\n').trim();
}

/**
 * Parses `{{link:<relativePath>#<selector>}}` tokens outside protected code spans/fences.
 */
export function parseLinkedCellTokens(markdown: string): ParsedLinkedCellToken[] {
  const src = String(markdown ?? '');
  if (!src || !src.includes('{{link:')) return [];

  const lineStarts = buildLineStarts(src);
  const segments = splitProtectedCode(src);
  const linkRe = /\{\{link:([^#\r\n{}]+)#([^\r\n{}]+)\}\}/g;
  const out: ParsedLinkedCellToken[] = [];

  for (const seg of segments) {
    if (seg.protected) continue;
    linkRe.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = linkRe.exec(seg.value)) !== null) {
      const raw = m[0];
      const sourcePath = m[1].trim();
      const selector = m[2].trim();
      const startOffset = seg.start + m.index;
      const sourceKind: LinkedCellSourceKind = sourcePath.toLowerCase().endsWith('.csv')
        ? 'csv'
        : 'md';
      out.push({
        raw,
        sourcePath,
        selector,
        sourceKind,
        startOffset,
        endOffset: startOffset + raw.length,
        lineIndex: offsetToLine(lineStarts, startOffset),
      });
    }
  }

  return out;
}

function resolveTableCellFromSelector(
  table: { headers: string[]; rows: string[][] },
  selectorBody: string,
  sourcePath: string,
  token: ParsedLinkedCellToken
): ResolvedLinkedCell {
  const parts = selectorBody
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  const params = new Map<string, string>();
  for (const p of parts) {
    const eq = p.indexOf('=');
    if (eq > 0) {
      params.set(p.slice(0, eq).trim().toLowerCase(), p.slice(eq + 1).trim());
    }
  }

  const resolveColIndex = (colSpec: string | undefined): number => {
    if (!colSpec) return -1;
    const asNum = Number(colSpec);
    if (Number.isInteger(asNum) && asNum >= 1 && asNum <= table.headers.length) {
      return asNum - 1;
    }
    const targetLower = colSpec.toLowerCase();
    return table.headers.findIndex((h) => h.trim().toLowerCase() === targetLower);
  };

  const colSpec = params.get('col');
  const colIdx = resolveColIndex(colSpec);
  if (colIdx < 0) {
    return {
      token,
      ok: false,
      value: '',
      sourcePath,
      errorKind: 'invalid_selector',
      error: `Column "${colSpec || ''}" not found in "${sourcePath}".`,
    };
  }

  const whereSpec = params.get('where');
  const keySpec = params.get('key');
  if (whereSpec || keySpec) {
    let matchColIdx = 0;
    let matchVal = keySpec ?? '';
    if (whereSpec) {
      const colonIdx = whereSpec.indexOf(':');
      if (colonIdx <= 0) {
        return {
          token,
          ok: false,
          value: '',
          sourcePath,
          errorKind: 'invalid_selector',
          error: `Invalid where selector "${whereSpec}" (expected col:value).`,
        };
      }
      const matchColName = whereSpec.slice(0, colonIdx).trim();
      matchVal = whereSpec.slice(colonIdx + 1).trim();
      const foundCol = resolveColIndex(matchColName);
      if (foundCol < 0) {
        return {
          token,
          ok: false,
          value: '',
          sourcePath,
          errorKind: 'invalid_selector',
          error: `Match column "${matchColName}" not found in "${sourcePath}".`,
        };
      }
      matchColIdx = foundCol;
    }
    const matchLower = matchVal.toLowerCase();
    const matchedRow = table.rows.find(
      (r) => String(r[matchColIdx] ?? '').trim().toLowerCase() === matchLower
    );
    if (!matchedRow) {
      return {
        token,
        ok: false,
        value: '',
        sourcePath,
        errorKind: 'missing_value',
        error: `No row matching "${matchVal}" found in "${sourcePath}".`,
      };
    }
    return {
      token,
      ok: true,
      value: String(matchedRow[colIdx] ?? ''),
      sourcePath,
    };
  }

  const rowSpec = params.get('row');
  const rowNum = Number(rowSpec);
  if (!Number.isInteger(rowNum) || rowNum < 1 || rowNum > table.rows.length) {
    return {
      token,
      ok: false,
      value: '',
      sourcePath,
      errorKind: 'missing_value',
      error: `Row ${rowSpec || '?'} out of range (1..${table.rows.length}) in "${sourcePath}".`,
    };
  }

  return {
    token,
    ok: true,
    value: String(table.rows[rowNum - 1][colIdx] ?? ''),
    sourcePath,
  };
}

function getNestedValueByDotPath(obj: Record<string, unknown>, dotPath: string): unknown {
  const segments = dotPath
    .split('.')
    .map((s) => s.trim())
    .filter(Boolean);
  let cur: unknown = obj;
  for (const seg of segments) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return undefined;
    const rec = cur as Record<string, unknown>;
    if (seg in rec) {
      cur = rec[seg];
    } else {
      const ciKey = Object.keys(rec).find((k) => k.toLowerCase() === seg.toLowerCase());
      if (!ciKey) return undefined;
      cur = rec[ciKey];
    }
  }
  return cur;
}

/**
 * Resolves a single parsed `{{link:...}}` token against the vault `files` array.
 */
export function resolveLinkedCellToken(
  token: ParsedLinkedCellToken,
  files: PickedVaultFile[],
  options?: { basePath?: string }
): ResolvedLinkedCell {
  if (isUnsafeLinkPath(token.sourcePath)) {
    return {
      token,
      ok: false,
      value: '',
      sourcePath: token.sourcePath,
      errorKind: 'invalid_selector',
      error: `Unsafe linked source path: "${token.sourcePath}".`,
    };
  }

  const normTarget = normalizeLinkRelPath(token.sourcePath);
  const targetLower = normTarget.toLowerCase();
  const baseDir = options?.basePath ? dirnameRelPath(options.basePath) : '';
  const relativeTarget = baseDir
    ? normalizeLinkRelPath(`${baseDir}/${normTarget}`).toLowerCase()
    : '';

  const found = (files || []).find((f) => {
    const fNorm = normalizeLinkRelPath(f.relativePath || f.name).toLowerCase();
    return fNorm === targetLower || (Boolean(relativeTarget) && fNorm === relativeTarget);
  });

  if (!found) {
    return {
      token,
      ok: false,
      value: '',
      sourcePath: normTarget,
      errorKind: 'missing_file',
      error: `Linked source file missing: "${normTarget}"`,
    };
  }

  const sourcePath = normalizeLinkRelPath(found.relativePath || found.name);
  const content = String(found.content ?? '');

  if (token.sourceKind === 'csv') {
    const csv = parseCsvTable(content);
    if (csv.headers.length === 0) {
      return {
        token,
        ok: false,
        value: '',
        sourcePath,
        errorKind: 'missing_value',
        error: `CSV file "${sourcePath}" has no header row.`,
      };
    }
    return resolveTableCellFromSelector(csv, token.selector, sourcePath, token);
  }

  const sel = token.selector.trim();
  const selLower = sel.toLowerCase();

  if (selLower.startsWith('yaml:') || selLower.startsWith('fm:')) {
    const keyPath = sel.slice(sel.indexOf(':') + 1).trim();
    if (!keyPath) {
      return {
        token,
        ok: false,
        value: '',
        sourcePath,
        errorKind: 'invalid_selector',
        error: `Empty YAML key selector in "${token.raw}".`,
      };
    }
    const { metadata } = parseYamlFrontmatter(content);
    const val = getNestedValueByDotPath(metadata as Record<string, unknown>, keyPath);
    if (val === undefined || val === null) {
      return {
        token,
        ok: false,
        value: '',
        sourcePath,
        errorKind: 'missing_value',
        error: `YAML frontmatter key "${keyPath}" not found in "${sourcePath}".`,
      };
    }
    const textVal = Array.isArray(val) ? val.map((item) => String(item)).join(', ') : String(val);
    return { token, ok: true, value: textVal, sourcePath };
  }

  if (selLower.startsWith('heading:') || selLower.startsWith('section:')) {
    const heading = sel.slice(sel.indexOf(':') + 1).trim();
    const extracted = extractMarkdownHeadingSection(content, heading);
    if (extracted === null) {
      return {
        token,
        ok: false,
        value: '',
        sourcePath,
        errorKind: 'missing_value',
        error: `Heading "${heading}" not found in "${sourcePath}".`,
      };
    }
    return { token, ok: true, value: extracted, sourcePath };
  }

  if (selLower.startsWith('table:')) {
    const body = sel.slice('table:'.length).trim();
    const tableMatch = /(?:^|,)\s*t=(\d+)\s*(?:,|$)/i.exec(body);
    const tableIndex = tableMatch ? Math.max(0, Number(tableMatch[1]) - 1) : 0;
    const tables = parseMarkdownTables(content);
    if (tables.length === 0 || tableIndex >= tables.length) {
      return {
        token,
        ok: false,
        value: '',
        sourcePath,
        errorKind: 'missing_value',
        error: `Markdown table #${tableIndex + 1} not found in "${sourcePath}".`,
      };
    }
    return resolveTableCellFromSelector(tables[tableIndex], body, sourcePath, token);
  }

  return {
    token,
    ok: false,
    value: '',
    sourcePath,
    errorKind: 'invalid_selector',
    error: `Unsupported Markdown link selector "${sel}" (use yaml:, heading:, or table:).`,
  };
}

export function resolveAllLinkedCells(
  markdown: string,
  files: PickedVaultFile[] = [],
  options?: { basePath?: string }
): ResolvedLinkedCell[] {
  return parseLinkedCellTokens(markdown).map((tok) =>
    resolveLinkedCellToken(tok, files, options)
  );
}

/**
 * Replaces every resolved `{{link:...}}` token outside code spans with its live value.
 * Values sitting inside Markdown pipe-table rows are sanitized (`\n` -> space, `|` -> `\|`).
 */
export function flattenLinkedCellsInMarkdown(
  markdown: string,
  files: PickedVaultFile[] = [],
  options?: { basePath?: string }
): {
  output: string;
  resolved: ResolvedLinkedCell[];
  missing: ResolvedLinkedCell[];
  resolvedCount: number;
} {
  const src = String(markdown ?? '');
  const resolved = resolveAllLinkedCells(src, files, options);
  const missing = resolved.filter((r) => !r.ok);
  if (resolved.length === 0) {
    return { output: src, resolved, missing, resolvedCount: 0 };
  }

  let out = src;
  let resolvedCount = 0;
  for (let i = resolved.length - 1; i >= 0; i--) {
    const item = resolved[i];
    if (!item.ok) continue;
    const lineStart = out.lastIndexOf('\n', Math.max(0, item.token.startOffset - 1)) + 1;
    const linePrefix = out.slice(lineStart, item.token.startOffset);
    const inTableRow = /^\s*\|/.test(linePrefix);
    const value = inTableRow ? sanitizePipeTableCell(item.value) : item.value;
    out = `${out.slice(0, item.token.startOffset)}${value}${out.slice(item.token.endOffset)}`;
    resolvedCount += 1;
  }

  return { output: out, resolved, missing, resolvedCount };
}

/**
 * Generates a Markdown pipe table populated with live `{{link:...}}` tokens from a
 * `.csv` file, `.md` source table, or `.md` YAML frontmatter keys.
 */
export function buildLinkedTableMarkdown(options: {
  sourcePath: string;
  sourceFile: PickedVaultFile;
  mode: 'csv' | 'md-table' | 'md-yaml';
  maxRows?: number;
  align?: 'left' | 'center' | 'right';
}): string {
  const cleanSource = normalizeLinkRelPath(options.sourcePath || options.sourceFile.relativePath);
  const alignSep =
    options.align === 'center' ? ':---:' : options.align === 'right' ? '---:' : '---';
  const limit = Math.max(1, Math.min(50, options.maxRows ?? 10));
  const content = String(options.sourceFile.content ?? '');

  if (options.mode === 'csv') {
    const csv = parseCsvTable(content);
    if (csv.headers.length === 0) return '';
    const headerRow = `| ${csv.headers.map(sanitizePipeTableCell).join(' | ')} |`;
    const sepRow = `| ${csv.headers.map(() => alignSep).join(' | ')} |`;
    const count = Math.min(limit, csv.rows.length);
    const dataRows: string[] = [];
    for (let r = 0; r < count; r++) {
      const cells = csv.headers.map(
        (h, cIdx) => `{{link:${cleanSource}#row=${r + 1},col=${h.trim() || cIdx + 1}}}`
      );
      dataRows.push(`| ${cells.join(' | ')} |`);
    }
    return [headerRow, sepRow, ...dataRows].join('\n');
  }

  if (options.mode === 'md-table') {
    const tables = parseMarkdownTables(content);
    if (tables.length === 0) return '';
    const first = tables[0];
    const headerRow = `| ${first.headers.map(sanitizePipeTableCell).join(' | ')} |`;
    const sepRow = `| ${first.headers.map(() => alignSep).join(' | ')} |`;
    const count = Math.min(limit, first.rows.length);
    const dataRows: string[] = [];
    for (let r = 0; r < count; r++) {
      const cells = first.headers.map(
        (h, cIdx) => `{{link:${cleanSource}#table:row=${r + 1},col=${h.trim() || cIdx + 1}}}`
      );
      dataRows.push(`| ${cells.join(' | ')} |`);
    }
    return [headerRow, sepRow, ...dataRows].join('\n');
  }

  const { metadata } = parseYamlFrontmatter(content);
  const keys = Object.keys(metadata).slice(0, limit);
  if (keys.length === 0) return '';
  const headerRow = '| Key | Value |';
  const sepRow = `| ${alignSep} | ${alignSep} |`;
  const dataRows = keys.map((k) => `| ${sanitizePipeTableCell(k)} | {{link:${cleanSource}#yaml:${k}}} |`);
  return [headerRow, sepRow, ...dataRows].join('\n');
}

/**
 * Evaluates the Bake / Export Gate for unresolved `@alias`, `+name`, `$rng:`, `{[...]}`,
 * and `{{link:...}}` tokens.
 */
export function evaluateBakeGate(
  markdown: string,
  entities: Record<string, ScrollEntity> = {},
  options?: { files?: PickedVaultFile[]; basePath?: string }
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

  const linkedResults = resolveAllLinkedCells(markdown, options?.files ?? [], {
    basePath: options?.basePath,
  });
  for (const res of linkedResults) {
    if (!res.ok) {
      issues.push({
        kind: 'missing_link',
        token: res.token.raw,
        lineIndex: res.token.lineIndex,
        message: res.error || `Linked source could not be resolved for "${res.token.raw}".`,
      });
    }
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
 * - Always blocks bake when any `{{link:...}}` source file/value is missing (even when `strict: false`).
 * - Blocks by default (`strict: true`) if unresolved `@`, `+`, `$rng:`, or `{[...]}` tokens remain.
 * - Flattens resolved linked cells (table-safe), strips `{[...]}` notes, optionally strips
 *   `<!-- anymd:style ... -->` markers, resolves `@alias` -> `entity.name`, and rolls `$rng:<pool>$`.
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
    files?: PickedVaultFile[];
    basePath?: string;
    stripStyleMarkers?: boolean;
  }
): BakeResult {
  const strict = options?.strict ?? true;
  const rollRng = options?.rollRng ?? true;
  const stripStyleMarkers = options?.stripStyleMarkers ?? true;
  const pools = { ...DEFAULT_RNG_POOLS, ...(options?.pools ?? {}) };
  const rngFn = options?.rngFn ?? Math.random;

  AnymdHookRegistry.trigger('onPreBake', {
    targetFormat: options?.targetFormat ?? 'md',
    strict,
  });

  const report = evaluateBakeGate(markdown, entities, {
    files: options?.files,
    basePath: options?.basePath,
  });
  const hasMissingLink = report.issues.some((i) => i.kind === 'missing_link');
  if (hasMissingLink || (strict && !report.ready)) {
    return {
      ok: false,
      blocked: true,
      output: markdown,
      report,
      rolledPools: [],
      strippedNoteCount: 0,
      resolvedAliasCount: 0,
      resolvedLinkCount: 0,
      strippedStyleMarkerCount: 0,
    };
  }

  const flattened = flattenLinkedCellsInMarkdown(markdown, options?.files ?? [], {
    basePath: options?.basePath,
  });
  const resolvedLinkCount = flattened.resolvedCount;

  const segments = splitProtectedCode(flattened.output);
  let strippedNoteCount = 0;
  let resolvedAliasCount = 0;
  let strippedStyleMarkerCount = 0;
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

      // Strip non-destructive style wrapper markers when requested
      if (stripStyleMarkers) {
        chunk = chunk.replace(
          /<!--\s*\/?anymd:style(?:\s+id="[^"]*")?\s*-->/g,
          () => {
            strippedStyleMarkerCount += 1;
            return '';
          }
        );
      }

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
        chunk = chunk.replace(/\$rng:([^$\r\n]+)\$/g, (match, rawPool: string) => {
          const pool = String(rawPool || '').trim();
          if (!pool) return match;
          const list = pools[pool] ?? pools[pool.toLowerCase()] ?? pools.twist;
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
    resolvedLinkCount,
    strippedStyleMarkerCount,
  });

  return {
    ok: true,
    blocked: false,
    output: out,
    report,
    rolledPools,
    strippedNoteCount,
    resolvedAliasCount,
    resolvedLinkCount,
    strippedStyleMarkerCount,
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

/* -------------------------------------------------------------------------- */
/*  Bare `$rng$` Detection, Colon Normalization & Pool Suggestion Helpers     */
/* -------------------------------------------------------------------------- */

export function normalizeRngPoolInput(rawInput: string): string {
  return String(rawInput ?? '')
    .trim()
    .replace(/^:+/, '')
    .replace(/[\r\n$]+/g, '')
    .trim();
}

export function formatRngToken(rawInput: string): string | null {
  const clean = normalizeRngPoolInput(rawInput);
  if (!clean) return null;
  return `$rng:${clean}$`;
}

/**
 * Detects bare `$rng$` immediately ending at `cursorOffset` outside protected code spans
 * and without overlapping any existing `$rng:<pool>$` token.
 */
export function detectBareRngAtCursor(
  markdown: string,
  cursorOffset: number
): { start: number; end: number; raw: string } | null {
  const src = String(markdown ?? '');
  if (!Number.isFinite(cursorOffset) || cursorOffset < 5 || cursorOffset > src.length) {
    return null;
  }
  const start = cursorOffset - 5;
  if (src.slice(start, cursorOffset) !== '$rng$') {
    return null;
  }

  const segments = splitProtectedCode(src);
  const inUnprotected = segments.some(
    (seg) => !seg.protected && start >= seg.start && cursorOffset <= seg.start + seg.value.length
  );
  if (!inUnprotected) return null;

  // Ensure the match is not part of an existing `$rng:<pool>$` token
  const parsed = parseScrollScript(src);
  const overlapsExistingRng = parsed.rngTokens.some(
    (tok) => start < tok.endOffset && cursorOffset > tok.startOffset
  );
  if (overlapsExistingRng) return null;

  return { start, end: cursorOffset, raw: '$rng$' };
}

export function replaceBareRngRange(
  markdown: string,
  range: { start: number; end: number },
  rawInput: string
): { ok: boolean; nextText: string; token: string | null; caretOffset: number } {
  const src = String(markdown ?? '');
  const token = formatRngToken(rawInput);
  if (!token) {
    return {
      ok: false,
      nextText: src,
      token: null,
      caretOffset: Math.max(0, Math.min(src.length, range.end)),
    };
  }
  const s = Math.max(0, Math.min(src.length, range.start));
  const e = Math.max(s, Math.min(src.length, range.end));
  const nextText = `${src.slice(0, s)}${token}${src.slice(e)}`;
  return {
    ok: true,
    nextText,
    token,
    caretOffset: s + token.length,
  };
}

const VAULT_RNG_CANDIDATES = new Set([
  'rng-pools.yaml',
  '.anymd/rng-pools.yaml',
  'rng.yaml',
  '.anymd/rng.yaml',
]);

export function loadVaultRngPools(files: PickedVaultFile[] = []): Record<string, string[]> {
  const pools: Record<string, string[]> = {};
  for (const [k, list] of Object.entries(DEFAULT_RNG_POOLS)) {
    pools[k] = [...list];
  }

  for (const f of files || []) {
    const rel = String(f.relativePath || f.name)
      .replace(/\\/g, '/')
      .replace(/^\.\//, '')
      .toLowerCase();
    if (!VAULT_RNG_CANDIDATES.has(rel) || !f.content) continue;

    const lines = String(f.content).split(/\r?\n/);
    let currentKey: string | null = null;
    for (const rawLine of lines) {
      const trimmed = rawLine.trim();
      if (!trimmed || trimmed.startsWith('#') || trimmed === '---' || trimmed === 'pools:') {
        continue;
      }
      if (trimmed.startsWith('- ') && currentKey) {
        const item = unquoteYaml(trimmed.slice(2));
        if (item) {
          if (!pools[currentKey]) pools[currentKey] = [];
          pools[currentKey].push(item);
        }
        continue;
      }
      const colon = trimmed.indexOf(':');
      if (colon <= 0) continue;
      const key = trimmed.slice(0, colon).trim();
      const rest = trimmed.slice(colon + 1).trim();
      if (!key) continue;
      if (rest.startsWith('[') && rest.endsWith(']')) {
        const inner = rest.slice(1, -1).trim();
        const items = inner
          ? inner.split(',').map((s) => unquoteYaml(s)).filter(Boolean)
          : [];
        if (items.length > 0) {
          pools[key] = items;
        }
        currentKey = null;
      } else if (!rest) {
        currentKey = key;
        if (!pools[currentKey]) pools[currentKey] = [];
      }
    }
  }

  return pools;
}

export function filterRngPoolSuggestions(
  query: string,
  availablePools: readonly string[]
): string[] {
  const q = normalizeRngPoolInput(query).toLowerCase();
  const seen = new Set<string>();
  const prefix: string[] = [];
  const substr: string[] = [];

  for (const rawPool of availablePools) {
    const name = String(rawPool || '').trim();
    if (!name) continue;
    const lower = name.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);

    if (!q || lower.startsWith(q)) {
      prefix.push(name);
    } else if (lower.includes(q)) {
      substr.push(name);
    }
  }

  return [...prefix, ...substr];
}

export function rollRngPoolValue(
  poolName: string,
  pools: Record<string, readonly string[]> = DEFAULT_RNG_POOLS,
  rngFn: () => number = Math.random
): { matchedPool: boolean; poolKey: string; value: string } {
  const target = normalizeRngPoolInput(poolName).toLowerCase();
  if (!target) {
    return { matchedPool: false, poolKey: '', value: '' };
  }
  const matchedKey = Object.keys(pools).find((k) => k.toLowerCase() === target);
  if (!matchedKey) {
    return { matchedPool: false, poolKey: '', value: '' };
  }
  const list = pools[matchedKey];
  if (!list || list.length === 0) {
    return { matchedPool: false, poolKey: '', value: '' };
  }
  const idx = Math.min(list.length - 1, Math.max(0, Math.floor(rngFn() * list.length)));
  return { matchedPool: true, poolKey: matchedKey, value: list[idx] };
}

/* -------------------------------------------------------------------------- */
/*  @alias Index Card Backlinks, Safe Replace & Scoped +placeholder Helpers   */
/* -------------------------------------------------------------------------- */

export interface AliasUsageOccurrence {
  filePath: string;
  lineNumber: number;
  startOffset: number;
  endOffset: number;
  sectionHeading: string;
  snippet: string;
}

export interface AliasBacklinkFileGroup {
  filePath: string;
  count: number;
  occurrences: AliasUsageOccurrence[];
}

function escapeAliasRegExp(s: string): string {
  return String(s ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function slugifyEntityFileName(raw: string): string {
  return (
    String(raw || '')
      .toLowerCase()
      .replace(/^@+/, '')
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'entity'
  );
}

function nearestHeadingAtOffset(text: string, offset: number): string {
  const before = text.slice(0, offset);
  const lines = before.split(/\r?\n/);
  let inFence = false;
  let lastHeading = '';
  for (const line of lines) {
    const t = line.trim();
    if (/^```/.test(t)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const hm = /^(#{1,6})\s+(.+?)\s*$/.exec(t);
    if (hm) lastHeading = hm[2].trim();
  }
  return lastHeading;
}

/**
 * Scans loaded vault Markdown files for every valid `@alias` occurrence (ignoring emails
 * and fenced/inline code blocks via `parseScrollScript`).
 */
export function findAliasBacklinks(
  files: PickedVaultFile[],
  aliasName: string,
  options?: { activePath?: string; activeContent?: string }
): { totalMatches: number; files: AliasBacklinkFileGroup[] } {
  const clean = String(aliasName ?? '').replace(/^@+/, '').trim();
  if (!clean) return { totalMatches: 0, files: [] };
  const targetLower = clean.toLowerCase();
  const activeNorm = options?.activePath ? normalizeLinkRelPath(options.activePath).toLowerCase() : '';

  const working: PickedVaultFile[] = [];
  let sawActive = false;
  for (const f of files || []) {
    const fNorm = normalizeLinkRelPath(f.relativePath || f.name).toLowerCase();
    if (activeNorm && fNorm === activeNorm && options?.activeContent !== undefined) {
      sawActive = true;
      working.push({ ...f, content: options.activeContent });
    } else {
      working.push(f);
    }
  }
  if (activeNorm && !sawActive && options?.activeContent !== undefined) {
    working.push({
      name: options.activePath!.split('/').pop() || options.activePath!,
      relativePath: options.activePath!,
      content: options.activeContent,
      lastModified: Date.now(),
    });
  }

  const groups: AliasBacklinkFileGroup[] = [];
  let totalMatches = 0;

  for (const f of working) {
    const rel = normalizeLinkRelPath(f.relativePath || f.name);
    const lower = rel.toLowerCase();
    if (!lower.endsWith('.md') || lower.endsWith('.bak')) continue;
    const content = String(f.content ?? '');
    const parsed = parseScrollScript(content);
    const lineStarts = buildLineStarts(content);
    const occurrences: AliasUsageOccurrence[] = [];

    for (const al of parsed.aliases) {
      if (al.alias.toLowerCase() !== targetLower) continue;
      const lineIdx = al.lineIndex;
      const lineStart = lineStarts[lineIdx] ?? 0;
      const nextNl = content.indexOf('\n', lineStart);
      const lineEnd = nextNl >= 0 ? nextNl : content.length;
      const snippet = content.slice(lineStart, lineEnd).trim().slice(0, 140);
      occurrences.push({
        filePath: rel,
        lineNumber: lineIdx + 1,
        startOffset: al.startOffset,
        endOffset: al.endOffset,
        sectionHeading: nearestHeadingAtOffset(content, al.startOffset),
        snippet,
      });
    }

    if (occurrences.length > 0) {
      totalMatches += occurrences.length;
      groups.push({ filePath: rel, count: occurrences.length, occurrences });
    }
  }

  groups.sort((a, b) => a.filePath.localeCompare(b.filePath));
  return { totalMatches, files: groups };
}

/**
 * Replaces every valid `@aliasName` occurrence (boundary-safe, email-safe, code-block-safe).
 */
export function replaceAliasTokenInText(
  text: string,
  aliasName: string,
  replacement: string
): { text: string; count: number } {
  const clean = String(aliasName ?? '').replace(/^@+/, '').trim();
  if (!/^[A-Za-z][A-Za-z0-9_-]*$/.test(clean)) {
    return { text: String(text ?? ''), count: 0 };
  }
  const segments = splitProtectedCode(String(text ?? ''));
  const re = new RegExp(`@${escapeAliasRegExp(clean)}(?![A-Za-z0-9_-])`, 'gi');
  let count = 0;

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

export function replaceAliasAcrossFiles(
  files: PickedVaultFile[],
  aliasName: string,
  replacement: string,
  options?: { scopeDir?: string | null; onlyPath?: string | null }
): {
  updates: Array<{ relativePath: string; content: string }>;
  totalReplacements: number;
  matchedFiles: number;
} {
  const updates: Array<{ relativePath: string; content: string }> = [];
  let totalReplacements = 0;
  const scopeLower = options?.scopeDir ? normalizeLinkRelPath(options.scopeDir).toLowerCase() : '';
  const onlyLower = options?.onlyPath ? normalizeLinkRelPath(options.onlyPath).toLowerCase() : '';

  for (const f of files || []) {
    const rel = normalizeLinkRelPath(f.relativePath || f.name);
    const lower = rel.toLowerCase();
    if (!lower.endsWith('.md') || lower.endsWith('.bak')) continue;
    if (onlyLower && lower !== onlyLower) continue;
    if (!onlyLower && scopeLower && lower !== scopeLower && !lower.startsWith(`${scopeLower}/`)) {
      continue;
    }
    const res = replaceAliasTokenInText(f.content || '', aliasName, replacement);
    if (res.count > 0) {
      updates.push({ relativePath: f.relativePath, content: res.text });
      totalReplacements += res.count;
    }
  }

  return { updates, totalReplacements, matchedFiles: updates.length };
}

export async function resolveAliasGloballyAtomic(
  files: PickedVaultFile[],
  aliasName: string,
  replacement: string,
  options: {
    scope: 'current' | 'scope' | 'vault';
    activePath?: string;
    scopeDir?: string | null;
    dirHandle?: FsaDirectoryHandleLike | null;
  }
): Promise<{
  nextFiles: PickedVaultFile[];
  totalReplacements: number;
  bakPaths: string[];
  updatedPaths: string[];
}> {
  const cleanRep = String(replacement ?? '').trim();
  if (!cleanRep) {
    return { nextFiles: files, totalReplacements: 0, bakPaths: [], updatedPaths: [] };
  }
  const res = replaceAliasAcrossFiles(files, aliasName, cleanRep, {
    onlyPath: options.scope === 'current' ? options.activePath : null,
    scopeDir: options.scope === 'scope' ? options.scopeDir : null,
  });
  if (res.updates.length === 0) {
    return { nextFiles: files, totalReplacements: 0, bakPaths: [], updatedPaths: [] };
  }
  if (res.updates.length === 1) {
    const single = res.updates[0];
    const write = await atomicUpsertVaultFile(files, single.relativePath, single.content, {
      dirHandle: options.dirHandle,
      event: 'onDocumentSaved',
      reason: `alias_resolve_${aliasName}`,
    });
    return {
      nextFiles: write.nextFiles,
      totalReplacements: res.totalReplacements,
      bakPaths: write.bakPath ? [write.bakPath] : [],
      updatedPaths: [write.path],
    };
  }
  const commit = atomicBulkCommit(files, res.updates, `alias_resolve_${aliasName}`);
  return {
    nextFiles: commit.nextFiles,
    totalReplacements: res.totalReplacements,
    bakPaths: commit.bakPaths,
    updatedPaths: commit.updatedPaths,
  };
}

/**
 * Replaces `+plusName` with `replacement`: defaults to `'current'` document for instant drafting
 * flow, or `'vault'` when the user toggles whole-vault apply. Always snapshots `.bak` first.
 */
export async function replacePlusScopedAtomic(
  files: PickedVaultFile[],
  plusName: string,
  replacement: string,
  options: {
    scope: 'current' | 'vault';
    activePath: string;
    dirHandle?: FsaDirectoryHandleLike | null;
  }
): Promise<{
  nextFiles: PickedVaultFile[];
  totalReplacements: number;
  bakPaths: string[];
  updatedPaths: string[];
}> {
  const cleanRep = String(replacement ?? '').trim();
  if (!cleanRep) {
    return { nextFiles: files, totalReplacements: 0, bakPaths: [], updatedPaths: [] };
  }
  if (options.scope === 'current') {
    const activeLower = normalizeLinkRelPath(options.activePath).toLowerCase();
    const target = files.find(
      (f) => normalizeLinkRelPath(f.relativePath || f.name).toLowerCase() === activeLower
    );
    if (!target) {
      return { nextFiles: files, totalReplacements: 0, bakPaths: [], updatedPaths: [] };
    }
    const res = replacePlusTokenInText(target.content || '', plusName, cleanRep);
    if (res.count === 0) {
      return { nextFiles: files, totalReplacements: 0, bakPaths: [], updatedPaths: [] };
    }
    const write = await atomicUpsertVaultFile(files, target.relativePath, res.text, {
      dirHandle: options.dirHandle,
      event: 'onDocumentSaved',
      reason: `plus_replace_current_${plusName}`,
    });
    return {
      nextFiles: write.nextFiles,
      totalReplacements: res.count,
      bakPaths: write.bakPath ? [write.bakPath] : [],
      updatedPaths: [write.path],
    };
  }

  const bulk = renamePlusTokenAcrossFiles(files, plusName, cleanRep);
  if (bulk.updates.length === 0) {
    return { nextFiles: files, totalReplacements: 0, bakPaths: [], updatedPaths: [] };
  }
  const commit = atomicBulkCommit(files, bulk.updates, `plus_replace_vault_${plusName}`);
  return {
    nextFiles: commit.nextFiles,
    totalReplacements: bulk.totalReplacements,
    bakPaths: commit.bakPaths,
    updatedPaths: commit.updatedPaths,
  };
}

/**
 * Atomically saves an `@alias` Index Card record to `entities.yaml` (`.bak` + `.tmp`)
 * and optionally syncs its companion `world-bible/<slug>.md` card.
 */
export async function saveAliasIndexCardAtomic(
  files: PickedVaultFile[],
  entities: Record<string, ScrollEntity>,
  entity: ScrollEntity,
  options?: {
    entitiesPath?: string;
    syncWorldBible?: boolean;
    dirHandle?: FsaDirectoryHandleLike | null;
  }
): Promise<{
  nextFiles: PickedVaultFile[];
  nextEntities: Record<string, ScrollEntity>;
  entitiesPath: string;
  worldBiblePath: string | null;
  bakPaths: string[];
}> {
  const cleanAlias = entity.alias.replace(/^@+/, '').replace(/^\++/, '').trim();
  const slug = slugifyEntityFileName(cleanAlias);
  const worldBiblePath = options?.syncWorldBible
    ? entity.worldBiblePath || `world-bible/${slug}.md`
    : entity.worldBiblePath;

  const normalized: ScrollEntity = {
    ...entity,
    alias: cleanAlias,
    name: (entity.name || cleanAlias).trim(),
    role: (entity.role || entity.type || 'character').trim(),
    summary: (entity.summary || '').trim(),
    traits: Array.isArray(entity.traits) ? entity.traits.map((t) => t.trim()).filter(Boolean) : [],
    ...(entity.type ? { type: entity.type } : {}),
    ...(entity.fields ? { fields: { ...entity.fields } } : {}),
    ...(worldBiblePath ? { worldBiblePath } : {}),
  };

  const nextEntities = upsertEntity(entities, normalized);
  const targetEntitiesPath = options?.entitiesPath || 'entities.yaml';
  const bakPaths: string[] = [];

  const yamlText = stringifyEntitiesYaml(nextEntities);
  const entWrite = await atomicUpsertVaultFile(files, targetEntitiesPath, yamlText, {
    dirHandle: options?.dirHandle,
    event: 'onDocumentSaved',
    reason: `alias_card_save_${cleanAlias}`,
  });
  let nextFiles = entWrite.nextFiles;
  if (entWrite.bakPath) bakPaths.push(entWrite.bakPath);

  let savedWorldBiblePath: string | null = null;
  if (options?.syncWorldBible && worldBiblePath) {
    const fieldLines = Object.entries(normalized.fields ?? {})
      .filter(([k, v]) => k.trim() && v.trim())
      .map(([k, v]) => `- **${k}:** ${v.trim()}`);
    const cardMd = [
      '---',
      `alias: ${JSON.stringify(normalized.alias)}`,
      `name: ${JSON.stringify(normalized.name)}`,
      `entity_type: ${JSON.stringify(normalized.type || 'character')}`,
      `role: ${JSON.stringify(normalized.role)}`,
      `traits: [${normalized.traits.map((t) => JSON.stringify(t)).join(', ')}]`,
      'type: world_bible_entity',
      '---',
      '',
      `# ${normalized.name} (@${normalized.alias})`,
      '',
      normalized.summary || '_Summary pending._',
      '',
      ...(fieldLines.length > 0 ? ['## Fields', ...fieldLines, ''] : []),
    ].join('\n');

    const wbWrite = await atomicUpsertVaultFile(nextFiles, worldBiblePath, cardMd, {
      dirHandle: options?.dirHandle,
      event: 'onDocumentSaved',
      reason: `alias_card_wb_${cleanAlias}`,
    });
    nextFiles = wbWrite.nextFiles;
    savedWorldBiblePath = wbWrite.path;
    if (wbWrite.bakPath) bakPaths.push(wbWrite.bakPath);
  }

  return {
    nextFiles,
    nextEntities,
    entitiesPath: entWrite.path,
    worldBiblePath: savedWorldBiblePath,
    bakPaths,
  };
}


