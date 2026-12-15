import React, { useEffect, useState } from 'react';
import {
  isValidServerUrl,
  loadServerEndpointUrl,
  saveServerEndpointUrl,
} from '../security/serverConfig';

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
  const [role, setRole] = useState<'creator' | 'it_crowd'>('creator');
  const [keyId, setKeyId] = useState<string>('creator-primary-key');
  const [bootstrapPin, setBootstrapPin] = useState<string>('');
  const [serverUrl, setServerUrl] = useState<string>(() => loadServerEndpointUrl());
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [ftsState, setFtsState] = useState<{
    fts_required: boolean;
    claim_allowed: boolean;
    hostname?: string;
    os_user?: string;
    local_ips?: string[];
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
        }
      })
      .catch(() => {
        // Static-offline fallback
      });
  }, [isOpen, serverUrl]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border border-[#8B5CF6]/50 bg-[#151221] p-5 text-slate-100 shadow-2xl space-y-3">
        <div className="flex items-center justify-between border-b border-neutral-800 pb-2">
          <div>
            <h2 className="text-sm font-bold text-[#C4B5FD]">anyMD Remote Admin Login</h2>
            <p className="text-[11px] text-slate-400">
              Sign in with an authorized creator / it_crowd keypair or local bootstrap PIN.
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

        {ftsState?.fts_required && (
          <div className="rounded-lg border border-amber-500/50 bg-amber-950/30 p-2.5 text-[11px] space-y-1.5">
            <div className="font-bold text-amber-200">
              First-Time Admin Setup (Local Host Only)
            </div>
            {ftsState.claim_allowed ? (
              <>
                <div className="font-mono text-[10px] text-slate-200">
                  Host: {ftsState.hostname} · User: {ftsState.os_user} · IPs: {(ftsState.local_ips || []).join(', ')}
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    const base = (serverUrl || '').trim().replace(/\/+$/, '');
                    const url = base ? `${base}/api/admin/fts-claim` : '/api/admin/fts-claim';
                    const res = await fetch(url, {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ pubkey: keyId.trim() || 'creator-primary-key' }),
                    });
                    if (res.ok) {
                      onAuthenticated({ role: 'creator', keyId: keyId.trim() || 'creator-primary-key' });
                      onClose();
                    } else {
                      const err = await res.json().catch(() => ({}));
                      setErrorMsg(err.error || 'FTS claim failed');
                    }
                  }}
                  className="w-full rounded bg-emerald-600 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-500"
                >
                  Claim First Admin (Creator)
                </button>
              </>
            ) : (
              <div className="text-rose-200">
                Unclaimed Server — Complete First-Time Admin Setup directly on the host machine running anyMD-win-x64.exe before connecting remotely.
              </div>
            )}
          </div>
        )}

        <div className="space-y-2 text-xs">
          <label className="block space-y-1">
            <span className="text-[11px] text-slate-300">Operator Role</span>
            <select
              aria-label="Operator Role"
              value={role}
              onChange={(e) => setRole(e.target.value as 'creator' | 'it_crowd')}
              className="w-full rounded border border-neutral-700 bg-[#0d0b14] px-2 py-1.5 text-slate-100"
            >
              <option value="creator">creator</option>
              <option value="it_crowd">it_crowd</option>
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-[11px] text-slate-300">Keypair ID</span>
            <input
              type="text"
              aria-label="Keypair ID"
              value={keyId}
              onChange={(e) => setKeyId(e.target.value)}
              className="w-full rounded border border-neutral-700 bg-[#0d0b14] px-2 py-1.5 font-mono text-slate-100"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-[11px] text-slate-300">Bootstrap PIN (Optional First-Time Setup)</span>
            <input
              type="password"
              aria-label="Bootstrap PIN"
              value={bootstrapPin}
              onChange={(e) => setBootstrapPin(e.target.value)}
              placeholder="Optional one-time PIN"
              className="w-full rounded border border-neutral-700 bg-[#0d0b14] px-2 py-1.5 font-mono text-slate-100"
            />
          </label>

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
        </div>

        {errorMsg && <div className="font-mono text-[11px] text-rose-300">{errorMsg}</div>}

        <button
          type="button"
          onClick={() => {
            if (!keyId.trim()) {
              setErrorMsg('Keypair ID is required.');
              return;
            }
            if (serverUrl.trim() && !isValidServerUrl(serverUrl)) {
              setErrorMsg('Invalid Server Endpoint URL.');
              return;
            }
            if (serverUrl.trim()) {
              saveServerEndpointUrl(serverUrl);
            }
            setErrorMsg('');
            onAuthenticated({ role, keyId: keyId.trim() });
            onClose();
          }}
          className="w-full rounded-lg bg-[#8B5CF6] px-3 py-2 text-xs font-bold text-white hover:bg-[#7C3AED]"
        >
          Sign In as Admin
        </button>
      </div>
    </div>
  );
};
