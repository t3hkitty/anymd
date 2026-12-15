import React, { useEffect, useState } from 'react';
import {
  isValidServerUrl,
  loadServerEndpointUrl,
  saveServerEndpointUrl,
} from '../security/serverConfig';
import {
  exportKeypairBundleJson,
  generateAutoOperatorKeypair,
  importKeypairBundleJson,
  loadSavedLocalKeypairs,
  type SavedLocalKeypair,
} from '../security/remoteAdminAuth';

export interface AdminSession {
  role: 'creator' | 'it_crowd';
  keyId: string;
}

export interface AdminLoginModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAuthenticated: (session: AdminSession) => void;
}

export const AdminLoginModal: React.FC<AdminLoginModalProps> = ({
  isOpen,
  onClose,
  onAuthenticated,
}) => {
  const [serverUrl, setServerUrl] = useState<string>(() => loadServerEndpointUrl());
  const [displayName, setDisplayName] = useState<string>('');
  const [savedKeypairs, setSavedKeypairs] = useState<SavedLocalKeypair[]>(() =>
    loadSavedLocalKeypairs()
  );
  const [selectedKeyId, setSelectedKeyId] = useState<string>(
    () => loadSavedLocalKeypairs()[0]?.id || ''
  );
  const [importText, setImportText] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [ftsState, setFtsState] = useState<{
    fts_required: boolean;
    claim_allowed: boolean;
    hostname?: string;
    os_user?: string;
    local_ips?: string[];
    fts_claim_token?: string;
  } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const base = (serverUrl || '').trim().replace(/\/+$/, '');
    const url = base ? `${base}/api/admin/state` : '/api/admin/state';
    fetch(url)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && typeof data.fts_required === 'boolean') {
          setFtsState(data);
          if (data.os_user && !displayName) {
            setDisplayName(data.os_user);
          }
        }
      })
      .catch(() => {
        // Static-offline fallback
      });
  }, [isOpen, serverUrl]);

  if (!isOpen) return null;

  const activeKp = savedKeypairs.find((k) => k.id === selectedKeyId) || savedKeypairs[0];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border border-[#8B5CF6]/50 bg-[#151221] p-5 text-slate-100 shadow-2xl space-y-3">
        <div className="flex items-center justify-between border-b border-neutral-800 pb-2">
          <div>
            <h2 className="text-sm font-bold text-[#C4B5FD]">anyMD Remote Admin Login</h2>
            <p className="text-[11px] text-slate-400">
              Zero-typing local host claim or saved operator keypair sign-in.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-neutral-700 px-2 py-0.5 text-xs text-slate-300"
          >
            Close
          </button>
        </div>

        {ftsState?.fts_required ? (
          <div className="rounded-lg border border-amber-500/50 bg-amber-950/30 p-3 text-xs space-y-2">
            <div className="font-bold text-amber-200">
              First-Time Admin Setup (Local Host Only)
            </div>
            {ftsState.claim_allowed ? (
              <>
                <div className="rounded border border-emerald-500/40 bg-emerald-950/30 p-2 font-mono text-[11px] text-emerald-200">
                  Verified Local Host: {ftsState.os_user} @ {ftsState.hostname}
                </div>
                <label className="block space-y-1">
                  <span className="text-[11px] text-slate-300">Operator Display Name (Optional)</span>
                  <input
                    type="text"
                    aria-label="Operator Display Name"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder={ftsState.os_user || 'operator'}
                    className="w-full rounded border border-neutral-700 bg-[#0d0b14] px-2 py-1.5 text-slate-100"
                  />
                </label>
                <button
                  type="button"
                  onClick={async () => {
                    const kp = generateAutoOperatorKeypair(
                      ftsState.hostname || 'localhost',
                      displayName.trim() || ftsState.os_user || 'operator',
                      'creator'
                    );
                    const base = (serverUrl || '').trim().replace(/\/+$/, '');
                    const url = base ? `${base}/api/admin/fts-claim` : '/api/admin/fts-claim';
                    const res = await fetch(url, {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        pubkey: kp.pubkey,
                        fts_claim_token: ftsState.fts_claim_token || '',
                      }),
                    });
                    if (res.ok) {
                      setSavedKeypairs(loadSavedLocalKeypairs());
                      setSelectedKeyId(kp.id);
                      onAuthenticated({ role: 'creator', keyId: kp.pubkey });
                      onClose();
                    } else {
                      const err = await res.json().catch(() => ({}));
                      setErrorMsg(err.error || 'FTS claim failed');
                    }
                  }}
                  className="w-full rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-500"
                >
                  Claim First Admin on This Machine
                </button>
              </>
            ) : (
              <div className="text-rose-200">
                Unclaimed Server &mdash; Open anyMD-win-x64.exe on the host machine first to claim admin.
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-2.5 text-xs">
            <label className="block space-y-1">
              <span className="text-[11px] text-slate-300">Saved Local Keypairs</span>
              <select
                aria-label="Saved Local Keypairs"
                value={activeKp?.id || ''}
                onChange={(e) => setSelectedKeyId(e.target.value)}
                className="w-full rounded border border-neutral-700 bg-[#0d0b14] px-2 py-1.5 text-slate-100"
              >
                {savedKeypairs.length === 0 ? (
                  <option value="">No saved keypairs on this device</option>
                ) : (
                  savedKeypairs.map((kp) => (
                    <option key={kp.id} value={kp.id}>
                      {kp.label} ({kp.role})
                    </option>
                  ))
                )}
              </select>
            </label>

            {activeKp && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(exportKeypairBundleJson(activeKp));
                    setStatusMsg('Copied Keypair Bundle ✓');
                  }}
                  className="rounded border border-[#8B5CF6]/50 bg-[#0d0b14] px-2.5 py-1 text-[11px] font-semibold text-[#C4B5FD]"
                >
                  Copy / Export Keypair Bundle
                </button>
              </div>
            )}

            <div className="space-y-1 border-t border-neutral-800 pt-2">
              <span className="text-[11px] text-slate-300">Import Keypair (Paste Bundle JSON)</span>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  aria-label="Import Keypair Bundle"
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                  placeholder='{"kind":"anymd-operator-keypair",...}'
                  className="flex-1 rounded border border-neutral-700 bg-[#0d0b14] px-2 py-1 font-mono text-[10px] text-slate-100"
                />
                <button
                  type="button"
                  onClick={() => {
                    const imported = importKeypairBundleJson(importText);
                    if (!imported) {
                      setErrorMsg('Invalid keypair bundle JSON.');
                      return;
                    }
                    setSavedKeypairs(loadSavedLocalKeypairs());
                    setSelectedKeyId(imported.id);
                    setImportText('');
                    setStatusMsg(`Imported ${imported.label} ✓`);
                  }}
                  className="rounded border border-emerald-500/40 bg-emerald-950/30 px-2 py-1 text-[10px] font-semibold text-emerald-200"
                >
                  Import Keypair
                </button>
              </div>
            </div>

            <label className="block space-y-1">
              <span className="text-[11px] text-slate-300">Server Endpoint URL</span>
              <input
                type="text"
                aria-label="Admin Server Endpoint URL"
                value={serverUrl}
                onChange={(e) => setServerUrl(e.target.value)}
                placeholder="http://127.0.0.1:4173"
                className="w-full rounded border border-neutral-700 bg-[#0d0b14] px-2 py-1.5 font-mono text-slate-100"
              />
            </label>

            <button
              type="button"
              onClick={() => {
                if (serverUrl.trim() && !isValidServerUrl(serverUrl)) {
                  setErrorMsg('Invalid Server Endpoint URL.');
                  return;
                }
                if (serverUrl.trim()) {
                  saveServerEndpointUrl(serverUrl);
                }
                const kp =
                  activeKp || generateAutoOperatorKeypair('local', displayName || 'operator', 'creator');
                setErrorMsg('');
                onAuthenticated({ role: kp.role, keyId: kp.pubkey });
                onClose();
              }}
              className="w-full rounded-lg bg-[#8B5CF6] px-3 py-2 text-xs font-bold text-white hover:bg-[#7C3AED]"
            >
              Sign In as Admin
            </button>
          </div>
        )}

        {errorMsg && <div className="font-mono text-[11px] text-rose-300">{errorMsg}</div>}
        {statusMsg && <div className="font-mono text-[11px] text-emerald-300">{statusMsg}</div>}
      </div>
    </div>
  );
};
