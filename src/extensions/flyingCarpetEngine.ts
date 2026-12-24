/**
 * Flying Carpet Q&A Engine (`src/extensions/flyingCarpetEngine.ts`)
 *
 * Collapsible cascading worldbuilding wizard backed by static `world-qa.yaml`:
 * - Depth dials: `quick_vibe: 3`, `deep_dive: 12`, `endless_carpet: -1`
 * - Actions: `skip`, `reroll`, `park_as_placeholder` (`{[Flying Carpet TODO: {prompt}]}`)
 * - Binds answers to `+tokens`, `entities.yaml`, and `world-bible/{world_token}.md`
 * - Local Ollama (`http://localhost:11434`) follow-up expansion is STRICTLY opt-in
 */

import type { PickedVaultFile } from '../utils/localFilePicker';
import { atomicBulkCommit } from './atomicFlatFile';
import {
  parseEntitiesYaml,
  parseScrollScript,
  stringifyEntitiesYaml,
  upsertEntity,
} from './scrollScript';

export type CarpetDepthDial = 'quick_vibe' | 'deep_dive' | 'endless_carpet';

export const DEPTH_DIALS: Record<CarpetDepthDial, number> = {
  quick_vibe: 3,
  deep_dive: 12,
  endless_carpet: -1,
};

export interface CarpetQuestion {
  id: string;
  category: string;
  prompt: string;
  token_hint: string;
  follow_ups: string[];
}

export interface CarpetDeck {
  version: number;
  title: string;
  depth_dials: Record<CarpetDepthDial, number>;
  questions: CarpetQuestion[];
}

export interface CarpetWizardState {
  dial: CarpetDepthDial;
  maxQuestions: number;
  answeredCount: number;
  skippedIds: string[];
  answeredIds: string[];
  parkedPrompts: string[];
  queue: string[];
  currentId: string | null;
  done: boolean;
}

export const BUILTIN_CARPET_QUESTIONS: CarpetQuestion[] = [
  {
    id: 'geo_anchor',
    category: 'geography',
    prompt: 'Where does this scene or region physically sit, and what landmark can a traveler see from three miles away?',
    token_hint: 'landmark',
    follow_ups: ['geo_weather', 'daily_food'],
  },
  {
    id: 'geo_weather',
    category: 'geography',
    prompt: 'How does the local weather force people to dress, build roofs, or schedule their day?',
    token_hint: 'climate_rule',
    follow_ups: ['daily_trade'],
  },
  {
    id: 'daily_food',
    category: 'daily_life',
    prompt: 'What cheap street meal or warm drink does everybody complain about yet eat every week?',
    token_hint: 'staple_dish',
    follow_ups: ['faction_tax'],
  },
  {
    id: 'daily_trade',
    category: 'daily_life',
    prompt: 'What everyday craft, tool, or material keeps this settlement running?',
    token_hint: 'key_craft',
    follow_ups: ['conflict_rumor'],
  },
  {
    id: 'faction_tax',
    category: 'factions',
    prompt: 'Who quietly collects a toll, favor, or tax here, and what happens if you dodge it once?',
    token_hint: 'local_authority',
    follow_ups: ['conflict_rumor'],
  },
  {
    id: 'conflict_rumor',
    category: 'conflict',
    prompt: 'What rumor is circulating at the bakery this week that only turns out to be half true?',
    token_hint: 'street_rumor',
    follow_ups: ['geo_anchor'],
  },
];

function stripQuotes(raw: string): string {
  const s = raw.trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1).replace(/\\"/g, '"');
  }
  return s;
}

