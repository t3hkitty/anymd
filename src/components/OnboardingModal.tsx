import React, { useState, useEffect, useRef } from 'react';
import { X, RefreshCw, Settings, Table, LayoutGrid, FolderOpen, HardDrive, Radio, FileText } from 'lucide-react';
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
import type { PluginId } from '../types/plugins';
import {
  loadStickyPrefs,
  saveStickyPrefs,
  notifyPrefsUpdated,
  loadActiveLinkedVault,
  saveLinkedExistingVault,
  loadScanStrategyPreference,
  saveScanStrategyPreference,
  resolveScanMode,
  type ScanStrategyPreference,
} from '../utils/stickyPrefs';
import {
  detectRcloneBridge,
  loadRcloneHostPrefs,
  saveRcloneHostPrefs,
  addRecentRcloneHost,
  removeRecentRcloneHost,
  recordConnectedWebdavHost,
  wasWebdavHostConnected,
  countAnymdSidecars,
  probeRemoteSidecars,
  listRcloneRemoteFiles,
  runMultiPassFrontierScan,
  saveActiveRemoteSource,
  listRcloneTopLevelDirs,
  normalizeRemoteSubpath,
  normalizeRemoteName,
  loadRecentRemoteFolders,
  saveRecentRemoteFolder,
  RCLONE_QUICKSTART_COMMAND,
  type RcloneHostPrefs,
} from '../utils/offlineBridge';
import {
  pickVaultFolder,
  readFilesFromInputList,
  summarizeScannedFiles,
  runFullScanAndGenerateSidecars,
  getFileExtension,
  type PickedVaultFile,
} from '../utils/localFilePicker';
import {
  DEFAULT_ONBOARDING_MODULES,
  loadModuleStates,
  applyModuleSelections,
  type ModuleEnableState,
} from '../anymd-core/moduleRegistry';
import {
  VaultIndexingStatusBadge,
  resolveIndexingStatus,
} from './VaultIndexingStatusBadge';

export type OnboardingViewMode = 'spreadsheet' | 'cards';
export type OnboardingVaultSource = 'rclone_daemon' | 'local_picker' | 'local_storage';

export interface OnboardingPrefs {
  viewMode: OnboardingViewMode;
  vaultSource: OnboardingVaultSource;
  optionalModulesEnabled: boolean;
  completed: boolean;
  skipped?: boolean;
  dontShowAgain?: boolean;
}

export const ONBOARDING_PREFS_KEY = 'anymd_onboarding_prefs_v1';

export const DEFAULT_ONBOARDING_PREFS: OnboardingPrefs = {
  viewMode: 'spreadsheet',
  vaultSource: 'local_storage',
  optionalModulesEnabled: false,
  completed: false,
  skipped: false,
  dontShowAgain: false,
};

/**
 * Bare-minimum database default: core file/database viewing ON,
 * all optional/lifestyle/research/ingestion modules OFF by default.
 */
export const BARE_MINIMUM_PLUGINS: Record<string, boolean> = {
  'library-view': true,
  'list-view': true,
  'selective-metadata': true,
  'theme-engine': true,
  'carousel-view': false,
  'bookshelf-spines': false,
  'wardrobe-hangers': false,
  'micro-tweets': false,
  'moonplus-rel-root': false,
  'epub-engine': false,
  'calibre-db': false,
  'obsidian-notion-sync': false,
  'webnovel-reader': false,
  'webdav-indexer': false,
  'custom-monetizer-plugin': false,
};

interface OnboardingModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectCraftingOfChess?: () => void;
  onApplyPersonalizedPlugins?: (
    enabledPlugins: Record<PluginId, boolean>,
    localAccessMode: 'read-only' | 'read-write'
  ) => void;
  onOpenSettings?: () => void;
  onOpenVaultConfig?: () => void;
}

