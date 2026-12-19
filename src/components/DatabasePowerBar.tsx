import React, { useState } from 'react';
import {
  SlidersHorizontal,
  Sparkles,
  BookmarkPlus,
  Copy,
  Check,
  Database,
  ShieldCheck,
  ArrowUpDown,
} from 'lucide-react';
import type { ViewPreset, UiComplexityMode } from '../core/viewPresets';
import type { FractalIndexStats } from '../core/fractalIndex';
import type { SortDirection } from '../translators/query_translator';

export interface DatabasePowerBarProps {
  complexity: UiComplexityMode;
  onComplexityChange: (mode: UiComplexityMode) => void;
  presets: ViewPreset[];
  activePresetId: string;
  onSelectPreset: (preset: ViewPreset) => void;
  onSavePreset: (label: string, query: string, sortField: string, sortDir: SortDirection) => void;
  powerQuery: string;
  onPowerQueryChange: (q: string) => void;
  powerQueryError?: string | null;
  sortField: string;
  sortDirection: SortDirection;
  onSortChange: (field: string, direction: SortDirection) => void;
  fractalStats?: FractalIndexStats | null;
  selectedRecordUri?: string | null;
  matchedCount: number;
  totalCount: number;
}

const SORT_FIELDS = [
  { value: 'title', label: 'Title' },
  { value: 'status', label: 'Status' },
  { value: 'ext', label: 'Extension' },
  { value: 'sizeBytes', label: 'Size' },
  { value: 'lastModified', label: 'Modified' },
];

/**
 * Calm, progressive-disclosure database power bar:
 * - Basic mode shows only quick saved-view pills & the Basic/Power toggle (never overwhelms).
 * - Power mode reveals SQL/boolean query input, multi-field sorting, fractal shard metrics,
 *   deterministic `anymd://` URI copy chip, and 1-click view saving.
 */
