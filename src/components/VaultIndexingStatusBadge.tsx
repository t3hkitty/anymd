import React, { useState } from 'react';
import { Check, RefreshCw, Sparkles, XCircle, Circle, Pause, Play, X, Wrench } from 'lucide-react';
import { isNoticeAcknowledged, acknowledgeNotice } from '../utils/stickyPrefs';

export type IndexingBadgeState = 'needs-approval' | 'indexing' | 'indexed' | 'error';

export interface IndexingStatusInput {
  isParsing: boolean;
  parsedCount: number;
  totalCount: number;
  errorCount: number;
  remoteReady?: boolean;
}

export function resolveIndexingStatus(input: IndexingStatusInput): IndexingBadgeState {
  if (input.isParsing) return 'indexing';
  if (input.errorCount > 0) return 'error';
  if ((input.totalCount > 0 && input.parsedCount === input.totalCount) || input.remoteReady) {
    return 'indexed';
  }
  return 'needs-approval';
}

export function computeIndexingEta(
  parsedCount: number,
  totalCount: number,
  elapsedMs: number
): { percent: number; etaLabel: string } {
  const safeTotal = Math.max(0, totalCount);
  const safeParsed = Math.max(0, Math.min(parsedCount, safeTotal || parsedCount));
  const percent = safeTotal > 0 ? Math.min(100, Math.round((safeParsed / safeTotal) * 100)) : 0;

  if (safeParsed <= 0 || safeTotal <= 0 || elapsedMs <= 0) {
    return { percent, etaLabel: 'Calculating...' };
  }
  const remaining = Math.max(0, safeTotal - safeParsed);
  if (remaining === 0) {
    return { percent: 100, etaLabel: '0s left' };
  }
  const msPerFile = elapsedMs / safeParsed;
  const secLeft = Math.max(1, Math.round((msPerFile * remaining) / 1000));
  return { percent, etaLabel: `~${secLeft}s left` };
}

interface VaultIndexingStatusBadgeProps {
  status: IndexingBadgeState;
  parsedCount?: number;
  totalCount?: number;
  errorCount?: number;
  elapsedMs?: number;
  currentFileName?: string;
  isPaused?: boolean;
  onProceed?: () => void;
  onTogglePause?: () => void;
  onCancel?: () => void;
  onRetry?: () => void;
  label?: string;
  ackId?: string;
}

