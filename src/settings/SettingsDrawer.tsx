import React, { useState, useRef } from 'react';
import { X, Key, Shield, HelpCircle, HardDrive, Cpu, Palette, Sliders, Plus, Trash2, Globe, RefreshCw, FolderOpen, FileText } from 'lucide-react';
import type { PluginState, PluginId } from '../types/plugins';
import { DEFAULT_PLUGINS } from '../plugins/themeEnginePlugin';
import {
  detectRcloneBridge,
  loadRcloneHostPrefs,
  saveRcloneHostPrefs,
  addRecentRcloneHost,
  recordConnectedWebdavHost,
  wasWebdavHostConnected,
  countAnymdSidecars,
  probeRemoteSidecars,
  RCLONE_QUICKSTART_COMMAND,
  type RcloneHostPrefs,
} from '../utils/offlineBridge';
import {
  pickVaultFolder,
  readFilesFromInputList,
  loadSubfolderMode,
  saveSubfolderMode,
  type SubfolderMode,
  type PickedVaultFile,
} from '../utils/localFilePicker';
import {
  DEFAULT_ONBOARDING_MODULES,
  loadModuleStates,
  applyModuleSelections,
  type ModuleEnableState,
} from './moduleRegistry';
import {
  loadNightMode,
  saveNightMode,
  notifyPrefsUpdated,
  resetAcknowledgedNotices,
  loadOutboundWebhooks,
  saveOutboundWebhooks,
  loadActiveLinkedVault,
} from '../utils/stickyPrefs';
import { runBucketSmokePull, type BucketSmokePullResult } from '../api/bucketBackend';
import { runBrowserBucketIntegrationCheck } from '../api/browserTestBridge';
import { getQaLogs, clearQaLogs, formatQaLogsAsText, loadMicrologgingEnabled, saveMicrologgingEnabled, purgeMicrologsOnly, purgeLogsBefore, purgeAllLogsWithAudit, type QaLogEntry } from '../utils/qaLogger';
import {
  loadServerConfig,
  saveServerConfig,
  validateServerConfig,
  detectPublicIpExposure,
  loadServerEndpointUrl,
  saveServerEndpointUrl,
  isValidServerUrl,
  probeServerEndpoint,
  DEFAULT_GITHUB_PAGES_URL,
  type ServerNetworkConfig,
  type NetworkInterfaceInfo,
} from '../security/serverConfig';
import {
  loadSidecarStorageMode,
  saveSidecarStorageMode,
  exportAnymdRecordsToSql,
  MR_SAN_SQL_EXPORT_MESSAGE,
  type SidecarStorageMode,
} from '../utils/sqlBridge';
import {
  VaultIndexingStatusBadge,
  resolveIndexingStatus,
} from '../components/VaultIndexingStatusBadge';
import {
  SANDBOX_DEMO_RECORDS,
  graduateSandboxPurgeDemoOnly,
  fullWipeForReOnboarding,
} from '../plugins/sandboxVaultPlugin';
import {
  parseRcloneConfWebdav,
  loadStoredWebdavRemotes,
  importAcknowledgedWebdavRemotes,
  updateRemoteAcceptsHttp,
  purgeStoredWebdavRemotes,
  probeWebdavHeadlessHttp,
  type ParsedRcloneWebdavRemote,
  type StoredWebdavRemote,
} from '../security/webdavRcloneStore';
import { loadTestingMode, saveTestingMode } from '../testing/localCacheScaleEngine';

const REPOS_STORAGE_KEY = 'lc_md_plugin_repos_v3';
const DEFAULT_REPOS = [
  'https://raw.githubusercontent.com/t3hkitty/anymd-plugins/main/repository.json',
  'https://raw.githubusercontent.com/anymd/public-plugins/main/repository.json',
  'https://plugins.anymd.app/registry.json'
];