export function parseWorldQaYaml(yamlText: string): CarpetDeck {
  const lines = String(yamlText || '').split(/\r?\n/);
  let title = 'Flying Carpet Worldbuilding Q&A';
  const depth_dials: Record<CarpetDepthDial, number> = { ...DEPTH_DIALS };
  const questions: CarpetQuestion[] = [];
  let current: CarpetQuestion | null = null;

  const commit = () => {
    if (current && current.id && current.prompt) {
      questions.push(current);
    }
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    if (trimmed.startsWith('title:') && !current) {
      title = stripQuotes(trimmed.slice('title:'.length));
    } else if (trimmed.startsWith('quick_vibe:')) {
      depth_dials.quick_vibe = Number(trimmed.split(':')[1].trim()) || 3;
    } else if (trimmed.startsWith('deep_dive:')) {
      depth_dials.deep_dive = Number(trimmed.split(':')[1].trim()) || 12;
    } else if (trimmed.startsWith('endless_carpet:')) {
      depth_dials.endless_carpet = Number(trimmed.split(':')[1].trim());
    } else if (/^-\s*id:/.test(trimmed)) {
      commit();
      current = {
        id: stripQuotes(trimmed.replace(/^-\s*id:/, '')),
        category: 'general',
        prompt: '',
        token_hint: 'detail',
        follow_ups: [],
      };
    } else if (current) {
      const colon = trimmed.indexOf(':');
      if (colon <= 0) continue;
      const key = trimmed.slice(0, colon).trim();
      const val = trimmed.slice(colon + 1).trim();
      if (key === 'category') current.category = stripQuotes(val);
      else if (key === 'prompt') current.prompt = stripQuotes(val);
      else if (key === 'token_hint') current.token_hint = stripQuotes(val);
      else if (key === 'follow_ups') {
        const inner = val.replace(/^\[|\]$/g, '').trim();
        current.follow_ups = inner
          ? inner.split(',').map((item) => stripQuotes(item)).filter(Boolean)
          : [];
      }
    }
  }
  commit();

  return {
    version: 1,
    title,
    depth_dials,
    questions: questions.length > 0 ? questions : BUILTIN_CARPET_QUESTIONS,
  };
}

export function createCarpetWizardState(
  deck: CarpetDeck,
  dial: CarpetDepthDial = 'quick_vibe'
): CarpetWizardState {
  const ids = deck.questions.map((q) => q.id);
  const first = ids[0] ?? null;
  const maxQuestions = deck.depth_dials[dial] ?? DEPTH_DIALS[dial];
  return {
    dial,
    maxQuestions,
    answeredCount: 0,
    skippedIds: [],
    answeredIds: [],
    parkedPrompts: [],
    queue: ids.slice(1),
    currentId: first,
    done: first === null,
  };
}

export function getCurrentQuestion(
  deck: CarpetDeck,
  state: CarpetWizardState
): CarpetQuestion | null {
  if (!state.currentId) return null;
  return deck.questions.find((q) => q.id === state.currentId) ?? null;
}

function advanceQueue(
  deck: CarpetDeck,
  nextQueue: string[],
  seenIds: Set<string>,
  endless: boolean
): { currentId: string | null; queue: string[] } {
  const remaining = [...nextQueue];
  while (remaining.length > 0) {
    const candidate = remaining.shift()!;
    if (deck.questions.some((q) => q.id === candidate) && (endless || !seenIds.has(candidate))) {
      return { currentId: candidate, queue: remaining };
    }
  }
  if (endless && deck.questions.length > 0) {
    const allIds = deck.questions.map((q) => q.id);
    return { currentId: allIds[0], queue: allIds.slice(1) };
  }
  return { currentId: null, queue: [] };
}

export function formatParkedPlaceholder(prompt: string): string {
  return `{[Flying Carpet TODO: ${prompt.trim()}]}`;
}