export const DatabasePowerBar: React.FC<DatabasePowerBarProps> = ({
  complexity,
  onComplexityChange,
  presets,
  activePresetId,
  onSelectPreset,
  onSavePreset,
  powerQuery,
  onPowerQueryChange,
  powerQueryError,
  sortField,
  sortDirection,
  onSortChange,
  fractalStats,
  selectedRecordUri,
  matchedCount,
  totalCount,
}) => {
  const [newPresetName, setNewPresetName] = useState('');
  const [copiedUri, setCopiedUri] = useState(false);

  const handleCopyUri = () => {
    if (!selectedRecordUri) return;
    navigator.clipboard?.writeText(selectedRecordUri).catch(() => {});
    setCopiedUri(true);
    setTimeout(() => setCopiedUri(false), 1600);
  };

  const handleSavePreset = () => {
    const label = newPresetName.trim();
    if (!label) return;
    onSavePreset(label, powerQuery, sortField, sortDirection);
    setNewPresetName('');
  };

  return (
    <div className="mb-3 rounded-2xl border border-violet-500/25 bg-[#1E1B4B]/45 p-3 backdrop-blur-md">
      {/* Row 1: Calm Basic Bar — Presets + Result Count + Basic/Power Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Saved View Presets">
          {presets.map((preset) => {
            const active = preset.id === activePresetId;
            return (
              <button
                key={preset.id}
                type="button"
                role="tab"
                aria-selected={active}
                title={preset.description}
                onClick={() => onSelectPreset(preset)}
                className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                  active
                    ? 'bg-[#8B5CF6] text-white shadow-sm shadow-violet-500/30'
                    : 'bg-slate-900/60 text-violet-200/80 hover:bg-violet-500/20 hover:text-white'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-1 text-emerald-300">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            Local-Only
          </span>
          <span className="text-violet-200/75" aria-live="polite">
            {matchedCount} / {totalCount} records
          </span>
          <button
            type="button"
            aria-pressed={complexity === 'power'}
            aria-label="Toggle Power Query Mode"
            onClick={() => onComplexityChange(complexity === 'basic' ? 'power' : 'basic')}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-medium transition ${
              complexity === 'power'
                ? 'border-violet-400 bg-violet-500/30 text-white'
                : 'border-violet-500/30 bg-slate-900/50 text-violet-200 hover:border-violet-400/60'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            {complexity === 'power' ? 'Power Mode' : 'Basic'}
          </button>
        </div>
      </div>

      {/* Row 2: Expanded Power Mode (Progressive Disclosure) */}
      {complexity === 'power' && (
        <div className="mt-3 space-y-2 border-t border-violet-500/20 pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[240px] flex-1">
              <Sparkles
                className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-violet-300"
                aria-hidden="true"
              />
              <input
                type="text"
                value={powerQuery}
                onChange={(e) => onPowerQueryChange(e.target.value)}
                aria-label="SQL or boolean filter query"
                placeholder='SQL / Filter: status = "active" AND ext = ".md" ORDER BY sizeBytes DESC'
                className="w-full rounded-xl border border-violet-500/35 bg-slate-950/70 py-1.5 pl-8 pr-3 font-mono text-xs text-violet-100 placeholder:text-violet-300/45 focus:border-violet-400 focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-1.5">
              <ArrowUpDown className="h-3.5 w-3.5 text-violet-300" aria-hidden="true" />
              <select
                aria-label="Sort field"
                value={sortField}
                onChange={(e) => onSortChange(e.target.value, sortDirection)}
                className="rounded-xl border border-violet-500/35 bg-slate-950/70 px-2.5 py-1.5 text-xs text-violet-100 focus:border-violet-400 focus:outline-none"
              >
                {SORT_FIELDS.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                aria-label="Toggle sort direction"
                onClick={() => onSortChange(sortField, sortDirection === 'ASC' ? 'DESC' : 'ASC')}
                className="rounded-xl border border-violet-500/35 bg-slate-950/70 px-2.5 py-1.5 text-xs font-medium text-violet-200 hover:bg-violet-500/20"
              >
                {sortDirection}
              </button>
            </div>
          </div>

          {powerQueryError && (
            <p className="text-xs text-rose-300" role="alert">
              Query syntax error: {powerQueryError}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-violet-200/80">
            <div className="flex flex-wrap items-center gap-2">
              {fractalStats && (
                <span className="inline-flex items-center gap-1 rounded-lg bg-slate-950/60 px-2 py-1 font-mono">
                  <Database className="h-3 w-3 text-[#C4B5FD]" aria-hidden="true" />
                  Shards: {fractalStats.leafShards} · D={fractalStats.fractalDimensionEstimate} · Merkle:{' '}
                  {fractalStats.rootMerkleHash.slice(0, 8)}
                </span>
              )}
              {selectedRecordUri && (
                <button
                  type="button"
                  onClick={handleCopyUri}
                  aria-label="Copy record anymd URI"
                  className="inline-flex items-center gap-1 rounded-lg border border-violet-500/30 bg-slate-950/60 px-2 py-1 font-mono hover:bg-violet-500/20"
                >
                  {copiedUri ? (
                    <Check className="h-3 w-3 text-emerald-300" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3 w-3 text-violet-300" aria-hidden="true" />
                  )}
                  {copiedUri ? 'Copied URI' : selectedRecordUri}
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={newPresetName}
                onChange={(e) => setNewPresetName(e.target.value)}
                aria-label="New saved view name"
                placeholder="Save view as..."
                className="w-32 rounded-lg border border-violet-500/30 bg-slate-950/70 px-2 py-1 text-xs text-violet-100 placeholder:text-violet-300/40 focus:border-violet-400 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleSavePreset}
                disabled={!newPresetName.trim()}
                className="inline-flex items-center gap-1 rounded-lg bg-[#8B5CF6] px-2.5 py-1 text-xs font-medium text-white transition hover:bg-violet-500 disabled:opacity-40"
              >
                <BookmarkPlus className="h-3 w-3" aria-hidden="true" />
                Save View
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
