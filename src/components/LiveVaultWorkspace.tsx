import React, { useState, useRef, useEffect, useMemo } from 'react';
import { FolderOpen, FileText, Settings, Sparkles, Archive, Layers, Table, BookOpen, RefreshCw } from 'lucide-react';
import { DatabasePowerBar } from './DatabasePowerBar';
import { FractalShardIndex, createFractalEntry } from '../core/fractalIndex';
import { formatRecordUri } from '../core/recordAddress';
import { AnyMDQueryTranslator, type SortDirection } from '../translators/query_translator';
import {
  listAllViewPresets,
  loadActivePresetId,
  loadUiComplexity,
  saveActivePresetId,
  saveCustomPreset,
  saveUiComplexity,
  type UiComplexityMode,
  type ViewPreset,
} from '../core/viewPresets';
import {
  pickVaultFolder,
  readFilesFromInputList,
  summarizeScannedFiles,
  getFileExtension,
  extractSubfolders,
  applySubfolderScope,
  loadSubfolderMode,
  saveSubfolderMode,
  rescanLastDirectoryHandle,
  getLastSkippedDirs,
  scanSkippedSubfolderHandle,
  linkAltFiletypeFiles,
  runFullScanAndGenerateSidecars,
  getLeafSubfolders,
  groupAndSortSubfolders,
  type SubfolderMode,
  type PickedVaultFile,
} from '../utils/localFilePicker';
import {
  buildDefaultNewFileContent,
  buildFolderTree,
  collectAllFolderPaths,
  extractVaultrTagVirtualFolders,
  filterFilesByVaultrTag,
  filterFolderTree,
  formatVaultrUri,
  loadScanIgnoreDirs,
  normalizeVaultRelPath,
  resetScanIgnoreDirs,
  saveScanIgnoreDirs,
  validateNewVaultFilePath,
  validateNewVaultFolderPath,
  type FolderTreeNode,
  type QuickNewFileKind,
} from '../utils/vaultNavigation';
import {
  atomicCreateVaultFile,
  atomicUpsertVaultFile,
  createVaultFolderOnFsa,
} from '../extensions/atomicFlatFile';
import {
  parseYamlFrontmatter,
  stringifyYamlFrontmatter,
} from '../utils/yamlFrontmatterParser';
import {
  importSqlToAnymdRecords,
  exportAnymdRecordsToSql,
  loadSidecarStorageMode,
  saveSidecarStorageMode,
  resolveThumbnailPlaceholder,
  MR_SAN_SQL_EXPORT_MESSAGE,
  type SidecarStorageMode,
} from '../utils/sqlBridge';
import { loadModuleStates } from '../anymd-core/moduleRegistry';
import { writePluginMeta } from '../anymd-core/pluginMetaStore';
import {
  CORE_SCHEMA_ID,
  PREBUILT_VAULTR_SCHEMAS,
  loadCustomSchemas,
  saveCustomSchema,
  extractSampleFileSchemaFields,
  applySchemaToRecord,
  BUILTIN_FILETYPE_SCHEMAS,
  resolveSchemaForExtension,
  applyFiletypeTemplatesToBatch,
  setSchemaForFolder,
  type AnymdSchemaDefinition,
} from '../anymd-core/schemaRegistry';
import {
  MASSIVE_FILE_THRESHOLD_BYTES,
  DEFAULT_ANYZIP_READY,
} from '../anymd-core/anyzipDock';
import {
  loadStickyPrefs,
  saveStickyPrefs,
  loadVaultAltFiletypeFolders,
  saveVaultAltFiletypeFolder,
  loadLinkedExistingVaults,
  loadActiveLinkedVault,
  saveLinkedExistingVault,
  loadAssetMediumFilter,
  saveAssetMediumFilter,
  type AssetMediumFilter,
} from '../utils/stickyPrefs';
import {
  createPhysicalAssetSidecar,
  groupLinkedEditions,
} from '../plugins/assetManager/entityLinker';
import {
  InMemoryBucketRegistry,
  registerWindowAnymdApi,
  serializeSidecarBucket,
  saveLocalSidecarBucket,
  loadLocalSidecarBucket,
  bucketToPickedVaultFiles,
  patchLocalSidecarBucketItem,
} from '../api/bucketBackend';
import { parseRcloneIndexText } from '../utils/rcloneIndexParser';
import {
  listRcloneRemoteFiles,
  listSingleRcloneFolder,
  runMultiPassFrontierScan,
  verifyFolderCanaries,
  type FolderHealthReport,
  type MultiPassScanProgress,
  listRcloneTopLevelDirs,
  normalizeRemoteName,
  normalizeRemoteSubpath,
  loadActiveRemoteSource,
  saveActiveRemoteSource,
  detectRcloneBridge,
  loadRcloneHostPrefs,
} from '../utils/offlineBridge';
import {
  ONBOARDING_PREFS_KEY,
  DEFAULT_ONBOARDING_PREFS,
  type OnboardingPrefs,
} from './OnboardingModal';
import { WritrWorkspace } from '../extensions/writrWorkspace';
import {
  resolveFileExplorerThumbnail,
  resolveJournalStickerThumbnails,
} from '../plugins/pretentiousBujoBundle.js';

const LazyPretentiousBujoWorkspace = React.lazy(() =>
  import('./PretentiousBujoWorkspace').then((m) => ({ default: m.PretentiousBujoWorkspace }))
);
const LazyExcalidrawLayoutBoard = React.lazy(() => import('../extensions/excalidrawBoard'));
const LazyRnoteBridgePanel = React.lazy(() => import('../extensions/rnoteBridge'));
const LazyRunnerQueuePanel = React.lazy(() => import('../extensions/runnerQueue'));
const LazyFlyingCarpetQaPanel = React.lazy(() => import('../extensions/flyingCarpetQa'));

const CHOSEN_FOLDER_LABEL_KEY = 'anymd_chosen_folder_label_v1';

interface LiveVaultWorkspaceProps {
  files: PickedVaultFile[];
  onOpenOnboarding: () => void;
  onOpenSettings: () => void;
  onFilesLoaded: (files: PickedVaultFile[]) => void;
  requestedTab?: { tab: WorkspaceTab; nonce: number } | null;
  onActiveTabChange?: (tab: WorkspaceTab) => void;
}

export type WorkspaceTab =
  | 'vault'
  | 'writr'
  | 'bujo'
  | 'excalidraw'
  | 'rnote'
  | 'runner'
  | 'carpet'
  | 'vaultr'
  | 'anyzip'
  | 'kittlibr';

type VaultNavScope =
  | { kind: 'all' }
  | { kind: 'folder'; path: string }
  | { kind: 'tag'; tag: string };