export const OnboardingModal: React.FC<OnboardingModalProps> = ({
  isOpen,
  onClose,
  onApplyPersonalizedPlugins,
  onOpenSettings,
  onOpenVaultConfig,
}) => {
  const [prefs, setPrefs] = useState<OnboardingPrefs>(() =>
    loadStickyPrefs<OnboardingPrefs>(ONBOARDING_PREFS_KEY, DEFAULT_ONBOARDING_PREFS)
  );
  const [rclonePrefs, setRclonePrefs] = useState<RcloneHostPrefs>(() => loadRcloneHostPrefs());
  const [rcloneProbe, setRcloneProbe] = useState<{
    checking: boolean;
    result: { available: boolean; connectedOrigin?: string; remotes?: string[]; reason?: string } | null;
  }>({ checking: false, result: null });
  const [copiedQuickstart, setCopiedQuickstart] = useState(false);
  const [selectedRemote, setSelectedRemote] = useState<string>('');
  const [remoteSubpath, setRemoteSubpath] = useState<string>('');
  const [loadingRemote, setLoadingRemote] = useState(false);
  const [topLevelDirs, setTopLevelDirs] = useState<string[]>([]);
  const [recentRemoteFolders, setRecentRemoteFolders] = useState<Record<string, string[]>>(() =>
    loadRecentRemoteFolders()
  );
  const [remoteStatusMsg, setRemoteStatusMsg] = useState<string | null>(null);
  const [scannedFiles, setScannedFiles] = useState<PickedVaultFile[]>([]);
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
  const [applyingModules, setApplyingModules] = useState(false);
  const [fullScanStatus, setFullScanStatus] = useState<string | null>(null);
  const [scanStrategy, setScanStrategy] = useState<ScanStrategyPreference>(() =>
    loadScanStrategyPreference()
  );
  const [activeLinkedVault, setActiveLinkedVault] = useState<string>(() => loadActiveLinkedVault());
  const [isLinkVaultOpen, setIsLinkVaultOpen] = useState(false);
  const [linkVaultInput, setLinkVaultInput] = useState('');
  const folderInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const dispatchLoadedFiles = (files: PickedVaultFile[]) => {
    setLoadedFilesCount(files.length);
    setScannedFiles(files);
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
    setRcloneProbe({ checking: true, result: null });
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
    setRcloneProbe({ checking: false, result });
  };

  const persistAndApply = (nextPrefs: OnboardingPrefs) => {
    saveStickyPrefs(ONBOARDING_PREFS_KEY, {
      ...nextPrefs,
      completed: true,
      skipped: false,
    });
    notifyPrefsUpdated();
    onApplyPersonalizedPlugins?.(BARE_MINIMUM_PLUGINS as Record<PluginId, boolean>, 'read-write');
  };

  const handleSkipForNow = () => {
    saveStickyPrefs(ONBOARDING_PREFS_KEY, {
      ...prefs,
      completed: false,
      skipped: true,
    });
    onClose();
  };

  const handleSelectRemote = async (remote: string) => {
    const fsName = normalizeRemoteName(remote);
    setSelectedRemote(fsName);
    setRemoteStatusMsg(null);
    const dirs = await listRcloneTopLevelDirs(fsName);
    setTopLevelDirs(dirs);
  };

  const handleLoadRemoteFiles = async (overridePath?: string): Promise<PickedVaultFile[]> => {
    if (!selectedRemote) return [];
    const fsName = normalizeRemoteName(selectedRemote);
    const targetPath = normalizeRemoteSubpath(overridePath ?? remoteSubpath);
    setLoadingRemote(true);
    setRemoteStatusMsg(null);
    try {
      const files = await listRcloneRemoteFiles(fsName, targetPath);
      if (targetPath) {
        setRecentRemoteFolders(saveRecentRemoteFolder(fsName, targetPath));
      }
      setIndexStats({
        isParsing: false,
        parsedCount: files.length,
        totalCount: files.length,
        errorCount: 0,
      });
      if (files.length === 0) {
        setScannedFiles([]);
        setRemoteStatusMsg(
          `0 files found in ${fsName}${targetPath || '/'}`
        );
      } else {
        dispatchLoadedFiles(files);
      }
      return files;
    } finally {
      setLoadingRemote(false);
    }
  };

  const handleApplyWorkspace = async () => {
    setApplyingModules(true);
    persistAndApply(prefs);
    saveRcloneHostPrefs(rclonePrefs);
    if (selectedRemote) {
      const fsName = normalizeRemoteName(selectedRemote);
      const sub = normalizeRemoteSubpath(remoteSubpath);
      saveActiveRemoteSource({ remote: fsName, subpath: sub });
      void handleLoadRemoteFiles(sub).catch(() => {});
    }
    try {
      const selectedIds = Object.entries(moduleStates)
        .filter(([, st]) => st.enabled)
        .map(([id]) => id);
      const updated = await applyModuleSelections(selectedIds, 2500);
      setModuleStates(updated);
    } catch {
      // Keep local/default module states if remote module fetch fails
    } finally {
      setApplyingModules(false);
      onClose();
    }
  };

  const handleDirectToSettings = () => {
    const minimalPrefs: OnboardingPrefs = {
      ...prefs,
      viewMode: 'spreadsheet',
      optionalModulesEnabled: false,
      completed: true,
    };
    setPrefs(minimalPrefs);
    persistAndApply(minimalPrefs);
    onClose();
    if (onOpenSettings) {
      onOpenSettings();
    } else if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('anymd:open-settings'));
    }
  };

  const handleOpenVaultConfig = () => {
    onClose();
    if (onOpenVaultConfig) {
      onOpenVaultConfig();
    } else if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('anymd:open-vault-config'));
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="anymd-onboarding-title"
    >
      <div
        className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-[#8B5CF6]/50 bg-[#0F0D24] p-6 text-slate-100 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between border-b border-[#8B5CF6]/30 pb-4">
          <div>
            <h2 id="anymd-onboarding-title" className="text-lg font-bold text-[#C4B5FD]">
              anyMD Quick Setup — Bare-Minimum Database
            </h2>
            <p className="mt-1 text-xs text-slate-300">
              In AnyMD, a Vault is a Database (DB) — every subfolder is treated as its own separate vault/DB by default. Flat Markdown + <code>.yaml</code> sidecars.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close onboarding modal"
            className="rounded-lg p-1.5 text-slate-300 hover:bg-[#8B5CF6]/20 hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* View Mode Selector */}
        <div className="mt-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/40 bg-emerald-950/25 p-2.5 text-xs">
            <label className="flex cursor-pointer items-center gap-2 text-slate-200">
              <input
                type="checkbox"
                defaultChecked={loadOnboardingDontShow()}
                onChange={(e) => saveOnboardingDontShow(e.target.checked)}
                className="accent-[#8B5CF6]"
              />
              <span>Don&apos;t show again</span>
            </label>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg bg-emerald-600 px-3 py-1 text-xs font-bold text-white hover:bg-emerald-500"
            >
              Continue with Existing Data
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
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
              className="rounded border border-[#8B5CF6]/50 bg-[#0d0b14] px-2.5 py-1 font-semibold text-[#C4B5FD]"
            >
              Export All Data (.zip)
            </button>
            <label className="cursor-pointer rounded border border-[#8B5CF6]/50 bg-[#0d0b14] px-2.5 py-1 font-semibold text-[#C4B5FD]">
              Import Data / LAN Testing Bundle (.zip)
              <input
                type="file"
                accept=".zip"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  await importZipBackupOrLanBundle(await file.arrayBuffer());
                }}
              />
            </label>
            <button
              type="button"
              onClick={async () => {
                const bytes = await buildLanTestingBundleZip();
                const blob = new Blob([bytes as unknown as BlobPart], { type: 'application/zip' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = 'anymd-lan-testing-bundle.zip';
                a.click();
                URL.revokeObjectURL(url);
              }}
              className="rounded border border-emerald-500/40 bg-emerald-950/30 px-2.5 py-1 font-semibold text-emerald-200"
            >
              Download LAN Testing Bundle (.zip)
            </button>
            <button
              type="button"
              onClick={async () => {
                const res = await fetch('/api/admin/state').then((r) => (r.ok ? r.json() : null)).catch(() => null);
                if (res?.fts_required && res?.claim_allowed) {
                  const kp = generateAutoOperatorKeypair(res.hostname || 'localhost', res.os_user || 'operator', 'creator');
                  await fetch('/api/admin/fts-claim', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ pubkey: kp.pubkey, fts_claim_token: res.fts_claim_token || '' }),
                  });
                }
              }}
              className="rounded border border-amber-500/50 bg-amber-950/30 px-2.5 py-1 font-semibold text-amber-200"
            >
              Admin Setup: Claim This Host
            </button>
          </div>
        </div>
        <section className="mt-5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[#C4B5FD]">
            1. View Mode (Spreadsheet Default)
          </h3>
          <div
            role="radiogroup"
            aria-label="View Mode"
            className="mt-2 grid grid-cols-1 gap-3 md:grid-cols-2"
          >
            {/* Spreadsheet */}
            <button
              type="button"
              role="radio"
              aria-checked={prefs.viewMode === 'spreadsheet'}
              onClick={() => setPrefs((p) => ({ ...p, viewMode: 'spreadsheet' }))}
              className={`rounded-xl border p-3 text-left transition-colors ${
                prefs.viewMode === 'spreadsheet'
                  ? 'border-[#8B5CF6] bg-[#1E1B4B]'
                  : 'border-[#8B5CF6]/25 bg-[#1E1B4B]/40 hover:border-[#8B5CF6]/60'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#C4B5FD]">
                  <Table className="h-4 w-4" aria-hidden="true" />
                  Spreadsheet (Default)
                </span>
                {prefs.viewMode === 'spreadsheet' && (
                  <span className="rounded-full bg-[#8B5CF6] px-2 py-0.5 text-[10px] font-bold text-white">
                    Selected
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-slate-300">
                Dense database-style rows &amp; columns over your flat Markdown + .yaml sidecars.
              </p>
              {/* Miniature Spreadsheet Wireframe */}
              <div
                aria-hidden="true"
                className="mt-2.5 overflow-hidden rounded-lg border border-[#8B5CF6]/30 bg-[#0F0D24] font-mono text-[10px]"
              >
                <div className="grid grid-cols-4 border-b border-[#8B5CF6]/25 bg-[#1E1B4B]/80 px-2 py-1 text-[#C4B5FD]">
                  <span>id</span>
                  <span>title</span>
                  <span>tags</span>
                  <span>status</span>
                </div>
                <div className="grid grid-cols-4 px-2 py-1 text-slate-300">
                  <span>20261214-1430</span>
                  <span>Vault Note</span>
                  <span>[core]</span>
                  <span className="text-emerald-300">active</span>
                </div>
              </div>
            </button>

            {/* Cards */}
            <button
              type="button"
              role="radio"
              aria-checked={prefs.viewMode === 'cards'}
              onClick={() => setPrefs((p) => ({ ...p, viewMode: 'cards' }))}
              className={`rounded-xl border p-3 text-left transition-colors ${
                prefs.viewMode === 'cards'
                  ? 'border-[#8B5CF6] bg-[#1E1B4B]'
                  : 'border-[#8B5CF6]/25 bg-[#1E1B4B]/40 hover:border-[#8B5CF6]/60'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#C4B5FD]">
                  <LayoutGrid className="h-4 w-4" aria-hidden="true" />
                  Cards
                </span>
                {prefs.viewMode === 'cards' && (
                  <span className="rounded-full bg-[#8B5CF6] px-2 py-0.5 text-[10px] font-bold text-white">
                    Selected
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-slate-300">
                Visual card grid with tag pills and short excerpts.
              </p>
              {/* Miniature Card Grid Wireframe */}
              <div aria-hidden="true" className="mt-2.5 grid grid-cols-2 gap-2 font-mono text-[10px]">
                <div className="rounded-lg border border-[#8B5CF6]/30 bg-[#0F0D24] p-2">
                  <span className="rounded bg-[#8B5CF6]/30 px-1 text-[#C4B5FD]">20261214</span>
                  <div className="mt-1 font-semibold text-slate-200">Vault Note</div>
                  <div className="mt-0.5 text-slate-400">#core #yaml</div>
                </div>
                <div className="rounded-lg border border-[#8B5CF6]/30 bg-[#0F0D24] p-2">
                  <span className="rounded bg-[#8B5CF6]/30 px-1 text-[#C4B5FD]">20261214</span>
                  <div className="mt-1 font-semibold text-slate-200">Sidecar Spec</div>
                  <div className="mt-0.5 text-slate-400">#notes</div>
                </div>
              </div>
            </button>
          </div>
        </section>

        {/* Vault Source Selector */}
        <section className="mt-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#C4B5FD]">
              2. Vault Source
            </h3>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                aria-label="Open Vault Config"
                onClick={handleOpenVaultConfig}
                className="rounded-lg border border-[#8B5CF6]/60 bg-[#8B5CF6]/20 px-2.5 py-1 text-xs font-semibold text-[#C4B5FD] hover:bg-[#8B5CF6]/30"
              >
                Open Vault Config
              </button>
              <button
                type="button"
                aria-label="Detect local rclone daemon"
                disabled={rcloneProbe.checking}
                onClick={handleDetectRclone}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#1E1B4B] px-2.5 py-1 text-xs font-mono text-slate-200 hover:bg-[#8B5CF6]/20 disabled:opacity-50"
              >
                <RefreshCw className={`h-3 w-3 ${rcloneProbe.checking ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span>{rcloneProbe.checking ? 'Probing...' : 'Detect rclone'}</span>
              </button>
            </div>
          </div>

          {rcloneProbe.result && (
            <div
              role="status"
              aria-live="polite"
              className={`mt-2 rounded-lg border px-3 py-1.5 text-xs font-mono ${
                rcloneProbe.result.available
                  ? 'border-emerald-500/40 bg-emerald-950/40 text-emerald-300'
                  : 'border-amber-500/40 bg-amber-950/30 text-amber-300'
              }`}
            >
              {rcloneProbe.result.available
                ? `Connected: ${rcloneProbe.result.connectedOrigin}`
                : `Static-Offline fallback: ${rcloneProbe.result.reason ?? 'bridge unavailable'}`}
            </div>
          )}

          {/* rclone Host & Added Servers (Positioned ABOVE Local Folder Chooser) */}
          <div className="mt-2.5 rounded-xl border border-[#8B5CF6]/30 bg-[#1E1B4B]/40 p-3 text-xs space-y-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-semibold text-[#C4B5FD]">rclone Host &amp; Added Servers:</span>
              <button
                type="button"
                onClick={() => {
                  const host = typeof window !== 'undefined' ? window.location.hostname : '127.0.0.1';
                  const next = { ...rclonePrefs, selectedHost: host };
                  setRclonePrefs(next);
                  saveRcloneHostPrefs(next);
                }}
                className="rounded border border-[#8B5CF6]/40 bg-[#0F0D24] px-2 py-0.5 font-mono text-[11px] text-[#C4B5FD] hover:bg-[#8B5CF6]/20"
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
                className="rounded border border-[#8B5CF6]/40 bg-[#0F0D24] px-2 py-0.5 font-mono text-[11px] text-slate-200 hover:bg-[#8B5CF6]/20"
              >
                Localhost
              </button>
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
                className="w-36 rounded border border-[#8B5CF6]/40 bg-[#0F0D24] px-2 py-0.5 font-mono text-[11px] text-slate-100"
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
                className="w-16 rounded border border-[#8B5CF6]/40 bg-[#0F0D24] px-2 py-0.5 font-mono text-[11px] text-slate-100"
              />
            </div>

            {wasWebdavHostConnected(rclonePrefs, rclonePrefs.selectedHost) && (
              <div className="text-[10px] font-mono text-emerald-300">
                ✓ Added to AnyMD previously
              </div>
            )}

            {/* Added Servers List */}
            {rclonePrefs.recentHosts.length > 0 && (
              <div className="space-y-1">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Added Servers
                </div>
                <div className="space-y-1">
                  {rclonePrefs.recentHosts.map((h) => (
                    <div
                      key={h}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#8B5CF6]/25 bg-[#0F0D24] px-2.5 py-1 font-mono text-[11px]"
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-[#C4B5FD]">
                          {h}:{rclonePrefs.port}
                        </span>
                        {wasWebdavHostConnected(rclonePrefs, h) && (
                          <span className="text-[10px] text-emerald-300">✓ Previously connected</span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            const next = { ...rclonePrefs, selectedHost: h };
                            setRclonePrefs(next);
                            saveRcloneHostPrefs(next);
                            void handleDetectRclone();
                          }}
                          className="rounded bg-[#8B5CF6]/30 px-2 py-0.5 text-[10px] text-[#C4B5FD] hover:bg-[#8B5CF6]/50"
                        >
                          Connect
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const next = removeRecentRcloneHost(rclonePrefs, h);
                            setRclonePrefs(next);
                            saveRcloneHostPrefs(next);
                          }}
                          className="rounded bg-rose-950/40 px-2 py-0.5 text-[10px] text-rose-300 hover:bg-rose-950/70"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
                {selectedRemote && (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      aria-label="Remote Subfolder Path"
                      placeholder="Optional subfolder (e.g. notes/)"
                      value={remoteSubpath}
                      onChange={(e) => setRemoteSubpath(e.target.value)}
                      className="flex-1 rounded border border-[#8B5CF6]/40 bg-[#0F0D24] px-2 py-1 font-mono text-[11px] text-slate-100"
                    />
                    <button
                      type="button"
                      disabled={loadingRemote}
                      onClick={() => void handleLoadRemoteFiles()}
                      className="rounded-lg bg-[#8B5CF6] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#7C3AED] disabled:opacity-50"
                    >
                      {loadingRemote ? 'Loading...' : 'Load Remote Files'}
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Configured rclone Remotes (from :5572/config/listremotes) */}
            {rcloneProbe.result?.remotes && rcloneProbe.result.remotes.length > 0 && (
              <div className="space-y-1">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
                  Configured rclone Remotes
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {rcloneProbe.result.remotes.map((remote) => (
                    <button
                      key={remote}
                      type="button"
                      onClick={() => void handleSelectRemote(remote)}
                      className={`rounded-lg border px-2 py-0.5 font-mono text-[11px] ${
                        selectedRemote === remote
                          ? 'border-emerald-400 bg-emerald-950/50 text-emerald-200'
                          : 'border-[#8B5CF6]/30 bg-[#0F0D24] text-[#C4B5FD] hover:border-[#8B5CF6]/60'
                      }`}
                    >
                      {remote}
                    </button>
                  ))}
                </div>
                {selectedRemote && (
                  <div className="mt-2 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        aria-label="Remote Subfolder Path"
                        placeholder="Optional subfolder (e.g. notes/)"
                        value={remoteSubpath}
                        onChange={(e) => setRemoteSubpath(e.target.value)}
                        className="flex-1 rounded border border-[#8B5CF6]/40 bg-[#0F0D24] px-2 py-1 font-mono text-[11px] text-slate-100"
                      />
                      <button
                        type="button"
                        disabled={loadingRemote}
                        onClick={() => {
                          setRemoteSubpath('');
                          void handleLoadRemoteFiles('');
                        }}
                        className="rounded-lg border border-[#8B5CF6]/50 bg-[#1E1B4B] px-2.5 py-1 text-[11px] font-semibold text-[#C4B5FD] hover:bg-[#8B5CF6]/20 disabled:opacity-50"
                      >
                        Load Root (/)
                      </button>
                      <button
                        type="button"
                        disabled={loadingRemote}
                        onClick={() => void handleLoadRemoteFiles()}
                        className="rounded-lg bg-[#8B5CF6] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#7C3AED] disabled:opacity-50"
                      >
                        {loadingRemote ? 'Loading...' : 'Load Remote Files'}
                      </button>
                    </div>

                    {topLevelDirs.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[10px] text-slate-400">Folders:</span>
                        {topLevelDirs.map((dir) => (
                          <button
                            key={dir}
                            type="button"
                            onClick={() => {
                              setRemoteSubpath(dir);
                              void handleLoadRemoteFiles(dir);
                            }}
                            className="rounded border border-[#8B5CF6]/30 bg-[#0F0D24] px-2 py-0.5 font-mono text-[10px] text-[#C4B5FD] hover:bg-[#8B5CF6]/20"
                          >
                            📁 {dir}
                          </button>
                        ))}
                      </div>
                    )}

                    {(recentRemoteFolders[selectedRemote] ?? []).length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[10px] text-slate-400">Recent Folders:</span>
                        {(recentRemoteFolders[selectedRemote] ?? []).map((rf) => (
                          <button
                            key={rf}
                            type="button"
                            onClick={() => {
                              setRemoteSubpath(rf);
                              void handleLoadRemoteFiles(rf);
                            }}
                            className="rounded border border-emerald-500/30 bg-[#0F0D24] px-2 py-0.5 font-mono text-[10px] text-emerald-300 hover:bg-emerald-950/40"
                          >
                            {rf}
                          </button>
                        ))}
                      </div>
                    )}

                    {remoteStatusMsg && (
                      <div role="status" aria-live="polite" className="text-[11px] font-mono text-amber-300">
                        {remoteStatusMsg}
                      </div>
                    )}

                    {scannedFiles.length > 0 && (() => {
                      const summary = summarizeScannedFiles(scannedFiles);
                      return (
                        <div className="rounded-lg border border-[#8B5CF6]/30 bg-[#0F0D24] p-2.5 text-[11px] space-y-2">
                          <div className="font-mono font-semibold text-emerald-300">
                            Total Files: {summary.totalFiles} · AnyMD DB: {summary.anymdDbCount} · Unindexed Assets (Vaultr): {summary.unindexedAssetCount}
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {Object.entries(summary.extCounts).map(([ext, count]) => (
                              <span
                                key={ext}
                                className="rounded border border-[#8B5CF6]/30 bg-[#1E1B4B] px-1.5 py-0.5 font-mono text-[10px] text-[#C4B5FD]"
                              >
                                {ext}: {count}
                              </span>
                            ))}
                          </div>
                          <div className="max-h-32 overflow-y-auto space-y-1 font-mono text-[10px]">
                            {scannedFiles.slice(0, 50).map((f) => (
                              <div key={f.relativePath} className="flex items-center justify-between gap-2 text-slate-300">
                                <span className="truncate">{f.relativePath}</span>
                                <span className="shrink-0 text-slate-400">
                                  {f.ext || getFileExtension(f.name)}
                                  {typeof f.size === 'number' ? ` · ${f.size}B` : ''}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                )}
              </div>
            )}

            {/* Embedded Copy-Paste Setup Instructions */}
            <details className="rounded-lg border border-[#8B5CF6]/25 bg-[#0F0D24]/80 p-2">
              <summary className="cursor-pointer text-[11px] font-semibold text-[#C4B5FD]">
                Manual Command (Only Needed for Static Web / Cross-Device LAN Browser Access)
              </summary>
              <div className="mt-2 space-y-2">
                <div className="rounded-lg border border-[#8B5CF6]/25 bg-[#1E1B4B]/50 p-2 text-[11px] text-slate-300 space-y-1">
                  <div>
                    <strong className="text-[#C4B5FD]">Web / Browser Mode Bridge (LAN &amp; Static Web Access Only):</strong> Browsers sandbox local process execution, so the <code>rclone</code> RC/WebDAV listener (auto-started during local <code>npm run dev</code>, or run via the optional command below for static web hosting across LAN devices) is <strong>only</strong> needed for live remote access inside a browser. For mounted drives (<code>Z:\</code>, <code>T:\</code>, <code>M:\</code>) or Android <strong>RoundSync (rs)</strong> SAF entries, use <strong>Open Folder Chooser</strong> directly.
                  </div>
                  <div>
                    <strong className="text-emerald-300">Full Built Packages (Windows .exe &amp; Android .apk — Coming Next Milestone):</strong> Compiled native packages are not limited by the browser sandbox and will unlock direct <code>rclone</code> process management, native filesystem paths, and background sync options unavailable in web-only mode.
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#8B5CF6]/30 bg-black/50 p-2 font-mono text-[10px] text-slate-200">
                  <code className="break-all">{RCLONE_QUICKSTART_COMMAND}</code>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(RCLONE_QUICKSTART_COMMAND);
                        setCopiedQuickstart(true);
                        setTimeout(() => setCopiedQuickstart(false), 2000);
                      } catch {
                        // Ignore clipboard permission errors
                      }
                    }}
                    className="shrink-0 rounded bg-[#8B5CF6] px-2 py-1 text-[10px] font-semibold text-white hover:bg-[#7C3AED]"
                  >
                    {copiedQuickstart ? 'Copied!' : 'Copy Command'}
                  </button>
                </div>
                <ol className="list-decimal space-y-1 pl-4 text-[11px] text-slate-300">
                  <li>
                    <strong>Desktop:</strong> Run the command above in PowerShell (binds both <code>127.0.0.1:8080</code> and LAN IPv4 <code>192.168.1.129:8080</code> with CORS enabled + RC remote listing on <code>5572</code>).
                  </li>
                  <li>
                    <strong>Mobile / Other Devices:</strong> Open <code>http://&lt;desktop-lan-ip&gt;:5173</code>, select <strong>Current Host</strong> in <code>rclone Host</code>, and tap <strong>Detect rclone</strong> (or pick SMB/cloud remotes via Android <strong>RoundSync (rs)</strong> SAF entries below).
                  </li>
                  <li>
                    <strong>Keep Cloud Storage Clean:</strong> When a remote WebDAV/<code>rclone</code> link is active, use the <strong>Local Cache Folder Chooser</strong> below so <code>.yaml</code> sidecars save locally without modifying cloud storage.
                  </li>
                </ol>
              </div>
            </details>
          </div>

          {/* Conditional Local Folder Chooser vs. Local Cache Folder Chooser */}
          <div className="mt-2.5 rounded-xl border border-[#8B5CF6]/30 bg-[#1E1B4B]/40 p-3 space-y-2">
            {rcloneProbe.result?.available ? (
              <>
                <div className="text-xs font-semibold text-emerald-300">
                  Local Cache Folder Chooser (Keep Cloud Storage Clean)
                </div>
                <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rclonePrefs.localCacheOnly}
                    onChange={(e) => {
                      const next = { ...rclonePrefs, localCacheOnly: e.target.checked };
                      setRclonePrefs(next);
                      saveRcloneHostPrefs(next);
                    }}
                    className="rounded border-[#8B5CF6]/50 bg-[#0F0D24]"
                  />
                  <span>Write sidecars to local cache only (do not modify cloud storage)</span>
                </label>
              </>
            ) : (
              <>
                <div className="text-xs font-semibold text-[#C4B5FD]">
                  Local Folder Chooser
                </div>
                <p className="text-[11px] text-slate-300">
                  If this folder is an <code>rclone</code> mount or you want live WebDAV instead of a read-only Android <strong>RoundSync (rs)</strong> SAF snapshot, use AnyMD&apos;s built-in <code>rclone</code> link above. Wait for AnyMD&apos;s parsing indicator to finish before triggering RoundSync sync jobs.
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
                aria-label={rcloneProbe.result?.available ? 'Open Cache Folder Chooser' : 'Open Folder Chooser'}
                onClick={handlePickFolder}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#8B5CF6]/50 bg-[#1E1B4B] px-3 py-1.5 text-xs font-semibold text-[#C4B5FD] hover:bg-[#8B5CF6]/20"
              >
                <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{rcloneProbe.result?.available ? 'Open Cache Folder Chooser' : 'Open Folder Chooser'}</span>
                {loadedFilesCount !== null && loadedFilesCount > 0 && (
                  <span className="ml-1 rounded-full bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                    ✓ Accessible
                  </span>
                )}
              </button>
              <button
                type="button"
                aria-label="Pick Markdown and YAML Files"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#8B5CF6]/50 bg-[#1E1B4B] px-3 py-1.5 text-xs font-semibold text-[#C4B5FD] hover:bg-[#8B5CF6]/20"
              >
                <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Pick Files (.md / .yaml)</span>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#8B5CF6]/50 bg-[#1E1B4B] px-3 py-1.5 text-xs font-semibold text-[#C4B5FD] hover:bg-[#8B5CF6]/20"
              >
                <span>Import DB / Vault</span>
              </button>
              <button
                type="button"
                onClick={() => setIsLinkVaultOpen((o) => !o)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#8B5CF6]/50 bg-[#1E1B4B] px-3 py-1.5 text-xs font-semibold text-[#C4B5FD] hover:bg-[#8B5CF6]/20"
              >
                <span>Link to Existing DB / Vault</span>
              </button>
              {activeLinkedVault && (
                <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                  ✓ Linked: {activeLinkedVault}
                </span>
              )}
              <VaultIndexingStatusBadge
                status={resolveIndexingStatus({
                  ...indexStats,
                  remoteReady: Boolean(rcloneProbe.result?.available),
                })}
                parsedCount={indexStats.parsedCount}
                totalCount={indexStats.totalCount}
                errorCount={indexStats.errorCount}
                onProceed={handleDetectRclone}
                onCancel={() => setIndexStats((prev) => ({ ...prev, isParsing: false }))}
                onRetry={() => void handleDetectRclone()}
              />
            </div>
            {sidecarStatus && (
              <div role="status" aria-live="polite" className="text-[11px] font-mono text-[#C4B5FD]">
                {sidecarStatus}
              </div>
            )}
          </div>

          {/* rclone Host Chooser */}
          <div className="mt-2.5 rounded-xl border border-[#8B5CF6]/30 bg-[#1E1B4B]/40 p-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-semibold text-[#C4B5FD]">rclone Host:</span>
              <button
                type="button"
                onClick={() => {
                  const host = typeof window !== 'undefined' ? window.location.hostname : '127.0.0.1';
                  const next = { ...rclonePrefs, selectedHost: host };
                  setRclonePrefs(next);
                  saveRcloneHostPrefs(next);
                }}
                className="rounded border border-[#8B5CF6]/40 bg-[#0F0D24] px-2 py-0.5 font-mono text-[11px] text-[#C4B5FD] hover:bg-[#8B5CF6]/20"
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
                className="rounded border border-[#8B5CF6]/40 bg-[#0F0D24] px-2 py-0.5 font-mono text-[11px] text-slate-200 hover:bg-[#8B5CF6]/20"
              >
                Localhost
              </button>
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
                className="w-36 rounded border border-[#8B5CF6]/40 bg-[#0F0D24] px-2 py-0.5 font-mono text-[11px] text-slate-100"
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
                className="w-16 rounded border border-[#8B5CF6]/40 bg-[#0F0D24] px-2 py-0.5 font-mono text-[11px] text-slate-100"
              />
            </div>
            {wasWebdavHostConnected(rclonePrefs, rclonePrefs.selectedHost) && (
              <div className="mt-1 text-[10px] font-mono text-emerald-300">
                ✓ Added to AnyMD previously
              </div>
            )}
            {rclonePrefs.recentHosts.length > 0 && (
              <div className="mt-1.5 flex flex-wrap items-center gap-1">
                <span className="text-[10px] text-slate-400">Recent:</span>
                {rclonePrefs.recentHosts.map((h) => (
                  <button
                    key={h}
                    type="button"
                    onClick={() => {
                      const next = { ...rclonePrefs, selectedHost: h };
                      setRclonePrefs(next);
                      saveRcloneHostPrefs(next);
                    }}
                    className="rounded bg-[#0F0D24] px-1.5 py-0.5 font-mono text-[10px] text-[#C4B5FD] hover:bg-[#8B5CF6]/25"
                  >
                    {wasWebdavHostConnected(rclonePrefs, h) ? `✓ ${h}` : h}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div
            role="radiogroup"
            aria-label="Vault Source"
            className="mt-2 grid grid-cols-1 gap-3 md:grid-cols-3"
          >
            {/* rclone Remote / Local Daemon */}
            <button
              type="button"
              role="radio"
              aria-checked={prefs.vaultSource === 'rclone_daemon'}
              onClick={() => setPrefs((p) => ({ ...p, vaultSource: 'rclone_daemon' }))}
              className={`rounded-xl border p-3 text-left transition-colors ${
                prefs.vaultSource === 'rclone_daemon'
                  ? 'border-[#8B5CF6] bg-[#1E1B4B]'
                  : 'border-[#8B5CF6]/25 bg-[#1E1B4B]/40 hover:border-[#8B5CF6]/60'
              }`}
            >
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#C4B5FD]">
                <Radio className="h-3.5 w-3.5" aria-hidden="true" />
                <span>rclone Remote / Daemon</span>
              </div>
              <p className="mt-1 text-[11px] text-slate-300">
                Probes local loopback daemon; falls back to static-offline when absent.
              </p>
              <div aria-hidden="true" className="mt-2 rounded border border-[#8B5CF6]/30 bg-[#0F0D24] px-2 py-1 font-mono text-[10px] text-emerald-300">
                127.0.0.1:3050 • /api/status
              </div>
            </button>

            {/* Direct File System Folder */}
            <button
              type="button"
              role="radio"
              aria-checked={prefs.vaultSource === 'local_picker'}
              onClick={() => setPrefs((p) => ({ ...p, vaultSource: 'local_picker' }))}
              className={`rounded-xl border p-3 text-left transition-colors ${
                prefs.vaultSource === 'local_picker'
                  ? 'border-[#8B5CF6] bg-[#1E1B4B]'
                  : 'border-[#8B5CF6]/25 bg-[#1E1B4B]/40 hover:border-[#8B5CF6]/60'
              }`}
            >
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#C4B5FD]">
                <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Direct Folder (FSA / SAF)</span>
              </div>
              <p className="mt-1 text-[11px] text-slate-300">
                Direct on-disk editing of .md notes and .yaml sidecars.
              </p>
              <div aria-hidden="true" className="mt-2 rounded border border-[#8B5CF6]/30 bg-[#0F0D24] px-2 py-1 font-mono text-[10px] text-slate-300">
                &lt;chosen-folder&gt;\*.md
              </div>
            </button>

            {/* Local Sandbox Storage */}
            <button
              type="button"
              role="radio"
              aria-checked={prefs.vaultSource === 'local_storage'}
              onClick={() => setPrefs((p) => ({ ...p, vaultSource: 'local_storage' }))}
              className={`rounded-xl border p-3 text-left transition-colors ${
                prefs.vaultSource === 'local_storage'
                  ? 'border-[#8B5CF6] bg-[#1E1B4B]'
                  : 'border-[#8B5CF6]/25 bg-[#1E1B4B]/40 hover:border-[#8B5CF6]/60'
              }`}
            >
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#C4B5FD]">
                <HardDrive className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Local Sandbox (Zero-Cloud)</span>
              </div>
              <p className="mt-1 text-[11px] text-slate-300">
                Self-contained browser storage (anymd-local) with zero external servers.
              </p>
              <div aria-hidden="true" className="mt-2 rounded border border-[#8B5CF6]/30 bg-[#0F0D24] px-2 py-1 font-mono text-[10px] text-[#C4B5FD]">
                vault_id: anymd-local
              </div>
            </button>
          </div>
        </section>

        {/* Modules & Extensions Checklist */}
        <section className="mt-5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[#C4B5FD]">
            3. Modules &amp; Extensions (Vaultr &amp; AnyZip Pre-Installed)
          </h3>
          <div className="mt-2 grid grid-cols-1 gap-2.5 md:grid-cols-3">
            {DEFAULT_ONBOARDING_MODULES.map((mod) => {
              const st = moduleStates[mod.id] ?? {
                enabled: mod.defaultEnabled,
                status: mod.kind === 'preinstalled-local' ? 'Ready (Local)' : 'Disabled',
              };
              return (
                <label
                  key={mod.id}
                  className={`flex cursor-pointer flex-col justify-between rounded-xl border p-3 transition-colors ${
                    st.enabled
                      ? 'border-[#8B5CF6] bg-[#1E1B4B]'
                      : 'border-[#8B5CF6]/25 bg-[#1E1B4B]/40 hover:border-[#8B5CF6]/60'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 text-xs font-semibold text-[#C4B5FD]">
                        <input
                          type="checkbox"
                          checked={mod.locked ? true : st.enabled}
                          disabled={Boolean(mod.locked)}
                          onChange={(e) => {
                            if (mod.locked) return;
                            const checked = e.target.checked;
                            setModuleStates((prev) => ({
                              ...prev,
                              [mod.id]: {
                                enabled: checked,
                                status: checked
                                  ? mod.kind === 'preinstalled-local'
                                    ? 'Ready (Local)'
                                    : 'Offline — queued'
                                  : 'Disabled',
                              },
                            }));
                          }}
                          className="rounded border-[#8B5CF6]/50 bg-[#0F0D24] disabled:opacity-60"
                        />
                        <span>{mod.name}</span>
                      </span>
                      <span className="rounded-full border border-[#8B5CF6]/40 bg-[#0F0D24] px-2 py-0.5 text-[10px] font-mono text-[#C4B5FD]">
                        {mod.badge}
                      </span>
                    </div>
                    <p className="mt-1.5 text-[11px] text-slate-300">{mod.description}</p>
                  </div>
                  <div className="mt-2 flex items-center justify-between text-[10px] font-mono">
                    <span className="text-slate-400">plugin_meta.{mod.namespace}</span>
                    <span className={st.enabled ? 'text-emerald-300' : 'text-slate-400'}>
                      {st.status}
                    </span>
                  </div>
                </label>
              );
            })}
          </div>
        </section>

        {/* Footer Actions */}
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[#8B5CF6]/30 pt-4">
          <button
            type="button"
            onClick={handleDirectToSettings}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#C4B5FD]/50 bg-[#1E1B4B] px-3.5 py-2 text-xs font-semibold text-[#C4B5FD] hover:bg-[#8B5CF6]/20"
          >
            <Settings className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Direct to Settings (Spreadsheet Default)</span>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={Boolean(prefs.dontShowAgain)}
                onChange={(e) => {
                  const next = { ...prefs, dontShowAgain: e.target.checked };
                  setPrefs(next);
                  saveStickyPrefs(ONBOARDING_PREFS_KEY, next);
                }}
                className="h-3.5 w-3.5 rounded border-slate-600 bg-[#0d0b14] text-[#8B5CF6]"
              />
              <span>Don't show again</span>
            </label>
            <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold text-[#C4B5FD]">Estimated Collection Size:</span>
              {(
                [
                  { id: 'under_10k', label: 'Under 10k files' },
                  { id: 'over_10k', label: '10k+ / Extra Large' },
                  { id: 'unknown', label: "I don't know (Recommended)" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={scanStrategy === opt.id}
                  onClick={() => {
                    setScanStrategy(opt.id);
                    saveScanStrategyPreference(opt.id);
                  }}
                  className={`rounded-lg border px-2 py-1 text-[11px] font-semibold ${
                    scanStrategy === opt.id
                      ? 'border-emerald-400 bg-emerald-950/40 text-emerald-200'
                      : 'border-[#8B5CF6]/40 bg-[#0d0b14] text-slate-300 hover:bg-[#151221]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={async () => {
                const mode = resolveScanMode(scanStrategy);
                let sourceFiles = scannedFiles;
                if (mode === 'multi_pass_frontier' && selectedRemote) {
                  const frontier = await runMultiPassFrontierScan(selectedRemote, remoteSubpath);
                  sourceFiles = frontier.files;
                }
                const res = runFullScanAndGenerateSidecars(sourceFiles, selectedRemote || undefined);
                dispatchLoadedFiles(res.nextFiles);
                setFullScanStatus(
                  `Mode: ${mode} · Folders scanned: ${res.foldersScanned} · Vaults registered: ${res.vaultsRegistered} · Sidecars generated: ${res.sidecarsGenerated} ✓`
                );
              }}
              className="rounded-xl border border-emerald-500/50 bg-emerald-950/30 px-3 py-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-950/50"
            >
              Run Full Scan &amp; Generate Sidecars
            </button>
            <button
              type="button"
              onClick={handleSkipForNow}
              className="rounded-xl border border-slate-700 bg-[#0F0D24] px-3 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800"
            >
              Skip for Now
            </button>
            <button
              type="button"
              disabled={applyingModules}
              onClick={handleApplyWorkspace}
              className="rounded-xl bg-[#8B5CF6] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7C3AED] disabled:opacity-50"
            >
              {applyingModules ? 'Applying Modules...' : 'Apply & Open Workspace'}
            </button>
          </div>
          {fullScanStatus && (
            <div role="status" aria-live="polite" className="w-full text-right text-[11px] font-mono text-emerald-300">
              {fullScanStatus}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
