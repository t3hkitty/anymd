/**
 * Candle Room Engine (`src/extensions/candleRoomEngine.ts`)
 *
 * Sequential triage queue for burning unresolved ScrollScript tokens into real prose:
 * - Always snapshots `.bak` files BEFORE bulk rename/burn commits (`atomicBulkCommit`)
 * - Quick Fill-in-the-Blank queue (`burnTokenGlobally`, `parkTokenAsScrollNote`, `promoteTokenToEntity`)
 * - Context Aggregator ("Flesh out +charA"): extracts every sentence mentioning `+token` across chapters
 */

import type { PickedVaultFile } from '../utils/localFilePicker';
import { atomicBulkCommit } from './atomicFlatFile';
import {
  parseScrollScript,
  renamePlusTokenAcrossFiles,
  stringifyEntitiesYaml,
  upsertEntity,
  type AliasEntityType,
  type ScrollEntity,
} from './scrollScript';

export interface CandleQueueItem {
  token: string;
  kind: 'plus' | 'alias' | 'rng' | 'flying_carpet_todo';
  occurrences: number;
  files: string[];
  sampleSnippet: string;
}

export interface ContextLedgerEntry {
  filePath: string;
  lineNumber: number;
  sentence: string;
}

export interface BioCardDraft {
  alias: string;
  name: string;
  role: string;
  traits: string[];
  summary: string;
  worldBibleSlug?: string;
  type?: AliasEntityType;
  fields?: Record<string, string>;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function slugifyBio(raw: string): string {
  const clean = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return clean || 'entity';
}

function extractLineSnippet(text: string, offset: number): string {
  const start = Math.max(0, text.lastIndexOf('\n', offset) + 1);
  const endIdx = text.indexOf('\n', offset);
  const end = endIdx >= 0 ? endIdx : text.length;
  return text.slice(start, end).trim().slice(0, 140);
}

/**
 * Builds the sequential triage queue of unresolved ScrollScript tokens across the project,
 * prioritizing `+tokens` found in `activePath` first.
 */
export function buildCandleQueue(
  files: PickedVaultFile[],
  activePath: string | null,
  entities: Record<string, ScrollEntity> = {}
): CandleQueueItem[] {
  const byKey = new Map<string, CandleQueueItem>();
  const activeLower = (activePath || '').replace(/\\/g, '/').toLowerCase();

  const mdFiles = [...files]
    .filter((f) => {
      const lower = f.relativePath.toLowerCase();
      return lower.endsWith('.md') && !lower.endsWith('.bak');
    })
    .sort((a, b) => {
      const aActive = a.relativePath.replace(/\\/g, '/').toLowerCase() === activeLower ? 0 : 1;
      const bActive = b.relativePath.replace(/\\/g, '/').toLowerCase() === activeLower ? 0 : 1;
      return aActive - bActive || a.relativePath.localeCompare(b.relativePath);
    });

  const addItem = (
    kind: CandleQueueItem['kind'],
    token: string,
    filePath: string,
    snippet: string
  ) => {
    const key = `${kind}:${token.toLowerCase()}`;
    const existing = byKey.get(key);
    if (existing) {
      existing.occurrences += 1;
      if (!existing.files.includes(filePath)) existing.files.push(filePath);
      return;
    }
    byKey.set(key, {
      token,
      kind,
      occurrences: 1,
      files: [filePath],
      sampleSnippet: snippet,
    });
  };

  for (const f of mdFiles) {
    const content = f.content || '';
    const parsed = parseScrollScript(content, entities);

    for (const pl of parsed.plusTokens) {
      addItem('plus', pl.name, f.relativePath, extractLineSnippet(content, pl.startOffset));
    }
    for (const al of parsed.aliases) {
      if (!al.resolved) {
        addItem('alias', al.alias, f.relativePath, extractLineSnippet(content, al.startOffset));
      }
    }
    for (const rng of parsed.rngTokens) {
      addItem('rng', rng.pool, f.relativePath, extractLineSnippet(content, rng.startOffset));
    }
    for (const note of parsed.scrollNotes) {
      if (note.kind === 'flying_carpet_todo') {
        addItem(
          'flying_carpet_todo',
          note.raw,
          f.relativePath,
          extractLineSnippet(content, note.startOffset)
        );
      }
    }
  }

  return Array.from(byKey.values());
}

/**
 * Context Aggregator ("Flesh out +charA"):
 * Scans every `.md` / `.bujo.md` file and returns every sentence/action mentioning `+tokenName`.
 */
export function aggregatePlaceholderContext(
  files: PickedVaultFile[],
  tokenName: string
): ContextLedgerEntry[] {
  const clean = tokenName.replace(/^\+/, '').trim();
  if (!clean) return [];
  const tokenRe = new RegExp(`(^|[\\s([{"'—–-])\\+${escapeRegExp(clean)}(?![A-Za-z0-9_-])`);
  const entries: ContextLedgerEntry[] = [];

  for (const f of files) {
    const lower = f.relativePath.toLowerCase();
    if (!lower.endsWith('.md') || lower.endsWith('.bak')) continue;
    const lines = String(f.content || '').split(/\r?\n/);
    let inFence = false;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (/^\s*```/.test(line)) {
        inFence = !inFence;
        continue;
      }
      if (inFence) continue;
      if (!tokenRe.test(line)) continue;

      const sentences = line.split(/(?<=[.!?])\s+/);
      let matchedAny = false;
      for (const s of sentences) {
        if (tokenRe.test(s)) {
          entries.push({
            filePath: f.relativePath,
            lineNumber: i + 1,
            sentence: s.trim(),
          });
          matchedAny = true;
        }
      }
      if (!matchedAny) {
        entries.push({
          filePath: f.relativePath,
          lineNumber: i + 1,
          sentence: line.trim(),
        });
      }
    }
  }

  return entries;
}

/**
 * Burns `+tokenName` globally into `replacement`, snapshotting `.bak` for every
 * touched file BEFORE committing changes.
 */
export function burnTokenGlobally(
  files: PickedVaultFile[],
  tokenName: string,
  replacement: string
): {
  nextFiles: PickedVaultFile[];
  totalReplacements: number;
  bakPaths: string[];
  updatedPaths: string[];
} {
  const { updates, totalReplacements } = renamePlusTokenAcrossFiles(files, tokenName, replacement);
  if (updates.length === 0) {
    return { nextFiles: files, totalReplacements: 0, bakPaths: [], updatedPaths: [] };
  }
  const commit = atomicBulkCommit(files, updates, `candle_burn_${tokenName}`);
  return {
    nextFiles: commit.nextFiles,
    totalReplacements,
    bakPaths: commit.bakPaths,
    updatedPaths: commit.updatedPaths,
  };
}

/**
 * Parks `+tokenName` as an inline draft-only ScrollScript note `{[noteText]}`
 * with pre-commit `.bak` snapshots.
 */
export function parkTokenAsScrollNote(
  files: PickedVaultFile[],
  tokenName: string,
  noteText: string
): {
  nextFiles: PickedVaultFile[];
  totalReplacements: number;
  bakPaths: string[];
} {
  const cleanNote = noteText.trim() || `TODO: resolve +${tokenName.replace(/^\+/, '')}`;
  const res = burnTokenGlobally(files, tokenName, `{[${cleanNote}]}`);
  return {
    nextFiles: res.nextFiles,
    totalReplacements: res.totalReplacements,
    bakPaths: res.bakPaths,
  };
}

/**
 * Promotes a placeholder token (e.g. `+charA`) to a defined `@alias` in `entities.yaml`
 * AND creates/updates `world-bible/<slug>.md`, snapshotting `.bak` before committing.
 */
export function promoteTokenToEntity(
  files: PickedVaultFile[],
  entities: Record<string, ScrollEntity>,
  tokenName: string,
  bio: BioCardDraft,
  options?: { rewritePlusToAlias?: boolean }
): {
  nextFiles: PickedVaultFile[];
  nextEntities: Record<string, ScrollEntity>;
  worldBiblePath: string;
  bakPaths: string[];
  totalReplacements: number;
} {
  const alias = bio.alias.replace(/^@/, '').replace(/^\+/, '').trim() || tokenName.replace(/^\+/, '');
  const slug = slugifyBio(bio.worldBibleSlug || alias);
  const worldBiblePath = `world-bible/${slug}.md`;
  const entityRecord: ScrollEntity = {
    alias,
    name: bio.name.trim() || alias,
    role: bio.role.trim() || 'character',
    summary: bio.summary.trim(),
    traits: bio.traits.map((t) => t.trim()).filter(Boolean),
    worldBiblePath,
    ...(bio.type ? { type: bio.type } : {}),
    ...(bio.fields && Object.keys(bio.fields).length > 0 ? { fields: { ...bio.fields } } : {}),
  };

  const nextEntities = upsertEntity(entities, entityRecord);
  const ledger = aggregatePlaceholderContext(files, tokenName);
  const ledgerLines =
    ledger.length > 0
      ? ledger.map((e) => `- \`${e.filePath}:${e.lineNumber}\` — ${e.sentence}`)
      : ['- (No chapter actions recorded yet)'];

  const worldBibleContent = [
    '---',
    `alias: ${JSON.stringify(entityRecord.alias)}`,
    `name: ${JSON.stringify(entityRecord.name)}`,
    ...(entityRecord.type ? [`entity_type: ${JSON.stringify(entityRecord.type)}`] : []),
    `role: ${JSON.stringify(entityRecord.role)}`,
    `traits: [${entityRecord.traits.map((t) => JSON.stringify(t)).join(', ')}]`,
    'type: world_bible_entity',
    '---',
    '',
    `# ${entityRecord.name} (@${entityRecord.alias})`,
    '',
    entityRecord.summary || '_Summary pending._',
    '',
    '## Action Ledger',
    ...ledgerLines,
    '',
  ].join('\n');

  const updates: Array<{ relativePath: string; content: string }> = [
    { relativePath: 'entities.yaml', content: stringifyEntitiesYaml(nextEntities) },
    { relativePath: worldBiblePath, content: worldBibleContent },
  ];

  let totalReplacements = 0;
  if (options?.rewritePlusToAlias !== false) {
    const rename = renamePlusTokenAcrossFiles(files, tokenName, `@${entityRecord.alias}`);
    totalReplacements = rename.totalReplacements;
    updates.push(...rename.updates);
  }

  const commit = atomicBulkCommit(files, updates, `candle_promote_${alias}`);
  return {
    nextFiles: commit.nextFiles,
    nextEntities,
    worldBiblePath,
    bakPaths: commit.bakPaths,
    totalReplacements,
  };
}