export function answerCarpetQuestion(
  deck: CarpetDeck,
  state: CarpetWizardState,
  files: PickedVaultFile[],
  answerText: string,
  options: {
    worldToken: string;
    entityAlias?: string;
    activeDraftPath?: string;
  }
): {
  nextState: CarpetWizardState;
  nextFiles: PickedVaultFile[];
  worldBiblePath: string;
  extractedTokens: string[];
  bakPaths: string[];
} {
  const question = getCurrentQuestion(deck, state);
  const worldSlug =
    String(options.worldToken || 'world')
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'world';
  const worldBiblePath = `world-bible/${worldSlug}.md`;

  if (!question) {
    return {
      nextState: { ...state, done: true },
      nextFiles: files,
      worldBiblePath,
      extractedTokens: [],
      bakPaths: [],
    };
  }

  const trimmedAnswer = answerText.trim();
  const parsed = parseScrollScript(trimmedAnswer);
  const extractedTokens = parsed.uniquePlusTokenNames;

  // Bind answer to world-bible/{world_token}.md and entities.yaml
  const existingBible = files.find(
    (f) => f.relativePath.replace(/\\/g, '/').toLowerCase() === worldBiblePath.toLowerCase()
  );
  const entryBlock = [
    `## ${question.category} — ${question.token_hint}`,
    `> ${question.prompt}`,
    '',
    trimmedAnswer,
    '',
  ].join('\n');
  const nextBibleContent = existingBible
    ? `${existingBible.content.trimEnd()}\n\n${entryBlock}`
    : `---\nworld_token: ${JSON.stringify(worldSlug)}\ntype: world_bible\n---\n\n# World Bible: ${worldSlug}\n\n${entryBlock}`;

  const updates: Array<{ relativePath: string; content: string }> = [
    { relativePath: worldBiblePath, content: nextBibleContent },
  ];

  const existingEntitiesFile = files.find(
    (f) => f.relativePath.replace(/\\/g, '/').toLowerCase() === 'entities.yaml'
  );
  let entities = parseEntitiesYaml(existingEntitiesFile?.content || '');
  const targetAlias = (options.entityAlias || '').replace(/^@/, '').trim();
  if (targetAlias) {
    const prev = entities[targetAlias.toLowerCase()];
    entities = upsertEntity(entities, {
      alias: targetAlias,
      name: prev?.name || targetAlias,
      role: prev?.role || question.category,
      summary: trimmedAnswer.slice(0, 180),
      traits: Array.from(new Set([...(prev?.traits || []), question.token_hint])),
      worldBiblePath,
    });
  }
  for (const tok of extractedTokens) {
    if (!entities[tok.toLowerCase()]) {
      entities = upsertEntity(entities, {
        alias: tok,
        name: tok,
        role: 'placeholder',
        summary: `Introduced via Flying Carpet (${question.id})`,
        traits: [question.category],
        worldBiblePath,
      });
    }
  }
  updates.push({ relativePath: 'entities.yaml', content: stringifyEntitiesYaml(entities) });

  const commit = atomicBulkCommit(files, updates, 'flying_carpet_answer');

  const answeredCount = state.answeredCount + 1;
  const answeredIds = [...state.answeredIds, question.id];
  const seen = new Set([...answeredIds, ...state.skippedIds]);
  const endless = state.maxQuestions < 0;
  const reachedLimit = !endless && answeredCount >= state.maxQuestions;

  const prioritizedQueue = [
    ...question.follow_ups.filter((id) => endless || !seen.has(id)),
    ...state.queue,
  ];
  const nextPos = reachedLimit
    ? { currentId: null, queue: prioritizedQueue }
    : advanceQueue(deck, prioritizedQueue, seen, endless);

  return {
    nextState: {
      ...state,
      answeredCount,
      answeredIds,
      queue: nextPos.queue,
      currentId: nextPos.currentId,
      done: reachedLimit || nextPos.currentId === null,
    },
    nextFiles: commit.nextFiles,
    worldBiblePath,
    extractedTokens,
    bakPaths: commit.bakPaths,
  };
}