export const VaultIndexingStatusBadge: React.FC<VaultIndexingStatusBadgeProps> = ({
  status,
  parsedCount = 0,
  totalCount = 0,
  errorCount = 0,
  elapsedMs = 0,
  currentFileName,
  isPaused = false,
  onProceed,
  onTogglePause,
  onCancel,
  onRetry,
  label,
  ackId = 'indexing_notice',
}) => {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [dontShowAgain, setDontShowAgain] = useState(false);
  const [acknowledged, setAcknowledged] = useState(() => isNoticeAcknowledged(ackId));

  if (status === 'indexing') {
    const { percent, etaLabel } = computeIndexingEta(parsedCount, totalCount, elapsedMs);
    return (
      <div className="relative inline-block">
        <button
          type="button"
          onClick={() => setDrawerOpen((o) => !o)}
          aria-expanded={drawerOpen}
          aria-label="Open Sync and Index Status Interface"
          className="inline-flex items-center gap-2 rounded-lg border border-amber-400/60 bg-amber-950/40 px-2.5 py-1 text-xs font-mono text-amber-300 hover:bg-amber-950/60"
        >
          <span className="relative inline-flex h-4 w-4 items-center justify-center" aria-hidden="true">
            <RefreshCw className={`h-4 w-4 text-amber-300 ${isPaused ? '' : 'animate-spin'}`} />
            <Check className="absolute h-2.5 w-2.5 text-amber-200" />
          </span>
          <span>
            {label ?? `Parsed ${parsedCount} / ${totalCount} (${percent}%) • ${etaLabel}`}
          </span>
        </button>

        {drawerOpen && (
          <div
            role="region"
            aria-label="Sync and Index Status Interface"
            className="mt-2 w-80 rounded-xl border border-amber-400/50 bg-[#0F0D24] p-3 text-xs text-slate-200 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-amber-400/30 pb-2">
              <span className="font-semibold text-amber-300">Sync &amp; Index Status</span>
              <button
                type="button"
                aria-label="Close Sync and Index Status"
                onClick={() => setDrawerOpen(false)}
                className="rounded p-0.5 text-slate-400 hover:text-white"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-2 space-y-1.5 font-mono text-[11px]">
              <div className="flex justify-between">
                <span>{parsedCount} / {totalCount} files indexed</span>
                <span className="text-amber-300">{percent}% • {etaLabel}</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full bg-amber-400 transition-all"
                  style={{ width: `${percent}%` }}
                />
              </div>
              {currentFileName && (
                <div className="truncate text-[10px] text-slate-400">
                  Parsing: {currentFileName}
                </div>
              )}
            </div>

            <p className="mt-2 text-[11px] text-slate-300">
              Builds AnyMD&apos;s local <code>.yaml</code> sidecar map for instant search, sorting, and filtering over cloud/WebDAV storage without slow per-file network round-trips. Wait until completion before running RoundSync sync tasks.
            </p>

            <div className="mt-2.5 flex gap-2">
              {onTogglePause && (
                <button
                  type="button"
                  onClick={onTogglePause}
                  className="inline-flex items-center gap-1 rounded-lg border border-amber-400/50 bg-amber-950/40 px-2.5 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-950/60"
                >
                  {isPaused ? <Play className="h-3 w-3" aria-hidden="true" /> : <Pause className="h-3 w-3" aria-hidden="true" />}
                  <span>{isPaused ? 'Resume' : 'Pause'}</span>
                </button>
              )}
              {onCancel && (
                <button
                  type="button"
                  onClick={onCancel}
                  className="rounded-lg border border-rose-500/50 bg-rose-950/40 px-2.5 py-1 text-[11px] font-semibold text-rose-200 hover:bg-rose-950/60"
                >
                  Cancel Indexing
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  if (status === 'indexed') {
    return (
      <div
        role="status"
        aria-live="polite"
        className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/50 bg-emerald-950/40 px-2.5 py-1 text-xs font-mono text-emerald-300"
      >
        <Check className="h-3.5 w-3.5 text-emerald-300" aria-hidden="true" />
        <Sparkles className="h-3.5 w-3.5 text-emerald-200" aria-hidden="true" />
        <span>{label ?? `Vault ready (${parsedCount} files indexed) ✨`}</span>
      </div>
    );
  }

  if (status === 'error') {
    return (
      <div className="relative inline-block">
        <button
          type="button"
          onClick={() => setDrawerOpen((o) => !o)}
          aria-expanded={drawerOpen}
          aria-label="Open Indexing Error Fix Suggestions"
          className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/60 bg-rose-950/40 px-2.5 py-1 text-xs font-mono text-rose-300 hover:bg-rose-950/60"
        >
          <XCircle className="h-3.5 w-3.5 text-rose-400" aria-hidden="true" />
          <span>{label ?? `Indexing error: ${errorCount} file(s) failed`}</span>
        </button>

        {drawerOpen && (
          <div
            role="region"
            aria-label="Fix Suggestions"
            className="mt-2 w-80 rounded-xl border border-rose-500/50 bg-[#0F0D24] p-3 text-xs text-slate-200 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-rose-500/30 pb-2">
              <span className="inline-flex items-center gap-1.5 font-semibold text-rose-300">
                <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Fix Suggestions</span>
              </span>
              <button
                type="button"
                aria-label="Close Fix Suggestions"
                onClick={() => setDrawerOpen(false)}
                className="rounded p-0.5 text-slate-400 hover:text-white"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
            <ul className="mt-2 list-disc space-y-1 pl-4 text-[11px] text-slate-300">
              <li>Switch to <strong>Local Cache Folder</strong> if remote storage is read-only.</li>
              <li>Check LAN Host &amp; Port <code>8080</code> in the rclone Host Chooser.</li>
              <li>Wait for Android RoundSync SAF transfer to finish before re-indexing.</li>
            </ul>
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="mt-2.5 rounded-lg border border-rose-400/50 bg-rose-950/40 px-2.5 py-1 text-[11px] font-semibold text-rose-200 hover:bg-rose-950/60"
              >
                Retry failed files
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  if (acknowledged) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="inline-flex flex-wrap items-center gap-2 rounded-lg border border-slate-600 bg-slate-900/70 px-2.5 py-1 text-xs font-mono text-slate-300"
    >
      <Circle className="h-3 w-3 text-slate-400" aria-hidden="true" />
      <span>{label ?? 'Acknowledge to continue'}</span>
      <label className="inline-flex cursor-pointer items-center gap-1 text-[10px] text-slate-300">
        <input
          type="checkbox"
          checked={dontShowAgain}
          onChange={(e) => setDontShowAgain(e.target.checked)}
          className="h-3 w-3 rounded border-slate-600 bg-[#0d0b14] text-[#8B5CF6]"
        />
        <span>Don&apos;t show again</span>
      </label>
      <button
        type="button"
        onClick={() => {
          if (dontShowAgain) {
            acknowledgeNotice(ackId);
            setAcknowledged(true);
          }
          onProceed?.();
        }}
        className="rounded bg-[#8B5CF6] px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-[#7C3AED]"
      >
        Acknowledge to continue
      </button>
    </div>
  );
};
