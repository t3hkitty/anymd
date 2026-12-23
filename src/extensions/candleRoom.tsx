import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { PickedVaultFile } from '../utils/localFilePicker';
import type { ScrollEntity } from './scrollScript';
import {
  aggregatePlaceholderContext,
  buildCandleQueue,
  burnTokenGlobally,
  parkTokenAsScrollNote,
  promoteTokenToEntity,
} from './candleRoomEngine';

export interface CandleRoomProps {
  files: PickedVaultFile[];
  activePath: string | null;
  entities: Record<string, ScrollEntity>;
  onFilesChange: (nextFiles: PickedVaultFile[]) => void;
  onEntitiesChange: (nextEntities: Record<string, ScrollEntity>) => void;
  onClose: () => void;
}

/**
 * Lazy-Loaded Candle Room Mode (`/candle`).
 * Sequential keyboard-first triage queue for burning ScrollScript placeholders
 * into real prose with `.bak` snapshots before every bulk mutation.
 */
export const CandleRoom: React.FC<CandleRoomProps> = ({
  files,
  activePath,
  entities,
  onFilesChange,
  onEntitiesChange,
  onClose,
}) => {
  const [mode, setMode] = useState<'quick' | 'aggregator'>('quick');
  const [index, setIndex] = useState(0);
  const [replacement, setReplacement] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [bioAlias, setBioAlias] = useState('');
  const [bioName, setBioName] = useState('');
  const [bioRole, setBioRole] = useState('character');
  const [bioTraits, setBioTraits] = useState('');
  const [bioSummary, setBioSummary] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const queue = useMemo(
    () => buildCandleQueue(files, activePath, entities),
    [files, activePath, entities]
  );

  const safeIdx = queue.length === 0 ? 0 : Math.min(index, queue.length - 1);
  const current = queue[safeIdx] ?? null;

  const contextLedger = useMemo(
    () => (current && current.kind === 'plus' ? aggregatePlaceholderContext(files, current.token) : []),
    [files, current]
  );

  useEffect(() => {
    if (current) {
      setBioAlias(current.token);
      setBioName('');
      setBioSummary('');
      setNoteInput('');
      setReplacement('');
    }
    inputRef.current?.focus();
  }, [current?.token, current?.kind]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const advance = () => {
    if (queue.length <= 1) return;
    setIndex((prev) => (prev + 1) % queue.length);
  };

  const handleBurn = () => {
    if (!current || !replacement.trim()) return;
    const res = burnTokenGlobally(files, current.token, replacement.trim());
    onFilesChange(res.nextFiles);
    setStatusMsg(
      `✨ Burned +${current.token} → "${replacement.trim()}" (${res.totalReplacements} hit(s), ${res.bakPaths.length} .bak snapshot(s))`
    );
    setReplacement('');
    advance();
  };

  const handlePark = () => {
    if (!current) return;
    const note = noteInput.trim() || `TODO: decide +${current.token}`;
    const res = parkTokenAsScrollNote(files, current.token, note);
    onFilesChange(res.nextFiles);
    setStatusMsg(
      `🌸 Parked +${current.token} as {[${note}]} (${res.bakPaths.length} .bak snapshot(s))`
    );
    setNoteInput('');
    advance();
  };

  const handlePromote = () => {
    if (!current) return;
    const res = promoteTokenToEntity(
      files,
      entities,
      current.token,
      {
        alias: bioAlias.trim() || current.token,
        name: bioName.trim() || current.token,
        role: bioRole.trim() || 'character',
        traits: bioTraits
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        summary: bioSummary.trim(),
      },
      { rewritePlusToAlias: current.kind === 'plus' }
    );
    onFilesChange(res.nextFiles);
    onEntitiesChange(res.nextEntities);
    setStatusMsg(
      `💜 Promoted to @${bioAlias.trim() || current.token} in entities.yaml + ${res.worldBiblePath} (${res.bakPaths.length} .bak snapshot(s))`
    );
    advance();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Candle Room"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 font-mono text-xs text-[#E6E6FA]"
    >
      <div className="w-full max-w-4xl rounded-none border-2 border-black bg-[#1E1E2E] shadow-[6px_6px_0px_#000] overflow-hidden">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-black bg-[#2E1A47] p-2">
          <div className="flex items-center gap-2">
            <span className="font-bold uppercase text-[#FFFBEB]">
              🕯️ Candle Room — Token Triage ({queue.length} queued)
            </span>
            <button
              type="button"
              onClick={() => setMode('quick')}
              className={`rounded-none border border-black px-2 py-0.5 font-bold ${
                mode === 'quick' ? 'bg-[#FFFBEB] text-black' : 'bg-[#1E1E2E] text-[#E6E6FA]'
              }`}
            >
              Quick Fill
            </button>
            <button
              type="button"
              onClick={() => setMode('aggregator')}
              className={`rounded-none border border-black px-2 py-0.5 font-bold ${
                mode === 'aggregator' ? 'bg-[#FFFBEB] text-black' : 'bg-[#1E1E2E] text-[#E6E6FA]'
              }`}
            >
              Context Aggregator
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-none border-2 border-black bg-[#E6E6FA] px-2.5 py-1 font-bold text-black"
          >
            Return to Cursor (Esc)
          </button>
        </div>

        {statusMsg && (
          <div role="status" className="border-b border-black bg-[#2E1A47]/80 px-3 py-1.5 text-[11px] text-[#FFFBEB]">
            {statusMsg}
          </div>
        )}

        <div className="p-3">
          {!current ? (
            <div className="border-2 border-black bg-[#2E1A47] p-6 text-center space-y-2">
              <div className="text-sm font-bold text-[#FFFBEB]">
                ✨ All ScrollScript tokens burned cleanly!
              </div>
              <p className="text-[11px] text-[#E6E6FA]">
                Zero unresolved `+tokens`, `@aliases`, `$rng:` tags, or Flying Carpet TODO hooks remain.
              </p>
              <button
                type="button"
                onClick={onClose}
                className="rounded-none border-2 border-black bg-[#FFFBEB] px-3 py-1 font-bold text-black"
              >
                Exit Candle Room
              </button>
            </div>
          ) : mode === 'quick' ? (
            <div className="space-y-3">
              <div className="border-2 border-black bg-[#2E1A47] p-3 space-y-2">
                <div className="flex items-center justify-between text-[10px] text-[#FFFBEB]">
                  <span>
                    [{current.kind}] #{safeIdx + 1}/{queue.length}
                  </span>
                  <span>
                    {current.occurrences} hit(s) in {current.files.length} file(s)
                  </span>
                </div>
                <div className="text-lg font-bold text-[#FFFBEB]">
                  {current.kind === 'plus' ? `+${current.token}` : current.kind === 'alias' ? `@${current.token}` : current.token}
                </div>
                <div className="border border-black bg-[#1E1E2E] p-2 text-[11px] text-[#E6E6FA]">
                  “{current.sampleSnippet}”
                </div>
              </div>

              {current.kind === 'plus' && (
                <div className="space-y-2 border-2 border-black bg-[#1E1E2E] p-3">
                  <label className="block space-y-1">
                    <span className="text-[10px] uppercase text-[#FFFBEB]">
                      Replacement prose (press Enter to burn globally with .bak snapshot)
                    </span>
                    <input
                      ref={inputRef}
                      type="text"
                      value={replacement}
                      onChange={(e) => setReplacement(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleBurn();
                        }
                      }}
                      placeholder="e.g. Lyra Voss"
                      className="w-full rounded-none border-2 border-black bg-[#2E1A47] px-2 py-1.5 text-sm text-[#FFFBEB]"
                    />
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={handleBurn}
                      className="rounded-none border-2 border-black bg-[#FFFBEB] px-3 py-1 font-bold text-black shadow-[2px_2px_0px_#000]"
                    >
                      Burn Globally (.bak)
                    </button>
                    <input
                      type="text"
                      value={noteInput}
                      onChange={(e) => setNoteInput(e.target.value)}
                      placeholder="Park note text..."
                      className="rounded-none border border-black bg-[#2E1A47] px-2 py-1 text-[11px]"
                    />
                    <button
                      type="button"
                      onClick={handlePark}
                      className="rounded-none border border-black bg-[#E6E6FA] px-2.5 py-1 font-bold text-black"
                    >
                      Park as {'{[note]}'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setMode('aggregator')}
                      className="rounded-none border border-black bg-[#2E1A47] px-2.5 py-1 text-[#FFFBEB]"
                    >
                      Promote to @alias →
                    </button>
                    <button
                      type="button"
                      onClick={advance}
                      className="ml-auto rounded-none border border-black bg-[#1E1E2E] px-2.5 py-1"
                    >
                      Skip →
                    </button>
                  </div>
                </div>
              )}

              {current.kind !== 'plus' && (
                <div className="flex flex-wrap gap-2 border-2 border-black bg-[#1E1E2E] p-3">
                  <button
                    type="button"
                    onClick={() => setMode('aggregator')}
                    className="rounded-none border-2 border-black bg-[#FFFBEB] px-3 py-1 font-bold text-black"
                  >
                    Define in entities.yaml
                  </button>
                  <button
                    type="button"
                    onClick={advance}
                    className="rounded-none border border-black bg-[#2E1A47] px-3 py-1"
                  >
                    Skip →
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
              {/* Action Ledger */}
              <div className="border-2 border-black bg-[#1E1E2E] p-2 space-y-2">
                <div className="font-bold text-[#FFFBEB]">
                  Action Ledger for +{current.token} ({contextLedger.length} mentions)
                </div>
                <div className="max-h-72 overflow-y-auto space-y-1">
                  {contextLedger.length === 0 ? (
                    <div className="border border-black bg-[#2E1A47] p-2 text-[11px]">
                      No chapter sentences found for +{current.token}.
                    </div>
                  ) : (
                    contextLedger.map((entry, idx) => (
                      <div key={idx} className="border border-black bg-[#2E1A47] p-1.5 text-[11px]">
                        <div className="text-[10px] text-[#FFFBEB]">
                          {entry.filePath}:{entry.lineNumber}
                        </div>
                        <div>{entry.sentence}</div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Mini Bio Card */}
              <div className="border-2 border-black bg-[#2E1A47] p-2 space-y-1.5">
                <div className="font-bold text-[#FFFBEB]">
                  Mini Bio Card → entities.yaml + world-bible/
                </div>
                <label className="block">
                  <span className="text-[10px]">@alias</span>
                  <input
                    type="text"
                    value={bioAlias}
                    onChange={(e) => setBioAlias(e.target.value)}
                    className="mt-0.5 w-full rounded-none border border-black bg-[#1E1E2E] px-2 py-1 text-[#FFFBEB]"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px]">Canonical Name</span>
                  <input
                    type="text"
                    value={bioName}
                    onChange={(e) => setBioName(e.target.value)}
                    placeholder="Full name"
                    className="mt-0.5 w-full rounded-none border border-black bg-[#1E1E2E] px-2 py-1 text-[#FFFBEB]"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px]">Role</span>
                  <input
                    type="text"
                    value={bioRole}
                    onChange={(e) => setBioRole(e.target.value)}
                    className="mt-0.5 w-full rounded-none border border-black bg-[#1E1E2E] px-2 py-1"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px]">Traits (comma-separated)</span>
                  <input
                    type="text"
                    value={bioTraits}
                    onChange={(e) => setBioTraits(e.target.value)}
                    placeholder="dry humor, lantern-maker"
                    className="mt-0.5 w-full rounded-none border border-black bg-[#1E1E2E] px-2 py-1"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px]">Summary</span>
                  <textarea
                    rows={3}
                    value={bioSummary}
                    onChange={(e) => setBioSummary(e.target.value)}
                    className="mt-0.5 w-full rounded-none border border-black bg-[#1E1E2E] p-1.5"
                  />
                </label>
                <button
                  type="button"
                  onClick={handlePromote}
                  className="w-full rounded-none border-2 border-black bg-[#FFFBEB] py-1.5 font-bold text-black shadow-[2px_2px_0px_#000]"
                >
                  Save to entities.yaml &amp; world-bible/ (.bak)
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default CandleRoom;