export function skipCarpetQuestion(deck: CarpetDeck, state: CarpetWizardState): CarpetWizardState {
  const question = getCurrentQuestion(deck, state);
  if (!question) return { ...state, done: true };
  const skippedIds = [...state.skippedIds, question.id];
  const seen = new Set([...state.answeredIds, ...skippedIds]);
  const endless = state.maxQuestions < 0;
  const nextPos = advanceQueue(deck, state.queue, seen, endless);
  return {
    ...state,
    skippedIds,
    queue: nextPos.queue,
    currentId: nextPos.currentId,
    done: nextPos.currentId === null,
  };
}

export function rerollCarpetQuestion(
  deck: CarpetDeck,
  state: CarpetWizardState
): CarpetWizardState {
  const question = getCurrentQuestion(deck, state);
  if (!question || deck.questions.length <= 1) return state;
  const seen = new Set([...state.answeredIds, ...state.skippedIds, question.id]);
  const unseen = deck.questions.filter((q) => !seen.has(q.id));
  const pool = unseen.length > 0 ? unseen : deck.questions.filter((q) => q.id !== question.id);
  const pick = pool[0];
  if (!pick) return state;
  return {
    ...state,
    currentId: pick.id,
    queue: [...state.queue.filter((id) => id !== pick.id), question.id],
  };
}

export function parkCarpetQuestionAsPlaceholder(
  deck: CarpetDeck,
  state: CarpetWizardState,
  files: PickedVaultFile[],
  options: { worldToken: string; targetPath?: string }
): {
  nextState: CarpetWizardState;
  nextFiles: PickedVaultFile[];
  placeholderToken: string;
  targetPath: string;
} {
  const question = getCurrentQuestion(deck, state);
  const worldSlug =
    String(options.worldToken || 'world')
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'world';
  const targetPath = options.targetPath || `world-bible/${worldSlug}.md`;
  if (!question) {
    return { nextState: { ...state, done: true }, nextFiles: files, placeholderToken: '', targetPath };
  }

  const placeholderToken = formatParkedPlaceholder(question.prompt);
  const existing = files.find(
    (f) => f.relativePath.replace(/\\/g, '/').toLowerCase() === targetPath.toLowerCase()
  );
  const nextContent = existing
    ? `${existing.content.trimEnd()}\n\n${placeholderToken}\n`
    : `# World Bible: ${worldSlug}\n\n${placeholderToken}\n`;

  const commit = atomicBulkCommit(
    files,
    [{ relativePath: targetPath, content: nextContent }],
    'flying_carpet_park_placeholder'
  );
  const skippedState = skipCarpetQuestion(deck, {
    ...state,
    parkedPrompts: [...state.parkedPrompts, placeholderToken],
  });

  return {
    nextState: skippedState,
    nextFiles: commit.nextFiles,
    placeholderToken,
    targetPath,
  };
}

/**
 * Strictly opt-in local Ollama (`http://localhost:11434`) follow-up prompt helper.
 * Never executes a network request unless `options.enabled === true`.
 */
export async function requestOllamaFollowUp(
  prompt: string,
  answer: string,
  options: { enabled: boolean; baseUrl?: string; model?: string }
): Promise<{ ok: boolean; disabled?: boolean; followUp: string; error?: string }> {
  if (!options.enabled) {
    return { ok: false, disabled: true, followUp: '', error: 'Local Ollama expansion is disabled (opt-in only).' };
  }
  const baseUrl = (options.baseUrl || 'http://localhost:11434').replace(/\/+$/, '');
  const model = options.model || 'llama3.2:1b';
  try {
    const res = await fetch(`${baseUrl}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        stream: false,
        prompt: `Given this worldbuilding question: "${prompt}" and answer: "${answer}", suggest ONE concise follow-up question.`,
      }),
    });
    if (!res.ok) {
      return { ok: false, followUp: '', error: `Ollama returned HTTP ${res.status}` };
    }
    const data = (await res.json()) as { response?: string };
    return { ok: true, followUp: String(data.response || '').trim() };
  } catch (err) {
    return {
      ok: false,
      followUp: '',
      error: err instanceof Error ? err.message : 'Ollama unreachable',
    };
  }
}
