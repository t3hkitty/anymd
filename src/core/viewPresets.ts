/**
 * AnyMD Progressive Customization & Saved View Presets (`viewPresets.ts`)
 *
 * Robust yet calm, non-overwhelming customization inspired by Airtable Views,
 * Excel Filter Views / Conditional Formatting, and MS Access Saved Queries:
 * - Basic vs Power UI complexity toggle (progressive disclosure)
 * - 5 thoughtfully curated starter presets
 * - Save/delete/pin custom views (persisted locally via `stickyPrefs.ts`)
 * - Simple conditional accent rules (no sprawling style sheets)
 * - Validated JSON preset export/import
 */

import { loadStickyPrefs, saveStickyPrefs } from '../utils/stickyPrefs';
import type { SortSpec } from '../translators/query_translator';

export type UiComplexityMode = 'basic' | 'power';
export type ViewLayoutMode = 'spreadsheet' | 'cards' | 'compact';
export type ViewDensity = 'comfortable' | 'compact' | 'cozy';

export interface AccentRule {
  field: string;
  equals: string;
  tone: 'violet' | 'emerald' | 'amber' | 'rose' | 'slate';
}

export interface ViewPreset {
  id: string;
  label: string;
  description: string;
  builtIn?: boolean;
  pinned?: boolean;
  layout: ViewLayoutMode;
  density: ViewDensity;
  columns: string[];
  filterQuery: string;
  sortBy: SortSpec[];
  accentRules?: AccentRule[];
}

export const VIEW_PRESETS_KEY = 'anymd_view_presets_v1';
export const UI_COMPLEXITY_KEY = 'anymd_ui_complexity_v1';
export const ACTIVE_PRESET_KEY = 'anymd_active_preset_v1';

export const BUILTIN_VIEW_PRESETS: ViewPreset[] = [
  {
    id: 'preset-all',
    label: 'All Records',
    description: 'Clean spreadsheet view of every file in your vault.',
    builtIn: true,
    pinned: true,
    layout: 'spreadsheet',
    density: 'comfortable',
    columns: ['title', 'status', 'ext', 'tags', 'sizeBytes'],
    filterQuery: '',
    sortBy: [{ field: 'title', direction: 'ASC' }],
    accentRules: [
      { field: 'status', equals: 'active', tone: 'emerald' },
      { field: 'status', equals: 'draft', tone: 'amber' },
      { field: 'status', equals: 'archived', tone: 'slate' },
    ],
  },
  {
    id: 'preset-recent',
    label: 'Recently Modified',
    description: 'Files updated most recently, newest first.',
    builtIn: true,
    pinned: true,
    layout: 'spreadsheet',
    density: 'compact',
    columns: ['title', 'relativePath', 'status', 'lastModified'],
    filterQuery: '',
    sortBy: [{ field: 'lastModified', direction: 'DESC' }],
  },
  {
    id: 'preset-attention',
    label: 'Needs Attention',
    description: 'Drafts or records awaiting review/triage.',
    builtIn: true,
    pinned: true,
    layout: 'cards',
    density: 'cozy',
    columns: ['title', 'status', 'tags', 'relativePath'],
    filterQuery: 'status = "draft" OR status = "review"',
    sortBy: [{ field: 'lastModified', direction: 'DESC' }],
    accentRules: [{ field: 'status', equals: 'draft', tone: 'amber' }],
  },
  {
    id: 'preset-large',
    label: 'Large Files',
    description: 'Sorted largest first to spot storage heavyweights.',
    builtIn: true,
    pinned: false,
    layout: 'compact',
    density: 'compact',
    columns: ['title', 'ext', 'sizeBytes', 'relativePath'],
    filterQuery: 'sizeBytes >= 1048576',
    sortBy: [{ field: 'sizeBytes', direction: 'DESC' }],
  },
  {
    id: 'preset-unindexed',
    label: 'Unindexed Assets',
    description: 'Non-Markdown binary assets ready for Vaultr sidecars.',
    builtIn: true,
    pinned: false,
    layout: 'spreadsheet',
    density: 'comfortable',
    columns: ['name', 'ext', 'sizeBytes', 'relativePath'],
    filterQuery: 'isAnymdDb = false',
    sortBy: [{ field: 'ext', direction: 'ASC' }, { field: 'name', direction: 'ASC' }],
  },
];