export const LiveVaultWorkspace: React.FC<LiveVaultWorkspaceProps> = ({
  files,
  onOpenOnboarding,
  onOpenSettings,
  onFilesLoaded,
  requestedTab,
  onActiveTabChange,
}) => {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('vault');
  const [selectedPath, setSelectedPath] = useState<string | null>(
    files[0]?.relativePath ?? null
  );
  const [vaultrPreview, setVaultrPreview] = useState<string | null>(null);
  const [chosenFolderLabel, setChosenFolderLabel] = useState<string>(() =>
    loadStickyPrefs<string>(CHOSEN_FOLDER_LABEL_KEY, '')
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [extFilter, setExtFilter] = useState('all');
  const [uiComplexity, setUiComplexity] = useState<UiComplexityMode>(() => loadUiComplexity());
  const [viewPresets, setViewPresets] = useState<ViewPreset[]>(() => listAllViewPresets());
  const [activePresetId, setActivePresetId] = useState<string>(() => loadActivePresetId());
  const [powerQuery, setPowerQuery] = useState('');
  const [sortField, setSortField] = useState('title');
  const [sortDirection, setSortDirection] = useState<SortDirection>('ASC');
  const [sqlBanner, setSqlBanner] = useState<string | null>(null);
  const [sidecarMode, setSidecarMode] = useState<SidecarStorageMode>(() =>
    loadSidecarStorageMode()
  );
  const [editTitle, setEditTitle] = useState('');
  const [editStatus, setEditStatus] = useState('');
  const [editTags, setEditTags] = useState('');
  const [editBody, setEditBody] = useState('');
  const [isDirty, setIsDirty] = useState(false);
  const [saveToast, setSaveToast] = useState<string | null>(null);
  const [customSchemaToast, setCustomSchemaToast] = useState<string | null>(null);
  const [, setPrefsVersion] = useState(0);
  const [vaultrNoticeDismissed, setVaultrNoticeDismissed] = useState(false);
  const [customSchemas, setCustomSchemas] = useState<AnymdSchemaDefinition[]>(() =>
    loadCustomSchemas()
  );
  const [sampleFilePath, setSampleFilePath] = useState<string>(
    files[0]?.relativePath ?? ''
  );
  const [customSchemaId, setCustomSchemaId] = useState('vaultr/custom_schema');
  const [subfolderMode, setSubfolderMode] = useState<SubfolderMode>(() =>
    loadSubfolderMode()
  );
  const [selectedSubfolder, setSelectedSubfolder] = useState<string>('all');
  const [navScope, setNavScope] = useState<VaultNavScope>({ kind: 'all' });
  const [scanIgnoreDirs, setScanIgnoreDirs] = useState<string[]>(() => loadScanIgnoreDirs());
  const [newIgnoreInput, setNewIgnoreInput] = useState('');
  const [skippedDirs, setSkippedDirs] = useState<string[]>(() => getLastSkippedDirs());
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(() => new Set());
  const [createdFolders, setCreatedFolders] = useState<string[]>([]);
  const [writrInitialPath, setWritrInitialPath] = useState<string | null>(null);
  const [explorerCreateMode, setExplorerCreateMode] = useState<'none' | 'file' | 'folder'>('none');
  const [newFileDir, setNewFileDir] = useState<string>('');
  const [newFileKind, setNewFileKind] = useState<QuickNewFileKind>('md');
  const [newFileName, setNewFileName] = useState<string>('');
  const [newFileTags, setNewFileTags] = useState<string>('');
  const [newFileConfirmOverwrite, setNewFileConfirmOverwrite] = useState(false);
  const [newFolderParent, setNewFolderParent] = useState<string>('');
  const [newFolderName, setNewFolderName] = useState<string>('');
  const [explorerCreateError, setExplorerCreateError] = useState<string | null>(null);
  const [altFoldersMap, setAltFoldersMap] = useState<Record<string, string>>(() =>
    loadVaultAltFiletypeFolders()
  );
  const [isAltPickerOpen, setIsAltPickerOpen] = useState(false);
  const [linkedVaults, setLinkedVaults] = useState<string[]>(() => loadLinkedExistingVaults());
  const [activeLinkedVault, setActiveLinkedVault] = useState<string>(() => loadActiveLinkedVault());
  const [isLinkVaultOpen, setIsLinkVaultOpen] = useState(false);
  const [isImportMenuOpen, setIsImportMenuOpen] = useState(false);
  const [isRcloneCsvOpen, setIsRcloneCsvOpen] = useState(false);
  const [rclonePasteText, setRclonePasteText] = useState('');
  const [subfolderDrawerExpanded, setSubfolderDrawerExpanded] = useState<boolean | null>(null);
  const [subfolderFilter, setSubfolderFilter] = useState('');
  const [subfoldersGrouped, setSubfoldersGrouped] = useState(false);
  const [folderHealthReports, setFolderHealthReports] = useState<FolderHealthReport[]>([]);
  const rcloneCsvInputRef = useRef<HTMLInputElement>(null);
  const [isVaultDropdownOpen, setIsVaultDropdownOpen] = useState(false);
  const [scanStatusBanner, setScanStatusBanner] = useState<string | null>(null);
  const [bulkSidecarBanner, setBulkSidecarBanner] = useState<string | null>(null);
  const [isTemplateBuilderOpen, setIsTemplateBuilderOpen] = useState(false);
  const [extSchemaOverrides, setExtSchemaOverrides] = useState<Record<string, string>>({});
  const [previewExt, setPreviewExt] = useState<string>('.epub');
  const [folderBatchSchema, setFolderBatchSchema] = useState<string>(CORE_SCHEMA_ID);
  const [isDeepScanning, setIsDeepScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState<MultiPassScanProgress | null>(null);
  const [primaryReturnPath, setPrimaryReturnPath] = useState<string | null>(null);
  const [assetMedium, setAssetMedium] = useState<AssetMediumFilter>(() => loadAssetMediumFilter());
  const [physTitle, setPhysTitle] = useState('');
  const [physLocation, setPhysLocation] = useState('');
  const [physEdition, setPhysEdition] = useState('');
  const [physCatalog, setPhysCatalog] = useState('');
  const [linkVaultInput, setLinkVaultInput] = useState('');
  const dbImportInputRef = useRef<HTMLInputElement>(null);
  const vaultDropdownRef = useRef<HTMLDivElement>(null);
  const scannedFolderPathsRef = useRef<Set<string>>(new Set());

  const handleSelectSubfolder = async (dir: string) => {
    setSelectedSubfolder(dir);
    setNavScope(dir === 'all' ? { kind: 'all' } : { kind: 'folder', path: dir });
    setWritrInitialPath(null);
    if (dir === 'all' || scannedFolderPathsRef.current.has(dir)) return;
    const currentRemote = loadActiveRemoteSource();
    const remoteName =
      currentRemote?.remote ||
      (chosenFolderLabel.includes(':') ? chosenFolderLabel.split(':')[0] + ':' : '');
    if (!remoteName) return;
    scannedFolderPathsRef.current.add(dir);
    try {
      const { files: subFiles } = await listSingleRcloneFolder(remoteName, dir);
      if (subFiles.length > 0) {
        const seen = new Set(files.map((f) => f.relativePath));
        const merged = [...files, ...subFiles.filter((f) => !seen.has(f.relativePath))];
        handleLoaded(merged);
      }
    } catch {
      // Keep cached view if remote folder fetch fails
    }
  };
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isVaultLoadModalOpen, setIsVaultLoadModalOpen] = useState(false);
  const [sourceTab, setSourceTab] = useState<'local' | 'cloud'>('local');
  const [lostHandleWarning, setLostHandleWarning] = useState<string | null>(null);
  const [modalRemotes, setModalRemotes] = useState<string[]>([]);
  const [modalSelectedRemote, setModalSelectedRemote] = useState('');
  const [modalSubpath, setModalSubpath] = useState('');
  const [modalTopLevelDirs, setModalTopLevelDirs] = useState<string[]>([]);
  const [modalLoadingDirs, setModalLoadingDirs] = useState(false);
  const [modalSaving, setModalSaving] = useState(false);
  const [modalLoadStatus, setModalLoadStatus] = useState<string | null>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const sqlInputRef = useRef<HTMLInputElement>(null);

  const moduleStates = loadModuleStates();
  const isVaultrEnabled = Boolean(moduleStates.vaultr?.enabled);
  const isAnyZipEnabled = Boolean(moduleStates.anyzip?.enabled);
  const isKittlibrEnabled = Boolean(moduleStates.kittlibr?.enabled);
  const isExcalidrawEnabled = Boolean(moduleStates['excalidraw-board']?.enabled);
  const isRnoteEnabled = Boolean(moduleStates['rnote-bridge']?.enabled);
  const isRunnerEnabled = Boolean(moduleStates['runner-queue']?.enabled);
  const isCarpetEnabled = Boolean(moduleStates['flying-carpet-qa']?.enabled);
  const onboardingPrefs = loadStickyPrefs<OnboardingPrefs>(
    ONBOARDING_PREFS_KEY,
    DEFAULT_ONBOARDING_PREFS
  );
  const showResumeOnboarding = Boolean(onboardingPrefs.skipped) && !onboardingPrefs.completed;

  const activeRemote = loadActiveRemoteSource();
  const mergedDirs = useMemo(
    () => Array.from(new Set([...(activeRemote?.dirs ?? []), ...createdFolders])),
    [activeRemote?.dirs, createdFolders]
  );
  const subfolders = extractSubfolders(files, mergedDirs);
  const effectiveSkippedDirs = useMemo(
    () =>
      Array.from(
        new Set([...skippedDirs, ...(activeRemote?.ignoredDirs ?? [])].filter(Boolean))
      ).sort(),
    [skippedDirs, activeRemote?.ignoredDirs]
  );
  const folderTree = useMemo(
    () => buildFolderTree(files, mergedDirs, effectiveSkippedDirs),
    [files, mergedDirs, effectiveSkippedDirs]
  );
  const tagVirtualFolders = useMemo(() => extractVaultrTagVirtualFolders(files), [files]);

  const vaultKey = navScope.kind === 'folder' ? navScope.path : selectedSubfolder !== 'all' ? selectedSubfolder : 'root';
  const linkedAltFolder = altFoldersMap[vaultKey] ?? '';
  const rawScopedFiles =
    navScope.kind === 'tag'
      ? filterFilesByVaultrTag(files, navScope.tag, tagVirtualFolders)
      : applySubfolderScope(
          files,
          navScope.kind === 'folder' ? navScope.path : selectedSubfolder,
          subfolderMode,
          chosenFolderLabel,
          linkedAltFolder
        );
  const scopedFiles = rawScopedFiles.filter((f) => {
    if (assetMedium === 'all') return true;
    const isPhysical =
      /asset_medium:\s*["']?physical["']?/i.test(f.content || '') ||
      (f.relativePath || '').startsWith('physical/');
    return assetMedium === 'physical' ? isPhysical : !isPhysical;
  });
  const linkedAltMap = linkedAltFolder
    ? linkAltFiletypeFiles(scopedFiles, files, linkedAltFolder)
    : new Map<string, string[]>();
  const selectedFile =
    scopedFiles.find((f) => f.relativePath === selectedPath) ??
    files.find((f) => f.relativePath === selectedPath) ??
    scopedFiles[0] ??
    null;

  useEffect(() => {
    if (requestedTab) {
      setActiveTab(requestedTab.tab);
    }
  }, [requestedTab]);

  useEffect(() => {
    onActiveTabChange?.(activeTab);
  }, [activeTab, onActiveTabChange]);

  useEffect(() => {
    const openWritr = () => setActiveTab('writr');
    window.addEventListener('anymd:open-writr', openWritr);
    return () => window.removeEventListener('anymd:open-writr', openWritr);
  }, []);

  // Auto-expand a single outer wrapper folder (e.g. `meow-vault`) so children like `No-kun` show immediately
  useEffect(() => {
    if (folderTree.length === 1 && folderTree[0].children.length > 0) {
      const rootPath = folderTree[0].path;
      setExpandedFolders((prev) => {
        if (prev.has(rootPath)) return prev;
        const next = new Set(prev);
        next.add(rootPath);
        return next;
      });
    }
  }, [folderTree]);

  useEffect(() => {
    const onPrefsUpdated = () => {
      setSidecarMode(loadSidecarStorageMode());
      setSubfolderMode(loadSubfolderMode());
      setCustomSchemas(loadCustomSchemas());
      setPrefsVersion((v) => v + 1);
    };
    window.addEventListener('anymd:prefs-updated', onPrefsUpdated);
    return () => window.removeEventListener('anymd:prefs-updated', onPrefsUpdated);
  }, []);

  useEffect(() => {
    if (!isVaultDropdownOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsVaultDropdownOpen(false);
    };
    const onMouseDown = (e: MouseEvent) => {
      if (vaultDropdownRef.current && !vaultDropdownRef.current.contains(e.target as Node)) {
        setIsVaultDropdownOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mousedown', onMouseDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mousedown', onMouseDown);
    };
  }, [isVaultDropdownOpen]);

  useEffect(() => {
    const registry = new InMemoryBucketRegistry();
    const vid = chosenFolderLabel || 'active-vault';
    const bucket = registry.setVaultFiles(vid, files);
    registerWindowAnymdApi(registry);
    if (files.length > 0) {
      saveLocalSidecarBucket(vid, bucket);
    }
    if (typeof window !== 'undefined' && files.length > 0) {
      void fetch(`/api/v1/vaults/${encodeURIComponent(vid)}/bucket`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: serializeSidecarBucket(bucket, 'json'),
      }).catch(() => {});
    }
  }, [files, chosenFolderLabel]);

  useEffect(() => {
    if (!isVaultLoadModalOpen) return;
    const saved = loadActiveRemoteSource();
    if (!saved?.remote) return;
    const fsName = normalizeRemoteName(saved.remote);
    setModalSelectedRemote(fsName);
    setModalSubpath(saved.subpath ?? '');
    setModalLoadingDirs(true);
    listRcloneTopLevelDirs(fsName)
      .then((dirs) => setModalTopLevelDirs(dirs))
      .catch(() => {})
      .finally(() => setModalLoadingDirs(false));
  }, [isVaultLoadModalOpen]);

  useEffect(() => {
    if (!selectedFile) return;
    const { metadata, body } = parseYamlFrontmatter(selectedFile.content || '');
    setEditTitle(String(metadata.title ?? selectedFile.name));
    setEditStatus(String(metadata.status ?? 'active'));
    setEditTags(
      Array.isArray(metadata.tags) ? metadata.tags.map(String).join(', ') : ''
    );
    setEditBody(body);
    setIsDirty(false);
  }, [selectedFile?.relativePath]);

  const queryTranslator = useMemo(() => new AnyMDQueryTranslator(), []);

  const fractalStats = useMemo(() => {
    if (scopedFiles.length === 0) return null;
    const idx = new FractalShardIndex({ splitThreshold: 64 });
    idx.rebuild(
      scopedFiles.map((f) =>
        createFractalEntry({
          id: f.relativePath,
          relPath: f.relativePath,
          mtimeMs: f.lastModified || 0,
          sizeBytes: f.size || 0,
          primaryTag: f.ext || getFileExtension(f.name) || 'file',
        })
      )
    );
    return idx.getStats();
  }, [scopedFiles]);

  const { filteredFiles, powerQueryError } = useMemo(() => {
    const base = scopedFiles.filter((f) => {
      const ext = f.ext || getFileExtension(f.name);
      if (extFilter !== 'all' && ext !== extFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          f.name.toLowerCase().includes(q) ||
          f.relativePath.toLowerCase().includes(q)
        );
      }
      return true;
    });

    const trimmedPower = powerQuery.trim();
    const recordRows = base.map((f) => {
      const parsed = parseYamlFrontmatter(f.content || '');
      return {
        __file: f,
        name: f.name,
        title: String(parsed.metadata.title ?? f.name),
        status: String(parsed.metadata.status ?? 'active'),
        tags: Array.isArray(parsed.metadata.tags) ? parsed.metadata.tags.map(String) : [],
        ext: f.ext || getFileExtension(f.name),
        relativePath: f.relativePath,
        sizeBytes: f.size || 0,
        lastModified: f.lastModified || 0,
        isAnymdDb: Boolean(f.isAnymdDb),
      };
    });

    const fullQuery = trimmedPower
      ? /order\s+by/i.test(trimmedPower)
        ? trimmedPower
        : `${trimmedPower} ORDER BY ${sortField} ${sortDirection}`
      : `ORDER BY ${sortField} ${sortDirection}`;

    try {
      const result = queryTranslator.queryRecords(recordRows, fullQuery);
      return {
        filteredFiles: result.rows.map((r) => r.__file as PickedVaultFile).filter(Boolean),
        powerQueryError: null as string | null,
      };
    } catch (err) {
      return {
        filteredFiles: base,
        powerQueryError: err instanceof Error ? err.message : 'Invalid query',
      };
    }
  }, [scopedFiles, extFilter, searchQuery, powerQuery, sortField, sortDirection, queryTranslator]);

  const selectedRecordUri = selectedFile
    ? formatRecordUri({
        vault: chosenFolderLabel || 'local',
        relPath: selectedFile.relativePath,
      })
    : null;

  const selectFileForEdit = (file: PickedVaultFile) => {
    setSelectedPath(file.relativePath);
    const { metadata, body } = parseYamlFrontmatter(file.content || '');
    setEditTitle(String(metadata.title ?? file.name));
    setEditStatus(String(metadata.status ?? 'active'));
    setEditTags(
      Array.isArray(metadata.tags) ? metadata.tags.map(String).join(', ') : ''
    );
    setEditBody(body);
    setIsDirty(false);
    setSaveToast(null);
  };

  const handleSaveSelectedFile = async () => {
    if (!selectedFile) return;
    const { metadata } = parseYamlFrontmatter(selectedFile.content || '');
    const nextMeta = {
      ...metadata,
      title: editTitle.trim() || selectedFile.name,
      status: editStatus.trim() || 'active',
      tags: editTags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
    };
    const nextContent = stringifyYamlFrontmatter(nextMeta, editBody);
    const res = await atomicUpsertVaultFile(files, selectedFile.relativePath, nextContent, {
      reason: 'vault_editor_save',
    });
    const savedEntry = res.nextFiles.find(
      (f) =>
        normalizeVaultRelPath(f.relativePath).toLowerCase() ===
        normalizeVaultRelPath(selectedFile.relativePath).toLowerCase()
    );
    if (savedEntry) {
      patchLocalSidecarBucketItem(chosenFolderLabel || 'active-vault', {
        ...savedEntry,
        isAnymdDb: true,
      });
    }
    onFilesLoaded(res.nextFiles);
    setIsDirty(false);
    setSaveToast(res.bakPath ? 'Saved (.bak snapshot created) ✓' : 'Saved ✓');
  };

  const handleRefreshVault = async () => {
    setIsRefreshing(true);
    try {
      const currentRemote = loadActiveRemoteSource();
      if (currentRemote?.remote) {
        const fresh = await listRcloneRemoteFiles(
          currentRemote.remote,
          currentRemote.subpath
        );
        setLostHandleWarning(null);
        onFilesLoaded(fresh);
      } else {
        const rescanned = await rescanLastDirectoryHandle();
        if (rescanned !== null) {
          setLostHandleWarning(null);
          handleLoaded(rescanned, undefined, { skippedDirs: getLastSkippedDirs() });
        } else {
          try {
            localStorage.setItem('anymd_last_picked_files_v1', JSON.stringify(files));
          } catch {
            // Ignore storage quota errors
          }
          setLostHandleWarning(
            'Directory handle was lost (e.g. after reload). Your current vault state is saved — reconnect via rclone or Local Folder below.'
          );
          setIsVaultLoadModalOpen(true);
        }
      }
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleExportSql = () => {
    const sql = exportAnymdRecordsToSql(files);
    setSqlBanner(`😢 ${MR_SAN_SQL_EXPORT_MESSAGE}`);
    if (typeof document !== 'undefined') {
      const blob = new Blob([sql], { type: 'application/sql' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'anymd-export.sql';
      a.click();
      URL.revokeObjectURL(url);
    }
  };

  const sidecarFiles = files.filter((f) => /\.(ya?ml)$/i.test(f.name));
  const markdownFiles = files.filter((f) => /\.(md|markdown|txt)$/i.test(f.name));
  const scanSummary = summarizeScannedFiles(scopedFiles);
  const hasMassiveCandidate = files.some(
    (f) => (f.size ?? 0) >= MASSIVE_FILE_THRESHOLD_BYTES
  );
  const journalStickers = useMemo(
    () =>
      resolveJournalStickerThumbnails(files, {
        rcloneRemote: activeRemote?.remote,
      }),
    [files, activeRemote?.remote]
  );

  const handleLoaded = (
    next: PickedVaultFile[],
    explicitLabel?: string,
    meta?: { skippedDirs?: string[] }
  ) => {
    if (meta?.skippedDirs) {
      setSkippedDirs(meta.skippedDirs);
    }
    if (next.length > 0) {
      setSelectedPath((prev) =>
        prev && next.some((f) => f.relativePath === prev) ? prev : next[0].relativePath
      );
      if (explicitLabel && explicitLabel.trim()) {
        const cleanLabel = explicitLabel.trim();
        if (cleanLabel !== chosenFolderLabel) {
          setNavScope({ kind: 'all' });
          setSelectedSubfolder('all');
          setCreatedFolders([]);
          setWritrInitialPath(null);
        }
        setChosenFolderLabel(cleanLabel);
        saveStickyPrefs(CHOSEN_FOLDER_LABEL_KEY, cleanLabel);
      } else {
        const roots = new Set<string>();
        let hasSlash = false;
        for (const f of next) {
          const norm = normalizeVaultRelPath(f.relativePath);
          const idx = norm.indexOf('/');
          if (idx > 0) {
            hasSlash = true;
            roots.add(norm.slice(0, idx));
          }
        }
        if (hasSlash && roots.size === 1) {
          const sharedRoot = Array.from(roots)[0];
          setChosenFolderLabel(sharedRoot);
          saveStickyPrefs(CHOSEN_FOLDER_LABEL_KEY, sharedRoot);
        }
      }
    }
    onFilesLoaded(next);
  };

  const handleWritrFilesChange = (next: PickedVaultFile[]) => {
    onFilesLoaded(next);
  };

  const expandAncestorPaths = (targetPath: string, includeSelf = false) => {
    const clean = normalizeVaultRelPath(targetPath);
    if (!clean) return;
    const parts = clean.split('/').filter(Boolean);
    const limit = includeSelf ? parts.length : Math.max(0, parts.length - 1);
    if (limit === 0) return;
    setExpandedFolders((prev) => {
      const next = new Set(prev);
      for (let i = 1; i <= limit; i += 1) {
        next.add(parts.slice(0, i).join('/'));
      }
      return next;
    });
  };

  const openNewFileCreator = (dir?: string) => {
    const resolvedDir =
      dir !== undefined
        ? normalizeVaultRelPath(dir)
        : navScope.kind === 'folder'
          ? navScope.path
          : '';
    setNewFileDir(resolvedDir);
    setNewFileKind('md');
    setNewFileName('');
    setNewFileTags(navScope.kind === 'tag' ? navScope.tag : '');
    setNewFileConfirmOverwrite(false);
    setExplorerCreateError(null);
    setExplorerCreateMode('file');
  };

  const openNewFolderCreator = (parentDir?: string) => {
    const resolvedParent =
      parentDir !== undefined
        ? normalizeVaultRelPath(parentDir)
        : navScope.kind === 'folder'
          ? navScope.path
          : '';
    setNewFolderParent(resolvedParent);
    setNewFolderName('');
    setExplorerCreateError(null);
    setExplorerCreateMode('folder');
  };

  const handleSubmitNewFile = async (openInWritr: boolean) => {
    const validation = validateNewVaultFilePath({
      rawName: newFileName,
      targetDir: newFileDir,
      kind: newFileKind,
      existingFiles: files,
    });
    if (!validation.ok) {
      setExplorerCreateError(validation.error || 'Invalid file name.');
      return;
    }
    if (validation.exists && !newFileConfirmOverwrite) {
      setExplorerCreateError(
        `File already exists: "${validation.relativePath}". Check overwrite confirmation to replace it (a .bak snapshot will be saved).`
      );
      return;
    }

    const tags = newFileTags
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    const content = buildDefaultNewFileContent(validation.relativePath, { tags });
    const res = await atomicCreateVaultFile(files, validation.relativePath, content, {
      allowOverwrite: newFileConfirmOverwrite,
      reason: 'vault_explorer_new_file',
    });
    if (!res.ok) {
      setExplorerCreateError(res.error);
      return;
    }

    expandAncestorPaths(res.write.path, false);
    onFilesLoaded(res.write.nextFiles);
    const createdEntry = res.write.nextFiles.find(
      (f) =>
        normalizeVaultRelPath(f.relativePath).toLowerCase() ===
        normalizeVaultRelPath(res.write.path).toLowerCase()
    );
    if (createdEntry) {
      selectFileForEdit(createdEntry);
    }

    const targetDirClean = normalizeVaultRelPath(newFileDir);
    setExplorerCreateMode('none');
    setNewFileName('');
    setNewFileConfirmOverwrite(false);
    setExplorerCreateError(null);
    setScanStatusBanner(
      `✨ Created ${res.write.path}${res.write.bakPath ? ' (.bak snapshot saved)' : ''}.`
    );

    if (openInWritr) {
      if (targetDirClean) {
        setNavScope({ kind: 'folder', path: targetDirClean });
        setSelectedSubfolder(targetDirClean);
      } else {
        setNavScope({ kind: 'all' });
        setSelectedSubfolder('all');
      }
      setWritrInitialPath(res.write.path);
      setActiveTab('writr');
    }
  };

  const handleSubmitNewFolder = async () => {
    const validation = validateNewVaultFolderPath({
      rawName: newFolderName,
      parentDir: newFolderParent,
      existingFolders: subfolders,
    });
    if (!validation.ok) {
      setExplorerCreateError(validation.error || 'Invalid folder name.');
      return;
    }
    if (validation.exists) {
      setExplorerCreateError(`Folder already exists: "${validation.folderPath}".`);
      return;
    }

    const res = await createVaultFolderOnFsa(validation.folderPath);
    setCreatedFolders((prev) =>
      prev.includes(res.folderPath) ? prev : [...prev, res.folderPath]
    );
    expandAncestorPaths(res.folderPath, true);
    setNavScope({ kind: 'folder', path: res.folderPath });
    setSelectedSubfolder(res.folderPath);
    setExplorerCreateMode('none');
    setNewFolderName('');
    setExplorerCreateError(null);
    setScanStatusBanner(
      res.createdOnFsa
        ? `📁 Created folder ${res.folderPath} on disk.`
        : `📁 Added folder ${res.folderPath} to Vault Explorer (virtual mode until folder handle is attached).`
    );
  };

  const handleIncludeIgnoredDir = async (dirPath: string) => {
    const cleanDir = normalizeVaultRelPath(dirPath);
    if (!cleanDir) return;
    const baseSeg = cleanDir.split('/').pop() || cleanDir;
    const nextIgnores = saveScanIgnoreDirs(
      scanIgnoreDirs.filter(
        (d) =>
          d.toLowerCase() !== cleanDir.toLowerCase() &&
          d.toLowerCase() !== baseSeg.toLowerCase()
      )
    );
    setScanIgnoreDirs(nextIgnores);

    const fsaFiles = await scanSkippedSubfolderHandle(cleanDir);
    if (fsaFiles && fsaFiles.length > 0) {
      const seen = new Set(files.map((f) => normalizeVaultRelPath(f.relativePath).toLowerCase()));
      const merged = [
        ...files,
        ...fsaFiles.filter((f) => !seen.has(normalizeVaultRelPath(f.relativePath).toLowerCase())),
      ];
      setSkippedDirs(getLastSkippedDirs());
      handleLoaded(merged, chosenFolderLabel || undefined);
      setScanStatusBanner(`Included & scanned ${cleanDir} (${fsaFiles.length} file(s)) ✓`);
      return;
    }

    const currentRemote = loadActiveRemoteSource();
    const remoteName =
      currentRemote?.remote ||
      (chosenFolderLabel.includes(':') ? chosenFolderLabel.split(':')[0] + ':' : '');
    if (remoteName) {
      try {
        const { files: subFiles } = await listSingleRcloneFolder(remoteName, cleanDir);
        const seen = new Set(files.map((f) => normalizeVaultRelPath(f.relativePath).toLowerCase()));
        const merged = [
          ...files,
          ...subFiles.filter((f) => !seen.has(normalizeVaultRelPath(f.relativePath).toLowerCase())),
        ];
        setSkippedDirs((prev) =>
          prev.filter((d) => normalizeVaultRelPath(d).toLowerCase() !== cleanDir.toLowerCase())
        );
        handleLoaded(merged, chosenFolderLabel || undefined);
        setScanStatusBanner(`Included & scanned ${cleanDir} (${subFiles.length} file(s)) ✓`);
        return;
      } catch {
        // Keep ignore-list update even if remote fetch fails
      }
    }

    setSkippedDirs((prev) =>
      prev.filter((d) => normalizeVaultRelPath(d).toLowerCase() !== cleanDir.toLowerCase())
    );
    setScanStatusBanner(`Removed ${cleanDir} from scan ignore list — re-scan to load its files ✓`);
  };

  return (
    <div className="min-h-screen bg-[#020617] text-slate-100 flex flex-col">
      {/* Top Bar */}
      <header className="writr-no-print sticky top-0 z-30 flex w-full max-w-full flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-[#8B5CF6]/30 bg-[#0F0D24] px-4 py-2.5">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <span className="shrink-0 text-base font-bold text-[#C4B5FD]">anyMD</span>
          <div ref={vaultDropdownRef} className="relative shrink-0">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={isVaultDropdownOpen}
              onClick={() => setIsVaultDropdownOpen((o) => !o)}
              className="max-w-[220px] truncate rounded-full border border-[#8B5CF6]/40 bg-[#1E1B4B] px-2.5 py-0.5 font-mono text-xs text-emerald-300 hover:bg-[#8B5CF6]/20"
            >
              {chosenFolderLabel ? `${chosenFolderLabel} · ` : ''}
              {files.length} live file{files.length === 1 ? '' : 's'} ▾
            </button>
            {isVaultDropdownOpen && (
              <div
                role="menu"
                aria-label="Vault Switcher"
                className="absolute left-0 top-full z-50 mt-1.5 w-64 rounded-xl border border-[#8B5CF6]/50 bg-[#0d0b14] p-2 text-xs text-slate-200 shadow-2xl"
              >
                <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Vaults
                </div>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => setIsVaultDropdownOpen(false)}
                  className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left font-mono text-[11px] text-emerald-300 hover:bg-[#151221]"
                >
                  <span>{chosenFolderLabel || 'Unassigned Vault (No Folder Selected)'}</span>
                  <span>✓</span>
                </button>
                {linkedVaults
                  .filter((v) => v !== chosenFolderLabel)
                  .map((v) => (
                    <button
                      key={v}
                      type="button"
                      role="menuitem"
                      onClick={async () => {
                        const res = saveLinkedExistingVault(v);
                        setActiveLinkedVault(res.active);
                        setLinkedVaults(res.recent);
                        setChosenFolderLabel(v);
                        setIsVaultDropdownOpen(false);
                        const cachedBucket = loadLocalSidecarBucket(v);
                        if (cachedBucket) {
                          handleLoaded(bucketToPickedVaultFiles(cachedBucket));
                          return;
                        }
                        if (v.includes(':')) {
                          const [rPart, ...rest] = v.split(':');
                          const fsName = normalizeRemoteName(rPart);
                          const sub = normalizeRemoteSubpath(rest.join(':'));
                          setSelectedSubfolder(sub || 'all');
                          saveActiveRemoteSource({ remote: fsName, subpath: sub });
                          try {
                            const fresh = await listRcloneRemoteFiles(fsName, sub);
                            if (fresh.length > 0) handleLoaded(fresh);
                          } catch {
                            // Keep linked vault selection even if offline
                          }
                        }
                      }}
                      className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left font-mono text-[11px] text-[#C4B5FD] hover:bg-[#151221]"
                    >
                      <span className="truncate">{v}</span>
                    </button>
                  ))}
                <div className="my-1.5 border-t border-[#8B5CF6]/20" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setSourceTab('cloud');
                    setIsVaultDropdownOpen(false);
                    setIsVaultLoadModalOpen(true);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[11px] font-semibold text-[#C4B5FD] hover:bg-[#151221]"
                >
                  <span>Add from Cloud</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={async () => {
                    setSourceTab('local');
                    setIsVaultDropdownOpen(false);
                    const res = await pickVaultFolder(folderInputRef.current);
                    if (res.mode === 'fsa') {
                      handleLoaded(res.files, res.rootName, { skippedDirs: res.skippedDirs });
                    }
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[11px] font-semibold text-[#C4B5FD] hover:bg-[#151221]"
                >
                  <span>Add from Local</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsVaultDropdownOpen(false);
                    setIsVaultLoadModalOpen(true);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[11px] font-semibold text-[#C4B5FD] hover:bg-[#151221]"
                >
                  <span>+ Name / Create Vault</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsVaultDropdownOpen(false);
                    window.dispatchEvent(new CustomEvent('anymd:open-sandbox-builder'));
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[11px] font-semibold text-emerald-300 hover:bg-[#151221]"
                >
                  <span>Sandbox Builder</span>
                </button>
              </div>
            )}
          </div>
          <nav aria-label="Workspace Modules" className="flex min-w-0 flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setActiveTab('vault')}
              className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold ${
                activeTab === 'vault'
                  ? 'bg-[#8B5CF6] text-white'
                  : 'bg-[#1E1B4B]/60 text-[#C4B5FD] hover:bg-[#8B5CF6]/20'
              }`}
            >
              <Table className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Vault</span>
            </button>
            <button
              type="button"
              data-testid="nav-writr-launcher"
              aria-current={activeTab === 'writr' ? 'page' : undefined}
              onClick={() => setActiveTab('writr')}
              className={`inline-flex shrink-0 items-center gap-1 rounded-none border-2 border-black px-2.5 py-1 font-mono text-xs font-bold shadow-[2px_2px_0px_#000] transition-colors ${
                activeTab === 'writr'
                  ? 'bg-[#FFFBEB] text-black'
                  : 'bg-[#E6E6FA] text-black hover:bg-[#FFFBEB]'
              }`}
            >
              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
              <span>writr / Jrnlr</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('bujo')}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold ${
                activeTab === 'bujo'
                  ? 'bg-[#8B5CF6] text-white'
                  : 'bg-[#1E1B4B]/60 text-[#C4B5FD] hover:bg-[#8B5CF6]/20'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Journal / Bujo</span>
            </button>
            {isExcalidrawEnabled && (
              <button
                type="button"
                onClick={() => setActiveTab('excalidraw')}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold ${
                  activeTab === 'excalidraw'
                    ? 'bg-[#8B5CF6] text-white'
                    : 'bg-[#1E1B4B]/60 text-[#C4B5FD] hover:bg-[#8B5CF6]/20'
                }`}
              >
                <span>Layout Board</span>
              </button>
            )}
            {isRnoteEnabled && (
              <button
                type="button"
                onClick={() => setActiveTab('rnote')}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold ${
                  activeTab === 'rnote'
                    ? 'bg-[#8B5CF6] text-white'
                    : 'bg-[#1E1B4B]/60 text-[#C4B5FD] hover:bg-[#8B5CF6]/20'
                }`}
              >
                <span>Rnote Bridge</span>
              </button>
            )}
            {isRunnerEnabled && (
              <button
                type="button"
                onClick={() => setActiveTab('runner')}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold ${
                  activeTab === 'runner'
                    ? 'bg-[#8B5CF6] text-white'
                    : 'bg-[#1E1B4B]/60 text-[#C4B5FD] hover:bg-[#8B5CF6]/20'
                }`}
              >
                <span>Runner Queue</span>
              </button>
            )}
            {isCarpetEnabled && (
              <button
                type="button"
                onClick={() => setActiveTab('carpet')}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold ${
                  activeTab === 'carpet'
                    ? 'bg-[#8B5CF6] text-white'
                    : 'bg-[#1E1B4B]/60 text-[#C4B5FD] hover:bg-[#8B5CF6]/20'
                }`}
              >
                <span>Flying Carpet</span>
              </button>
            )}
            {isVaultrEnabled && (
              <button
                type="button"
                onClick={() => setActiveTab('vaultr')}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold ${
                  activeTab === 'vaultr'
                    ? 'bg-[#8B5CF6] text-white'
                    : 'bg-[#1E1B4B]/60 text-[#C4B5FD] hover:bg-[#8B5CF6]/20'
                }`}
              >
                <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Vaultr</span>
              </button>
            )}
            {isAnyZipEnabled && (
              <button
                type="button"
                onClick={() => setActiveTab('anyzip')}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold ${
                  activeTab === 'anyzip'
                    ? 'bg-[#8B5CF6] text-white'
                    : 'bg-[#1E1B4B]/60 text-[#C4B5FD] hover:bg-[#8B5CF6]/20'
                }`}
              >
                <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                <span>AnyZip</span>
              </button>
            )}
            {isKittlibrEnabled && (
              <button
                type="button"
                onClick={() => setActiveTab('kittlibr')}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold ${
                  activeTab === 'kittlibr'
                    ? 'bg-[#8B5CF6] text-white'
                    : 'bg-[#1E1B4B]/60 text-[#C4B5FD] hover:bg-[#8B5CF6]/20'
                }`}
              >
                <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Kittlibr</span>
              </button>
            )}
          </nav>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          {showResumeOnboarding && (
            <button
              type="button"
              onClick={onOpenOnboarding}
              className="rounded-full border border-amber-400/50 bg-amber-950/40 px-2.5 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-950/60"
            >
              Resume Onboarding
            </button>
          )}
          <button
            type="button"
            onClick={onOpenOnboarding}
            className="rounded-lg border border-[#8B5CF6]/40 bg-[#1E1B4B] px-3 py-1.5 text-xs font-semibold text-[#C4B5FD] hover:bg-[#8B5CF6]/20"
          >
            Run Onboarding Again
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Open Settings"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#8B5CF6]/40 bg-[#1E1B4B] px-3 py-1.5 text-xs font-semibold text-[#C4B5FD] hover:bg-[#8B5CF6]/20"
          >
            <Settings className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Settings</span>
          </button>
        </div>
      </header>

      {/* Hidden Mounted Inputs */}
      <input
        ref={folderInputRef}
        type="file"
        // @ts-expect-error webkitdirectory is supported on Chromium/Safari/Android
        webkitdirectory=""
        multiple
        className="hidden"
        onChange={async (e) => {
          const next = await readFilesFromInputList(e.target.files);
          handleLoaded(next);
          e.target.value = '';
        }}
      />
      <input
        ref={rcloneCsvInputRef}
        type="file"
        accept=".csv,.json,.txt"
        className="hidden"
        aria-hidden="true"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          const text = await f.text();
          const parsed = parseRcloneIndexText(text);
          if (parsed.files.length > 0) {
            handleLoaded(parsed.files);
            setScanStatusBanner(
              `Imported ${parsed.files.length} files & ${parsed.dirs.length} folders from ${f.name} ✓`
            );
            setIsVaultLoadModalOpen(false);
          } else {
            setScanStatusBanner(`0 files parsed from ${f.name}`);
          }
          e.target.value = '';
        }}
      />
      <input
        ref={dbImportInputRef}
        type="file"
        multiple
        accept=".md,.markdown,.yaml,.yml,.json,.sql"
        className="hidden"
        aria-hidden="true"
        onChange={async (e) => {
          const list = e.target.files;
          if (!list || list.length === 0) return;
          const imported: PickedVaultFile[] = [];
          const regularFiles: File[] = [];
          for (let i = 0; i < list.length; i++) {
            const f = list[i];
            if (f.name.toLowerCase().endsWith('.sql')) {
              const text = await f.text();
              const res = importSqlToAnymdRecords(text);
              imported.push(...res.records);
            } else if (f.name.toLowerCase().endsWith('.json')) {
              try {
                const text = await f.text();
                const parsed = JSON.parse(text);
                const rows = Array.isArray(parsed) ? parsed : [parsed];
                rows.forEach((row, idx) => {
                  const name = `${f.name.replace(/\.json$/i, '')}-${idx + 1}.md`;
                  imported.push({
                    name,
                    relativePath: `imported/${name}`,
                    content: `---\nschema: "anymd/core_file"\n---\n\n\`\`\`json\n${JSON.stringify(row, null, 2)}\n\`\`\`\n`,
                    lastModified: f.lastModified || Date.now(),
                    size: text.length,
                    ext: '.md',
                    isAnymdDb: true,
                  });
                });
              } catch {
                // Skip invalid JSON
              }
            } else {
              regularFiles.push(f);
            }
          }
          if (regularFiles.length > 0) {
            const dt = new DataTransfer();
            regularFiles.forEach((rf) => dt.items.add(rf));
            const read = await readFilesFromInputList(dt.files);
            imported.push(...read);
          }
          if (imported.length > 0) {
            handleLoaded([...files, ...imported]);
            setSaveToast(`Imported ${imported.length} record(s) ✓`);
          }
          e.target.value = '';
        }}
      />
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".md,.markdown,.yaml,.yml,.txt"
        className="hidden"
        onChange={async (e) => {
          const next = await readFilesFromInputList(e.target.files);
          handleLoaded(next);
          e.target.value = '';
        }}
      />

      {/* Main Content */}
      <main className="flex-1 p-4">
        {activeTab === 'vault' && (
          <>
            {/* Top-Level Medium Switcher: Digital | Physical | All */}
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#8B5CF6]/30 bg-[#0d0b14] px-3 py-2">
              <div className="flex items-center gap-1.5" role="group" aria-label="Asset Medium Filter">
                {(['digital', 'physical', 'all'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={assetMedium === m}
                    onClick={() => {
                      setAssetMedium(m);
                      saveAssetMediumFilter(m);
                    }}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold capitalize ${
                      assetMedium === m
                        ? 'bg-[#8B5CF6] text-white'
                        : 'bg-[#151221] text-slate-300 hover:bg-[#1E1B4B]'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
              <span className="text-[11px] font-mono text-[#C4B5FD]">
                Asset Manager (plugin_meta.asset_manager)
              </span>
            </div>

            {assetMedium === 'physical' && (
              <div className="mb-3 rounded-xl border border-[#8B5CF6]/30 bg-[#151221] p-3 text-xs space-y-2">
                <div className="font-semibold text-[#C4B5FD]">+ Add Physical Asset</div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                  <input
                    type="text"
                    placeholder="Title (e.g. Akira 4K)"
                    value={physTitle}
                    onChange={(e) => setPhysTitle(e.target.value)}
                    className="rounded border border-[#8B5CF6]/40 bg-[#0d0b14] px-2 py-1 text-slate-100"
                  />
                  <input
                    type="text"
                    placeholder="Location (e.g. Shelf A / Bin 2)"
                    value={physLocation}
                    onChange={(e) => setPhysLocation(e.target.value)}
                    className="rounded border border-[#8B5CF6]/40 bg-[#0d0b14] px-2 py-1 text-slate-100"
                  />
                  <input
                    type="text"
                    placeholder="Edition (e.g. Anniversary Edition)"
                    value={physEdition}
                    onChange={(e) => setPhysEdition(e.target.value)}
                    className="rounded border border-[#8B5CF6]/40 bg-[#0d0b14] px-2 py-1 text-slate-100"
                  />
                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="Barcode / Catalog ID"
                      value={physCatalog}
                      onChange={(e) => setPhysCatalog(e.target.value)}
                      className="flex-1 rounded border border-[#8B5CF6]/40 bg-[#0d0b14] px-2 py-1 text-slate-100"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!physTitle.trim()) return;
                        const created = createPhysicalAssetSidecar({
                          title: physTitle.trim(),
                          physical_location: physLocation.trim() || 'Unassigned Shelf',
                          edition_label: physEdition.trim() || undefined,
                          barcode_or_catalog_id: physCatalog.trim() || undefined,
                        });
                        handleLoaded([...files, created]);
                        setPhysTitle('');
                        setPhysLocation('');
                        setPhysEdition('');
                        setPhysCatalog('');
                        setSaveToast(`Added physical asset ${created.name} ✓`);
                      }}
                      className="rounded bg-[#8B5CF6] px-2.5 py-1 font-semibold text-white hover:bg-[#7C3AED]"
                    >
                      Add
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Source Picker: Local (Hostname) vs Cloud (IP) */}
            <div className="mb-3 rounded-xl border border-[#8B5CF6]/30 bg-[#151221] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5" role="tablist" aria-label="Vault Source Picker">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={sourceTab === 'local'}
                    onClick={() => setSourceTab('local')}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                      sourceTab === 'local'
                        ? 'bg-[#8B5CF6] text-white'
                        : 'bg-[#0d0b14] text-slate-300 hover:bg-[#1E1B4B]'
                    }`}
                  >
                    Local
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={sourceTab === 'cloud'}
                    onClick={() => setSourceTab('cloud')}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                      sourceTab === 'cloud'
                        ? 'bg-[#8B5CF6] text-white'
                        : 'bg-[#0d0b14] text-slate-300 hover:bg-[#1E1B4B]'
                    }`}
                  >
                    Cloud
                  </button>
                </div>

                {sourceTab === 'local' ? (
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
                    <span className="font-mono text-[11px] text-[#C4B5FD]">
                      Hostname: {typeof window !== 'undefined' && window.location.hostname ? window.location.hostname : 'localhost'}
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await pickVaultFolder(folderInputRef.current);
                        if (res.mode === 'fsa') {
                          handleLoaded(res.files, res.rootName, { skippedDirs: res.skippedDirs });
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#8B5CF6]/50 bg-[#0d0b14] px-2.5 py-1 text-[11px] font-semibold text-[#C4B5FD] hover:bg-[#8B5CF6]/20"
                    >
                      <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Open Folder Chooser</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#8B5CF6]/50 bg-[#0d0b14] px-2.5 py-1 text-[11px] font-semibold text-[#C4B5FD] hover:bg-[#8B5CF6]/20"
                    >
                      <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Pick Files</span>
                    </button>
                    {files.length > 0 && (
                      <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                        ✓ Accessible
                      </span>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
                    <span className="font-mono text-[11px] text-[#C4B5FD]">
                      IP Connection: {loadRcloneHostPrefs().selectedHost || '192.168.1.129'}:{loadRcloneHostPrefs().port || 8080} (RC: /rclone-rc)
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsVaultLoadModalOpen(true)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#8B5CF6]/50 bg-[#0d0b14] px-2.5 py-1 text-[11px] font-semibold text-[#C4B5FD] hover:bg-[#8B5CF6]/20"
                    >
                      <span>Load / Reconnect rclone</span>
                    </button>
                  </div>
                )}
              </div>
              {/* Compact Default Scan Ignore Strip (always visible before scanning large vaults) */}
              <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-[#8B5CF6]/20 pt-2 text-[10px] font-mono">
                <span className="font-semibold text-slate-300">Scan Ignore:</span>
                {scanIgnoreDirs.map((dir) => (
                  <span
                    key={dir}
                    className="inline-flex items-center gap-1 rounded border border-[#8B5CF6]/35 bg-[#0d0b14] px-1.5 py-0.5 text-[#C4B5FD]"
                  >
                    <span>{dir}</span>
                    <button
                      type="button"
                      aria-label={`Remove ${dir} from scan ignore list`}
                      onClick={() => {
                        const next = saveScanIgnoreDirs(
                          scanIgnoreDirs.filter((d) => d.toLowerCase() !== dir.toLowerCase())
                        );
                        setScanIgnoreDirs(next);
                      }}
                      className="text-rose-300 hover:text-rose-100"
                    >
                      ×
                    </button>
                  </span>
                ))}
                <input
                  type="text"
                  aria-label="Add folder to scan ignore list"
                  placeholder="Ignore folder..."
                  value={newIgnoreInput}
                  onChange={(e) => setNewIgnoreInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && newIgnoreInput.trim()) {
                      const next = saveScanIgnoreDirs([...scanIgnoreDirs, newIgnoreInput.trim()]);
                      setScanIgnoreDirs(next);
                      setNewIgnoreInput('');
                    }
                  }}
                  className="w-28 rounded border border-[#8B5CF6]/30 bg-[#0d0b14] px-1.5 py-0.5 text-[10px] text-slate-100"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!newIgnoreInput.trim()) return;
                    const next = saveScanIgnoreDirs([...scanIgnoreDirs, newIgnoreInput.trim()]);
                    setScanIgnoreDirs(next);
                    setNewIgnoreInput('');
                  }}
                  className="rounded border border-[#8B5CF6]/40 bg-[#0d0b14] px-1.5 py-0.5 text-[#C4B5FD] hover:bg-[#8B5CF6]/20"
                >
                  + Ignore
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setScanIgnoreDirs(resetScanIgnoreDirs());
                    setScanStatusBanner('Scan ignore list reset to defaults (kittlib, .vaultr, sidecars, Archives) ✓');
                  }}
                  className="rounded border border-slate-700 bg-[#0d0b14] px-1.5 py-0.5 text-slate-300 hover:bg-slate-800"
                >
                  Reset Defaults
                </button>
              </div>
              {(subfolderMode === 'separate_vaults' || selectedSubfolder !== 'all') && (
                <div className="mt-2.5 border-t border-[#8B5CF6]/20 pt-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (sourceTab === 'cloud') {
                            setIsVaultLoadModalOpen(true);
                          } else {
                            setIsImportMenuOpen((o) => !o);
                          }
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#8B5CF6]/50 bg-[#0d0b14] px-2.5 py-1 text-[11px] font-semibold text-[#C4B5FD] hover:bg-[#8B5CF6]/20"
                      >
                        <span>Import DB / Vault</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const res = runFullScanAndGenerateSidecars(files, activeRemote?.remote);
                          handleLoaded(res.nextFiles);
                          setBulkSidecarBanner(
                            `Initial generic sidecars created (${res.sidecarsGenerated} created, ${res.sidecarsSkipped} existing preserved) ✓`
                          );
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/50 bg-[#0d0b14] px-2.5 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-950/30"
                      >
                        <span>Create All Generic Sidecars</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const res = applyFiletypeTemplatesToBatch(files, extSchemaOverrides);
                          handleLoaded(res.nextFiles);
                          setBulkSidecarBanner(
                            `Applied filetype templates to ${res.assignedCount} items & updated Sidecar Bucket ✓`
                          );
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#8B5CF6] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#7C3AED]"
                      >
                        <span>Apply Filetype Templates to All</span>
                      </button>
                      <div className="inline-flex items-center gap-1 rounded-lg border border-[#8B5CF6]/40 bg-[#0d0b14] px-1.5 py-0.5">
                        <select
                          aria-label="Folder Batch Schema"
                          value={folderBatchSchema}
                          onChange={(e) => setFolderBatchSchema(e.target.value)}
                          className="bg-transparent font-mono text-[11px] text-slate-200 focus:outline-none"
                        >
                          {BUILTIN_FILETYPE_SCHEMAS.map((s) => (
                            <option key={s} value={s} className="bg-[#0d0b14]">
                              {s}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => {
                            const res = setSchemaForFolder(files, selectedSubfolder, folderBatchSchema);
                            handleLoaded(res.nextFiles);
                            setBulkSidecarBanner(
                              `Updated ${res.updatedCount} sidecars in ${selectedSubfolder === 'all' ? 'all folders' : selectedSubfolder} to ${folderBatchSchema} ✓`
                            );
                          }}
                          className="rounded bg-[#8B5CF6]/30 px-2 py-0.5 text-[10px] font-semibold text-[#C4B5FD] hover:bg-[#8B5CF6]/50"
                        >
                          Set Schema for Entire Folder
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => setIsTemplateBuilderOpen((o) => !o)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#8B5CF6]/50 bg-[#0d0b14] px-2.5 py-1 text-[11px] font-semibold text-[#C4B5FD] hover:bg-[#8B5CF6]/20"
                      >
                        <span>Auto-Assign Templates by Filetype</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsRcloneCsvOpen((o) => !o)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#8B5CF6]/50 bg-[#0d0b14] px-2.5 py-1 text-[11px] font-semibold text-[#C4B5FD] hover:bg-[#8B5CF6]/20"
                      >
                        <span>Import rclone CSV / Terminal</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsLinkVaultOpen((o) => !o)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#8B5CF6]/50 bg-[#0d0b14] px-2.5 py-1 text-[11px] font-semibold text-[#C4B5FD] hover:bg-[#8B5CF6]/20"
                      >
                        <span>Link to Existing DB / Vault</span>
                      </button>
                      <button
                        type="button"
                        disabled={isDeepScanning}
                        onClick={async () => {
                          setIsDeepScanning(true);
                          setScanStatusBanner('Running full scan & generating sidecars...');
                          try {
                            const currentRemote = loadActiveRemoteSource();
                            const remoteName =
                              currentRemote?.remote ||
                              (chosenFolderLabel.includes(':') ? chosenFolderLabel.split(':')[0] + ':' : undefined);
                            const remoteSub =
                              currentRemote?.subpath ||
                              (chosenFolderLabel.includes(':') ? chosenFolderLabel.split(':').slice(1).join(':') : '');
                            let baseFiles = files;
                            if (remoteName) {
                              const frontier = await runMultiPassFrontierScan(
                                remoteName,
                                remoteSub,
                                '/rclone-rc',
                                15000,
                                16,
                                (p) => setScanProgress(p)
                              );
                              const seen = new Set(files.map((f) => f.relativePath));
                              baseFiles = [
                                ...files,
                                ...frontier.files.filter((f) => !seen.has(f.relativePath)),
                              ];
                            }
                            const res = runFullScanAndGenerateSidecars(baseFiles, remoteName);
                            handleLoaded(res.nextFiles);
                            setLinkedVaults(loadLinkedExistingVaults());
                            setScanStatusBanner(
                              `${res.foldersScanned} folders · ${res.vaultsRegistered} vaults · Sidecars created: ${res.sidecarsGenerated} · Sidecars skipped (existing): ${res.sidecarsSkipped} ✓`
                            );
                          } finally {
                            setIsDeepScanning(false);
                            setScanProgress(null);
                          }
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/50 bg-emerald-950/30 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-950/50 disabled:opacity-50"
                      >
                        <span>Run Full Scan &amp; Generate Sidecars</span>
                      </button>
                      <button
                        type="button"
                        disabled={isDeepScanning}
                        onClick={async () => {
                          setIsDeepScanning(true);
                          setScanStatusBanner('Running deep multi-pass scan across bookmarked subfolders...');
                          try {
                            const currentRemote = loadActiveRemoteSource();
                            const remoteName =
                              currentRemote?.remote ||
                              (chosenFolderLabel.includes(':') ? chosenFolderLabel.split(':')[0] + ':' : undefined);
                            const remoteSub =
                              currentRemote?.subpath ||
                              (chosenFolderLabel.includes(':') ? chosenFolderLabel.split(':').slice(1).join(':') : '');
                            let baseFiles = files;
                            let passes = 1;
                            if (remoteName) {
                              const frontier = await runMultiPassFrontierScan(
                                remoteName,
                                remoteSub,
                                '/rclone-rc',
                                15000,
                                16,
                                (p) => setScanProgress(p)
                              );
                              passes = frontier.passesCompleted;
                              const seen = new Set(files.map((f) => f.relativePath));
                              baseFiles = [
                                ...files,
                                ...frontier.files.filter((f) => !seen.has(f.relativePath)),
                              ];
                            }
                            const res = runFullScanAndGenerateSidecars(baseFiles, remoteName);
                            handleLoaded(res.nextFiles);
                            setLinkedVaults(loadLinkedExistingVaults());
                            setScanStatusBanner(
                              `Deep multi-pass scan complete: ${passes} passes · ${res.vaultsRegistered} vaults · Sidecars created: ${res.sidecarsGenerated} · Sidecars skipped (existing): ${res.sidecarsSkipped} ✓`
                            );
                          } finally {
                            setIsDeepScanning(false);
                            setScanProgress(null);
                          }
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-950/30 px-2.5 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-950/50 disabled:opacity-50"
                      >
                        <span>Missing some files? Run a deep full scan with multiple passes for extra large collections</span>
                      </button>
                      {activeLinkedVault && (
                        <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                          ✓ Linked: {activeLinkedVault}
                        </span>
                      )}
                    </div>
                    {isDeepScanning && (
                      <div className="w-full space-y-1.5 rounded-lg border border-[#8B5CF6]/40 bg-[#0d0b14] p-2.5 text-[11px]">
                        <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[#C4B5FD]">
                          <span>
                            Pass {scanProgress?.pass ?? 1} · Active: {scanProgress?.activeFolder ?? '/'}
                          </span>
                          <span>
                            Folders scanned: {scanProgress?.foldersScanned ?? 0} · Pending bookmarks:{' '}
                            {scanProgress?.pendingBookmarks ?? 0}
                          </span>
                        </div>
                        <div
                          role="progressbar"
                          aria-label="Deep multi-pass scan progress"
                          aria-valuenow={scanProgress?.percent ?? 10}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          className="h-2 w-full overflow-hidden rounded-full bg-[#151221]"
                        >
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#C4B5FD] transition-all duration-150"
                            style={{ width: `${scanProgress?.percent ?? 10}%` }}
                          />
                        </div>
                      </div>
                    )}
                    {scanStatusBanner && (
                      <div
                        role="status"
                        aria-live="polite"
                        className="w-full rounded-lg border border-emerald-500/30 bg-emerald-950/20 px-2.5 py-1 font-mono text-[11px] text-emerald-300"
                      >
                        {scanStatusBanner}
                      </div>
                    )}
                    {bulkSidecarBanner && (
                      <div
                        role="status"
                        aria-live="polite"
                        className="flex w-full flex-wrap items-center justify-between gap-2 rounded-lg border border-[#8B5CF6]/40 bg-[#151221] px-3 py-2 text-[11px] text-[#C4B5FD]"
                      >
                        <span>{bulkSidecarBanner}</span>
                        <button
                          type="button"
                          onClick={() => setIsTemplateBuilderOpen(true)}
                          className="rounded bg-[#8B5CF6] px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-[#7C3AED]"
                        >
                          Open Filetype Template Mapper
                        </button>
                      </div>
                    )}
                    {isTemplateBuilderOpen && (
                      <div className="w-full rounded-xl border border-[#8B5CF6]/40 bg-[#0d0b14] p-4 text-xs">
                        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#8B5CF6]/20 pb-2">
                          <span className="font-bold text-[#C4B5FD]">
                            Self-Contained Filetype Template Builder
                          </span>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                const res = runFullScanAndGenerateSidecars(files, activeRemote?.remote);
                                handleLoaded(res.nextFiles);
                                setBulkSidecarBanner(
                                  `Created ${res.sidecarsGenerated} generic sidecars (${res.sidecarsSkipped} existing preserved) ✓`
                                );
                              }}
                              className="rounded border border-emerald-500/50 bg-emerald-950/30 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-950/50"
                            >
                              Create All Generic Sidecars
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const res = applyFiletypeTemplatesToBatch(files, extSchemaOverrides);
                                handleLoaded(res.nextFiles);
                                setBulkSidecarBanner(
                                  `Applied filetype templates to ${res.assignedCount} items & updated Sidecar Bucket ✓`
                                );
                              }}
                              className="rounded bg-[#8B5CF6] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#7C3AED]"
                            >
                              Apply Filetype Templates to All
                            </button>
                          </div>
                        </div>
                        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                          <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
                            {Array.from(new Set(files.map((f) => (f.ext || '.txt').toLowerCase()))).map((ext) => {
                              const currentSchema = resolveSchemaForExtension(ext, extSchemaOverrides);
                              return (
                                <div
                                  key={ext}
                                  className="flex items-center justify-between gap-2 rounded-lg border border-[#8B5CF6]/25 bg-[#151221] px-2.5 py-1.5"
                                >
                                  <button
                                    type="button"
                                    onClick={() => setPreviewExt(ext)}
                                    className="font-mono text-[11px] text-[#C4B5FD] hover:underline"
                                  >
                                    {ext}
                                  </button>
                                  <select
                                    aria-label={`Schema for ${ext}`}
                                    value={currentSchema}
                                    onChange={(e) => {
                                      setExtSchemaOverrides((prev) => ({ ...prev, [ext]: e.target.value }));
                                      setPreviewExt(ext);
                                    }}
                                    className="rounded border border-[#8B5CF6]/40 bg-[#0d0b14] px-2 py-0.5 font-mono text-[11px] text-slate-100"
                                  >
                                    {BUILTIN_FILETYPE_SCHEMAS.map((s) => (
                                      <option key={s} value={s}>{s}</option>
                                    ))}
                                  </select>
                                </div>
                              );
                            })}
                          </div>
                          <div className="lg:sticky lg:top-4 rounded-lg border border-[#8B5CF6]/30 bg-[#151221] p-3 font-mono text-[11px] text-emerald-200">
                            <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                              Live YAML Sidecar Preview ({previewExt})
                            </div>
                            <pre className="whitespace-pre-wrap">{`---\nschema: "${resolveSchemaForExtension(previewExt, extSchemaOverrides)}"\nfile_name: "sample${previewExt}"\next: "${previewExt}"\n---`}</pre>
                          </div>
                        </div>
                      </div>
                    )}
                    {linkedAltFolder ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-full border border-emerald-400/40 bg-emerald-950/40 px-2.5 py-0.5 font-mono text-[11px] text-emerald-200">
                          Alt Filetype Folder: 📁 {linkedAltFolder} ({linkedAltMap.size} matched)
                        </span>
                        <button
                          type="button"
                          onClick={() => setIsAltPickerOpen((o) => !o)}
                          className="rounded border border-[#8B5CF6]/40 bg-[#0d0b14] px-2 py-0.5 text-[11px] font-semibold text-[#C4B5FD] hover:bg-[#8B5CF6]/20"
                        >
                          Change
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setAltFoldersMap(saveVaultAltFiletypeFolder(vaultKey, null));
                            setIsAltPickerOpen(false);
                          }}
                          className="rounded border border-rose-500/40 bg-rose-950/30 px-2 py-0.5 text-[11px] font-semibold text-rose-200 hover:bg-rose-950/50"
                        >
                          Unlink
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setIsAltPickerOpen((o) => !o)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#8B5CF6]/50 bg-[#0d0b14] px-2.5 py-1 text-[11px] font-semibold text-[#C4B5FD] hover:bg-[#8B5CF6]/20"
                      >
                        <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Choose Matching Alt Filetype Folder for Vault</span>
                      </button>
                    )}
                  </div>
                  {isAltPickerOpen && (
                    <div className="mt-2 flex flex-wrap items-center gap-1.5 rounded-lg border border-[#8B5CF6]/30 bg-[#0d0b14] p-2">
                      {subfolders.length === 0 ? (
                        <span className="text-[11px] text-slate-400">
                          No subfolders discovered yet. Load a folder or pick a local alt folder:
                        </span>
                      ) : (
                        subfolders.map((dir) => (
                          <button
                            key={dir}
                            type="button"
                            onClick={() => {
                              setAltFoldersMap(saveVaultAltFiletypeFolder(vaultKey, dir));
                              setIsAltPickerOpen(false);
                            }}
                            className={`rounded border px-2 py-0.5 font-mono text-[10px] ${
                              linkedAltFolder === dir
                                ? 'border-emerald-400 bg-emerald-950/50 text-emerald-200'
                                : 'border-[#8B5CF6]/40 bg-[#151221] text-[#C4B5FD] hover:bg-[#8B5CF6]/20'
                            }`}
                          >
                            📁 {dir}
                          </button>
                        ))
                      )}
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await pickVaultFolder(folderInputRef.current);
                          if (res.mode === 'fsa' && res.files.length > 0) {
                            const firstDir = extractSubfolders(res.files)[0] ?? 'local-alt';
                            setAltFoldersMap(saveVaultAltFiletypeFolder(vaultKey, firstDir));
                            setIsAltPickerOpen(false);
                          }
                        }}
                        className="rounded border border-[#8B5CF6]/40 bg-[#151221] px-2 py-0.5 text-[10px] font-semibold text-[#C4B5FD] hover:bg-[#8B5CF6]/20"
                      >
                        Pick Local Alt Folder
                      </button>
                    </div>
                  )}
                  {isRcloneCsvOpen && (
                    <div className="mt-2 space-y-2 rounded-lg border border-[#8B5CF6]/40 bg-[#0d0b14] p-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-[#C4B5FD]">
                          Import rclone CSV / Terminal Output (Zero-Timeout Bypass)
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            const target = chosenFolderLabel.includes(':')
                              ? chosenFolderLabel
                              : `${activeRemote?.remote || 'davjump:'}${activeRemote?.subpath || 'meow-vault'}`;
                            const cmd = `rclone lsf -R --csv --format pst "${target}" | Out-File -Encoding utf8 "$env:USERPROFILE\\Downloads\\anymd-index.csv"`;
                            void navigator.clipboard?.writeText(cmd);
                            setScanStatusBanner('PowerShell command copied ✓');
                          }}
                          className="rounded bg-[#8B5CF6] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#7C3AED]"
                        >
                          Copy PowerShell Command
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#8B5CF6]/25 bg-[#151221] px-2.5 py-1.5 font-mono text-[10px] text-emerald-300">
                        <span className="truncate">
                          Output file: %USERPROFILE%\Downloads\anymd-index.csv
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard?.writeText('%USERPROFILE%\\Downloads\\anymd-index.csv');
                            setScanStatusBanner('Output path copied — paste into File Chooser ✓');
                          }}
                          className="rounded border border-[#8B5CF6]/40 bg-[#0d0b14] px-2 py-0.5 text-[10px] font-semibold text-[#C4B5FD] hover:bg-[#8B5CF6]/20"
                        >
                          Copy Path for File Chooser
                        </button>
                      </div>
                      <p className="text-[10px] text-slate-400">
                        Paste this path directly into the File Chooser dialog, or note that without a path the file is written to PowerShell&apos;s current working folder.
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => rcloneCsvInputRef.current?.click()}
                          className="rounded border border-[#8B5CF6]/50 bg-[#151221] px-2.5 py-1 text-[11px] font-semibold text-[#C4B5FD] hover:bg-[#8B5CF6]/20"
                        >
                          Upload .csv / .json / .txt Index
                        </button>
                      </div>
                      <textarea
                        rows={3}
                        placeholder="Or paste rclone lsf / lsjson terminal output here..."
                        value={rclonePasteText}
                        onChange={(e) => setRclonePasteText(e.target.value)}
                        className="w-full rounded border border-[#8B5CF6]/30 bg-[#151221] p-2 font-mono text-[11px] text-slate-100"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const parsed = parseRcloneIndexText(rclonePasteText);
                          if (parsed.files.length > 0) {
                            handleLoaded(parsed.files);
                            setScanStatusBanner(
                              `Imported ${parsed.files.length} files & ${parsed.dirs.length} folders from pasted output ✓`
                            );
                            setRclonePasteText('');
                            setIsRcloneCsvOpen(false);
                          }
                        }}
                        className="rounded bg-emerald-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500"
                      >
                        Import Pasted Output
                      </button>
                    </div>
                  )}
                  {isImportMenuOpen && (
                    <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-[#8B5CF6]/30 bg-[#0d0b14] p-2.5 text-xs">
                      <button
                        type="button"
                        onClick={() => {
                          setIsImportMenuOpen(false);
                          dbImportInputRef.current?.click();
                        }}
                        className="rounded bg-[#8B5CF6] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#7C3AED]"
                      >
                        Import Local File (.md / .yaml / .json / .sql)
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsImportMenuOpen(false);
                          setIsVaultLoadModalOpen(true);
                        }}
                        className="rounded border border-[#8B5CF6]/50 bg-[#151221] px-2.5 py-1 text-[11px] font-semibold text-[#C4B5FD] hover:bg-[#8B5CF6]/20"
                      >
                        Import from Cloud (rclone)
                      </button>
                    </div>
                  )}
                  {isLinkVaultOpen && (
                    <div className="mt-2 space-y-2 rounded-lg border border-[#8B5CF6]/30 bg-[#0d0b14] p-2.5 text-xs">
                      <div className="flex gap-2">
                        <input
                          type="text"
                          placeholder="Existing vault path or folder (e.g. M:\\Dosan-sama)"
                          value={linkVaultInput}
                          onChange={(e) => setLinkVaultInput(e.target.value)}
                          className="flex-1 rounded border border-[#8B5CF6]/40 bg-[#151221] px-2 py-1 font-mono text-[11px] text-slate-100"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            if (!linkVaultInput.trim()) return;
                            const res = saveLinkedExistingVault(linkVaultInput);
                            setActiveLinkedVault(res.active);
                            setLinkedVaults(res.recent);
                            setLinkVaultInput('');
                            setIsLinkVaultOpen(false);
                          }}
                          className="rounded bg-[#8B5CF6] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#7C3AED]"
                        >
                          Link Vault
                        </button>
                      </div>
                      {linkedVaults.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {linkedVaults.map((v) => (
                            <button
                              key={v}
                              type="button"
                              onClick={() => {
                                const res = saveLinkedExistingVault(v);
                                setActiveLinkedVault(res.active);
                                setLinkedVaults(res.recent);
                                setIsLinkVaultOpen(false);
                              }}
                              className="rounded border border-[#8B5CF6]/40 bg-[#151221] px-2 py-0.5 font-mono text-[10px] text-[#C4B5FD] hover:bg-[#8B5CF6]/20"
                            >
                              {v}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
              {(() => {
                const leafSubfolders = getLeafSubfolders(subfolders);
                const linkedSet = new Set(linkedVaults);
                const unaddedSubfolders = subfolders.filter((d) => {
                  const lbl = activeRemote?.remote ? `${normalizeRemoteName(activeRemote.remote)}${d}` : d;
                  return !linkedSet.has(lbl) && !linkedSet.has(d);
                });
                const isDrawerOpen = subfolderDrawerExpanded ?? true;
                const q = subfolderFilter.trim().toLowerCase();
                const visibleTree = filterFolderTree(folderTree, q);
                const visibleTags = q
                  ? tagVirtualFolders.filter(
                      (vf) =>
                        vf.tag.toLowerCase().includes(q) ||
                        vf.displayLabel.toLowerCase().includes(q)
                    )
                  : tagVirtualFolders;
                const allFolderPaths = collectAllFolderPaths(folderTree);
                const grouped = subfoldersGrouped
                  ? groupAndSortSubfolders(
                      q ? subfolders.filter((d) => d.toLowerCase().includes(q)) : subfolders
                    )
                  : null;
                const liveFileValidation =
                  explorerCreateMode === 'file' && newFileName.trim().length > 0
                    ? validateNewVaultFilePath({
                        rawName: newFileName,
                        targetDir: newFileDir,
                        kind: newFileKind,
                        existingFiles: files,
                      })
                    : null;
                const liveFolderValidation =
                  explorerCreateMode === 'folder' && newFolderName.trim().length > 0
                    ? validateNewVaultFolderPath({
                        rawName: newFolderName,
                        parentDir: newFolderParent,
                        existingFolders: subfolders,
                      })
                    : null;

                const toggleExpand = (folderPath: string) => {
                  setExpandedFolders((prev) => {
                    const next = new Set(prev);
                    if (next.has(folderPath)) next.delete(folderPath);
                    else next.add(folderPath);
                    return next;
                  });
                };

                const renderFolderNode = (node: FolderTreeNode): React.ReactNode => {
                  const hasChildren = node.children.length > 0;
                  const isExpanded = q.length > 0 || expandedFolders.has(node.path);
                  const isActiveFolder =
                    navScope.kind === 'folder' && navScope.path === node.path;

                  return (
                    <li key={node.path} className="space-y-0.5">
                      <div
                        className={`flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] ${
                          isActiveFolder
                            ? 'border-emerald-400 bg-emerald-950/40 text-emerald-200'
                            : node.isIgnored
                              ? 'border-slate-700/60 bg-[#0b0913] text-slate-400'
                              : 'border-[#8B5CF6]/25 bg-[#151221] text-[#C4B5FD] hover:border-[#8B5CF6]/60'
                        }`}
                        style={{ paddingLeft: `${6 + node.depth * 14}px` }}
                      >
                        {hasChildren ? (
                          <button
                            type="button"
                            aria-label={isExpanded ? `Collapse ${node.name}` : `Expand ${node.name}`}
                            onClick={() => toggleExpand(node.path)}
                            className="w-4 shrink-0 text-center font-mono text-[10px] text-slate-300 hover:text-white"
                          >
                            {isExpanded ? '▾' : '▸'}
                          </button>
                        ) : (
                          <span className="w-4 shrink-0 text-center text-[10px] text-slate-500">·</span>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            if (node.isIgnored) {
                              void handleIncludeIgnoredDir(node.path);
                              return;
                            }
                            void handleSelectSubfolder(node.path);
                          }}
                          className="flex min-w-0 flex-1 items-center gap-1.5 text-left font-mono"
                        >
                          <span className="truncate">
                            📁 {node.name}
                          </span>
                          {node.isIgnored ? (
                            <span className="shrink-0 rounded bg-slate-800 px-1 text-[9px] text-slate-300">
                              ignored
                            </span>
                          ) : (
                            <span className="shrink-0 text-[10px] text-slate-400">
                              ({node.totalFileCount})
                            </span>
                          )}
                        </button>
                        {node.isIgnored ? (
                          <button
                            type="button"
                            onClick={() => void handleIncludeIgnoredDir(node.path)}
                            className="shrink-0 rounded border border-amber-400/50 bg-amber-950/40 px-1.5 py-0.5 text-[9px] font-semibold text-amber-200 hover:bg-amber-900/50"
                          >
                            Include &amp; Scan
                          </button>
                        ) : (
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              aria-label={`New file in ${node.path}`}
                              title={`Create new file in ${node.path}`}
                              onClick={() => openNewFileCreator(node.path)}
                              className="rounded border border-[#8B5CF6]/40 bg-[#0d0b14] px-1 py-0.5 text-[9px] font-semibold text-emerald-200 hover:bg-emerald-950/50"
                            >
                              + File
                            </button>
                            <button
                              type="button"
                              aria-label={`New subfolder in ${node.path}`}
                              title={`Create new subfolder in ${node.path}`}
                              onClick={() => openNewFolderCreator(node.path)}
                              className="rounded border border-[#8B5CF6]/40 bg-[#0d0b14] px-1 py-0.5 text-[9px] font-semibold text-[#C4B5FD] hover:bg-[#8B5CF6]/30"
                            >
                              + Dir
                            </button>
                            <button
                              type="button"
                              title={`Open ${node.path} directly in writr`}
                              onClick={() => {
                                setNavScope({ kind: 'folder', path: node.path });
                                setSelectedSubfolder(node.path);
                                setWritrInitialPath(null);
                                setActiveTab('writr');
                              }}
                              className="rounded border border-[#8B5CF6]/40 bg-[#0d0b14] px-1.5 py-0.5 text-[9px] font-semibold text-[#FFFBEB] hover:bg-[#8B5CF6]/30"
                            >
                              ✎ Write
                            </button>
                          </div>
                        )}
                      </div>
                      {hasChildren && isExpanded && (
                        <ul className="space-y-0.5" role="group">
                          {node.children.map((child) => renderFolderNode(child))}
                        </ul>
                      )}
                    </li>
                  );
                };

                return (
                  <div className="mt-2.5 border-t border-[#8B5CF6]/20 pt-2.5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-[#C4B5FD]">
                        Vault Explorer · Folder Tree ({subfolders.length}) · Vaultr Tags ({tagVirtualFolders.length})
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          data-testid="explorer-new-file-btn"
                          onClick={() => openNewFileCreator()}
                          className="rounded-none border border-black bg-[#FFFBEB] px-2 py-0.5 text-[10px] font-bold text-black hover:bg-[#E6E6FA]"
                        >
                          + New File
                        </button>
                        <button
                          type="button"
                          data-testid="explorer-new-folder-btn"
                          onClick={() => openNewFolderCreator()}
                          className="rounded-none border border-black bg-[#E6E6FA] px-2 py-0.5 text-[10px] font-bold text-black hover:bg-[#FFFBEB]"
                        >
                          + New Folder
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setNavScope({ kind: 'all' });
                            setSelectedSubfolder('all');
                          }}
                          className={`rounded border px-2 py-0.5 text-[10px] font-semibold ${
                            navScope.kind === 'all'
                              ? 'border-emerald-400 bg-emerald-950/40 text-emerald-200'
                              : 'border-[#8B5CF6]/40 bg-[#0d0b14] text-[#C4B5FD] hover:bg-[#8B5CF6]/20'
                          }`}
                        >
                          All Files ({files.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setExpandedFolders(new Set(allFolderPaths))}
                          className="rounded border border-[#8B5CF6]/40 bg-[#0d0b14] px-2 py-0.5 text-[10px] text-[#C4B5FD] hover:bg-[#8B5CF6]/20"
                        >
                          Expand All
                        </button>
                        <button
                          type="button"
                          onClick={() => setExpandedFolders(new Set())}
                          className="rounded border border-[#8B5CF6]/40 bg-[#0d0b14] px-2 py-0.5 text-[10px] text-[#C4B5FD] hover:bg-[#8B5CF6]/20"
                        >
                          Collapse All
                        </button>
                        <button
                          type="button"
                          onClick={() => setSubfolderDrawerExpanded(!isDrawerOpen)}
                          className="rounded border border-slate-700 bg-[#0d0b14] px-2 py-0.5 text-[10px] font-semibold text-slate-300 hover:bg-slate-800"
                        >
                          {isDrawerOpen ? 'Hide Explorer' : 'Show Explorer'}
                        </button>
                      </div>
                    </div>

                    {navScope.kind !== 'all' && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/40 bg-emerald-950/25 px-2.5 py-1.5 text-[11px] font-mono">
                        <span className="text-emerald-200">
                          Active Scope:{' '}
                          <strong>
                            {navScope.kind === 'tag'
                              ? `🏷️ #${navScope.tag}`
                              : `📁 ${navScope.path}`}
                          </strong>{' '}
                          ({rawScopedFiles.length} match{rawScopedFiles.length === 1 ? '' : 'es'})
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setActiveTab('writr')}
                            className="rounded-none border border-black bg-[#FFFBEB] px-2 py-0.5 text-[10px] font-bold text-black hover:bg-[#E6E6FA]"
                          >
                            ✨ Write in Scope (writr)
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setNavScope({ kind: 'all' });
                              setSelectedSubfolder('all');
                            }}
                            className="rounded border border-slate-600 bg-[#0d0b14] px-2 py-0.5 text-[10px] text-slate-200 hover:bg-slate-800"
                          >
                            Clear Scope
                          </button>
                        </div>
                      </div>
                    )}

                    {explorerCreateMode === 'file' && (
                      <div
                        data-testid="explorer-new-file-composer"
                        className="space-y-2 border-2 border-black bg-[#1E1E2E] p-2 font-mono text-[11px] text-[#E6E6FA]"
                        style={{ boxShadow: '4px 4px 0px #000' }}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-[#FFFBEB]">
                            + New File → {newFileDir ? `📁 ${newFileDir}/` : '(vault root)/'}
                          </span>
                          <div className="flex flex-wrap items-center gap-1">
                            {newFileDir && (
                              <button
                                type="button"
                                onClick={() => setNewFileDir('')}
                                className="border border-black bg-[#0d0b14] px-1.5 py-0.5 text-[10px] text-[#C4B5FD] hover:bg-[#2E1A47]"
                              >
                                Use Root
                              </button>
                            )}
                            {(['md', 'yaml', 'custom'] as QuickNewFileKind[]).map((kind) => (
                              <button
                                key={kind}
                                type="button"
                                aria-pressed={newFileKind === kind}
                                onClick={() => {
                                  setNewFileKind(kind);
                                  setNewFileConfirmOverwrite(false);
                                  setExplorerCreateError(null);
                                }}
                                className={`border border-black px-1.5 py-0.5 text-[10px] font-bold ${
                                  newFileKind === kind
                                    ? 'bg-[#FFFBEB] text-black'
                                    : 'bg-[#2E1A47] text-[#E6E6FA] hover:bg-[#432668]'
                                }`}
                              >
                                {kind === 'md' ? '.md' : kind === 'yaml' ? '.yaml' : 'Custom'}
                              </button>
                            ))}
                          </div>
                        </div>
                        <div className="grid grid-cols-1 gap-1.5 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
                          <input
                            type="text"
                            aria-label="New file name"
                            value={newFileName}
                            onChange={(e) => {
                              setNewFileName(e.target.value);
                              setNewFileConfirmOverwrite(false);
                              setExplorerCreateError(null);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') void handleSubmitNewFile(false);
                              if (e.key === 'Escape') {
                                setExplorerCreateMode('none');
                                setExplorerCreateError(null);
                              }
                            }}
                            placeholder={
                              newFileKind === 'md'
                                ? 'chapter-01.md (or chapter-01)'
                                : newFileKind === 'yaml'
                                  ? 'entities.yaml'
                                  : 'notes.txt / data.json'
                            }
                            className="border border-black bg-[#0d0b14] px-2 py-1 text-[11px] text-[#FFFBEB] placeholder:text-slate-500"
                          />
                          <input
                            type="text"
                            aria-label="New file tags"
                            value={newFileTags}
                            onChange={(e) => setNewFileTags(e.target.value)}
                            placeholder="tags (comma-separated, optional)"
                            className="border border-black bg-[#0d0b14] px-2 py-1 text-[11px] text-[#E6E6FA] placeholder:text-slate-500"
                          />
                        </div>
                        {liveFileValidation && !liveFileValidation.ok && (
                          <div className="border border-red-500 bg-red-950/60 px-2 py-1 text-[10px] text-red-200">
                            {liveFileValidation.error}
                          </div>
                        )}
                        {liveFileValidation?.ok && liveFileValidation.exists && (
                          <label className="flex items-center gap-2 border border-amber-400 bg-amber-950/60 px-2 py-1 text-[10px] text-amber-100">
                            <input
                              type="checkbox"
                              data-testid="explorer-overwrite-confirm"
                              checked={newFileConfirmOverwrite}
                              onChange={(e) => setNewFileConfirmOverwrite(e.target.checked)}
                            />
                            <span>
                              <strong>{liveFileValidation.relativePath}</strong> already exists — confirm overwrite (saves a <code>.bak</code> snapshot first).
                            </span>
                          </label>
                        )}
                        {explorerCreateError && (
                          <div className="border border-red-500 bg-red-950/60 px-2 py-1 text-[10px] text-red-200">
                            {explorerCreateError}
                          </div>
                        )}
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleSubmitNewFile(false)}
                            className="border border-black bg-[#FFFBEB] px-2 py-0.5 text-[10px] font-bold text-black hover:bg-[#E6E6FA]"
                          >
                            Create File
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleSubmitNewFile(true)}
                            className="border border-black bg-[#2E1A47] px-2 py-0.5 text-[10px] font-bold text-[#FFFBEB] hover:bg-[#432668]"
                          >
                            Create &amp; Open in writr
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setExplorerCreateMode('none');
                              setExplorerCreateError(null);
                            }}
                            className="border border-black bg-[#0d0b14] px-2 py-0.5 text-[10px] text-slate-200 hover:bg-slate-800"
                          >
                            Cancel
                          </button>
                          {liveFileValidation?.ok && (
                            <span className="ml-auto text-[10px] text-emerald-300">
                              Path: {liveFileValidation.relativePath}
                            </span>
                          )}
                        </div>
                      </div>
                    )}

                    {explorerCreateMode === 'folder' && (
                      <div
                        data-testid="explorer-new-folder-composer"
                        className="space-y-2 border-2 border-black bg-[#1E1E2E] p-2 font-mono text-[11px] text-[#E6E6FA]"
                        style={{ boxShadow: '4px 4px 0px #000' }}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-[#FFFBEB]">
                            + New Folder → {newFolderParent ? `📁 ${newFolderParent}/` : '(vault root)/'}
                          </span>
                          {newFolderParent && (
                            <button
                              type="button"
                              onClick={() => setNewFolderParent('')}
                              className="border border-black bg-[#0d0b14] px-1.5 py-0.5 text-[10px] text-[#C4B5FD] hover:bg-[#2E1A47]"
                            >
                              Use Root
                            </button>
                          )}
                        </div>
                        <input
                          type="text"
                          aria-label="New folder name"
                          value={newFolderName}
                          onChange={(e) => {
                            setNewFolderName(e.target.value);
                            setExplorerCreateError(null);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void handleSubmitNewFolder();
                            if (e.key === 'Escape') {
                              setExplorerCreateMode('none');
                              setExplorerCreateError(null);
                            }
                          }}
                          placeholder="e.g. chapters or world-bible/factions"
                          className="w-full border border-black bg-[#0d0b14] px-2 py-1 text-[11px] text-[#FFFBEB] placeholder:text-slate-500"
                        />
                        {liveFolderValidation && !liveFolderValidation.ok && (
                          <div className="border border-red-500 bg-red-950/60 px-2 py-1 text-[10px] text-red-200">
                            {liveFolderValidation.error}
                          </div>
                        )}
                        {liveFolderValidation?.ok && liveFolderValidation.exists && (
                          <div className="border border-amber-400 bg-amber-950/60 px-2 py-1 text-[10px] text-amber-100">
                            Folder <strong>{liveFolderValidation.folderPath}</strong> already exists.
                          </div>
                        )}
                        {explorerCreateError && (
                          <div className="border border-red-500 bg-red-950/60 px-2 py-1 text-[10px] text-red-200">
                            {explorerCreateError}
                          </div>
                        )}
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleSubmitNewFolder()}
                            className="border border-black bg-[#E6E6FA] px-2 py-0.5 text-[10px] font-bold text-black hover:bg-[#FFFBEB]"
                          >
                            Create Folder
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setExplorerCreateMode('none');
                              setExplorerCreateError(null);
                            }}
                            className="border border-black bg-[#0d0b14] px-2 py-0.5 text-[10px] text-slate-200 hover:bg-slate-800"
                          >
                            Cancel
                          </button>
                          {liveFolderValidation?.ok && (
                            <span className="ml-auto text-[10px] text-emerald-300">
                              Path: {liveFolderValidation.folderPath}/
                            </span>
                          )}
                        </div>
                      </div>
                    )}

                    {isDrawerOpen && (
                      <div className="space-y-2 rounded-lg border border-[#8B5CF6]/25 bg-[#0d0b14] p-2">
                        <input
                          type="text"
                          aria-label="Filter folders and tags"
                          placeholder="Filter folders & #tags..."
                          value={subfolderFilter}
                          onChange={(e) => setSubfolderFilter(e.target.value)}
                          className="w-full rounded border border-[#8B5CF6]/30 bg-[#151221] px-2 py-1 text-[11px] text-slate-100"
                        />
                        <div className="grid grid-cols-1 gap-2 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
                          {/* Hierarchical Folder Tree */}
                          <div className="space-y-1">
                            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                              Folder Tree
                            </div>
                            <div className="max-h-64 overflow-y-auto pr-1">
                              {grouped ? (
                                <div className="space-y-2">
                                  {grouped.map((grp) => (
                                    <div key={grp.group} className="space-y-0.5">
                                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                        {grp.group} ({grp.folders.length})
                                      </div>
                                      {grp.folders.map((dir) => (
                                        <div
                                          key={dir}
                                          className="flex items-center justify-between gap-1 rounded border border-[#8B5CF6]/25 bg-[#151221] px-2 py-0.5 text-[10px]"
                                        >
                                          <button
                                            type="button"
                                            onClick={() => void handleSelectSubfolder(dir)}
                                            className={`truncate font-mono ${
                                              navScope.kind === 'folder' && navScope.path === dir
                                                ? 'font-bold text-emerald-300'
                                                : 'text-[#C4B5FD]'
                                            }`}
                                          >
                                            📁 {dir}
                                          </button>
                                          <div className="flex shrink-0 items-center gap-1">
                                            <button
                                              type="button"
                                              aria-label={`New file in ${dir}`}
                                              onClick={() => openNewFileCreator(dir)}
                                              className="rounded border border-[#8B5CF6]/40 bg-[#0d0b14] px-1 py-0.5 text-[9px] text-emerald-200"
                                            >
                                              + File
                                            </button>
                                            <button
                                              type="button"
                                              aria-label={`New subfolder in ${dir}`}
                                              onClick={() => openNewFolderCreator(dir)}
                                              className="rounded border border-[#8B5CF6]/40 bg-[#0d0b14] px-1 py-0.5 text-[9px] text-[#C4B5FD]"
                                            >
                                              + Dir
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setNavScope({ kind: 'folder', path: dir });
                                                setSelectedSubfolder(dir);
                                                setWritrInitialPath(null);
                                                setActiveTab('writr');
                                              }}
                                              className="rounded border border-[#8B5CF6]/40 bg-[#0d0b14] px-1 py-0.5 text-[9px] text-[#FFFBEB]"
                                            >
                                              ✎ Write
                                            </button>
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                  ))}
                                </div>
                              ) : visibleTree.length === 0 ? (
                                <div className="rounded border border-slate-800 bg-[#151221] p-2 text-[10px] text-slate-400">
                                  {files.length === 0 && createdFolders.length === 0
                                    ? 'No folders yet. Use + New File or + New Folder above to start in this vault.'
                                    : 'No matching folders.'}
                                </div>
                              ) : (
                                <ul className="space-y-0.5" role="tree" aria-label="Vault Folder Tree">
                                  {visibleTree.map((node) => renderFolderNode(node))}
                                </ul>
                              )}
                            </div>
                          </div>

                          {/* Vaultr Tag Virtual Folders */}
                          <div className="space-y-1">
                            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                              Vaultr Tags (Virtual Folders)
                            </div>
                            <div className="max-h-64 overflow-y-auto space-y-1 pr-1">
                              {visibleTags.length === 0 ? (
                                <div className="rounded border border-slate-800 bg-[#151221] p-2 text-[10px] text-slate-400">
                                  No tags or virtual_folders found yet. Add YAML <code>tags:</code> or inline <code>#tags</code>.
                                </div>
                              ) : (
                                visibleTags.map((vf) => {
                                  const isActiveTag =
                                    navScope.kind === 'tag' && navScope.tag === vf.tag;
                                  return (
                                    <div
                                      key={vf.tag}
                                      className={`flex items-center gap-1 rounded border px-2 py-1 text-[11px] ${
                                        isActiveTag
                                          ? 'border-emerald-400 bg-emerald-950/40 text-emerald-200'
                                          : 'border-[#8B5CF6]/25 bg-[#151221] text-[#C4B5FD] hover:border-[#8B5CF6]/60'
                                      }`}
                                    >
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setNavScope({ kind: 'tag', tag: vf.tag });
                                          setSelectedSubfolder('all');
                                        }}
                                        className="flex min-w-0 flex-1 items-center gap-1.5 text-left font-mono"
                                      >
                                        <span className="truncate">
                                          {vf.sourceKind === 'virtual_folder' ? '🗂️' : '🏷️'} #{vf.displayLabel}
                                        </span>
                                        <span className="shrink-0 text-[10px] text-slate-400">
                                          ({vf.count})
                                        </span>
                                      </button>
                                      <button
                                        type="button"
                                        title={`Open #${vf.displayLabel} in writr`}
                                        onClick={() => {
                                          setNavScope({ kind: 'tag', tag: vf.tag });
                                          setSelectedSubfolder('all');
                                          setWritrInitialPath(null);
                                          setActiveTab('writr');
                                        }}
                                        className="shrink-0 rounded border border-[#8B5CF6]/40 bg-[#0d0b14] px-1.5 py-0.5 text-[9px] font-semibold text-[#FFFBEB] hover:bg-[#8B5CF6]/30"
                                      >
                                        ✎ Write
                                      </button>
                                    </div>
                                  );
                                })
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Collapsed Batch Vault & Alt-Folder Actions */}
                        <details className="rounded border border-[#8B5CF6]/25 bg-[#151221] px-2 py-1.5 text-[10px]">
                          <summary className="cursor-pointer font-semibold text-[#C4B5FD]">
                            Batch Vault &amp; Alt-Folder Actions ({unaddedSubfolders.length} unadded)
                          </summary>
                          <div className="mt-2 space-y-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  let latest = linkedVaults;
                                  for (const dir of subfolders) {
                                    const label = activeRemote?.remote
                                      ? `${normalizeRemoteName(activeRemote.remote)}${dir}`
                                      : dir;
                                    latest = saveLinkedExistingVault(label).recent;
                                  }
                                  setLinkedVaults(latest);
                                  setScanStatusBanner(`Added all ${subfolders.length} subfolders as vaults ✓`);
                                }}
                                className="rounded bg-[#8B5CF6] px-2 py-0.5 font-semibold text-white hover:bg-[#7C3AED]"
                              >
                                Add All as Vaults ({unaddedSubfolders.length})
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  let latest = linkedVaults;
                                  for (const dir of leafSubfolders) {
                                    const label = activeRemote?.remote
                                      ? `${normalizeRemoteName(activeRemote.remote)}${dir}`
                                      : dir;
                                    latest = saveLinkedExistingVault(label).recent;
                                  }
                                  setLinkedVaults(latest);
                                  setScanStatusBanner(`Added ${leafSubfolders.length} leaf/content vaults ✓`);
                                }}
                                className="rounded border border-emerald-500/50 bg-emerald-950/30 px-2 py-0.5 font-semibold text-emerald-200 hover:bg-emerald-950/50"
                              >
                                Add Leaf Vaults Only ({leafSubfolders.length})
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setSubfoldersGrouped((g) => !g);
                                  if (subfolders.includes('epub') && subfolders.includes('md')) {
                                    setAltFoldersMap(saveVaultAltFiletypeFolder(vaultKey, 'epub'));
                                  }
                                  setScanStatusBanner(
                                    subfoldersGrouped
                                      ? 'Switched back to hierarchical tree ✓'
                                      : 'Subfolders grouped by leaf name ✓'
                                  );
                                }}
                                className="rounded border border-[#8B5CF6]/50 bg-[#0d0b14] px-2 py-0.5 font-semibold text-[#C4B5FD] hover:bg-[#8B5CF6]/20"
                              >
                                {subfoldersGrouped ? 'Show Tree View' : 'Group by Leaf Name'}
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  const remoteName = activeRemote?.remote || 'davjump:';
                                  const reports = await verifyFolderCanaries(remoteName, files);
                                  setFolderHealthReports(reports);
                                  const v = reports.filter((r) => r.status === 'verified').length;
                                  const fb = reports.filter((r) => r.status === 'rclone_fallback_ok').length;
                                  const un = reports.filter((r) => r.status === 'unresponsive').length;
                                  setScanStatusBanner(`Verified: ${v} · Fallback OK: ${fb} · Unresponsive: ${un}`);
                                }}
                                className="rounded border border-emerald-500/40 bg-[#0d0b14] px-2 py-0.5 font-semibold text-emerald-300 hover:bg-emerald-950/30"
                              >
                                Verify Health
                              </button>
                              {folderHealthReports.length > 0 && (
                                <span className="rounded bg-[#0d0b14] px-2 py-0.5 font-mono text-slate-300">
                                  Verified: {folderHealthReports.filter((r) => r.status === 'verified').length} · Fallback OK:{' '}
                                  {folderHealthReports.filter((r) => r.status === 'rclone_fallback_ok').length} · Unresponsive:{' '}
                                  {folderHealthReports.filter((r) => r.status === 'unresponsive').length}
                                </span>
                              )}
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {subfolders.map((dir) => {
                                const isLinkedAlt = linkedAltFolder === dir;
                                return (
                                  <button
                                    key={`alt-${dir}`}
                                    type="button"
                                    onClick={() =>
                                      setAltFoldersMap(
                                        saveVaultAltFiletypeFolder(vaultKey, isLinkedAlt ? null : dir)
                                      )
                                    }
                                    className={`rounded border px-1.5 py-0.5 font-mono ${
                                      isLinkedAlt
                                        ? 'border-emerald-400 bg-emerald-950/40 text-emerald-200'
                                        : 'border-[#8B5CF6]/30 bg-[#0d0b14] text-slate-300'
                                    }`}
                                  >
                                    {isLinkedAlt ? `✓ Alt: ${dir}` : `Link Alt: ${dir}`}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        </details>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
            {files.length === 0 ? (
              <div className="mx-auto mt-12 max-w-xl rounded-2xl border border-[#8B5CF6]/40 bg-[#0F0D24] p-6 text-center">
                <h1 className="text-lg font-bold text-[#C4B5FD]">
                  No Live Vault Files Loaded Yet
                </h1>
                <p className="mt-2 text-xs text-slate-300">
                  Pick a local folder, select <code>.md</code> / <code>.yaml</code> files, or connect an <code>rclone</code> remote in Onboarding.
                </p>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveTab('writr')}
                    className="inline-flex items-center gap-1.5 rounded-none border-2 border-black bg-[#FFFBEB] px-3.5 py-2 font-mono text-xs font-bold text-black shadow-[3px_3px_0px_#000] hover:bg-[#E6E6FA]"
                  >
                    <FileText className="h-4 w-4" aria-hidden="true" />
                    <span>✨ Open writr / Jrnlr</span>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await pickVaultFolder(folderInputRef.current);
                      if (res.mode === 'fsa') {
                        handleLoaded(res.files, res.rootName, { skippedDirs: res.skippedDirs });
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#8B5CF6]/60 bg-[#1E1B4B] px-3.5 py-2 text-xs font-semibold text-[#C4B5FD] hover:bg-[#8B5CF6]/20"
                  >
                    <FolderOpen className="h-4 w-4" aria-hidden="true" />
                    <span>Open Folder Chooser</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#8B5CF6]/60 bg-[#1E1B4B] px-3.5 py-2 text-xs font-semibold text-[#C4B5FD] hover:bg-[#8B5CF6]/20"
                  >
                    <FileText className="h-4 w-4" aria-hidden="true" />
                    <span>Pick Files (All Types)</span>
                  </button>
                  <button
                    type="button"
                    onClick={onOpenOnboarding}
                    className="rounded-xl bg-[#8B5CF6] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#7C3AED]"
                  >
                    Run Onboarding Again
                  </button>
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="rounded-xl border border-[#8B5CF6]/60 bg-[#1E1B4B] px-3.5 py-2 text-xs font-semibold text-[#C4B5FD] hover:bg-[#8B5CF6]/20"
                  >
                    Open Vault Config
                  </button>
                </div>

                {/* DB View Vaultr Recommendation Notice */}
                {!vaultrNoticeDismissed && isVaultrEnabled && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#8B5CF6]/40 bg-[#1E1B4B]/50 px-3 py-2 text-xs">
                    <span className="text-slate-200">
                      Need rich file-type schemas (<code>text</code>, <code>audio</code>, <code>video</code>, <code>ebook</code>, <code>image</code>, <code>archive</code>) or custom sample-file schemas?
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setActiveTab('vaultr')}
                        className="rounded-lg bg-[#8B5CF6] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#7C3AED]"
                      >
                        Open in Vaultr →
                      </button>
                      <button
                        type="button"
                        onClick={() => setVaultrNoticeDismissed(true)}
                        className="rounded border border-slate-700 px-2 py-1 text-[11px] text-slate-400 hover:text-white"
                      >
                        Dismiss
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <DatabasePowerBar
                  complexity={uiComplexity}
                  onComplexityChange={(next) => {
                    setUiComplexity(next);
                    saveUiComplexity(next);
                  }}
                  presets={viewPresets}
                  activePresetId={activePresetId}
                  onSelectPreset={(preset) => {
                    setActivePresetId(preset.id);
                    saveActivePresetId(preset.id);
                    setPowerQuery(preset.filterQuery);
                    if (preset.sortBy[0]) {
                      setSortField(preset.sortBy[0].field);
                      setSortDirection(preset.sortBy[0].direction);
                    }
                  }}
                  onSavePreset={(label, query, sf, sd) => {
                    const id = `custom-${Date.now().toString(36)}`;
                    saveCustomPreset({
                      id,
                      label,
                      description: query || 'Custom saved view',
                      pinned: true,
                      layout: 'spreadsheet',
                      density: 'comfortable',
                      columns: ['title', 'status', 'ext', 'tags', 'sizeBytes'],
                      filterQuery: query,
                      sortBy: [{ field: sf, direction: sd }],
                    });
                    setViewPresets(listAllViewPresets());
                    setActivePresetId(id);
                    saveActivePresetId(id);
                  }}
                  powerQuery={powerQuery}
                  onPowerQueryChange={setPowerQuery}
                  powerQueryError={powerQueryError}
                  sortField={sortField}
                  sortDirection={sortDirection}
                  onSortChange={(f, d) => {
                    setSortField(f);
                    setSortDirection(d);
                  }}
                  fractalStats={fractalStats}
                  selectedRecordUri={selectedRecordUri}
                  matchedCount={filteredFiles.length}
                  totalCount={scopedFiles.length}
                />
                {/* DB Toolbar: Search, Ext Filter, SQL Import & Crying-Face Export */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#8B5CF6]/30 bg-[#0F0D24] px-3 py-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      aria-label="Filter vault files"
                      placeholder="Search files..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="rounded border border-[#8B5CF6]/40 bg-[#1E1B4B] px-2.5 py-1 text-xs text-slate-100"
                    />
                    <select
                      aria-label="Filter by extension"
                      value={extFilter}
                      onChange={(e) => setExtFilter(e.target.value)}
                      className="rounded border border-[#8B5CF6]/40 bg-[#1E1B4B] px-2 py-1 font-mono text-xs text-slate-100"
                    >
                      <option value="all">All ({scopedFiles.length})</option>
                      {Object.entries(scanSummary.extCounts).map(([ext, count]) => (
                        <option key={ext} value={ext}>
                          {ext} ({count})
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="Subfolder Chooser"
                      value={selectedSubfolder}
                      onChange={(e) => {
                        const nextDir = e.target.value;
                        setSelectedSubfolder(nextDir);
                        setNavScope(
                          nextDir === 'all' ? { kind: 'all' } : { kind: 'folder', path: nextDir }
                        );
                      }}
                      className="rounded border border-[#8B5CF6]/40 bg-[#1E1B4B] px-2 py-1 font-mono text-xs text-slate-100"
                    >
                      <option value="all">All Subfolders</option>
                      {subfolders.map((sf) => (
                        <option key={sf} value={sf}>
                          📁 {sf}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="Subfolder Handling Mode"
                      value={subfolderMode}
                      onChange={(e) => {
                        const next = e.target.value as SubfolderMode;
                        setSubfolderMode(next);
                        saveSubfolderMode(next);
                      }}
                      className="rounded border border-[#8B5CF6]/40 bg-[#1E1B4B] px-2 py-1 font-mono text-xs text-[#C4B5FD]"
                    >
                      <option value="separate_vaults">separate_vaults</option>
                      <option value="linked_alt_types">linked_alt_types</option>
                    </select>
                    <button
                      type="button"
                      aria-label="Refresh vault files"
                      disabled={isRefreshing}
                      onClick={() => void handleRefreshVault()}
                      className="inline-flex items-center gap-1 rounded border border-[#8B5CF6]/40 bg-[#1E1B4B] px-2.5 py-1 font-mono text-xs text-[#C4B5FD] hover:bg-[#8B5CF6]/20 disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
                        aria-hidden="true"
                      />
                      <span>{isRefreshing ? 'Refreshing...' : '↻ Refresh'}</span>
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={sqlInputRef}
                      type="file"
                      accept=".sql"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        const text = await file.text();
                        const { tableNames, records } = importSqlToAnymdRecords(text);
                        if (records.length > 0) {
                          handleLoaded([...records, ...files]);
                          setSqlBanner(
                            `Imported ${records.length} record(s) from SQL (${tableNames.join(', ')})`
                          );
                        } else {
                          setSqlBanner('No INSERT INTO rows found in SQL file.');
                        }
                        e.target.value = '';
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => sqlInputRef.current?.click()}
                      className="rounded-lg border border-[#8B5CF6]/50 bg-[#1E1B4B] px-2.5 py-1 text-[11px] font-semibold text-[#C4B5FD] hover:bg-[#8B5CF6]/20"
                    >
                      Import from SQL
                    </button>
                    <button
                      type="button"
                      onClick={handleExportSql}
                      className="rounded-lg border border-amber-400/50 bg-amber-950/30 px-2.5 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-950/50"
                    >
                      Export to SQL (😢)
                    </button>
                  </div>
                </div>

                {sqlBanner && (
                  <div role="status" aria-live="polite" className="rounded-xl border border-amber-400/40 bg-amber-950/30 px-3 py-2 text-xs text-amber-200">
                    {sqlBanner}
                  </div>
                )}

                {/* Scan Summary & Extension Breakdown */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#8B5CF6]/30 bg-[#0F0D24] px-3 py-2 text-xs">
                  <div className="font-mono text-emerald-300">
                    Total Files: {scanSummary.totalFiles} · AnyMD DB: {scanSummary.anymdDbCount} · Unindexed Assets (Vaultr): {scanSummary.unindexedAssetCount}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {Object.entries(scanSummary.extCounts).map(([ext, count]) => (
                      <span
                        key={ext}
                        className="rounded border border-[#8B5CF6]/30 bg-[#1E1B4B] px-1.5 py-0.5 font-mono text-[10px] text-[#C4B5FD]"
                      >
                        {ext}: {count}
                      </span>
                    ))}
                    {scanSummary.anymdDbCount === 0 && scanSummary.totalFiles > 0 && isVaultrEnabled && (
                      <button
                        type="button"
                        onClick={() => setActiveTab('vaultr')}
                        className="rounded-lg bg-[#8B5CF6] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#7C3AED]"
                      >
                        Open in Vaultr to Generate Sidecars →
                      </button>
                    )}
                  </div>
                </div>

                {journalStickers.length > 0 && (
                  <div className="rounded-none border-2 border-black bg-[#2E1A47] p-2 space-y-1.5 shadow-[4px_4px_0px_#000]">
                    <div className="flex items-center justify-between font-mono text-[11px] font-bold text-[#FFFBEB]">
                      <span>✨ Journal Stickers (journal/stickers/)</span>
                      <button
                        type="button"
                        onClick={() => setActiveTab('bujo')}
                        className="rounded-none border border-black bg-[#E6E6FA] px-2 py-0.5 text-[10px] font-bold text-black"
                      >
                        Open Bujo Studio →
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-0 border border-black sm:grid-cols-4 lg:grid-cols-6">
                      {journalStickers.map((st) => (
                        <button
                          key={st.stem}
                          type="button"
                          onClick={() => {
                            if (st.sidecarPath) {
                              const sidecarFile = files.find(
                                (sf) => sf.relativePath.replace(/\\/g, '/').toLowerCase() === st.sidecarPath.toLowerCase()
                              );
                              if (sidecarFile) selectFileForEdit(sidecarFile);
                            }
                          }}
                          className="flex flex-col items-start gap-1 border border-black bg-[#1E1E2E] p-1.5 text-left hover:bg-[#3B2460]"
                        >
                          {st.thumbnailUrl ? (
                            <img
                              src={st.thumbnailUrl}
                              alt={st.title}
                              className="h-12 w-full border border-black bg-[#FFFBEB] object-contain"
                            />
                          ) : (
                            <div className="flex h-12 w-full items-center justify-center border border-black bg-[#2E1A47] font-mono text-[9px] text-[#E6E6FA]">
                              {st.stem}
                            </div>
                          )}
                          <span className="w-full truncate font-mono text-[10px] font-bold text-[#E6E6FA]">
                            {st.title}
                          </span>
                          <div className="flex flex-wrap gap-0.5">
                            {st.pills.map((pill) => (
                              <span
                                key={pill}
                                className="border border-black bg-[#FFFBEB] px-1 font-mono text-[8px] font-bold text-black"
                              >
                                {pill}
                              </span>
                            ))}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  {/* Spreadsheet Table */}
                  <div className="overflow-x-auto rounded-xl border border-[#8B5CF6]/30 bg-[#0F0D24]">
                    <table className="w-full text-left font-mono text-xs">
                      <thead className="border-b border-[#8B5CF6]/30 bg-[#1E1B4B] text-[#C4B5FD]">
                        <tr>
                          <th className="px-3 py-2">Name</th>
                          <th className="px-3 py-2">Schema</th>
                          <th className="px-3 py-2">Ext</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredFiles.map((f) => {
                          const rowMeta = parseYamlFrontmatter(f.content || '').metadata;
                          const rowSchema = String(rowMeta.schema || rowMeta.type || CORE_SCHEMA_ID);
                          const rowThumb = resolveFileExplorerThumbnail(f, files, {
                            rcloneRemote: activeRemote?.remote,
                          });
                          return (
                            <tr
                              key={f.relativePath}
                              onClick={() => selectFileForEdit(f)}
                              className={`cursor-pointer border-b border-[#8B5CF6]/15 hover:bg-[#1E1B4B]/60 ${
                                selectedFile?.relativePath === f.relativePath ? 'bg-[#1E1B4B]' : ''
                              }`}
                            >
                              <td className="px-3 py-2 font-semibold text-slate-100">
                                <div className="flex items-center gap-2">
                                  {rowThumb && (
                                    <img
                                      src={rowThumb}
                                      alt={f.name}
                                      className="h-8 w-8 shrink-0 border border-black bg-[#FFFBEB] object-contain"
                                    />
                                  )}
                                  <span>{f.name}</span>
                                </div>
                              </td>
                              <td className="px-3 py-2 text-[#C4B5FD]">{rowSchema}</td>
                              <td className="px-3 py-2 text-emerald-300">
                                {f.ext || getFileExtension(f.name)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Live DB Editor / Viewer */}
                  {selectedFile && (() => {
                    const parsed = parseYamlFrontmatter(selectedFile.content || '');
                    const pluginMeta =
                      parsed.metadata.plugin_meta &&
                      typeof parsed.metadata.plugin_meta === 'object' &&
                      !Array.isArray(parsed.metadata.plugin_meta)
                        ? (parsed.metadata.plugin_meta as Record<string, unknown>)
                        : null;
                    return (
                      <div className="rounded-xl border border-[#8B5CF6]/30 bg-[#0F0D24] p-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#8B5CF6]/25 pb-2 font-mono text-xs text-[#C4B5FD]">
                          <div className="flex min-w-0 flex-wrap items-center gap-2">
                            <span className="break-all">{selectedFile.relativePath}</span>
                            <code className="break-all rounded border border-emerald-500/30 bg-[#0d0b14] px-1.5 py-0.5 text-[10px] text-emerald-300">
                              {formatVaultrUri(chosenFolderLabel || 'local', selectedFile.relativePath)}
                            </code>
                            <span className="rounded border border-[#8B5CF6]/40 bg-[#1E1B4B] px-1.5 py-0.5 text-[10px]">
                              schema: {String(parsed.metadata.schema || CORE_SCHEMA_ID)}
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            {isDirty && <span className="text-amber-300">Unsaved</span>}
                            {saveToast && <span className="text-emerald-300">{saveToast}</span>}
                            <button
                              type="button"
                              onClick={handleSaveSelectedFile}
                              className="rounded bg-[#8B5CF6] px-2.5 py-0.5 text-[11px] font-semibold text-white hover:bg-[#7C3AED]"
                            >
                              Save Changes
                            </button>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-[#8B5CF6]/20 bg-[#0d0b14] px-2.5 py-1.5 text-[11px]">
                          {primaryReturnPath && primaryReturnPath !== selectedFile.relativePath && (
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedPath(primaryReturnPath);
                                setPrimaryReturnPath(null);
                              }}
                              className="rounded border border-[#8B5CF6]/50 bg-[#151221] px-2 py-0.5 font-semibold text-[#C4B5FD] hover:bg-[#8B5CF6]/20"
                            >
                              ← Back to Primary Record
                            </button>
                          )}
                          {(linkedAltMap.get(selectedFile.relativePath) ?? []).map((altPath) => {
                            const extBadge = getFileExtension(altPath).replace(/^\./, '').toUpperCase() || 'FILE';
                            return (
                              <button
                                key={altPath}
                                type="button"
                                onClick={() => {
                                  setPrimaryReturnPath(selectedFile.relativePath);
                                  setSelectedPath(altPath);
                                }}
                                className="inline-flex items-center gap-1.5 rounded border border-[#8B5CF6]/40 bg-[#151221] px-2 py-0.5 font-mono text-[10px] text-[#C4B5FD] hover:bg-[#8B5CF6]/25"
                              >
                                <span className="rounded bg-[#8B5CF6]/30 px-1 py-0.5 text-[9px] font-bold text-white">
                                  {extBadge}
                                </span>
                                <span>{altPath}</span>
                              </button>
                            );
                          })}
                          {!linkedAltFolder && (
                            <span className="text-[10px] text-slate-400">
                              No alt-filetype folder linked yet — use &quot;Link to Vault&quot; on a subfolder above.
                            </span>
                          )}
                        </div>

                        {(() => {
                          const amMeta =
                            pluginMeta?.asset_manager && typeof pluginMeta.asset_manager === 'object'
                              ? (pluginMeta.asset_manager as Record<string, unknown>)
                              : null;
                          const groupId = String(
                            parsed.metadata.entity_group_id || amMeta?.entity_group_id || ''
                          );
                          if (!groupId) return null;
                          const grouped = groupLinkedEditions(files, groupId);
                          return (
                            <div className="rounded-lg border border-[#8B5CF6]/25 bg-[#0d0b14] p-2 text-[11px] space-y-1">
                              <div className="font-semibold text-[#C4B5FD]">
                                Linked Editions ({groupId})
                              </div>
                              {grouped.physicalEditions.length > 0 && (
                                <div className="flex flex-wrap items-center gap-1">
                                  <span className="text-[10px] text-slate-400">Physical Editions:</span>
                                  {grouped.physicalEditions.map((ed) => (
                                    <button
                                      key={ed.relativePath}
                                      type="button"
                                      onClick={() => setSelectedPath(ed.relativePath)}
                                      className="rounded border border-[#8B5CF6]/40 bg-[#151221] px-1.5 py-0.5 font-mono text-[10px] text-[#C4B5FD]"
                                    >
                                      {ed.name}
                                    </button>
                                  ))}
                                </div>
                              )}
                              {grouped.digitalFiles.length > 0 && (
                                <div className="flex flex-wrap items-center gap-1">
                                  <span className="text-[10px] text-slate-400">Digital Files:</span>
                                  {grouped.digitalFiles.map((ed) => (
                                    <button
                                      key={ed.relativePath}
                                      type="button"
                                      onClick={() => setSelectedPath(ed.relativePath)}
                                      className="rounded border border-[#8B5CF6]/40 bg-[#151221] px-1.5 py-0.5 font-mono text-[10px] text-[#C4B5FD]"
                                    >
                                      {ed.name}
                                    </button>
                                  ))}
                                </div>
                              )}
                              {grouped.soundtracks.length > 0 && (
                                <div className="flex flex-wrap items-center gap-1">
                                  <span className="text-[10px] text-slate-400">Soundtracks / Companions:</span>
                                  {grouped.soundtracks.map((ed) => (
                                    <button
                                      key={ed.relativePath}
                                      type="button"
                                      onClick={() => setSelectedPath(ed.relativePath)}
                                      className="rounded border border-[#8B5CF6]/40 bg-[#151221] px-1.5 py-0.5 font-mono text-[10px] text-[#C4B5FD]"
                                    >
                                      {ed.name}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          );
                        })()}

                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 text-xs">
                          <input
                            type="text"
                            aria-label="Record Title"
                            placeholder="Title"
                            value={editTitle}
                            onChange={(e) => { setEditTitle(e.target.value); setIsDirty(true); }}
                            className="rounded border border-[#8B5CF6]/30 bg-[#1E1B4B]/60 px-2 py-1 text-slate-100"
                          />
                          <input
                            type="text"
                            aria-label="Record Status"
                            placeholder="Status"
                            value={editStatus}
                            onChange={(e) => { setEditStatus(e.target.value); setIsDirty(true); }}
                            className="rounded border border-[#8B5CF6]/30 bg-[#1E1B4B]/60 px-2 py-1 text-slate-100"
                          />
                          <input
                            type="text"
                            aria-label="Record Tags"
                            placeholder="tag1, tag2"
                            value={editTags}
                            onChange={(e) => { setEditTags(e.target.value); setIsDirty(true); }}
                            className="rounded border border-[#8B5CF6]/30 bg-[#1E1B4B]/60 px-2 py-1 text-slate-100"
                          />
                        </div>

                        <textarea
                          aria-label="Record Body"
                          value={editBody}
                          onChange={(e) => { setEditBody(e.target.value); setIsDirty(true); }}
                          rows={10}
                          className="w-full rounded-lg border border-[#8B5CF6]/30 bg-black/40 p-2.5 font-mono text-xs text-slate-200"
                        />

                        {pluginMeta && (
                          <div className="rounded-lg border border-[#8B5CF6]/25 bg-[#1E1B4B]/40 p-2 text-[10px] font-mono">
                            <div className="font-semibold text-[#C4B5FD]">plugin_meta namespaces:</div>
                            <pre className="mt-1 max-h-24 overflow-auto text-slate-300">
                              {JSON.stringify(pluginMeta, null, 2)}
                            </pre>
                          </div>
                        )}
                        {(() => {
                          const detailThumb = resolveFileExplorerThumbnail(selectedFile, files, {
                            rcloneRemote: activeRemote?.remote,
                          });
                          const isBujoFile =
                            selectedFile.relativePath.toLowerCase().endsWith('.bujo.md') ||
                            selectedFile.relativePath.toLowerCase().endsWith('.stencil.yaml');
                          return (
                            <>
                              {isBujoFile && (
                                <div className="flex items-center justify-between rounded-none border-2 border-black bg-[#2E1A47] px-2.5 py-1.5 text-xs">
                                  <span className="font-mono text-[#FFFBEB]">
                                    💜 Bujo flat-file record detected
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => setActiveTab('bujo')}
                                    className="rounded-none border border-black bg-[#FFFBEB] px-2 py-0.5 font-mono text-[11px] font-bold text-black"
                                  >
                                    Open in Bujo Studio →
                                  </button>
                                </div>
                              )}
                              {detailThumb && (
                                <div className="flex items-center gap-3 rounded-none border-2 border-black bg-[#1E1E2E] p-2">
                                  <img
                                    src={detailThumb}
                                    alt={String(parsed.metadata.title || selectedFile.name)}
                                    className="h-20 w-20 border border-black bg-[#FFFBEB] object-contain"
                                  />
                                  <div className="font-mono text-[10px] text-[#E6E6FA] break-all">
                                    <div className="font-bold text-[#FFFBEB]">Preview Thumbnail</div>
                                    <div>
                                      {typeof parsed.metadata.thumbnail === 'string' && parsed.metadata.thumbnail
                                        ? resolveThumbnailPlaceholder(parsed.metadata.thumbnail)
                                        : selectedFile.relativePath}
                                    </div>
                                  </div>
                                </div>
                              )}
                              {!detailThumb &&
                                typeof parsed.metadata.thumbnail === 'string' &&
                                parsed.metadata.thumbnail && (
                                  <div className="rounded-lg border border-[#8B5CF6]/25 bg-[#1E1B4B]/40 px-2.5 py-1.5 text-[10px] font-mono text-emerald-300">
                                    Thumbnail: {resolveThumbnailPlaceholder(parsed.metadata.thumbnail)}
                                  </div>
                                )}
                            </>
                          );
                        })()}
                      </div>
                    );
                  })()}
                </div>

                {/* DB View Vaultr Recommendation Notice */}
                {!vaultrNoticeDismissed && isVaultrEnabled && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#8B5CF6]/40 bg-[#1E1B4B]/50 px-3 py-2 text-xs">
                    <span className="text-slate-200">
                      Need rich file-type schemas (<code>text</code>, <code>audio</code>, <code>video</code>, <code>ebook</code>, <code>image</code>, <code>archive</code>) or custom sample-file schemas?
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setActiveTab('vaultr')}
                        className="rounded-lg bg-[#8B5CF6] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#7C3AED]"
                      >
                        Open in Vaultr →
                      </button>
                      <button
                        type="button"
                        onClick={() => setVaultrNoticeDismissed(true)}
                        className="rounded border border-slate-700 px-2 py-1 text-[11px] text-slate-400 hover:text-white"
                      >
                        Dismiss
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {activeTab === 'writr' && (
          <WritrWorkspace
            files={files}
            onFilesChange={handleWritrFilesChange}
            onOpenFlyingCarpet={isCarpetEnabled ? () => setActiveTab('carpet') : undefined}
            activeScopeDir={navScope.kind === 'folder' ? navScope.path : null}
            activeTagFilter={navScope.kind === 'tag' ? navScope.tag : null}
            initialPath={writrInitialPath}
            onClearScope={() => {
              setNavScope({ kind: 'all' });
              setSelectedSubfolder('all');
              setWritrInitialPath(null);
            }}
          />
        )}

        {activeTab === 'bujo' && (
          <React.Suspense
            fallback={
              <div className="border-2 border-black bg-[#1E1E2E] p-3 font-mono text-xs text-[#FFFBEB]">
                Loading Bujo Studio...
              </div>
            }
          >
            <LazyPretentiousBujoWorkspace
              files={files}
              onFilesChange={handleLoaded}
              activeRemoteName={activeRemote?.remote}
              initialPagePath={
                selectedFile?.relativePath?.toLowerCase().endsWith('.bujo.md')
                  ? selectedFile.relativePath
                  : null
              }
            />
          </React.Suspense>
        )}

        {activeTab === 'excalidraw' && isExcalidrawEnabled && (
          <React.Suspense
            fallback={
              <div className="border-2 border-black bg-[#1E1E2E] p-3 font-mono text-xs text-[#FFFBEB]">
                Loading Excalidraw Layout Board...
              </div>
            }
          >
            <LazyExcalidrawLayoutBoard files={files} onFilesChange={handleLoaded} />
          </React.Suspense>
        )}

        {activeTab === 'rnote' && isRnoteEnabled && (
          <React.Suspense
            fallback={
              <div className="border-2 border-black bg-[#1E1E2E] p-3 font-mono text-xs text-[#FFFBEB]">
                Loading Rnote Bridge...
              </div>
            }
          >
            <LazyRnoteBridgePanel files={files} onFilesChange={handleLoaded} />
          </React.Suspense>
        )}

        {activeTab === 'runner' && isRunnerEnabled && (
          <React.Suspense
            fallback={
              <div className="border-2 border-black bg-[#1E1E2E] p-3 font-mono text-xs text-[#FFFBEB]">
                Loading Runner Queue...
              </div>
            }
          >
            <LazyRunnerQueuePanel />
          </React.Suspense>
        )}

        {activeTab === 'carpet' && isCarpetEnabled && (
          <React.Suspense
            fallback={
              <div className="border-2 border-black bg-[#1E1E2E] p-3 font-mono text-xs text-[#FFFBEB]">
                Loading Flying Carpet Q&amp;A...
              </div>
            }
          >
            <LazyFlyingCarpetQaPanel files={files} onFilesChange={handleLoaded} />
          </React.Suspense>
        )}

        {activeTab === 'vaultr' && isVaultrEnabled && (
          <div className="rounded-2xl border border-[#8B5CF6]/40 bg-[#0F0D24] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="inline-flex items-center gap-2 text-base font-bold text-[#C4B5FD]">
                <Layers className="h-4 w-4" aria-hidden="true" />
                <span>Vaultr — Sidecar &amp; Routing Pipeline</span>
              </h2>
              <span className="font-mono text-xs text-emerald-300">
                {markdownFiles.length} Markdown · {sidecarFiles.length} YAML Sidecars
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#8B5CF6]/30 bg-[#0d0b14] p-2.5 text-xs">
              <span className="font-semibold text-[#C4B5FD]">Bulk Actions:</span>
              <button
                type="button"
                onClick={() => {
                  const res = runFullScanAndGenerateSidecars(files, activeRemote?.remote);
                  handleLoaded(res.nextFiles);
                  setSaveToast(`Created ${res.sidecarsGenerated} generic sidecars ✓`);
                }}
                className="rounded border border-emerald-500/50 bg-emerald-950/30 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-950/50"
              >
                Create All Generic Sidecars
              </button>
              <button
                type="button"
                onClick={() => {
                  const res = applyFiletypeTemplatesToBatch(files, extSchemaOverrides);
                  handleLoaded(res.nextFiles);
                  setSaveToast(`Applied filetype templates to ${res.assignedCount} items ✓`);
                }}
                className="rounded bg-[#8B5CF6] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#7C3AED]"
              >
                Apply Filetype Templates to All
              </button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-slate-300">
                Manages <code>.agv-sidecar.yaml</code> placeholders and <code>plugin_meta.vaultr</code> routing over your live loaded files.
              </p>
              <label className="inline-flex items-center gap-2 text-xs font-mono text-[#C4B5FD]">
                <span>Sidecar Mode:</span>
                <select
                  aria-label="Sidecar Storage Mode"
                  value={sidecarMode}
                  onChange={(e) => {
                    const next = e.target.value as SidecarStorageMode;
                    setSidecarMode(next);
                    saveSidecarStorageMode(next);
                  }}
                  className="rounded border border-[#8B5CF6]/40 bg-[#1E1B4B] px-2 py-1 text-xs text-slate-100"
                >
                  <option value="folder">folder (.yaml beside/cache)</option>
                  <option value="inline">inline (YAML frontmatter)</option>
                  <option value="anymdz">anymdz (.anymdz container)</option>
                </select>
              </label>
            </div>
            {hasMassiveCandidate && !DEFAULT_ANYZIP_READY && (
              <div role="status" aria-live="polite" className="rounded-lg border border-amber-400/40 bg-amber-950/30 px-3 py-2 text-xs font-mono text-amber-200">
                Massive file (&gt;=200 MB) detected — AnyZip record deferred until AnyZip builder is ready.
              </div>
            )}

            {/* Pre-Built Vaultr Schema Templates */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-[#C4B5FD]">
                Pre-Built Schema Templates (Click to Apply to Selected File)
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[...PREBUILT_VAULTR_SCHEMAS, ...customSchemas].map((schema) => (
                  <button
                    key={schema.id}
                    type="button"
                    onClick={() => {
                      if (!selectedFile) return;
                      const nextContent = applySchemaToRecord(selectedFile, schema);
                      setVaultrPreview(nextContent);
                      const updated = files.map((f) =>
                        f.relativePath === selectedFile.relativePath
                          ? { ...f, content: nextContent, isAnymdDb: true }
                          : f
                      );
                      onFilesLoaded(updated);
                    }}
                    className="rounded-lg border border-[#8B5CF6]/40 bg-[#1E1B4B] px-2.5 py-1 font-mono text-[11px] text-[#C4B5FD] hover:bg-[#8B5CF6]/30"
                  >
                    {schema.id}
                  </button>
                ))}
              </div>
            </div>

            {/* Custom Schema From Sample File */}
            <div className="rounded-xl border border-[#8B5CF6]/30 bg-[#1E1B4B]/40 p-3 space-y-2 text-xs">
              <div className="font-semibold text-[#C4B5FD]">
                Create Custom Schema from Sample File
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Sample File"
                  value={sampleFilePath || files[0]?.relativePath || ''}
                  onChange={(e) => setSampleFilePath(e.target.value)}
                  className="rounded border border-[#8B5CF6]/40 bg-[#0F0D24] px-2 py-1 font-mono text-[11px] text-slate-100"
                >
                  {files.map((f) => (
                    <option key={f.relativePath} value={f.relativePath}>
                      {f.relativePath}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  aria-label="Custom Schema ID"
                  placeholder="vaultr/loris_custom_epubes"
                  value={customSchemaId}
                  onChange={(e) => setCustomSchemaId(e.target.value)}
                  className="flex-1 rounded border border-[#8B5CF6]/40 bg-[#0F0D24] px-2 py-1 font-mono text-[11px] text-slate-100"
                />
                <button
                  type="button"
                  onClick={() => {
                    const sample =
                      files.find((f) => f.relativePath === sampleFilePath) ?? files[0];
                    if (!sample) return;
                    const [ns, name] = customSchemaId.includes('/')
                      ? customSchemaId.split('/', 2)
                      : ['vaultr', customSchemaId];
                    const fields = extractSampleFileSchemaFields(sample);
                    const nextList = saveCustomSchema({
                      id: `${ns}/${name}`,
                      namespace: ns,
                      name,
                      label: name,
                      fields,
                    });
                    setCustomSchemas(nextList);
                    setCustomSchemaToast('Saved ✓');
                  }}
                  className="rounded-lg bg-[#8B5CF6] px-3 py-1 text-[11px] font-semibold text-white hover:bg-[#7C3AED]"
                >
                  Save Custom Schema
                </button>
                {customSchemaToast && (
                  <span role="status" aria-live="polite" className="text-[11px] font-mono text-emerald-300">
                    {customSchemaToast}
                  </span>
                )}
              </div>
            </div>

            <div className="space-y-2">
              {files.slice(0, 25).map((f) => (
                <div
                  key={f.relativePath}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#8B5CF6]/25 bg-[#1E1B4B]/40 px-3 py-2 text-xs"
                >
                  <span className="font-mono text-slate-200">
                    {f.relativePath} <span className="text-slate-400">({f.ext || getFileExtension(f.name)})</span>
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(f.ext || getFileExtension(f.name)) === '.zip' && (
                      <button
                        type="button"
                        onClick={() => {
                          const updated = writePluginMeta(
                            f.content || `---\ntitle: "${f.name}"\n---\n`,
                            'vaultr',
                            {
                              zipVirtualFolder: true,
                              zipHeaderValid: true,
                              virtualMount: f.relativePath,
                            }
                          );
                          setVaultrPreview(updated);
                        }}
                        className="rounded border border-emerald-400/50 bg-emerald-950/40 px-2 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-950/60"
                      >
                        Treat ZIP as Folder
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        const updated = writePluginMeta(f.content || `---\ntitle: "${f.name}"\n---\n`, 'vaultr', {
                          routed_state: 'sidecar-ready',
                          source_ext: f.ext || getFileExtension(f.name),
                          checked_at: new Date().toISOString(),
                        });
                        setVaultrPreview(updated);
                      }}
                      className="rounded bg-[#8B5CF6] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#7C3AED]"
                    >
                      Generate .agv-sidecar.yaml Preview
                    </button>
                  </div>
                </div>
              ))}
            </div>
            {vaultrPreview && (
              <pre className="max-h-56 overflow-auto rounded-lg border border-emerald-500/30 bg-black/50 p-3 font-mono text-[11px] text-emerald-200">
                {vaultrPreview}
              </pre>
            )}
          </div>
        )}

        {activeTab === 'anyzip' && isAnyZipEnabled && (
          <div className="rounded-2xl border border-[#8B5CF6]/40 bg-[#0F0D24] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="inline-flex items-center gap-2 text-base font-bold text-[#C4B5FD]">
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                <span>AnyZip — Structural Wireframe &amp; YAML Delta Inspector</span>
              </h2>
              <span className="font-mono text-xs text-emerald-300">
                plugin_meta.anyzip
              </span>
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {markdownFiles.slice(0, 10).map((f) => {
                const { metadata } = parseYamlFrontmatter(f.content);
                return (
                  <div
                    key={f.relativePath}
                    className="rounded-xl border border-[#8B5CF6]/25 bg-[#1E1B4B]/40 p-3 text-xs"
                  >
                    <div className="font-mono font-semibold text-[#C4B5FD]">
                      {f.name}
                    </div>
                    <pre className="mt-1.5 max-h-36 overflow-auto font-mono text-[10px] text-slate-300">
                      {JSON.stringify(metadata, null, 2)}
                    </pre>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {activeTab === 'kittlibr' && isKittlibrEnabled && (
          <div className="rounded-2xl border border-[#8B5CF6]/40 bg-[#0F0D24] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="inline-flex items-center gap-2 text-base font-bold text-[#C4B5FD]">
                <BookOpen className="h-4 w-4" aria-hidden="true" />
                <span>Kittlibr — Library Metadata &amp; Sidecar Bridge</span>
              </h2>
              <button
                type="button"
                onClick={async () => {
                  const remoteFiles = await listRcloneRemoteFiles('davjump:', 'kittlib');
                  if (remoteFiles.length > 0) handleLoaded(remoteFiles);
                }}
                className="rounded-lg bg-[#8B5CF6] px-3 py-1 text-xs font-semibold text-white hover:bg-[#7C3AED]"
              >
                Browse davjump:kittlib
              </button>
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {files.slice(0, 10).map((f) => {
                const { metadata } = parseYamlFrontmatter(f.content);
                return (
                  <div
                    key={f.relativePath}
                    className="rounded-xl border border-[#8B5CF6]/25 bg-[#1E1B4B]/40 p-3 text-xs"
                  >
                    <div className="font-mono font-semibold text-[#C4B5FD]">{f.name}</div>
                    <div className="mt-1 font-mono text-[10px] text-slate-300">
                      {String(metadata.title ?? f.name)}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </main>

      {/* Vault Load Modal (rclone + Local Folder Chooser) */}
      {isVaultLoadModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="vault-load-modal-title"
        >
          <div className="w-full max-w-lg rounded-2xl border border-[#8B5CF6]/50 bg-[#0F0D24] p-5 text-slate-100 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-[#8B5CF6]/30 pb-2">
              <h2 id="vault-load-modal-title" className="text-sm font-bold text-[#C4B5FD]">
                Load / Reconnect Vault Source
              </h2>
              <button
                type="button"
                onClick={() => setIsVaultLoadModalOpen(false)}
                className="rounded px-2 py-0.5 text-xs text-slate-400 hover:text-white"
              >
                Close
              </button>
            </div>

            {lostHandleWarning && (
              <div role="status" aria-live="polite" className="rounded-lg border border-amber-400/50 bg-amber-950/30 p-2.5 text-xs text-amber-200">
                {lostHandleWarning}
              </div>
            )}

            <div className="space-y-2 rounded-xl border border-[#8B5CF6]/30 bg-[#1E1B4B]/40 p-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#C4B5FD]">rclone Remote</span>
                <button
                  type="button"
                  onClick={async () => {
                    const host = typeof window !== 'undefined' ? window.location.hostname : '';
                    const res = await detectRcloneBridge(loadRcloneHostPrefs(), host, 2000);
                    setModalRemotes(res.remotes ?? []);
                  }}
                  className="rounded bg-[#8B5CF6] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#7C3AED]"
                >
                  Detect rclone
                </button>
              </div>
              {modalRemotes.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {modalRemotes.map((r) => {
                    const fsName = normalizeRemoteName(r);
                    return (
                      <button
                        key={r}
                        type="button"
                        onClick={async () => {
                          setModalSelectedRemote(fsName);
                          setModalLoadStatus(null);
                          setModalLoadingDirs(true);
                          try {
                            const dirs = await listRcloneTopLevelDirs(fsName);
                            setModalTopLevelDirs(dirs);
                          } finally {
                            setModalLoadingDirs(false);
                          }
                        }}
                        className={`rounded border px-2 py-0.5 font-mono text-[11px] ${
                          modalSelectedRemote === fsName || modalSelectedRemote === r
                            ? 'border-emerald-400 bg-emerald-950/50 text-emerald-200'
                            : 'border-[#8B5CF6]/40 bg-[#0F0D24] text-[#C4B5FD]'
                        }`}
                      >
                        {r}
                      </button>
                    );
                  })}
                </div>
              )}
              {modalSelectedRemote && (
                <div className="space-y-2 pt-1">
                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="Subfolder (optional)"
                      value={modalSubpath}
                      onChange={(e) => setModalSubpath(e.target.value)}
                      className="flex-1 rounded border border-[#8B5CF6]/40 bg-[#0F0D24] px-2 py-1 font-mono text-[11px] text-slate-100"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        const fsName = normalizeRemoteName(modalSelectedRemote);
                        const sub = normalizeRemoteSubpath(modalSubpath);
                        const fresh = await listRcloneRemoteFiles(fsName, sub);
                        if (fresh.length === 0) {
                          setModalLoadStatus(`0 files found in ${fsName}${sub || '/'}`);
                        } else {
                          setModalLoadStatus(null);
                          handleLoaded(fresh);
                          setIsVaultLoadModalOpen(false);
                        }
                      }}
                      className="rounded bg-[#8B5CF6] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#7C3AED]"
                    >
                      Load Remote
                    </button>
                  </div>
                  {modalLoadingDirs && (
                    <div className="text-[11px] text-[#C4B5FD]">Loading folders...</div>
                  )}
                  {!modalLoadingDirs && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={async () => {
                          setModalSubpath('');
                          const fsName = normalizeRemoteName(modalSelectedRemote);
                          const fresh = await listRcloneRemoteFiles(fsName, '');
                          if (fresh.length === 0) {
                            setModalLoadStatus(`0 files found in ${fsName}/`);
                          } else {
                            setModalLoadStatus(null);
                            handleLoaded(fresh);
                            setIsVaultLoadModalOpen(false);
                          }
                        }}
                        className="rounded border border-[#8B5CF6]/40 bg-[#0F0D24] px-2 py-0.5 font-mono text-[10px] text-[#C4B5FD] hover:bg-[#8B5CF6]/20"
                      >
                        Load Root (/)
                      </button>
                      {modalTopLevelDirs.map((dir) => (
                        <button
                          key={dir}
                          type="button"
                          onClick={() => {
                            setModalSubpath(dir);
                            setModalLoadStatus(null);
                          }}
                          className={`rounded border px-2 py-0.5 font-mono text-[10px] ${
                            modalSubpath === dir
                              ? 'border-emerald-400 bg-emerald-950/50 text-emerald-200'
                              : 'border-[#8B5CF6]/40 bg-[#0F0D24] text-[#C4B5FD] hover:bg-[#8B5CF6]/20'
                          }`}
                        >
                          📁 {dir}
                        </button>
                      ))}
                    </div>
                  )}
                  {modalLoadStatus && (
                    <div role="status" aria-live="polite" className="text-[11px] text-amber-300">
                      {modalLoadStatus}
                    </div>
                  )}
                  {isRcloneCsvOpen && (
                    <div className="mt-2 space-y-2 rounded-lg border border-[#8B5CF6]/40 bg-[#0d0b14] p-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-[#C4B5FD]">
                          Import rclone CSV / Terminal Output (Zero-Timeout Bypass)
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            const target = chosenFolderLabel.includes(':')
                              ? chosenFolderLabel
                              : `${activeRemote?.remote || 'davjump:'}${activeRemote?.subpath || 'meow-vault'}`;
                            const cmd = `rclone lsf -R --csv --format pst "${target}" | Out-File -Encoding utf8 "$env:USERPROFILE\\Downloads\\anymd-index.csv"`;
                            void navigator.clipboard?.writeText(cmd);
                            setScanStatusBanner('PowerShell command copied ✓');
                          }}
                          className="rounded bg-[#8B5CF6] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#7C3AED]"
                        >
                          Copy PowerShell Command
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#8B5CF6]/25 bg-[#151221] px-2.5 py-1.5 font-mono text-[10px] text-emerald-300">
                        <span className="truncate">
                          Output file: %USERPROFILE%\Downloads\anymd-index.csv
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard?.writeText('%USERPROFILE%\\Downloads\\anymd-index.csv');
                            setScanStatusBanner('Output path copied — paste into File Chooser ✓');
                          }}
                          className="rounded border border-[#8B5CF6]/40 bg-[#0d0b14] px-2 py-0.5 text-[10px] font-semibold text-[#C4B5FD] hover:bg-[#8B5CF6]/20"
                        >
                          Copy Path for File Chooser
                        </button>
                      </div>
                      <p className="text-[10px] text-slate-400">
                        Paste this path directly into the File Chooser dialog, or note that without a path the file is written to PowerShell&apos;s current working folder.
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => rcloneCsvInputRef.current?.click()}
                          className="rounded border border-[#8B5CF6]/50 bg-[#151221] px-2.5 py-1 text-[11px] font-semibold text-[#C4B5FD] hover:bg-[#8B5CF6]/20"
                        >
                          Upload .csv / .json / .txt Index
                        </button>
                      </div>
                      <textarea
                        rows={3}
                        placeholder="Or paste rclone lsf / lsjson terminal output here..."
                        value={rclonePasteText}
                        onChange={(e) => setRclonePasteText(e.target.value)}
                        className="w-full rounded border border-[#8B5CF6]/30 bg-[#151221] p-2 font-mono text-[11px] text-slate-100"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const parsed = parseRcloneIndexText(rclonePasteText);
                          if (parsed.files.length > 0) {
                            handleLoaded(parsed.files);
                            setScanStatusBanner(
                              `Imported ${parsed.files.length} files & ${parsed.dirs.length} folders from pasted output ✓`
                            );
                            setRclonePasteText('');
                            setIsRcloneCsvOpen(false);
                          }
                        }}
                        className="rounded bg-emerald-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500"
                      >
                        Import Pasted Output
                      </button>
                    </div>
                  )}
                  {isImportMenuOpen && (
                    <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-[#8B5CF6]/30 bg-[#0d0b14] p-2.5 text-xs">
                      <button
                        type="button"
                        onClick={() => {
                          setIsImportMenuOpen(false);
                          dbImportInputRef.current?.click();
                        }}
                        className="rounded bg-[#8B5CF6] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#7C3AED]"
                      >
                        Import Local File (.md / .yaml / .json / .sql)
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsImportMenuOpen(false);
                          setIsVaultLoadModalOpen(true);
                        }}
                        className="rounded border border-[#8B5CF6]/50 bg-[#151221] px-2.5 py-1 text-[11px] font-semibold text-[#C4B5FD] hover:bg-[#8B5CF6]/20"
                      >
                        Import from Cloud (rclone)
                      </button>
                    </div>
                  )}
                  {isLinkVaultOpen && (
                    <div className="mt-2 space-y-2 rounded-lg border border-[#8B5CF6]/30 bg-[#0d0b14] p-2.5 text-xs">
                      <div className="flex gap-2">
                        <input
                          type="text"
                          placeholder="Existing vault path or folder (e.g. M:\\Dosan-sama)"
                          value={linkVaultInput}
                          onChange={(e) => setLinkVaultInput(e.target.value)}
                          className="flex-1 rounded border border-[#8B5CF6]/40 bg-[#151221] px-2 py-1 font-mono text-[11px] text-slate-100"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            if (!linkVaultInput.trim()) return;
                            const res = saveLinkedExistingVault(linkVaultInput);
                            setActiveLinkedVault(res.active);
                            setLinkedVaults(res.recent);
                            setLinkVaultInput('');
                            setIsLinkVaultOpen(false);
                          }}
                          className="rounded bg-[#8B5CF6] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#7C3AED]"
                        >
                          Link Vault
                        </button>
                      </div>
                      {linkedVaults.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {linkedVaults.map((v) => (
                            <button
                              key={v}
                              type="button"
                              onClick={() => {
                                const res = saveLinkedExistingVault(v);
                                setActiveLinkedVault(res.active);
                                setLinkedVaults(res.recent);
                                setIsLinkVaultOpen(false);
                              }}
                              className="rounded border border-[#8B5CF6]/40 bg-[#151221] px-2 py-0.5 font-mono text-[10px] text-[#C4B5FD] hover:bg-[#8B5CF6]/20"
                            >
                              {v}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={async () => {
                  if (modalSelectedRemote) {
                    const fsName = normalizeRemoteName(modalSelectedRemote);
                    const sub = normalizeRemoteSubpath(modalSubpath);
                    const fresh = await listRcloneRemoteFiles(fsName, sub);
                    if (fresh.length > 0) {
                      handleLoaded([...files, ...fresh]);
                      setIsVaultLoadModalOpen(false);
                    } else {
                      setModalLoadStatus(`0 files found in ${fsName}${sub || '/'}`);
                    }
                  } else {
                    setModalLoadStatus(
                      'Select an rclone remote above to import from Cloud, or use Pick Files (All Types) below for local files.'
                    );
                  }
                }}
                className="rounded-xl border border-[#8B5CF6]/50 bg-[#1E1B4B] px-3 py-2 text-xs font-semibold text-[#C4B5FD] hover:bg-[#8B5CF6]/20"
              >
                Import DB / Vault
              </button>
              <button
                type="button"
                onClick={() => setIsLinkVaultOpen((o) => !o)}
                className="rounded-xl border border-[#8B5CF6]/50 bg-[#1E1B4B] px-3 py-2 text-xs font-semibold text-[#C4B5FD] hover:bg-[#8B5CF6]/20"
              >
                Link to Existing DB / Vault
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={async () => {
                  const res = await pickVaultFolder(folderInputRef.current);
                  if (res.mode === 'fsa') {
                    handleLoaded(res.files, res.rootName, { skippedDirs: res.skippedDirs });
                    setIsVaultLoadModalOpen(false);
                  }
                }}
                className="flex-1 rounded-xl border border-[#8B5CF6]/50 bg-[#1E1B4B] px-3 py-2 text-xs font-semibold text-[#C4B5FD] hover:bg-[#8B5CF6]/20"
              >
                Open Folder Chooser
              </button>
              <button
                type="button"
                onClick={() => {
                  fileInputRef.current?.click();
                  setIsVaultLoadModalOpen(false);
                }}
                className="flex-1 rounded-xl border border-[#8B5CF6]/50 bg-[#1E1B4B] px-3 py-2 text-xs font-semibold text-[#C4B5FD] hover:bg-[#8B5CF6]/20"
              >
                Pick Files (All Types)
              </button>
            </div>
            {modalSelectedRemote && (
              <div className="flex items-center justify-end gap-2 border-t border-[#8B5CF6]/30 pt-3">
                <button
                  type="button"
                  disabled={modalSaving}
                  onClick={async () => {
                    const fsName = normalizeRemoteName(modalSelectedRemote);
                    const sub = normalizeRemoteSubpath(modalSubpath);
                    saveActiveRemoteSource({ remote: fsName, subpath: sub });
                    const vaultLabel = `${fsName}${sub || '/'}`;
                    const savedVault = saveLinkedExistingVault(vaultLabel);
                    setActiveLinkedVault(savedVault.active);
                    setLinkedVaults(savedVault.recent);
                    setChosenFolderLabel(vaultLabel);
                    setLostHandleWarning(null);
                    setModalSaving(true);
                    setModalLoadStatus(null);
                    try {
                      const fresh = await listRcloneRemoteFiles(fsName, sub);
                      if (fresh.length === 0) {
                        setModalLoadStatus(`Saved ${fsName}${sub || '/'}, 0 files found`);
                      } else {
                        handleLoaded(fresh);
                        setIsVaultLoadModalOpen(false);
                      }
                    } catch (err) {
                      setModalLoadStatus(
                        `Saved ${fsName}${sub || '/'}, but fetch failed: ${err instanceof Error ? err.message : String(err)}`
                      );
                    } finally {
                      setModalSaving(false);
                    }
                  }}
                  className="rounded-xl bg-[#8B5CF6] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7C3AED] disabled:opacity-50"
                >
                  {modalSaving ? 'Saving & fetching folder contents...' : 'Save & Fetch Contents'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
