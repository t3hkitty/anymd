import React, { useEffect, useState } from 'react';
import { generateAutoOperatorKeypair } from '../security/remoteAdminAuth';
import {
  buildLanTestingBundleZip,
  exportAllLocalDataZip,
  formatBackupZipFilename,
  importZipBackupOrLanBundle,
} from '../testing/lanTestingBundle';
import {
  loadOnboardingDontShow,
  saveOnboardingDontShow,
} from '../testing/localCacheScaleEngine';
import { fullWipeForReOnboarding } from '../plugins/sandboxVaultPlugin';
import { purgeStoredWebdavRemotes } from '../security/webdavRcloneStore';

export interface CleanSlateOnboardingModalProps {
  isOpen: boolean;
  hasExistingLocalData: boolean;
  onClose: () => void;
  onCleanSlateComplete: (seedDemo: boolean) => void;
}

function triggerZipDownload(bytes: Uint8Array, filename: string) {
  const blob = new Blob([bytes as unknown as BlobPart], { type: 'application/zip' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const CleanSlateOnboardingModal: React.FC<CleanSlateOnboardingModalProps> = ({
  isOpen,
  hasExistingLocalData,
  onClose,
  onCleanSlateComplete,
}) => {
  const [dontShowAgain, setDontShowAgain] = useState<boolean>(() => loadOnboardingDontShow());
  const [seedDemo, setSeedDemo] = useState<boolean>(true);
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [ftsHost, setFtsHost] = useState<{
    fts_required: boolean;
    claim_allowed: boolean;
    hostname?: string;
    os_user?: string;
    fts_claim_token?: string;
  } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    fetch('/api/admin/state')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && typeof data.fts_required === 'boolean') {
          setFtsHost(data);
        }
      })
      .catch(() => {
        // Static-offline fallback
      });
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-xl rounded-2xl border border-[#8B5CF6]/50 bg-[#151221] p-5 text-slate-100 shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-neutral-800 pb-3">
          <div>
            <h2 className="text-base font-bold text-[#C4B5FD]">
              anyMD — Clean-Slate Onboarding &amp; Backup
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              In anyMD, a Vault is a Database (DB). Export a full ZIP backup or import a LAN Testing Bundle before wiping local state.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              saveOnboardingDontShow(dontShowAgain);
              onClose();
            }}
            className="rounded border border-neutral-700 px-2 py-1 text-xs text-slate-300 hover:border-[#8B5CF6]"
          >
            Close
          </button>
        </div>

        {ftsHost?.fts_required && ftsHost.claim_allowed && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/50 bg-amber-950/30 p-3">
            <span className="text-xs font-semibold text-amber-200">
              First-Time Admin Setup ready for {ftsHost.os_user} @ {ftsHost.hostname}
            </span>
            <button
              type="button"
              onClick={async () => {
                const kp = generateAutoOperatorKeypair(
                  ftsHost.hostname || 'localhost',
                  ftsHost.os_user || 'operator',
                  'creator'
                );
                const res = await fetch('/api/admin/fts-claim', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    pubkey: kp.pubkey,
                    fts_claim_token: ftsHost.fts_claim_token || '',
                  }),
                });
                if (res.ok) {
                  setFtsHost({ ...ftsHost, fts_required: false });
                  setStatusMsg(`Claimed First Admin (${kp.label}) ✓`);
                }
              }}
              className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-500"
            >
              Admin Setup: Claim This Host ({ftsHost.os_user} @ {ftsHost.hostname})
            </button>
          </div>
        )}

        {hasExistingLocalData && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/40 bg-emerald-950/30 p-3">
            <span className="text-xs text-emerald-200">
              Existing local vault data detected.
            </span>
            <button
              type="button"
              onClick={() => {
                saveOnboardingDontShow(dontShowAgain);
                onClose();
              }}
              className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-500"
            >
              Skip (Keep Existing Local Data)
            </button>
          </div>
        )}

        <div className="mt-3 rounded-lg border border-rose-500/40 bg-rose-950/25 p-3 space-y-2.5">
          <div className="text-xs font-semibold text-rose-200">
            Destructive Clean-Slate Warning: Wiping clears all local sandbox records, imported files, settings, and stored WebDAV credentials.
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={async () => {
                const bytes = await exportAllLocalDataZip();
                triggerZipDownload(bytes, formatBackupZipFilename());
                setStatusMsg('Exported full backup ZIP ✓');
              }}
              className="rounded border border-[#8B5CF6]/50 bg-[#0d0b14] px-2.5 py-1.5 text-xs font-semibold text-[#C4B5FD] hover:bg-[#8B5CF6]/20"
            >
              Export All Data (.zip)
            </button>
            <label className="cursor-pointer rounded border border-[#8B5CF6]/50 bg-[#0d0b14] px-2.5 py-1.5 text-xs font-semibold text-[#C4B5FD] hover:bg-[#8B5CF6]/20">
              Import Data / LAN Testing Bundle (.zip)
              <input
                type="file"
                accept=".zip"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const buf = await file.arrayBuffer();
                  const res = await importZipBackupOrLanBundle(buf);
                  setStatusMsg(
                    `Imported ${res.kind} (${res.filesCount} files, ${res.databases.length} DBs) ✓`
                  );
                }}
              />
            </label>
            <button
              type="button"
              onClick={async () => {
                const bytes = await buildLanTestingBundleZip();
                triggerZipDownload(bytes, 'anymd-lan-testing-bundle.zip');
                setStatusMsg('Downloaded LAN Testing Bundle (.zip) ✓');
              }}
              className="rounded border border-emerald-500/40 bg-emerald-950/30 px-2.5 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-950/50"
            >
              Download LAN Testing Bundle (.zip)
            </button>
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-300">
            <input
              type="checkbox"
              checked={seedDemo}
              onChange={(e) => setSeedDemo(e.target.checked)}
              className="accent-[#8B5CF6]"
            />
            <span>Seed default demo items after clean slate</span>
          </label>
          <button
            type="button"
            onClick={() => {
              fullWipeForReOnboarding();
              purgeStoredWebdavRemotes();
              saveOnboardingDontShow(dontShowAgain);
              onCleanSlateComplete(seedDemo);
              setStatusMsg('Clean slate complete ✓');
            }}
            className="w-full rounded-lg bg-rose-600 px-3 py-2 text-xs font-bold text-white hover:bg-rose-500"
          >
            Clean the Slate (Wipe All Local Data &amp; Re-Initialize)
          </button>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-300">
            <input
              type="checkbox"
              checked={dontShowAgain}
              onChange={(e) => {
                setDontShowAgain(e.target.checked);
                saveOnboardingDontShow(e.target.checked);
              }}
              className="accent-[#8B5CF6]"
            />
            <span>Don&apos;t show again</span>
          </label>
          {statusMsg && <span className="font-mono text-[11px] text-emerald-300">{statusMsg}</span>}
        </div>
      </div>
    </div>
  );
};
