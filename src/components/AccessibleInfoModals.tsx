import React, { useEffect } from 'react';
import { X, HelpCircle, Sparkles } from 'lucide-react';

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const useEscapeDismiss = (isOpen: boolean, onClose: () => void) => {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);
};

export const FaqModal: React.FC<ModalProps> = ({ isOpen, onClose }) => {
  useEscapeDismiss(isOpen, onClose);
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="anymd-faq-title"
    >
      <div
        className="w-full max-w-2xl rounded-2xl border border-[#8B5CF6]/50 bg-[#1E1B4B] p-6 text-slate-100 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#8B5CF6]/30 pb-3">
          <div className="flex items-center gap-2">
            <HelpCircle className="h-5 w-5 text-[#C4B5FD]" aria-hidden="true" />
            <h2 id="anymd-faq-title" className="text-lg font-semibold text-[#C4B5FD]">
              anyMD FAQ
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close FAQ modal"
            className="rounded-lg p-1.5 text-slate-300 hover:bg-[#8B5CF6]/20 hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <dl className="mt-4 space-y-4 text-sm">
          <div>
            <dt className="font-semibold text-[#C4B5FD]">How is my data stored?</dt>
            <dd className="mt-1 text-slate-200">
              Local-first flat Markdown (`.md`) and `.yaml` sidecars. Zero SQLite databases and zero Docker containers.
            </dd>
          </div>
          <div>
            <dt className="font-semibold text-[#C4B5FD]">What happens when a sync conflict occurs?</dt>
            <dd className="mt-1 text-slate-200">
              anyMD never silently overwrites edits. Both local and remote versions are preserved until you choose Keep Local, Keep Remote, or Keep Both.
            </dd>
          </div>
          <div>
            <dt className="font-semibold text-[#C4B5FD]">Does it work on static hosting (GitHub Pages)?</dt>
            <dd className="mt-1 text-slate-200">
              Yes. When local bridges (`/api/webdav-proxy` or `anymd_daemon`) are absent, anyMD falls back gracefully to static-offline mode.
            </dd>
          </div>
        </dl>
      </div>
    </div>
  );
};

export const ChangelogModal: React.FC<ModalProps> = ({ isOpen, onClose }) => {
  useEscapeDismiss(isOpen, onClose);
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="anymd-changelog-title"
    >
      <div
        className="w-full max-w-2xl rounded-2xl border border-[#8B5CF6]/50 bg-[#1E1B4B] p-6 text-slate-100 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#8B5CF6]/30 pb-3">
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-[#C4B5FD]" aria-hidden="true" />
            <h2 id="anymd-changelog-title" className="text-lg font-semibold text-[#C4B5FD]">
              anyMD Changelog — Milestone 6
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close changelog modal"
            className="rounded-lg p-1.5 text-slate-300 hover:bg-[#8B5CF6]/20 hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <ul className="mt-4 list-disc space-y-2 pl-5 text-sm text-slate-200">
          <li>Nested-safe YAML frontmatter parser preserving unknown and nested keys on every round-trip.</li>
          <li>Non-destructive sync conflict store and side-by-side diff resolution modal.</li>
          <li>Graceful static-offline fallback when local daemon/WebDAV bridges are unavailable.</li>
          <li>Sticky preferences helper and WCAG 2.2 AA focus-visible rings with Kawaiian obsidian-violet contrast.</li>
        </ul>
      </div>
    </div>
  );
};