export function loadUiComplexity(): UiComplexityMode {
  return loadStickyPrefs<UiComplexityMode>(UI_COMPLEXITY_KEY, 'basic');
}

export function saveUiComplexity(mode: UiComplexityMode): boolean {
  return saveStickyPrefs(UI_COMPLEXITY_KEY, mode);
}

export function loadActivePresetId(): string {
  return loadStickyPrefs<string>(ACTIVE_PRESET_KEY, 'preset-all');
}

export function saveActivePresetId(id: string): boolean {
  return saveStickyPrefs(ACTIVE_PRESET_KEY, id);
}

export function loadCustomPresets(): ViewPreset[] {
  const stored = loadStickyPrefs<ViewPreset[]>(VIEW_PRESETS_KEY, []);
  return Array.isArray(stored) ? stored : [];
}

export function listAllViewPresets(): ViewPreset[] {
  return [...BUILTIN_VIEW_PRESETS, ...loadCustomPresets()];
}

export function saveCustomPreset(preset: Omit<ViewPreset, 'builtIn'>): ViewPreset[] {
  const current = loadCustomPresets().filter((p) => p.id !== preset.id);
  const clean: ViewPreset = {
    ...preset,
    id: preset.id.trim() || `custom-${Date.now().toString(36)}`,
    label: preset.label.trim() || 'Untitled View',
    builtIn: false,
    columns: Array.isArray(preset.columns) && preset.columns.length > 0 ? preset.columns : ['title', 'status'],
    sortBy: Array.isArray(preset.sortBy) ? preset.sortBy : [],
  };
  const next = [...current, clean];
  saveStickyPrefs(VIEW_PRESETS_KEY, next);
  return next;
}

export function deleteCustomPreset(id: string): ViewPreset[] {
  const next = loadCustomPresets().filter((p) => p.id !== id);
  saveStickyPrefs(VIEW_PRESETS_KEY, next);
  return next;
}

export function exportPresetsJson(presets: ViewPreset[] = loadCustomPresets()): string {
  return JSON.stringify({ schema: 'anymd/view-presets-v1', presets }, null, 2);
}

export function importPresetsJson(raw: string): { ok: true; count: number; presets: ViewPreset[] } | { ok: false; error: string } {
  try {
    const parsed = JSON.parse(raw) as { schema?: string; presets?: unknown };
    if (!parsed || !Array.isArray(parsed.presets)) {
      return { ok: false, error: 'Invalid preset bundle: missing "presets" array.' };
    }
    const valid: ViewPreset[] = [];
    for (const item of parsed.presets) {
      if (!item || typeof item !== 'object') continue;
      const p = item as Record<string, unknown>;
      if (typeof p.id !== 'string' || typeof p.label !== 'string') continue;
      const layout: ViewLayoutMode =
        p.layout === 'cards' || p.layout === 'compact' ? p.layout : 'spreadsheet';
      const density: ViewDensity =
        p.density === 'compact' || p.density === 'cozy' ? p.density : 'comfortable';
      valid.push({
        id: p.id,
        label: p.label,
        description: typeof p.description === 'string' ? p.description : '',
        builtIn: false,
        pinned: Boolean(p.pinned),
        layout,
        density,
        columns: Array.isArray(p.columns) ? p.columns.map(String) : ['title', 'status'],
        filterQuery: typeof p.filterQuery === 'string' ? p.filterQuery : '',
        sortBy: Array.isArray(p.sortBy)
          ? (p.sortBy as SortSpec[]).filter(
              (s) => s && typeof s.field === 'string' && (s.direction === 'ASC' || s.direction === 'DESC')
            )
          : [],
      });
    }
    const merged = [...loadCustomPresets()];
    for (const vp of valid) {
      const idx = merged.findIndex((m) => m.id === vp.id);
      if (idx >= 0) merged[idx] = vp;
      else merged.push(vp);
    }
    saveStickyPrefs(VIEW_PRESETS_KEY, merged);
    return { ok: true, count: valid.length, presets: merged };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Failed to parse JSON' };
  }
}

export function resolveAccentTone(
  record: Record<string, unknown>,
  rules?: AccentRule[]
): AccentRule['tone'] | null {
  if (!rules || rules.length === 0) return null;
  for (const r of rules) {
    if (String(record[r.field] ?? '').toLowerCase() === r.equals.toLowerCase()) {
      return r.tone;
    }
  }
  return null;
}