function loadSavedRepos(): string[] {
  try {
    const raw = localStorage.getItem(REPOS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch (err) {
    console.warn('Failed to load plugin repos:', err);
  }
  return DEFAULT_REPOS;
}

function saveRepos(repos: string[]): void {
  try {
    localStorage.setItem(REPOS_STORAGE_KEY, JSON.stringify(repos));
  } catch (err) {
    console.warn('Failed to save plugin repos:', err);
  }
}

interface SettingsDrawerProps {
  isOpen: boolean;
  onClose: () => void;

  // General Settings
  isLightMode: boolean;
  onLightModeChange: (val: boolean) => void;
  accentColor: string;
  onAccentColorChange: (color: string) => void;
  themeStyleSet: string;
  onThemeStyleSetChange: (theme: string) => void;

  // AI & Integrations Settings
  geminiApiKey: string;
  onGeminiApiKeyChange: (key: string) => void;
  n8nEndpoint: string;
  onN8nEndpointChange: (url: string) => void;
  webhookType: 'anymd' | 'n8n';
  onWebhookTypeChange: (type: 'anymd' | 'n8n') => void;
  anymdWebhookEndpoint: string;
  onAnymdWebhookEndpointChange: (url: string) => void;

  // Vault Security Settings
  uiGuardEnabled: boolean;
  onUiGuardEnabledChange: (val: boolean) => void;
  uiGuardPin: string;
  onUiGuardPinChange: (pin: string) => void;

  // Sync / Storage Settings
  mobileLocalhostEnabled: boolean;
  onMobileLocalhostEnabledChange: (val: boolean) => void;
  vaultLoadSource: Record<string, string>;
  onVaultLoadSourceChange: (vaultId: string, source: string) => void;

  // Plugin System Props
  pluginState: PluginState;
  onTogglePlugin: (id: PluginId) => void;

  // Diagnostics
  onOpenDiagnosticLogs?: () => void;
  onOpenVaultConfig?: () => void;
  onOpenOnboarding?: () => void;
}

export const SettingsDrawer: React.FC<SettingsDrawerProps> = ({
  isOpen,
  onClose,

  isLightMode,
  onLightModeChange,
  accentColor,
  onAccentColorChange,
  themeStyleSet,
  onThemeStyleSetChange,

  geminiApiKey,
  onGeminiApiKeyChange,
  n8nEndpoint,
  onN8nEndpointChange,
  webhookType,
  onWebhookTypeChange,
  anymdWebhookEndpoint,
  onAnymdWebhookEndpointChange,

  uiGuardEnabled,
  onUiGuardEnabledChange,
  uiGuardPin,
  onUiGuardPinChange,

  mobileLocalhostEnabled,
  onMobileLocalhostEnabledChange,
  vaultLoadSource,
  onVaultLoadSourceChange,

  pluginState,
  onTogglePlugin,
  onOpenDiagnosticLogs,
  onOpenVaultConfig,
  onOpenOnboarding,
}) => {
  const [rclonePrefs, setRclonePrefs] = useState<RcloneHostPrefs>(() => loadRcloneHostPrefs());
  const [rcloneStatus, setRcloneStatus] = useState<{
    checking: boolean;
    result: { available: boolean; connectedOrigin?: string; reason?: string } | null;
  }>({ checking: false, result: null });
  const [copiedQuickstart, setCopiedQuickstart] = useState(false);
  const [loadedFilesCount, setLoadedFilesCount] = useState<number | null>(null);
  const [indexStats, setIndexStats] = useState({
    isParsing: false,
    parsedCount: 0,
    totalCount: 0,
    errorCount: 0,
  });
  const [sidecarStatus, setSidecarStatus] = useState<string | null>(null);
  const [moduleStates, setModuleStates] = useState<Record<string, ModuleEnableState>>(() =>
    loadModuleStates()
  );
  const [sidecarMode, setSidecarMode] = useState<SidecarStorageMode>(() =>
    loadSidecarStorageMode()
  );
  const [subfolderMode, setSubfolderMode] = useState<SubfolderMode>(() =>
    loadSubfolderMode()
  );
  const [nightMode, setNightMode] = useState<boolean>(() => loadNightMode());
  const [webhooks, setWebhooks] = useState<string[]>(() => loadOutboundWebhooks());
  const [webhookInput, setWebhookInput] = useState('');
  const [smokePullResult, setSmokePullResult] = useState<BucketSmokePullResult | null>(null);
  const [apiSelfTestSummary, setApiSelfTestSummary] = useState<string | null>(null);
  const [qaLogs, setQaLogs] = useState<QaLogEntry[]>(() => getQaLogs());
  const [micrologging, setMicrologging] = useState<boolean>(() => loadMicrologgingEnabled());
  const [serverConfig, setServerConfig] = useState<ServerNetworkConfig>(() => loadServerConfig());
  const [serverEndpointUrl, setServerEndpointUrl] = useState<string>(() => loadServerEndpointUrl());
  const [serverEndpointStatus, setServerEndpointStatus] = useState<string>('');
  const [confirmFullWipe, setConfirmFullWipe] = useState<boolean>(false);
  const [sandboxStatusMsg, setSandboxStatusMsg] = useState<string>('');
  const [rcloneConfText, setRcloneConfText] = useState<string>('');
  const [parsedWebdavRemotes, setParsedWebdavRemotes] = useState<ParsedRcloneWebdavRemote[]>([]);
  const [selectedWebdavNames, setSelectedWebdavNames] = useState<Record<string, boolean>>({});
  const [rcloneAck, setRcloneAck] = useState<boolean>(false);
  const [storedWebdavRemotes, setStoredWebdavRemotes] = useState<StoredWebdavRemote[]>(() =>
    loadStoredWebdavRemotes()
  );
  const [webdavImportStatus, setWebdavImportStatus] = useState<string>('');
  const [webdavProbeStatus, setWebdavProbeStatus] = useState<Record<string, string>>({});
  const [testingMode, setTestingMode] = useState<boolean>(() => loadTestingMode());
  const diagnosticsSectionRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    const onOpenDiagnostics = () => {
      setTimeout(() => {
        diagnosticsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 50);
    };
    window.addEventListener('anymd:open-diagnostics', onOpenDiagnostics);
    return () => window.removeEventListener('anymd:open-diagnostics', onOpenDiagnostics);
  }, []);
  const [detectedNics, setDetectedNics] = useState<NetworkInterfaceInfo[]>([
    { name: 'Loopback', address: '127.0.0.1', isLoopback: true, isPrivate: true, isPublic: false },
  ]);
  const [serverStatusMsg, setServerStatusMsg] = useState<string | null>(null);
  const [sqlExportNotice, setSqlExportNotice] = useState<string | null>(null);
  const [settingsSavedToast, setSettingsSavedToast] = useState<string | null>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const dispatchLoadedFiles = (files: PickedVaultFile[]) => {
    setLoadedFilesCount(files.length);
    const scCount = countAnymdSidecars(files.map((f) => f.name));
    setSidecarStatus(
      scCount > 0
        ? `Sidecar check: ${scCount} AnyMD sidecar${scCount === 1 ? '' : 's'} detected`
        : 'Sidecar check: No sidecars in folder — using local cache'
    );
    if (typeof window !== 'undefined' && files.length > 0) {
      window.dispatchEvent(new CustomEvent('anymd:files-loaded', { detail: { files } }));
    }
  };

  const handlePickFolder = async () => {
    const res = await pickVaultFolder(folderInputRef.current);
    if (res.mode === 'fsa') {
      setIndexStats({
        isParsing: false,
        parsedCount: res.files.length,
        totalCount: res.files.length,
        errorCount: 0,
      });
      dispatchLoadedFiles(res.files);
    }
  };

  const handleDetectRclone = async () => {
    setRcloneStatus({ checking: true, result: null });
    const updatedPrefs = rclonePrefs.selectedHost
      ? addRecentRcloneHost(rclonePrefs, rclonePrefs.selectedHost)
      : rclonePrefs;
    setRclonePrefs(updatedPrefs);
    saveRcloneHostPrefs(updatedPrefs);

    const currentHost = typeof window !== 'undefined' ? window.location.hostname : '';
    const result = await detectRcloneBridge(updatedPrefs, currentHost, 2000);
    if (result.available && result.connectedOrigin) {
      const withHistory = recordConnectedWebdavHost(updatedPrefs, result.connectedOrigin);
      setRclonePrefs(withHistory);
      saveRcloneHostPrefs(withHistory);
      const sc = await probeRemoteSidecars(result.connectedOrigin, 2000);
      setSidecarStatus(sc.message);
    }
    setRcloneStatus({ checking: false, result });
  };
  const [pluginRepos, setPluginRepos] = useState<string[]>(loadSavedRepos);
  const [newRepoUrl, setNewRepoUrl] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleAddRepo = () => {
    const trimmed = newRepoUrl.trim();
    if (!trimmed) return;
    if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) {
      setStatusMsg('Error: Must start with http:// or https://');
      return;
    }
    if (pluginRepos.includes(trimmed)) {
      setStatusMsg('Already exists.');
      return;
    }
    const updated = [trimmed, ...pluginRepos];
    setPluginRepos(updated);
    saveRepos(updated);
    setNewRepoUrl('');
    setStatusMsg('Success! Repository added.');
  };

  const handleRemoveRepo = (url: string) => {
    const updated = pluginRepos.filter(r => r !== url);
    setPluginRepos(updated);
    saveRepos(updated);
  };

  return (
    <div className="fixed inset-y-0 right-0 w-96 bg-neutral-950 border-l border-neutral-800 shadow-2xl z-50 flex flex-col font-mono text-xs text-neutral-300">
      {/* Header */}
      <header className="flex justify-between items-center px-6 py-4 border-b border-neutral-800 bg-neutral-900/60">
        <h2 className="font-bold text-sm tracking-wide text-neutral-100 flex items-center space-x-2">
          <span>⚙️ anymd settings drawer</span>
        </h2>
        <button
          onClick={onClose}
          className="p-1 text-neutral-500 hover:text-neutral-200 transition-colors cursor-pointer"
        >
          <X size={18} />
        </button>
      </header>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-6 space-y-6">
        {/* General */}
        <section className="space-y-3">
          <h3 className="text-sky-400 font-bold border-b border-neutral-900 pb-1 flex items-center space-x-1.5">
            <Palette size={14} />
            <span>General & Aesthetics</span>
          </h3>
          <div className="space-y-2">
            <label className="flex items-center justify-between cursor-pointer">
              <span>Light Mode</span>
              <input
                type="checkbox"
                checked={isLightMode}
                onChange={(e) => onLightModeChange(e.target.checked)}
                className="rounded border-neutral-800 bg-neutral-900 text-sky-500"
              />
            </label>
            <div>
              <span className="block mb-1">Theme Set</span>
              <select
                value={themeStyleSet}
                onChange={(e) => onThemeStyleSetChange(e.target.value)}
                className="w-full bg-neutral-900 border border-neutral-800 rounded px-2 py-1 text-neutral-200 outline-none"
              >
                <option value="classic">Classic PKM Dark</option>
                <option value="dawn">Dawn Pastel Dream</option>
                <option value="piplup">Piplup Sea Breeze</option>
                <option value="cyberpunk">Cyber Neon</option>
              </select>
            </div>
            <div>
              <span className="block mb-1">Accent Color</span>
              <select
                value={accentColor}
                onChange={(e) => onAccentColorChange(e.target.value)}
                className="w-full bg-neutral-900 border border-neutral-800 rounded px-2 py-1 text-neutral-200 outline-none"
              >
                <option value="sky-500">Sky Blue</option>
                <option value="emerald-500">Emerald Green</option>
                <option value="indigo-500">Indigo Violet</option>
                <option value="amber-500">Amber Gold</option>
              </select>
            </div>
          </div>
        </section>

        {/* Plugins */}
        <section className="space-y-3">
          <h3 className="text-sky-400 font-bold border-b border-neutral-900 pb-1 flex items-center space-x-1.5">
            <Sliders size={14} />
            <span>Plugins ({DEFAULT_PLUGINS.length})</span>
          </h3>
          <div className="space-y-2 max-h-36 overflow-y-auto pr-1">
            {DEFAULT_PLUGINS.map((plugin) => (
              <label key={plugin.id} className="flex items-center justify-between cursor-pointer py-0.5">
                <span title={plugin.description} className="truncate pr-2">{plugin.name}</span>
                <input
                  type="checkbox"
                  checked={!!pluginState.enabledPlugins[plugin.id]}
                  onChange={() => onTogglePlugin(plugin.id)}
                  className="rounded border-neutral-800 bg-neutral-900 text-sky-500 shrink-0"
                />
              </label>
            ))}
          </div>

          <div className="pt-2 border-t border-neutral-900 space-y-2">
            <span className="block text-sky-400 font-bold flex items-center space-x-1">
              <Globe size={12} />
              <span>Plugin Repositories ({pluginRepos.length})</span>
            </span>
            <div className="space-y-1 max-h-24 overflow-y-auto pr-1">
              {pluginRepos.map((repo) => (
                <div key={repo} className="flex items-center justify-between bg-neutral-950 p-1 rounded border border-neutral-900">
                  <span className="truncate pr-2 text-[10px] text-neutral-400" title={repo}>{repo}</span>
                  <button onClick={() => handleRemoveRepo(repo)} className="text-red-400 hover:text-red-300 cursor-pointer shrink-0">
                    <Trash2 size={10} />
                  </button>
                </div>
              ))}
            </div>
            <div className="flex space-x-1 pt-1">
              <input
                type="text"
                value={newRepoUrl}
                onChange={(e) => { setNewRepoUrl(e.target.value); setStatusMsg(null); }}
                placeholder="Add custom repository JSON URL..."
                className="flex-1 bg-neutral-900 border border-neutral-800 rounded px-2 py-1 text-neutral-200 outline-none text-[10px]"
              />
              <button onClick={handleAddRepo} className="px-2 py-1 bg-sky-600 hover:bg-sky-500 text-white rounded cursor-pointer shrink-0">
                <Plus size={12} />
              </button>
            </div>
            {statusMsg && <span className="block text-[10px] text-amber-300">{statusMsg}</span>}
          </div>
        </section>

        {/* AI & Integrations */}
        <section className="space-y-3">
          <h3 className="text-sky-400 font-bold border-b border-neutral-900 pb-1 flex items-center space-x-1.5">
            <Cpu size={14} />
            <span>AI & Integrations</span>
          </h3>
          <div className="space-y-2">
            <div>
              <span className="block mb-1">Gemini API Key</span>
              <input
                type="password"
                value={geminiApiKey}
                onChange={(e) => onGeminiApiKeyChange(e.target.value)}
                placeholder="AIzaSy..."
                className="w-full bg-neutral-900 border border-neutral-800 rounded px-2 py-1 text-neutral-200 outline-none"
              />
            </div>
            <div>
              <span className="block mb-1">anymd Local Webhook Endpoint URL (Port 3050)</span>
              <input
                type="text"
                value={anymdWebhookEndpoint}
                onChange={(e) => onAnymdWebhookEndpointChange(e.target.value)}
                className="w-full bg-neutral-900 border border-neutral-800 rounded px-2 py-1 text-neutral-200 outline-none"
              />
              <span className="text-[10px] text-neutral-500 mt-1 block font-mono">
                Use http://localhost:3050 for local, or http://&lt;lan-ip&gt;:3050 for mobile client access.
              </span>
            </div>
          </div>
        </section>

        {/* Vault Security */}
        <section className="space-y-3">
          <h3 className="text-sky-400 font-bold border-b border-neutral-900 pb-1 flex items-center space-x-1.5">
            <Shield size={14} />
            <span>Vault Security (UI Guard)</span>
          </h3>
          <div className="space-y-2">
            <label className="flex items-center justify-between cursor-pointer">
              <span>Enable Soft UI Guard Lock</span>
              <input
                type="checkbox"
                checked={uiGuardEnabled}
                onChange={(e) => onUiGuardEnabledChange(e.target.checked)}
                className="rounded border-neutral-800 bg-neutral-900 text-sky-500"
              />
            </label>
            <div>
              <span className="block mb-1">Numeric Guard PIN (4-6 digits)</span>
              <input
                type="text"
                value={uiGuardPin}
                onChange={(e) => onUiGuardPinChange(e.target.value)}
                maxLength={6}
                placeholder="1234"
                className="w-full bg-neutral-900 border border-neutral-800 rounded px-2 py-1 text-neutral-200 outline-none"
              />
            </div>
          </div>
        </section>

        {/* Sync & Storage */}
        <section className="space-y-3">
          <h3 className="text-sky-400 font-bold border-b border-neutral-900 pb-1 flex items-center space-x-1.5">
            <HardDrive size={14} />
            <span>Sync & Storage (Local-First Baseline)</span>
          </h3>
          <div className="space-y-2">
            <label className="flex items-center justify-between cursor-pointer">
              <span>Mobile Localhost Relay</span>
              <input
                type="checkbox"
                checked={mobileLocalhostEnabled}
                onChange={(e) => onMobileLocalhostEnabledChange(e.target.checked)}
                className="rounded border-neutral-800 bg-neutral-900 text-sky-500"
              />
            </label>
            <div>
              <span className="block mb-1">Anymd Primary Source</span>
              <select
                value={vaultLoadSource['anymd-main'] || 'local_storage'}
                onChange={(e) => onVaultLoadSourceChange('anymd-main', e.target.value)}
                aria-label="Anymd Primary Source"
                className="w-full bg-neutral-900 border border-neutral-800 rounded px-2 py-1 text-neutral-200 outline-none"
              >
                <option value="local_storage">Local Sandbox Storage (Zero-Cloud)</option>
                <option value="local_picker">Direct File System Folder (FSA / SAF)</option>
                <option value="rclone_daemon">Local rclone Daemon (Optional)</option>
              </select>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                aria-label="Open Vault Config"
                onClick={() => {
                  onClose();
                  if (onOpenVaultConfig) {
                    onOpenVaultConfig();
                  } else if (typeof window !== 'undefined') {
                    window.dispatchEvent(new CustomEvent('anymd:open-vault-config'));
                  }
                }}
                className="flex-1 rounded-xl border border-[#8B5CF6]/60 bg-[#8B5CF6]/20 px-3 py-1.5 text-xs font-semibold text-[#C4B5FD] hover:bg-[#8B5CF6]/30 transition-colors"
              >
                Open Vault Config
              </button>
              <button
                type="button"
                aria-label="Detect local rclone daemon"
                disabled={rcloneStatus.checking}
                onClick={handleDetectRclone}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-neutral-700 bg-neutral-900 px-3 py-1.5 text-xs font-mono text-neutral-200 hover:bg-neutral-800 disabled:opacity-50 transition-colors"
              >
                <RefreshCw size={12} className={rcloneStatus.checking ? 'animate-spin' : ''} aria-hidden="true" />
                <span>{rcloneStatus.checking ? 'Probing...' : 'Detect rclone'}</span>
              </button>
            </div>

            {rcloneStatus.result && (
              <div
                role="status"
                aria-live="polite"
                className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-mono ${
                  rcloneStatus.result.available
                    ? 'border-emerald-500/40 bg-emerald-950/40 text-emerald-300'
                    : 'border-amber-500/40 bg-amber-950/30 text-amber-300'
                }`}
              >
                {rcloneStatus.result.available
                  ? `Connected: ${rcloneStatus.result.connectedOrigin}`
                  : `Static-Offline fallback: ${rcloneStatus.result.reason ?? 'bridge unavailable'}`}
              </div>
            )}

            {/* Conditional Local Folder Chooser vs. Local Cache Folder Chooser */}
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-2.5 space-y-2">
              {rcloneStatus.result?.available ? (
                <>
                  <div className="text-[11px] font-semibold text-emerald-300">
                    Local Cache Folder Chooser (Keep Cloud Storage Clean)
                  </div>
                  <label className="flex items-center gap-2 text-[11px] text-neutral-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={rclonePrefs.localCacheOnly}
                      onChange={(e) => {
                        const next = { ...rclonePrefs, localCacheOnly: e.target.checked };
                        setRclonePrefs(next);
                        saveRcloneHostPrefs(next);
                      }}
                      className="rounded border-neutral-700 bg-neutral-900"
                    />
                    <span>Write sidecars to local cache only (do not modify cloud storage)</span>
                  </label>
                </>
              ) : (
                <>
                  <div className="text-[11px] font-semibold text-[#C4B5FD]">
                    Local Folder Chooser
                  </div>
                  <p className="text-[10px] text-neutral-400">
                    For live WebDAV instead of a read-only Android <strong>RoundSync (rs)</strong> SAF snapshot, use AnyMD&apos;s built-in <code>rclone</code> link. Wait for parsing to finish before running RoundSync sync.
                  </p>
                </>
              )}

              <input
                ref={folderInputRef}
                type="file"
                // @ts-expect-error webkitdirectory is supported on Chromium/Safari/Android
                webkitdirectory=""
                multiple
                className="hidden"
                onChange={async (e) => {
                  const list = e.target.files;
                  setIndexStats({ isParsing: true, parsedCount: 0, totalCount: list?.length ?? 0, errorCount: 0 });
                  try {
                    const files = await readFilesFromInputList(list, (parsed, total, errorCount) => {
                      setIndexStats({ isParsing: true, parsedCount: parsed, totalCount: total, errorCount });
                    });
                    dispatchLoadedFiles(files);
                  } finally {
                    setIndexStats((prev) => ({ ...prev, isParsing: false }));
                    e.target.value = '';
                  }
                }}
              />
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".md,.markdown,.yaml,.yml,.txt"
                className="hidden"
                onChange={async (e) => {
                  const list = e.target.files;
                  setIndexStats({ isParsing: true, parsedCount: 0, totalCount: list?.length ?? 0, errorCount: 0 });
                  try {
                    const files = await readFilesFromInputList(list, (parsed, total, errorCount) => {
                      setIndexStats({ isParsing: true, parsedCount: parsed, totalCount: total, errorCount });
                    });
                    dispatchLoadedFiles(files);
                  } finally {
                    setIndexStats((prev) => ({ ...prev, isParsing: false }));
                    e.target.value = '';
                  }
                }}
              />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  aria-label={rcloneStatus.result?.available ? 'Open Cache Folder Chooser' : 'Open Folder Chooser'}
                  onClick={handlePickFolder}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#8B5CF6]/50 bg-[#1E1B4B] px-2.5 py-1 text-[11px] font-semibold text-[#C4B5FD] hover:bg-[#8B5CF6]/20"
                >
                  <FolderOpen size={12} aria-hidden="true" />
                  <span>{rcloneStatus.result?.available ? 'Open Cache Folder Chooser' : 'Open Folder Chooser'}</span>
                </button>
                <button
                  type="button"
                  aria-label="Pick Markdown and YAML Files"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#8B5CF6]/50 bg-[#1E1B4B] px-2.5 py-1 text-[11px] font-semibold text-[#C4B5FD] hover:bg-[#8B5CF6]/20"
                >
                  <FileText size={12} aria-hidden="true" />
                  <span>Pick Files (.md / .yaml)</span>
                </button>
              </div>
              <VaultIndexingStatusBadge
                status={resolveIndexingStatus({
                  ...indexStats,
                  remoteReady: Boolean(rcloneStatus.result?.available),
                })}
                parsedCount={indexStats.parsedCount}
                totalCount={indexStats.totalCount}
                errorCount={indexStats.errorCount}
                onProceed={handleDetectRclone}
                onCancel={() => setIndexStats((prev) => ({ ...prev, isParsing: false }))}
                onRetry={() => void handleDetectRclone()}
              />
              {sidecarStatus && (
                <div role="status" aria-live="polite" className="text-[10px] font-mono text-[#C4B5FD]">
                  {sidecarStatus}
                </div>
              )}
            </div>

            {/* rclone Host Chooser */}
            <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-2 text-[11px] space-y-1.5">
              <div className="flex flex-wrap items-center gap-1">
                <span className="font-semibold text-[#C4B5FD]">rclone Host:</span>
                <button
                  type="button"
                  onClick={() => {
                    const host = typeof window !== 'undefined' ? window.location.hostname : '127.0.0.1';
                    const next = { ...rclonePrefs, selectedHost: host };
                    setRclonePrefs(next);
                    saveRcloneHostPrefs(next);
                  }}
                  className="rounded border border-neutral-700 bg-neutral-900 px-1.5 py-0.5 font-mono text-[10px] text-[#C4B5FD] hover:bg-neutral-800"
                >
                  Current Host
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const next = { ...rclonePrefs, selectedHost: '127.0.0.1' };
                    setRclonePrefs(next);
                    saveRcloneHostPrefs(next);
                  }}
                  className="rounded border border-neutral-700 bg-neutral-900 px-1.5 py-0.5 font-mono text-[10px] text-neutral-300 hover:bg-neutral-800"
                >
                  Localhost
                </button>
              </div>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  aria-label="Custom LAN IP or Hostname"
                  placeholder="192.168.1.129"
                  value={rclonePrefs.selectedHost}
                  onChange={(e) => {
                    const next = { ...rclonePrefs, selectedHost: e.target.value };
                    setRclonePrefs(next);
                    saveRcloneHostPrefs(next);
                  }}
                  className="flex-1 rounded border border-neutral-800 bg-neutral-900 px-2 py-0.5 font-mono text-[11px] text-neutral-100"
                />
                <input
                  type="number"
                  aria-label="rclone Port"
                  value={rclonePrefs.port}
                  onChange={(e) => {
                    const port = Number(e.target.value) || 8080;
                    const next = { ...rclonePrefs, port };
                    setRclonePrefs(next);
                    saveRcloneHostPrefs(next);
                  }}
                  className="w-16 rounded border border-neutral-800 bg-neutral-900 px-2 py-0.5 font-mono text-[11px] text-neutral-100"
                />
              </div>
              {wasWebdavHostConnected(rclonePrefs, rclonePrefs.selectedHost) && (
                <div className="text-[10px] font-mono text-emerald-300">
                  ✓ Added to AnyMD previously
                </div>
              )}
              {rclonePrefs.recentHosts.length > 0 && (
                <div className="flex flex-wrap items-center gap-1">
                  <span className="text-[10px] text-neutral-500">Recent:</span>
                  {rclonePrefs.recentHosts.map((h) => (
                    <button
                      key={h}
                      type="button"
                      onClick={() => {
                        const next = { ...rclonePrefs, selectedHost: h };
                        setRclonePrefs(next);
                        saveRcloneHostPrefs(next);
                      }}
                      className="rounded bg-neutral-900 px-1.5 py-0.5 font-mono text-[10px] text-[#C4B5FD] hover:bg-neutral-800"
                    >
                      {wasWebdavHostConnected(rclonePrefs, h) ? `✓ ${h}` : h}
                    </button>
                  ))}
                </div>
              )}
              <details className="rounded-lg border border-neutral-800 bg-neutral-900/60 p-2">
                <summary className="cursor-pointer text-[10px] font-semibold text-[#C4B5FD]">
                  Manual Command (Only Needed for Static Web / Cross-Device LAN Browser Access)
                </summary>
                <div className="mt-1.5 space-y-1.5">
                  <div className="rounded border border-neutral-800 bg-neutral-950 p-1.5 text-[10px] text-neutral-300 space-y-1">
                    <div>
                      <strong className="text-[#C4B5FD]">Web / Browser Mode Bridge (LAN &amp; Static Web Access Only):</strong> Browsers sandbox local processes, so the <code>rclone</code> RC/WebDAV listener (auto-started during local <code>npm run dev</code>) is <strong>only</strong> needed in a browser for live remote access. For mounted drives (<code>Z:\</code>, <code>T:\</code>, <code>M:\</code>) or Android <strong>RoundSync (rs)</strong> SAF entries, use <strong>Open Folder Chooser</strong> directly.
                    </div>
                    <div>
                      <strong className="text-emerald-300">Full Built Packages (Windows .exe &amp; Android .apk — Coming Next Milestone):</strong> Compiled native packages are not limited by the browser sandbox and unlock direct <code>rclone</code> process management and native filesystem paths.
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-1.5 rounded bg-black/50 p-1.5 font-mono text-[10px] text-neutral-200">
                    <code className="break-all">{RCLONE_QUICKSTART_COMMAND}</code>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(RCLONE_QUICKSTART_COMMAND);
                          setCopiedQuickstart(true);
                          setTimeout(() => setCopiedQuickstart(false), 2000);
                        } catch {
                          // Ignore clipboard errors
                        }
                      }}
                      className="shrink-0 rounded bg-[#8B5CF6] px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-[#7C3AED]"
                    >
                      {copiedQuickstart ? 'Copied!' : 'Copy Command'}
                    </button>
                  </div>
                </div>
              </details>
            </div>
            <div className="p-2.5 rounded-xl bg-neutral-950 border border-neutral-800 text-[11px] font-mono text-neutral-400 space-y-1">
              <span className="text-emerald-400 font-bold block">🐾 Standalone Local-First Mode</span>
              <p>
                Runs with laptop turned off. Flat .md notes with YAML frontmatter and .anymd sidecars are saved directly on-device. Optional rclone daemon can be enabled in Vault Config.
              </p>
            </div>

            {onOpenDiagnosticLogs && (
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenDiagnosticLogs();
                  }}
                  className="w-full py-2 px-3 rounded-xl bg-indigo-950/60 hover:bg-indigo-900/60 border border-indigo-500/40 text-indigo-300 text-xs font-bold font-mono flex items-center justify-center gap-2 transition-all shadow-sm"
                >
                  <span>🐾 Open Diagnostic Logs &amp; Telemetry</span>
                </button>
              </div>
            )}

            <div className="pt-1">
              <button
                type="button"
                aria-label="Run Onboarding Again"
                onClick={() => {
                  onClose();
                  if (onOpenOnboarding) {
                    onOpenOnboarding();
                  } else if (typeof window !== 'undefined') {
                    window.dispatchEvent(new CustomEvent('anymd:open-onboarding'));
                  }
                }}
                className="w-full py-2 px-3 rounded-xl bg-[#1E1B4B]/70 hover:bg-[#8B5CF6]/20 border border-[#8B5CF6]/40 text-[#C4B5FD] text-xs font-semibold flex items-center justify-center gap-2 transition-all"
              >
                <span>Run Onboarding Again</span>
              </button>
            </div>

            {/* Sidecar Storage Mode & Crying-Face SQL Export */}
            <div className="pt-2 space-y-2 border-t border-neutral-800">
              <div>
                <span className="block mb-1 text-[11px] font-semibold text-[#C4B5FD]">
                  Sidecar Storage Mode
                </span>
                <select
                  aria-label="Sidecar Storage Mode"
                  value={sidecarMode}
                  onChange={(e) => {
                    const next = e.target.value as SidecarStorageMode;
                    setSidecarMode(next);
                    saveSidecarStorageMode(next);
                    notifyPrefsUpdated();
                    setSettingsSavedToast('Saved ✓');
                  }}
                  className="w-full rounded border border-neutral-800 bg-neutral-900 px-2 py-1 text-xs text-neutral-200"
                >
                  <option value="folder">folder (.yaml beside/cache)</option>
                  <option value="inline">inline (YAML frontmatter)</option>
                  <option value="anymdz">anymdz (.anymdz container)</option>
                </select>
              </div>
              <div>
                <span className="block mb-1 text-[11px] font-semibold text-[#C4B5FD]">
                  Subfolder Handling Mode
                </span>
                <select
                  aria-label="Subfolder Handling Mode"
                  value={subfolderMode}
                  onChange={(e) => {
                    const next = e.target.value as SubfolderMode;
                    setSubfolderMode(next);
                    saveSubfolderMode(next);
                    notifyPrefsUpdated();
                    setSettingsSavedToast('Saved ✓');
                  }}
                  className="w-full rounded border border-neutral-800 bg-neutral-900 px-2 py-1 text-xs text-neutral-200"
                >
                  <option value="separate_vaults">separate_vaults (each subfolder is a vault)</option>
                  <option value="linked_alt_types">linked_alt_types (sibling folders as alt types)</option>
                </select>
              </div>
              <button
                type="button"
                onClick={() => {
                  const sql = exportAnymdRecordsToSql([]);
                  setSqlExportNotice(`😢 ${MR_SAN_SQL_EXPORT_MESSAGE}`);
                  if (typeof document !== 'undefined') {
                    const blob = new Blob([sql], { type: 'application/sql' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = 'anymd-export.sql';
                    a.click();
                    URL.revokeObjectURL(url);
                  }
                }}
                className="w-full rounded-xl border border-amber-400/50 bg-amber-950/30 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-950/50"
              >
                Export to SQL (😢)
              </button>
              {sqlExportNotice && (
                <div role="status" aria-live="polite" className="text-[10px] text-amber-200">
                  {sqlExportNotice}
                </div>
              )}
            </div>

            {/* Night Mode (Obsidian-Violet #0d0b14) */}
            <div className="pt-2 space-y-1.5 border-t border-neutral-800">
              <label className="flex cursor-pointer items-center justify-between rounded-lg border border-[#8B5CF6]/30 bg-[#0d0b14] px-2.5 py-2 text-[11px] text-slate-200">
                <span>Night Mode (Obsidian-Violet #0d0b14)</span>
                <input
                  type="checkbox"
                  checked={nightMode}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setNightMode(next);
                    saveNightMode(next);
                    notifyPrefsUpdated();
                    setSettingsSavedToast('Saved ✓');
                  }}
                  className="h-3.5 w-3.5 rounded border-slate-600 bg-[#0d0b14] text-[#8B5CF6]"
                />
              </label>
            </div>

            {/* Modules & Extensions — "Install What You Need" Modular Dashboard */}
            <div className="pt-2 space-y-1.5 border-t border-neutral-800">
              <div className="flex items-center justify-between">
                <div className="text-[11px] font-semibold text-[#C4B5FD]">
                  Install What You Need — Modular Packs
                </div>
                {settingsSavedToast && (
                  <span role="status" aria-live="polite" className="text-[10px] font-mono text-emerald-300">
                    {settingsSavedToast}
                  </span>
                )}
              </div>
              {DEFAULT_ONBOARDING_MODULES.map((mod) => {
                const st = moduleStates[mod.id] ?? {
                  enabled: mod.locked ? true : mod.defaultEnabled,
                  status: mod.kind === 'preinstalled-local' ? 'Ready (Local)' : 'Disabled',
                };
                const isChecked = mod.locked ? true : st.enabled;
                return (
                  <label
                    key={mod.id}
                    className={`flex flex-col gap-0.5 rounded-lg border border-neutral-800 bg-neutral-950 px-2.5 py-1.5 text-[11px] ${
                      mod.locked ? 'cursor-default' : 'cursor-pointer'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 text-neutral-200">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          disabled={Boolean(mod.locked)}
                          onChange={async (e) => {
                            if (mod.locked) return;
                            const checked = e.target.checked;
                            const selectedIds = DEFAULT_ONBOARDING_MODULES.filter((m) =>
                              m.locked ? true : m.id === mod.id ? checked : Boolean(moduleStates[m.id]?.enabled)
                            ).map((m) => m.id);
                            const updated = await applyModuleSelections(selectedIds, 5000);
                            setModuleStates(updated);
                            notifyPrefsUpdated();
                            setSettingsSavedToast('Saved ✓');
                          }}
                          className="rounded border-neutral-700 bg-neutral-900 disabled:opacity-60"
                        />
                        <span className="font-semibold">{mod.name}</span>
                      </span>
                      <span className="shrink-0 font-mono text-[10px] text-emerald-300">
                        {mod.locked ? mod.badge : st.status}
                      </span>
                    </div>
                    <span className="pl-5 text-[10px] text-neutral-400">
                      {mod.description}
                    </span>
                  </label>
                );
              })}
            </div>
            <div className="sticky bottom-0 z-10 -mx-4 mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#8B5CF6]/40 bg-[#0d0b14] p-3">
              <button
                type="button"
                onClick={() => {
                  resetAcknowledgedNotices();
                  notifyPrefsUpdated();
                  setSettingsSavedToast('Notices reset ✓');
                }}
                className="rounded-lg border border-neutral-700 bg-neutral-900 px-2.5 py-1.5 text-[11px] font-semibold text-neutral-300 hover:bg-neutral-800"
              >
                Reset &quot;Don&apos;t show again&quot; notices
              </button>
              <button
                type="button"
                onClick={() => {
                  saveNightMode(nightMode);
                  saveSidecarStorageMode(sidecarMode);
                  saveSubfolderMode(subfolderMode);
                  saveRcloneHostPrefs(rclonePrefs);
                  notifyPrefsUpdated();
                  setSettingsSavedToast('Applied & saved ✓');
                }}
                className="rounded-lg bg-[#8B5CF6] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#7C3AED]"
              >
                Apply &amp; Save Settings
              </button>
            </div>
            <div className="pt-2 space-y-1.5 border-t border-neutral-800">
              <div className="text-[11px] font-semibold text-[#C4B5FD]">
                API &amp; Outbound Hooks (bucket.updated / scan.completed / sidecar.saved)
              </div>
              <div className="flex items-center gap-1.5 rounded border border-neutral-800 bg-[#0d0b14] px-2 py-1 text-[10px]">
                <code className="flex-1 truncate text-emerald-300">
                  {`http://127.0.0.1:${typeof window !== 'undefined' && window.location.port ? window.location.port : '5173'}/api/v1/vaults/active-vault/bucket`}
                </code>
                <button
                  type="button"
                  onClick={() => {
                    const port = typeof window !== 'undefined' && window.location.port ? window.location.port : '5173';
                    const apiUrl = `http://127.0.0.1:${port}/api/v1/vaults/active-vault/bucket`;
                    void navigator.clipboard?.writeText(apiUrl);
                    setSettingsSavedToast('API URL copied ✓');
                  }}
                  className="rounded bg-[#8B5CF6]/30 px-2 py-0.5 font-semibold text-[#C4B5FD] hover:bg-[#8B5CF6]/50"
                >
                  Copy API URL
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const activeVault = loadActiveLinkedVault() || 'active-vault';
                    setSmokePullResult(runBucketSmokePull(activeVault));
                  }}
                  className="rounded border border-emerald-500/50 bg-emerald-950/30 px-2 py-0.5 font-semibold text-emerald-200 hover:bg-emerald-950/50"
                >
                  Test Bucket Pull (Random Image)
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const res = await runBrowserBucketIntegrationCheck();
                    setApiSelfTestSummary(res.summary);
                  }}
                  className="rounded border border-[#8B5CF6]/50 bg-[#151221] px-2 py-0.5 font-semibold text-[#C4B5FD] hover:bg-[#8B5CF6]/20"
                >
                  Run Browser API Self-Test
                </button>
              </div>
              {apiSelfTestSummary && (
                <div role="status" aria-live="polite" className="font-mono text-[10px] text-emerald-300">
                  {apiSelfTestSummary}
                </div>
              )}
              {smokePullResult && (
                <div className="flex items-center gap-2.5 rounded border border-[#8B5CF6]/30 bg-[#0d0b14] p-2 text-[10px]">
                  {smokePullResult.previewUrl && (
                    <img
                      src={smokePullResult.previewUrl}
                      alt={smokePullResult.itemName || 'Preview'}
                      className="h-16 w-16 shrink-0 rounded border border-[#8B5CF6]/40"
                    />
                  )}
                  <div className="min-w-0 flex-1 space-y-0.5 font-mono">
                    <div className={smokePullResult.ok ? 'font-semibold text-emerald-300' : 'font-semibold text-amber-300'}>
                      {smokePullResult.statusLabel}
                    </div>
                    <div className="truncate text-slate-300">
                      Path: {smokePullResult.itemPath || '—'}
                    </div>
                    <div className="text-slate-400">
                      ETag: {smokePullResult.etag} · {smokePullResult.latencyMs}ms · Siblings: {smokePullResult.linkedSiblingCount}
                    </div>
                  </div>
                </div>
              )}
              <div className="flex gap-1.5">
                <input
                  type="url"
                  placeholder="http://127.0.0.1:9000/hook"
                  value={webhookInput}
                  onChange={(e) => setWebhookInput(e.target.value)}
                  className="flex-1 rounded border border-neutral-700 bg-[#0d0b14] px-2 py-1 text-[11px] text-slate-100"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!webhookInput.trim()) return;
                    const next = [...webhooks, webhookInput.trim()];
                    setWebhooks(next);
                    saveOutboundWebhooks(next);
                    setWebhookInput('');
                    setSettingsSavedToast('Webhook saved ✓');
                  }}
                  className="rounded bg-[#8B5CF6] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#7C3AED]"
                >
                  Add
                </button>
              </div>
              {webhooks.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {webhooks.map((u) => (
                    <span key={u} className="rounded bg-neutral-900 px-2 py-0.5 font-mono text-[10px] text-emerald-300">
                      {u}
                    </span>
                  ))}
                </div>
              )}
              <div className="pt-2 space-y-1.5 border-t border-neutral-800">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-[#C4B5FD]">
                    QA Diagnostics Log ({qaLogs.length} entries)
                  </span>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(formatQaLogsAsText());
                        setSettingsSavedToast('QA Log copied ✓');
                      }}
                      className="rounded border border-[#8B5CF6]/40 bg-[#151221] px-2 py-0.5 text-[10px] font-semibold text-[#C4B5FD]"
                    >
                      Copy QA Log
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const blob = new Blob([formatQaLogsAsText()], { type: 'text/plain' });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement('a');
                        a.href = url;
                        a.download = 'anymd-qa.log';
                        a.click();
                        URL.revokeObjectURL(url);
                      }}
                      className="rounded border border-[#8B5CF6]/40 bg-[#151221] px-2 py-0.5 text-[10px] font-semibold text-[#C4B5FD]"
                    >
                      Download .log
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        purgeMicrologsOnly();
                        setQaLogs(getQaLogs());
                        setSettingsSavedToast('Micrologs purged ✓');
                      }}
                      className="rounded border border-amber-500/40 bg-amber-950/30 px-2 py-0.5 text-[10px] font-semibold text-amber-200"
                    >
                      Purge Micrologs Only
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        purgeLogsBefore(Date.now() - 7 * 24 * 60 * 60 * 1000);
                        setQaLogs(getQaLogs());
                        setSettingsSavedToast('Old logs purged ✓');
                      }}
                      className="rounded border border-amber-500/40 bg-amber-950/30 px-2 py-0.5 text-[10px] font-semibold text-amber-200"
                    >
                      Purge &gt;7d
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        clearQaLogs();
                        purgeAllLogsWithAudit('local-ui', { label: 'settings-drawer' });
                        setQaLogs(getQaLogs());
                        setSettingsSavedToast('QA Log cleared ✓');
                      }}
                      className="rounded border border-rose-500/40 bg-rose-950/30 px-2 py-0.5 text-[10px] font-semibold text-rose-200"
                    >
                      Purge All Logs
                    </button>
                  </div>
                </div>
                <div ref={diagnosticsSectionRef} id="diagnostics" className="pt-1 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-amber-500/40 bg-amber-950/20 p-2 text-[10px]">
                    <label className="flex cursor-pointer items-center gap-2 text-amber-200">
                      <input
                        type="checkbox"
                        checked={testingMode}
                        onChange={(e) => {
                          setTestingMode(e.target.checked);
                          saveTestingMode(e.target.checked);
                        }}
                        className="accent-[#8B5CF6]"
                      />
                      <span className="font-semibold">Testing Mode (Suppress Popups)</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => window.dispatchEvent(new CustomEvent('anymd:open-testing-lab'))}
                      className="rounded border border-[#8B5CF6]/50 bg-[#151221] px-2 py-0.5 font-semibold text-[#C4B5FD]"
                    >
                      Open Testing Lab
                    </button>
                  </div>
                  <div className="text-[11px] font-semibold text-[#C4B5FD]">
                    Local Sandbox (Zero-Cloud) &amp; Onboarding Reset
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        const res = graduateSandboxPurgeDemoOnly(SANDBOX_DEMO_RECORDS);
                        setSandboxStatusMsg(`Graduated sandbox: purged ${res.purgedCount} demo record(s), kept user records ✓`);
                      }}
                      className="rounded border border-emerald-500/50 bg-emerald-950/30 px-2 py-1 text-[10px] font-semibold text-emerald-200 hover:bg-emerald-950/50"
                    >
                      Graduate Sandbox (Purge Testing Data Only)
                    </button>
                    {!confirmFullWipe ? (
                      <button
                        type="button"
                        onClick={() => setConfirmFullWipe(true)}
                        className="rounded border border-rose-500/50 bg-rose-950/30 px-2 py-1 text-[10px] font-semibold text-rose-200 hover:bg-rose-950/50"
                      >
                        Re-Run Onboarding (Full Wipe)
                      </button>
                    ) : (
                      <div className="flex flex-wrap items-center gap-1.5 rounded border border-rose-500/60 bg-rose-950/50 p-1.5 text-[10px] text-rose-200">
                        <span>DESTRUCTIVE: Clears all local sandbox &amp; onboarding state. Continue?</span>
                        <button
                          type="button"
                          onClick={() => {
                            fullWipeForReOnboarding();
                            setConfirmFullWipe(false);
                            setSandboxStatusMsg('Full wipe complete — reopening onboarding ✓');
                            window.dispatchEvent(new CustomEvent('anymd:open-onboarding'));
                          }}
                          className="rounded bg-rose-600 px-2 py-0.5 font-semibold text-white hover:bg-rose-500"
                        >
                          Confirm Full Wipe
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmFullWipe(false)}
                          className="rounded border border-neutral-600 px-2 py-0.5 text-slate-300"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                  {sandboxStatusMsg && (
                    <div className="font-mono text-[10px] text-emerald-300">{sandboxStatusMsg}</div>
                  )}
                </div>
                <label className="flex cursor-pointer items-center justify-between rounded border border-neutral-800 bg-[#0d0b14] px-2 py-1 text-[10px] text-slate-300">
                  <span>Micrologging (High-Verbosity Field Trace)</span>
                  <input
                    type="checkbox"
                    checked={micrologging}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setMicrologging(next);
                      saveMicrologgingEnabled(next);
                      setSettingsSavedToast('Micrologging updated ✓');
                    }}
                    className="h-3 w-3 rounded border-slate-600 bg-[#0d0b14] text-[#8B5CF6]"
                  />
                </label>
                {qaLogs.slice(-5).map((entry, idx) => (
                  <div key={`${entry.ts}-${idx}`} className="truncate font-mono text-[10px] text-slate-400">
                    [{entry.level}] {entry.source}: {entry.message}
                  </div>
                ))}
              </div>
              <div className="pt-2 space-y-1.5 border-t border-neutral-800">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[11px] font-semibold text-[#C4B5FD]">
                    Server &amp; Network Settings (.anymd/server.yaml)
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const res = await fetch('/api/admin/nics');
                        if (res.ok) {
                          const data = (await res.json()) as { nics?: NetworkInterfaceInfo[] };
                          if (Array.isArray(data.nics) && data.nics.length > 0) {
                            setDetectedNics(data.nics);
                            setServerStatusMsg(`Detected ${data.nics.length} NIC(s) ✓`);
                            return;
                          }
                        }
                      } catch {
                        // Static-offline fallback
                      }
                      setServerStatusMsg('Static-offline fallback: using 127.0.0.1');
                    }}
                    className="rounded border border-[#8B5CF6]/40 bg-[#151221] px-2 py-0.5 text-[10px] font-semibold text-[#C4B5FD] hover:bg-[#8B5CF6]/20"
                  >
                    Detect NICs
                  </button>
                </div>
                <div className="flex flex-wrap gap-1">
                  {detectedNics.map((nic) => (
                    <button
                      key={`${nic.name}-${nic.address}`}
                      type="button"
                      onClick={() => setServerConfig({ ...serverConfig, bind_address: nic.address })}
                      className={`rounded border px-1.5 py-0.5 font-mono text-[10px] transition ${
                        serverConfig.bind_address === nic.address
                          ? 'border-emerald-500/60 bg-emerald-950/40 text-emerald-200'
                          : 'border-neutral-700 bg-[#0d0b14] text-slate-300 hover:border-[#8B5CF6]/50'
                      }`}
                      title={`${nic.name} (${nic.isPublic ? 'Public IP' : nic.isLoopback ? 'Loopback' : 'Private LAN'})`}
                    >
                      {nic.address} ({nic.name})
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setServerConfig({ ...serverConfig, bind_address: '0.0.0.0' })}
                    className={`rounded border px-1.5 py-0.5 font-mono text-[10px] transition ${
                      serverConfig.bind_address === '0.0.0.0'
                        ? 'border-amber-500/60 bg-amber-950/40 text-amber-200'
                        : 'border-neutral-700 bg-[#0d0b14] text-slate-300 hover:border-[#8B5CF6]/50'
                    }`}
                  >
                    0.0.0.0 (All Interfaces)
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                  <input
                    type="text"
                    aria-label="Bind Address"
                    value={serverConfig.bind_address}
                    onChange={(e) => setServerConfig({ ...serverConfig, bind_address: e.target.value })}
                    className="rounded border border-neutral-700 bg-[#0d0b14] px-2 py-1 font-mono text-slate-100"
                  />
                  <input
                    type="number"
                    aria-label="Server Port"
                    value={serverConfig.port}
                    onChange={(e) => setServerConfig({ ...serverConfig, port: Number(e.target.value) })}
                    className="rounded border border-neutral-700 bg-[#0d0b14] px-2 py-1 font-mono text-slate-100"
                  />
                </div>
                {(() => {
                  const exposure = detectPublicIpExposure(serverConfig.bind_address, detectedNics);
                  if (exposure.exposed) {
                    return (
                      <div className="rounded border border-rose-500/50 bg-rose-950/40 p-1.5 text-[10px] text-rose-200">
                        Public-IP Exposure Warning: Binding {serverConfig.bind_address} exposes public interface(s) ({exposure.publicIps.join(', ')}). Keep ext.bouncer keypair auth &amp; creator_and_it redaction enabled.
                      </div>
                    );
                  }
                  if (serverConfig.bind_address.trim() !== '127.0.0.1') {
                    return (
                      <div className="rounded border border-amber-500/40 bg-amber-950/30 p-1.5 text-[10px] text-amber-200">
                        Non-loopback bind active: ext.bouncer keypair auth &amp; sensitive/creator_and_it redaction remain enforced.
                      </div>
                    );
                  }
                  return null;
                })()}
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const check = validateServerConfig(serverConfig);
                      if (!check.ok) {
                        setServerStatusMsg(check.error || 'Invalid server config');
                        return;
                      }
                      saveServerConfig(serverConfig);
                      setServerStatusMsg(`Bound ${serverConfig.bind_address}:${serverConfig.port} ✓`);
                    }}
                    className="rounded bg-[#8B5CF6] px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-[#7C3AED]"
                  >
                    Apply &amp; Rebind Listener
                  </button>
                  {serverStatusMsg && (
                    <span className="font-mono text-[10px] text-emerald-300">{serverStatusMsg}</span>
                  )}
                </div>
                <div className="pt-2 space-y-1.5 border-t border-neutral-800/80">
                  <label className="flex cursor-pointer items-center justify-between rounded border border-neutral-800 bg-[#0d0b14] px-2 py-1 text-[10px] text-slate-300">
                    <span>Always Open in GitHub (always_open_github)</span>
                    <input
                      type="checkbox"
                      checked={serverConfig.always_open_github ?? true}
                      onChange={(e) =>
                        setServerConfig({ ...serverConfig, always_open_github: e.target.checked })
                      }
                      className="accent-[#8B5CF6]"
                    />
                  </label>
                  <div className="text-[11px] font-semibold text-[#C4B5FD]">
                    GitHub Pages URL (Fork / Custom *.github.io)
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      aria-label="GitHub Pages URL"
                      value={serverConfig.github_pages_url ?? DEFAULT_GITHUB_PAGES_URL}
                      onChange={(e) =>
                        setServerConfig({ ...serverConfig, github_pages_url: e.target.value })
                      }
                      placeholder={DEFAULT_GITHUB_PAGES_URL}
                      className="flex-1 rounded border border-neutral-700 bg-[#0d0b14] px-2 py-1 font-mono text-[11px] text-slate-100"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setServerConfig({
                          ...serverConfig,
                          github_pages_url: DEFAULT_GITHUB_PAGES_URL,
                        })
                      }
                      className="rounded border border-neutral-700 bg-[#0d0b14] px-2 py-1 text-[10px] text-slate-300 hover:border-[#8B5CF6]/50"
                    >
                      Reset Default
                    </button>
                  </div>
                  <div className="text-[11px] font-semibold text-[#C4B5FD]">
                    Server Endpoint URL (GitHub Pages &rarr; Local/LAN Server Link)
                  </div>
                  <input
                    type="text"
                    aria-label="Server Endpoint URL"
                    value={serverEndpointUrl}
                    onChange={(e) => setServerEndpointUrl(e.target.value)}
                    placeholder="http://127.0.0.1:4173"
                    className="w-full rounded border border-neutral-700 bg-[#0d0b14] px-2 py-1 font-mono text-[11px] text-slate-100"
                  />
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={async () => {
                        const result = await probeServerEndpoint(serverEndpointUrl);
                        setServerEndpointStatus(result.statusLabel);
                      }}
                      className="rounded border border-emerald-500/50 bg-emerald-950/30 px-2 py-1 text-[10px] font-semibold text-emerald-200 hover:bg-emerald-950/50"
                    >
                      Test Connection
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (!isValidServerUrl(serverEndpointUrl)) {
                          setServerEndpointStatus('static-offline (invalid server URL)');
                          return;
                        }
                        saveServerEndpointUrl(serverEndpointUrl);
                        setServerEndpointStatus('Endpoint saved ✓');
                      }}
                      className="rounded bg-[#8B5CF6] px-2 py-1 text-[10px] font-semibold text-white hover:bg-[#7C3AED]"
                    >
                      Save Endpoint
                    </button>
                    {serverEndpointStatus && (
                      <span className="font-mono text-[10px] text-emerald-300">{serverEndpointStatus}</span>
                    )}
                  </div>
                </div>
                <div className="pt-2 space-y-2 border-t border-neutral-800/80">
                  <div className="text-[11px] font-semibold text-[#C4B5FD]">
                    WebDAV &amp; rclone.conf Secure Import (Headless HTTP)
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <label className="cursor-pointer rounded border border-[#8B5CF6]/40 bg-[#151221] px-2 py-1 text-[10px] font-semibold text-[#C4B5FD] hover:bg-[#8B5CF6]/20">
                      Load rclone.conf
                      <input
                        type="file"
                        accept=".conf,.ini,.txt"
                        className="hidden"
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          if (!f) return;
                          const text = await f.text();
                          setRcloneConfText(text);
                          const parsed = parseRcloneConfWebdav(text);
                          setParsedWebdavRemotes(parsed);
                          const sel: Record<string, boolean> = {};
                          for (const p of parsed) sel[p.name] = true;
                          setSelectedWebdavNames(sel);
                          setWebdavImportStatus(`Found ${parsed.length} WebDAV remote(s)`);
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        const parsed = parseRcloneConfWebdav(rcloneConfText);
                        setParsedWebdavRemotes(parsed);
                        const sel: Record<string, boolean> = {};
                        for (const p of parsed) sel[p.name] = true;
                        setSelectedWebdavNames(sel);
                        setWebdavImportStatus(`Parsed ${parsed.length} WebDAV remote(s)`);
                      }}
                      className="rounded border border-neutral-700 bg-[#0d0b14] px-2 py-1 text-[10px] text-slate-300 hover:border-[#8B5CF6]/50"
                    >
                      Parse Pasted Config
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        purgeStoredWebdavRemotes();
                        setStoredWebdavRemotes([]);
                        setWebdavImportStatus('Purged all stored WebDAV remotes & credentials ✓');
                      }}
                      className="rounded border border-rose-500/40 bg-rose-950/30 px-2 py-1 text-[10px] font-semibold text-rose-200 hover:bg-rose-950/50"
                    >
                      Purge Imported Remotes
                    </button>
                  </div>
                  <textarea
                    rows={3}
                    value={rcloneConfText}
                    onChange={(e) => setRcloneConfText(e.target.value)}
                    placeholder="[my_webdav]&#10;type = webdav&#10;url = https://cloud.example.com/remote.php/dav/files/user/"
                    className="w-full rounded border border-neutral-700 bg-[#0d0b14] p-1.5 font-mono text-[10px] text-slate-200"
                  />
                  {parsedWebdavRemotes.length > 0 && (
                    <div className="space-y-1 rounded border border-[#8B5CF6]/30 bg-[#0d0b14] p-2">
                      {parsedWebdavRemotes.map((r) => (
                        <label key={r.name} className="flex items-center gap-2 text-[10px] text-slate-200">
                          <input
                            type="checkbox"
                            checked={Boolean(selectedWebdavNames[r.name])}
                            onChange={(e) =>
                              setSelectedWebdavNames({ ...selectedWebdavNames, [r.name]: e.target.checked })
                            }
                            className="accent-[#8B5CF6]"
                          />
                          <span className="font-mono font-semibold text-[#C4B5FD]">{r.name}</span>
                          <span className="truncate font-mono text-slate-400">{r.url}</span>
                        </label>
                      ))}
                    </div>
                  )}
                  <label className="flex cursor-pointer items-start gap-2 rounded border border-amber-500/40 bg-amber-950/20 p-2 text-[10px] text-amber-200">
                    <input
                      type="checkbox"
                      checked={rcloneAck}
                      onChange={(e) => setRcloneAck(e.target.checked)}
                      className="mt-0.5 accent-[#8B5CF6]"
                    />
                    <span>
                      I acknowledge that WebDAV credentials (pass / bearer_token) are encrypted at rest in local client storage / .anymd/webdav-remotes.enc (gitignored), never written to .md/.yaml/git, and sent only over HTTPS or 127.0.0.1 loopback.
                    </span>
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={!rcloneAck || parsedWebdavRemotes.length === 0}
                      onClick={async () => {
                        const chosen = parsedWebdavRemotes.filter((r) => selectedWebdavNames[r.name]);
                        const res = await importAcknowledgedWebdavRemotes(chosen, rcloneAck);
                        if (!res.ok) {
                          setWebdavImportStatus(res.error || 'Import blocked');
                          return;
                        }
                        setStoredWebdavRemotes(res.stored);
                        setWebdavImportStatus(`Imported ${res.importedCount} encrypted WebDAV remote(s) ✓`);
                      }}
                      className="rounded bg-[#8B5CF6] px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-[#7C3AED] disabled:opacity-40"
                    >
                      Import Selected Remotes
                    </button>
                    {webdavImportStatus && (
                      <span className="font-mono text-[10px] text-emerald-300">{webdavImportStatus}</span>
                    )}
                  </div>
                  {storedWebdavRemotes.length > 0 && (
                    <div className="space-y-1.5 pt-1">
                      {storedWebdavRemotes.map((rem) => (
                        <div
                          key={rem.name}
                          className="space-y-1 rounded border border-neutral-800 bg-[#0d0b14] p-2 text-[10px]"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono font-semibold text-[#C4B5FD]">{rem.name}</span>
                            <span className="truncate font-mono text-slate-400">{rem.url}</span>
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <label className="flex cursor-pointer items-center gap-1.5 text-slate-300">
                              <input
                                type="checkbox"
                                checked={rem.accepts_http_requests}
                                onChange={(e) => {
                                  setStoredWebdavRemotes(
                                    updateRemoteAcceptsHttp(rem.name, e.target.checked)
                                  );
                                }}
                                className="accent-[#8B5CF6]"
                              />
                              <span>Accepts HTTP Requests (Headless Browser Direct)</span>
                            </label>
                            <button
                              type="button"
                              onClick={async () => {
                                const probe = await probeWebdavHeadlessHttp(rem);
                                setWebdavProbeStatus({
                                  ...webdavProbeStatus,
                                  [rem.name]: probe.statusLabel,
                                });
                              }}
                              className="rounded border border-emerald-500/50 bg-emerald-950/30 px-2 py-0.5 font-semibold text-emerald-200 hover:bg-emerald-950/50"
                            >
                              Test Headless HTTP (OPTIONS / PROPFIND)
                            </button>
                          </div>
                          {webdavProbeStatus[rem.name] && (
                            <div className="font-mono text-[10px] text-amber-300">
                              {webdavProbeStatus[rem.name]}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
