import React, { useState } from 'react';
import {
  loadServerConfig,
  saveServerConfig,
  buildDirectAdminLink,
  loadServerEndpointUrl,
  type ServerNetworkConfig,
} from '../security/serverConfig';
import {
  loadStoredWebdavRemotes,
  updateRemoteAcceptsHttp,
  probeWebdavHeadlessHttp,
  type StoredWebdavRemote,
} from '../security/webdavRcloneStore';
import {
  loadFolderAclConfig,
  saveFolderAclConfig,
  saveFolderSchemaWithBak,
  revertFolderSchemaFromBak,
  type FolderAclConfig,
} from '../security/folderAclPolicy';
import {
  listPendingChanges,
  approvePendingChange,
  rejectPendingChange,
  type PendingAdminChange,
} from '../security/dualApprovalQueue';
import {
  loadAdminOperators,
  filterAdminLogs,
  type AdminLogFilter,
  type AdminOperator,
} from '../security/remoteAdminAuth';
import {
  validateAndRunSandboxedExtension,
  saveExtensionWithBak,
  rollbackExtensionCode,
} from '../extensions/extensionSandboxRunner';
import { getQaLogs } from '../utils/qaLogger';
import { exportAllLocalDataZip, formatBackupZipFilename } from '../testing/lanTestingBundle';

export interface LaunchDashboardProps {
  recentVaults: { id: string; name: string; origin: string }[];
  onOpenVault: (vaultId: string) => void;
  onOpenCleanSlate: () => void;
}

const ALL_SERVER_FOLDERS = ['accounting', 'inventory', 'operations', 'general'];
const CLIENT_ROLES = ['accounting_client', 'inventory_client', 'admin_client'];

