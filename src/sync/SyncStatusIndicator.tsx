import React, { useState, useEffect } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import type { SyncStatusType } from '../layout/TopHeaderBar';
import type { SyncConflictRecord, ConflictResolutionChoice } from './conflictStore';

interface SyncStatusIndicatorProps {
  status: SyncStatusType;
  syncTime: string;
  pendingConflicts?: SyncConflictRecord[];
  onResolveConflict?: (id: string, resolution: ConflictResolutionChoice) => void;
}

export const SyncStatusIndicator: React.FC<SyncStatusIndicatorProps> = ({
  status,
  syncTime,
  pendingConflicts = [],
  onResolveConflict,
}) => {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const safeConflicts = Array.isArray(pendingConflicts) ? pendingConflicts : [];
  const activeConflict = safeConflicts[0] ?? null;

  useEffect(() => {
    if (!isModalOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsModalOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isModalOpen]);

  const renderBadge = () => {
    switch (status) {
      case 'synced':
        return (
          <span
            role="status"
            aria-live="polite"
            className="flex items-center text-emerald-300 font-mono text-xs"
          >
            🟢 Synced • {syncTime || 'just now'}
          </span>
        );
      case 'syncing':
        return (
          <span
            role="status"
            aria-live="polite"
            className="flex items-center text-sky-300 font-mono text-xs animate-pulse"
          >
            🔄 Syncing...
          </span>
        );
      case 'local_only':
        return (
          <span
            role="status"
            aria-live="polite"
            className="flex items-center text-amber-300 font-mono text-xs"
          >
            🟡 Local Only
          </span>
        );
      case 'error':
        return (
          <span
            role="status"
            aria-live="polite"
            className="flex items-center text-rose-400 font-mono text-xs"
          >
            🔴 Sync Issue
          </span>
        );
      default:
        return null;
    }
  };

  return (
    <div className="inline-flex items-center gap-2">
      {renderBadge()}

      {safeConflicts.length > 0 && (
        <button
          type="button"
          onClick={() => setIsModalOpen(true)}
          aria-label={`Review ${safeConflicts.length} sync conflict${safeConflicts.length > 1 ? 's' : ''}`}
          className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 border border-amber-400/60 px-2.5 py-0.5 text-xs font-mono text-amber-200 hover:bg-amber-500/30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-lavender-300"
        >
          <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{safeConflicts.length} Conflict{safeConflicts.length > 1 ? 's' : ''}</span>
        </button>
      )}

      {isModalOpen && activeConflict && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setIsModalOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="sync-conflict-modal-title"
        >
          <div
            className="w-full max-w-3xl rounded-2xl border border-[#8B5CF6]/50 bg-[#1E1B4B] p-5 text-slate-100 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#8B5CF6]/30 pb-3">
              <h2 id="sync-conflict-modal-title" className="text-base font-semibold text-[#C4B5FD]">
                Sync Conflict: {activeConflict.filePath}
              </h2>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                aria-label="Close conflict modal"
                className="rounded-lg p-1 text-slate-300 hover:bg-[#8B5CF6]/20 hover:text-white"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <p className="mt-2 text-xs text-slate-300">
              Both versions have been preserved safely. Choose how to resolve this conflict:
            </p>

            <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
              <div className="rounded-xl border border-[#8B5CF6]/30 bg-[#0F0D24] p-3">
                <div className="mb-1 flex items-center justify-between text-xs font-mono text-[#C4B5FD]">
                  <span>Local Version</span>
                  <span>{activeConflict.localUpdatedAt}</span>
                </div>
                <pre className="max-h-56 overflow-auto whitespace-pre-wrap text-xs text-slate-200">
                  {activeConflict.localContent}
                </pre>
              </div>

              <div className="rounded-xl border border-[#8B5CF6]/30 bg-[#0F0D24] p-3">
                <div className="mb-1 flex items-center justify-between text-xs font-mono text-emerald-300">
                  <span>Remote Version</span>
                  <span>{activeConflict.remoteUpdatedAt}</span>
                </div>
                <pre className="max-h-56 overflow-auto whitespace-pre-wrap text-xs text-slate-200">
                  {activeConflict.remoteContent}
                </pre>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  onResolveConflict?.(activeConflict.id, 'keep_local');
                  setIsModalOpen(false);
                }}
                className="rounded-lg bg-[#8B5CF6] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#7C3AED]"
              >
                Keep Local
              </button>
              <button
                type="button"
                onClick={() => {
                  onResolveConflict?.(activeConflict.id, 'keep_remote');
                  setIsModalOpen(false);
                }}
                className="rounded-lg border border-emerald-400/50 bg-emerald-600/20 px-3 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-600/30"
              >
                Keep Remote
              </button>
              <button
                type="button"
                onClick={() => {
                  onResolveConflict?.(activeConflict.id, 'keep_both');
                  setIsModalOpen(false);
                }}
                className="rounded-lg border border-[#C4B5FD]/50 bg-[#C4B5FD]/10 px-3 py-1.5 text-xs font-medium text-[#C4B5FD] hover:bg-[#C4B5FD]/20"
              >
                Keep Both (Preserve Copy)
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