export const LaunchDashboard: React.FC<LaunchDashboardProps> = ({
  recentVaults,
  onOpenVault,
  onOpenCleanSlate,
}) => {
  const [serverConfig, setServerConfig] = useState<ServerNetworkConfig>(() => loadServerConfig());
  const [webdavRemotes, setWebdavRemotes] = useState<StoredWebdavRemote[]>(() =>
    loadStoredWebdavRemotes()
  );
  const [probeStatus, setProbeStatus] = useState<Record<string, string>>({});
  const [aclConfig, setAclConfig] = useState<FolderAclConfig>(() => loadFolderAclConfig());
  const [pendingChanges, setPendingChanges] = useState<PendingAdminChange[]>(() => listPendingChanges());
  const [schemaFolder, setSchemaFolder] = useState<string>('accounting');
  const [schemaYaml, setSchemaYaml] = useState<string>('schema: "anymd/accounting_folder"\nrequired_fields:\n  - ledger_id\ncreator_and_it:\n  - private_notes');
  const [adminOps] = useState<AdminOperator[]>(() => loadAdminOperators());
  const [logFilter, setLogFilter] = useState<AdminLogFilter>('all');
  const [extCode, setExtCode] = useState<string>('cloned.checked = true;');
  const [adminConsoleStatus, setAdminConsoleStatus] = useState<string>('');

  const lanOnly = Boolean(serverConfig.lan_only_no_cloud);

  return (
    <div className="border-b border-[#8B5CF6]/30 bg-[#0d0b14] px-4 py-3 text-slate-100">
      <div className="mx-auto max-w-7xl space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-[#C4B5FD]">anyMD Control Center Dashboard</h2>
            <p className="text-[11px] text-slate-400">
              Embedded WebView2 Workspace · Local Vaults, Network Mode, rclone HTTP, &amp; Folder ACLs
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const base = typeof window !== 'undefined' ? window.location.href : 'http://127.0.0.1:4173/';
                const link = buildDirectAdminLink(base, loadServerEndpointUrl());
                void navigator.clipboard?.writeText(link);
              }}
              className="rounded border border-emerald-500/50 bg-emerald-950/30 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-950/50"
            >
              Copy Direct Admin Link
            </button>
            <button
              type="button"
              onClick={async () => {
                const bytes = await exportAllLocalDataZip();
                const blob = new Blob([bytes as unknown as BlobPart], { type: 'application/zip' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = formatBackupZipFilename();
                a.click();
                URL.revokeObjectURL(url);
              }}
              className="rounded border border-[#8B5CF6]/50 bg-[#151221] px-2.5 py-1 text-[11px] font-semibold text-[#C4B5FD]"
            >
              Export (.zip)
            </button>
            <button
              type="button"
              onClick={onOpenCleanSlate}
              className="rounded border border-rose-500/40 bg-rose-950/30 px-2.5 py-1 text-[11px] font-semibold text-rose-200"
            >
              Clean-Slate Onboarding
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
          {/* 1. Recent Vaults */}
          <div className="rounded-xl border border-[#8B5CF6]/30 bg-[#151221] p-3 space-y-2">
            <div className="text-xs font-bold text-[#C4B5FD]">Recent Vaults</div>
            <div className="space-y-1.5">
              {recentVaults.slice(0, 4).map((v) => (
                <div
                  key={v.id}
                  className="flex items-center justify-between gap-2 rounded border border-neutral-800 bg-[#0d0b14] px-2.5 py-1.5 text-[11px]"
                >
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-slate-200">{v.name}</div>
                    <div className="text-[10px] text-slate-400">{v.origin}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenVault(v.id)}
                    className="rounded bg-[#8B5CF6] px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-[#7C3AED]"
                  >
                    Open
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* 2. Network & Server Mode */}
          <div className="rounded-xl border border-[#8B5CF6]/30 bg-[#151221] p-3 space-y-2">
            <div className="text-xs font-bold text-[#C4B5FD]">Network &amp; Server Mode</div>
            <div className="font-mono text-[11px] text-emerald-300">
              {serverConfig.bind_address}:{serverConfig.port}
            </div>
            <label className="flex cursor-pointer items-center justify-between rounded border border-neutral-800 bg-[#0d0b14] px-2.5 py-1.5 text-[11px]">
              <span>Headless Server Mode</span>
              <input
                type="checkbox"
                checked={Boolean(serverConfig.headless_server_mode)}
                onChange={(e) => {
                  const next = { ...serverConfig, headless_server_mode: e.target.checked };
                  setServerConfig(next);
                  saveServerConfig(next);
                }}
                className="accent-[#8B5CF6]"
              />
            </label>
            <label className="flex cursor-pointer items-center justify-between rounded border border-amber-500/40 bg-amber-950/20 px-2.5 py-1.5 text-[11px] text-amber-200">
              <span>LAN-Only Strict Mode (No-Cloud)</span>
              <input
                type="checkbox"
                checked={lanOnly}
                onChange={(e) => {
                  const next = { ...serverConfig, lan_only_no_cloud: e.target.checked };
                  setServerConfig(next);
                  saveServerConfig(next);
                }}
                className="accent-[#8B5CF6]"
              />
            </label>
          </div>

          {/* 3. Built-In rclone Detected Entries & HTTP Checkboxes */}
          <div className="rounded-xl border border-[#8B5CF6]/30 bg-[#151221] p-3 space-y-2">
            <div className="text-xs font-bold text-[#C4B5FD]">
              rclone Remotes &amp; HTTP Checkboxes
            </div>
            {webdavRemotes.length === 0 ? (
              <div className="text-[11px] text-slate-400">
                No rclone.conf WebDAV remotes imported yet (Settings &rarr; WebDAV &amp; rclone.conf).
              </div>
            ) : (
              <div className="space-y-1.5">
                {webdavRemotes.map((rem) => (
                  <div
                    key={rem.name}
                    className="rounded border border-neutral-800 bg-[#0d0b14] p-2 text-[10px] space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-[#C4B5FD]">{rem.name}</span>
                      {lanOnly ? (
                        <span className="rounded bg-rose-950/60 px-1.5 py-0.5 text-[9px] font-bold text-rose-200">
                          Blocked by LAN-Only No-Cloud Mode
                        </span>
                      ) : (
                        <label className="flex cursor-pointer items-center gap-1 text-slate-300">
                          <input
                            type="checkbox"
                            checked={rem.accepts_http_requests}
                            onChange={(e) => {
                              setWebdavRemotes(updateRemoteAcceptsHttp(rem.name, e.target.checked));
                            }}
                            className="accent-[#8B5CF6]"
                          />
                          <span>HTTP</span>
                        </label>
                      )}
                    </div>
                    {!lanOnly && (
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await probeWebdavHeadlessHttp(rem);
                          setProbeStatus({ ...probeStatus, [rem.name]: res.statusLabel });
                        }}
                        className="rounded border border-emerald-500/40 bg-emerald-950/30 px-2 py-0.5 text-[9px] text-emerald-200"
                      >
                        Probe HTTP
                      </button>
                    )}
                    {probeStatus[rem.name] && (
                      <div className="font-mono text-[9px] text-amber-300">{probeStatus[rem.name]}</div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* 4. Headless Client Folder Access & Role Locks */}
        <div className="rounded-xl border border-[#8B5CF6]/30 bg-[#151221] p-3 space-y-2">
          <div className="text-xs font-bold text-[#C4B5FD]">
            Headless Client Folder Access &amp; Role Locks (.anymd/server.yaml)
          </div>
          <div className="flex flex-wrap items-center gap-3 text-[11px]">
            <span className="text-slate-400">Exposed Server Folders:</span>
            {ALL_SERVER_FOLDERS.map((folder) => {
              const checked = aclConfig.exposed_folders.includes(folder);
              return (
                <label key={folder} className="flex cursor-pointer items-center gap-1.5 font-mono text-slate-200">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) => {
                      const nextFolders = e.target.checked
                        ? [...aclConfig.exposed_folders, folder]
                        : aclConfig.exposed_folders.filter((f) => f !== folder);
                      const next = { ...aclConfig, exposed_folders: nextFolders };
                      setAclConfig(next);
                      saveFolderAclConfig(next);
                    }}
                    className="accent-[#8B5CF6]"
                  />
                  <span>{folder}/</span>
                </label>
              );
            })}
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 text-[10px]">
            {CLIENT_ROLES.map((client) => {
              const locks = aclConfig.client_folder_locks[client] || [];
              return (
                <div key={client} className="rounded border border-neutral-800 bg-[#0d0b14] p-2 space-y-1">
                  <div className="font-mono font-bold text-[#C4B5FD]">{client}</div>
                  <div className="flex flex-wrap gap-2">
                    {ALL_SERVER_FOLDERS.map((folder) => {
                      const has = locks.includes(folder);
                      return (
                        <label key={folder} className="flex cursor-pointer items-center gap-1 font-mono text-slate-300">
                          <input
                            type="checkbox"
                            checked={has}
                            onChange={(e) => {
                              const nextLocks = e.target.checked
                                ? [...locks, folder]
                                : locks.filter((f) => f !== folder);
                              const next = {
                                ...aclConfig,
                                client_folder_locks: {
                                  ...aclConfig.client_folder_locks,
                                  [client]: nextLocks,
                                },
                              };
                              setAclConfig(next);
                              saveFolderAclConfig(next);
                            }}
                            className="accent-[#8B5CF6]"
                          />
                          <span>{folder}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* 5. Remote Admin Console: Dual-Approval Queue, Schemas, Admins, Logs, & Sandboxed Extensions */}
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <div className="rounded-xl border border-[#8B5CF6]/30 bg-[#151221] p-3 space-y-2">
            <div className="text-xs font-bold text-[#C4B5FD]">
              Pending Saves (Awaiting 2nd Admin Approval) ({pendingChanges.length})
            </div>
            {pendingChanges.length === 0 ? (
              <div className="text-[10px] text-slate-400">No pending saves awaiting second-admin approval.</div>
            ) : (
              pendingChanges.map((chg) => (
                <div key={chg.change_id} className="rounded border border-amber-500/40 bg-[#0d0b14] p-2 text-[10px] space-y-1">
                  <div className="font-mono font-bold text-amber-200">
                    {chg.target_type} · {chg.target_path}
                  </div>
                  <div className="text-slate-400">Proposed by: {chg.proposed_by_pubkey}</div>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        const res = approvePendingChange(chg.change_id, 'second-admin-key');
                        setPendingChanges(listPendingChanges());
                        setAdminConsoleStatus(res.ok ? `Approved ${chg.change_id} ✓` : res.error || 'Blocked');
                      }}
                      className="rounded bg-emerald-600 px-2 py-0.5 font-semibold text-white"
                    >
                      Approve &amp; Commit
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        rejectPendingChange(chg.change_id, 'second-admin-key');
                        setPendingChanges(listPendingChanges());
                        setAdminConsoleStatus(`Rejected ${chg.change_id}`);
                      }}
                      className="rounded border border-rose-500/40 px-2 py-0.5 text-rose-200"
                    >
                      Reject / Discard
                    </button>
                  </div>
                </div>
              ))
            )}
            <div className="pt-1 border-t border-neutral-800 space-y-1.5">
              <div className="text-[11px] font-bold text-[#C4B5FD]">
                Per-Folder .yaml Schema Editor ({schemaFolder}/)
              </div>
              <textarea
                rows={3}
                value={schemaYaml}
                onChange={(e) => setSchemaYaml(e.target.value)}
                className="w-full rounded border border-neutral-700 bg-[#0d0b14] p-1.5 font-mono text-[10px] text-slate-200"
              />
              <div className="flex gap-1.5 text-[10px]">
                <button
                  type="button"
                  onClick={() => {
                    const res = saveFolderSchemaWithBak(schemaFolder, schemaYaml);
                    setAdminConsoleStatus(res.ok ? `Saved ${schemaFolder}.yaml (.bak created) ✓` : res.error || 'Error');
                  }}
                  className="rounded bg-[#8B5CF6] px-2 py-1 font-semibold text-white"
                >
                  Save Schema (.bak)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const res = revertFolderSchemaFromBak(schemaFolder);
                    if (res.ok && res.record) setSchemaYaml(res.record.yaml);
                    setAdminConsoleStatus(res.ok ? `Reverted ${schemaFolder}.yaml from .bak ✓` : res.error || 'No .bak');
                  }}
                  className="rounded border border-neutral-700 px-2 py-1 text-slate-300"
                >
                  Revert .bak
                </button>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-[#8B5CF6]/30 bg-[#151221] p-3 space-y-2">
            <div className="flex items-center justify-between">
              <div className="text-xs font-bold text-[#C4B5FD]">
                Admins ({adminOps.length}) &amp; Client Failure Logs
              </div>
              <select
                aria-label="Admin Log Filter"
                value={logFilter}
                onChange={(e) => setLogFilter(e.target.value as AdminLogFilter)}
                className="rounded border border-neutral-700 bg-[#0d0b14] px-1.5 py-0.5 text-[10px] text-slate-200"
              >
                <option value="all">All Logs</option>
                <option value="client_failures">Client Failures (401/403/5xx)</option>
                <option value="schema_yaml">Schema/YAML Errors</option>
                <option value="extension_runtime">Extension Runtime</option>
              </select>
            </div>
            <div className="max-h-16 overflow-y-auto space-y-0.5 font-mono text-[9px] text-slate-400">
              {filterAdminLogs(getQaLogs(), logFilter).slice(-4).map((l, idx) => (
                <div key={`${l.ts}-${idx}`} className="truncate">[{l.level}] {l.source}: {l.message}</div>
              ))}
            </div>
            <div className="pt-1 border-t border-neutral-800 space-y-1.5">
              <div className="text-[11px] font-bold text-[#C4B5FD]">Extensions &amp; Sandboxed Code</div>
              <textarea
                rows={2}
                value={extCode}
                onChange={(e) => setExtCode(e.target.value)}
                className="w-full rounded border border-neutral-700 bg-[#0d0b14] p-1.5 font-mono text-[10px] text-slate-200"
              />
              <div className="flex flex-wrap gap-1.5 text-[10px]">
                <button
                  type="button"
                  onClick={() => {
                    const res = validateAndRunSandboxedExtension(extCode, { title: 'Sample' });
                    setAdminConsoleStatus(res.ok ? 'Sandbox dry-run PASS ✓' : res.error || 'Blocked');
                  }}
                  className="rounded border border-emerald-500/40 bg-emerald-950/30 px-2 py-1 font-semibold text-emerald-200"
                >
                  Dry-Run Sandbox
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const res = saveExtensionWithBak('custom-ext-1', extCode);
                    setAdminConsoleStatus(res.ok ? 'Saved extension (.bak) ✓' : res.error || 'Blocked');
                  }}
                  className="rounded bg-[#8B5CF6] px-2 py-1 font-semibold text-white"
                >
                  Save Extension (.bak)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const res = rollbackExtensionCode('custom-ext-1');
                    if (res.ok && res.record) setExtCode(res.record.code);
                    setAdminConsoleStatus(res.ok ? 'Rolled back extension ✓' : res.error || 'No .bak');
                  }}
                  className="rounded border border-neutral-700 px-2 py-1 text-slate-300"
                >
                  Rollback Extension Code
                </button>
              </div>
              {adminConsoleStatus && (
                <div className="font-mono text-[10px] text-emerald-300">{adminConsoleStatus}</div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
