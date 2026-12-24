import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { AnymdHookRegistry } from '../anymd-core/AnymdHooks';
import type { PickedVaultFile } from '../utils/localFilePicker';
import {
  buildDefaultNewFileContent,
  filterFilesByVaultrTag,
  normalizeVaultRelPath,
  validateNewVaultFilePath,
} from '../utils/vaultNavigation';
import {
  atomicBulkCommit,
  atomicCreateVaultFile,
  atomicUpsertVaultFile,
  createManualBakSnapshot,
  formatJrnlrTimestamp,
  readPersistedVaultFile,
} from './atomicFlatFile';
import {
  LINE_HEIGHT_OPTIONS,
  LOCAL_FONT_PACKS,
  SURFACE_THEMES,
  WCAG_STYLE_COLOR_SWATCHES,
  ZOOM_PRESETS,
  addDocTab,
  applyMarkdownFormat,
  applySelectionFormatAction,
  buildScrollScriptHighlightSegments,
  computeDocumentMetrics,
  computeHexContrastRatio,
  createStylePreset,
  deleteDocTab,
  deleteStylePreset,
  duplicateStylePreset,
  generateMarkdownTable,
  insertBlockAtCursor,
  loadLocalFontFile,
  loadStylePresets,
  loadSurfaceConfig,
  parseDocTabs,
  parseStyledPreviewBlocks,
  renameDocTab,
  resolveScaledSheetPx,
  resolveStylePresetCss,
  resolveSurfaceFontFamily,
  saveStylePresetsAtomic,
  saveSurfaceConfig,
  selectionOverlapsYamlFrontmatter,
  serializeDocTabs,
  stripDocTabMarkers,
  updateDocTabContent,
  updateStylePreset,
  type DocTabNode,
  type EditorSurfaceConfig,
  type HighlightTokenKind,
  type LocalFontPackId,
  type MarkdownFormatAction,
  type PageWidthId,
  type SelectionFormatAction,
  type StyleFontSizeUnit,
  type StyleIndentUnit,
  type SurfaceThemeId,
  type TableColumnAlign,
  type WritrStylePreset,
} from './editorSurface';
import './editorSurface.css';
import {
  ALIAS_ENTITY_TYPES,
  ALIAS_TYPE_FIELD_SCHEMAS,
  SCROLL_SLASH_COMMANDS,
  bakeScrollScriptDocument,
  buildLinkedTableMarkdown,
  convertScrollScriptToken,
  deleteScrollScriptToken,
  detectBareRngAtCursor,
  evaluateBakeGate,
  executeSlashCommand,
  expandAliasAtCursor,
  filterRngPoolSuggestions,
  findAliasBacklinks,
  findScrollScriptTokenAtOffset,
  loadVaultRngPools,
  normalizeRngPoolInput,
  parseEntitiesYaml,
  parseLinkedCellTokens,
  parseMarkdownTables,
  parseScrollScript,
  renamePlusTokenAcrossFiles,
  replaceAliasAcrossFiles,
  replaceBareRngRange,
  replacePlusScopedAtomic,
  replacePlusTokenInText,
  resolveAliasGloballyAtomic,
  resolveAllLinkedCells,
  rollRngPoolValue,
  saveAliasIndexCardAtomic,
  type AliasEntityType,
  type AliasExpansionMode,
  type AliasUsageOccurrence,
  type BakeResult,
  type InteractiveScrollToken,
  type ScrollEntity,
} from './scrollScript';
import { submitRunnerJob } from './runnerQueueClient';

const LazyCandleRoom = lazy(() => import('./candleRoom'));

const ONBOARDING_STORAGE_KEY = 'anymd_writr_onboarding_v1';
const LONG_PRESS_MS = 460;
const DRAG_THRESHOLD_PX = 8;

const TOKEN_CLASS_MAP: Record<Exclude<HighlightTokenKind, 'plain'>, string> = {
  note: 'writr-tok-note',
  alias: 'writr-tok-alias',
  'alias-unresolved': 'writr-tok-alias-unresolved',
  plus: 'writr-tok-plus',
  rng: 'writr-tok-rng',
  cmd: 'writr-tok-cmd',
  link: 'writr-tok-link',
};

const FORMAT_BUTTONS: ReadonlyArray<{
  action: MarkdownFormatAction;
  label: string;
  title: string;
}> = [
  { action: 'h1', label: 'H1', title: 'Heading 1' },
  { action: 'h2', label: 'H2', title: 'Heading 2' },
  { action: 'h3', label: 'H3', title: 'Heading 3' },
  { action: 'bold', label: 'B', title: 'Bold (**text**)' },
  { action: 'italic', label: 'I', title: 'Italic (*text*)' },
  { action: 'quote', label: '❝', title: 'Blockquote (> line)' },
  { action: 'ul', label: '• List', title: 'Bullet list (- line)' },
  { action: 'ol', label: '1. List', title: 'Numbered list (1. line)' },
];

interface WritrOnboardingState {
  step: 'open' | 'save' | 'reopen' | 'done';
  activePath: string;
  cursorOffset: number;
  dismissed: boolean;
  lastChecksum?: string;
  lastSource?: string;
}

function loadOnboardingState(fallbackPath: string): WritrOnboardingState {
  try {
    if (typeof localStorage === 'undefined') {
      return { step: 'open', activePath: fallbackPath, cursorOffset: 0, dismissed: false };
    }
    const raw = localStorage.getItem(ONBOARDING_STORAGE_KEY);
    if (!raw) {
      return { step: 'open', activePath: fallbackPath, cursorOffset: 0, dismissed: false };
    }
    const parsed = JSON.parse(raw) as Partial<WritrOnboardingState>;
    return {
      step:
        parsed.step === 'save' || parsed.step === 'reopen' || parsed.step === 'done'
          ? parsed.step
          : 'open',
      activePath: parsed.activePath || fallbackPath,
      cursorOffset: Number(parsed.cursorOffset || 0),
      dismissed: Boolean(parsed.dismissed),
      lastChecksum: parsed.lastChecksum,
      lastSource: parsed.lastSource,
    };
  } catch {
    return { step: 'open', activePath: fallbackPath, cursorOffset: 0, dismissed: false };
  }
}

function saveOnboardingState(state: WritrOnboardingState): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(ONBOARDING_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage errors
  }
}

export interface WritrWorkspaceProps {
  files: PickedVaultFile[];
  onFilesChange: (nextFiles: PickedVaultFile[]) => void;
  onOpenFlyingCarpet?: () => void;
  activeScopeDir?: string | null;
  activeTagFilter?: string | null;
  initialPath?: string | null;
  onClearScope?: () => void;
}

export const WritrWorkspace: React.FC<WritrWorkspaceProps> = ({
  files,
  onFilesChange,
  onOpenFlyingCarpet,
  activeScopeDir,
  activeTagFilter,
  initialPath,
  onClearScope,
}) => {
  const cleanScopeDir =
    activeScopeDir && activeScopeDir !== 'all' ? normalizeVaultRelPath(activeScopeDir) : '';
  const initialJrnlPath = useMemo(() => formatJrnlrTimestamp().path, []);
  const cleanInitialPath = initialPath ? normalizeVaultRelPath(initialPath) : '';
  const [onboarding, setOnboarding] = useState<WritrOnboardingState>(() =>
    loadOnboardingState(initialJrnlPath)
  );
  const seedPath = cleanInitialPath || onboarding.activePath || initialJrnlPath;
  const [activePath, setActivePath] = useState<string>(() => seedPath);
  const [docTabs, setDocTabs] = useState<DocTabNode[]>(() => {
    const existing = files.find(
      (f) => f.relativePath.replace(/\\/g, '/').toLowerCase() === seedPath.toLowerCase()
    );
    const initialRaw =
      existing?.content ??
      `# ${formatJrnlrTimestamp().stamp} — Daily Draft\n\nWrite here using ScrollScript: @alias, +newChar, {[inline note]}, $rng:weather$, or /ts.\n`;
    return parseDocTabs(initialRaw);
  });
  const [activeTabId, setActiveTabId] = useState<string>(() => docTabs[0]?.id || 'tab_main');
  const [newTabTitle, setNewTabTitle] = useState('');
  const [editingTabId, setEditingTabId] = useState<string | null>(null);
  const [editingTabTitle, setEditingTabTitle] = useState('');
  const resolveScopedEntitiesFile = (
    list: PickedVaultFile[],
    scopeDir: string
  ): PickedVaultFile | undefined => {
    if (scopeDir) {
      const scopedTarget = `${scopeDir}/entities.yaml`.toLowerCase();
      const scopedEnt = list.find(
        (f) => normalizeVaultRelPath(f.relativePath).toLowerCase() === scopedTarget
      );
      if (scopedEnt) return scopedEnt;
    }
    return list.find(
      (f) => normalizeVaultRelPath(f.relativePath).toLowerCase() === 'entities.yaml'
    );
  };
  const [entities, setEntities] = useState<Record<string, ScrollEntity>>(() =>
    parseEntitiesYaml(resolveScopedEntitiesFile(files, cleanScopeDir)?.content || '')
  );
  const [aliasMode, setAliasMode] = useState<AliasExpansionMode>('live_until_bake');
  const [focusBox, setFocusBox] = useState(false);
  const [isCandleOpen, setIsCandleOpen] = useState(false);
  const [surface, setSurface] = useState<EditorSurfaceConfig>(() => loadSurfaceConfig());
  const [peekMatches, setPeekMatches] = useState<Array<{
    source: string;
    title: string;
    snippet: string;
  }> | null>(null);
  const [hoveredEntity, setHoveredEntity] = useState<ScrollEntity | null>(null);
  const [renameTarget, setRenameTarget] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [isBakeOpen, setIsBakeOpen] = useState(false);
  const [bakeFormat, setBakeFormat] = useState<'md' | 'docx' | 'epub' | 'pdf'>('md');
  const [bakeResult, setBakeResult] = useState<BakeResult | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [isNewFileOpen, setIsNewFileOpen] = useState(false);
  const [newFileName, setNewFileName] = useState('');
  const [newFileConfirmOverwrite, setNewFileConfirmOverwrite] = useState(false);
  const [newFileError, setNewFileError] = useState<string | null>(null);
  const [tokenPopover, setTokenPopover] = useState<{
    token: InteractiveScrollToken;
    clickOffset: number;
    x: number;
    y: number;
  } | null>(null);

  // Style Manager state
  const initialStylesLoad = useMemo(() => loadStylePresets(files), []);
  const [stylePresets, setStylePresets] = useState<WritrStylePreset[]>(initialStylesLoad.presets);
  const [stylesPath, setStylesPath] = useState<string>(initialStylesLoad.stylesPath);
  const [stylesDirty, setStylesDirty] = useState(false);
  const [isStyleManagerOpen, setIsStyleManagerOpen] = useState(false);
  const [selectedStyleId, setSelectedStyleId] = useState<string>(
    initialStylesLoad.presets[0]?.id || 'body'
  );
  const [newStyleName, setNewStyleName] = useState('');
  const [customFgHex, setCustomFgHex] = useState('');
  const [customBgHex, setCustomBgHex] = useState('');
  const [stripStyleMarkersOnBake, setStripStyleMarkersOnBake] = useState(true);

  // Live styled & linked preview + link refresh state
  const [showStyledPreview, setShowStyledPreview] = useState(false);
  const [linkRefreshTick, setLinkRefreshTick] = useState(0);

  // Selection formatting popover state
  const [selectionPopover, setSelectionPopover] = useState<{
    start: number;
    end: number;
    x: number;
    y: number;
    inFrontmatter: boolean;
  } | null>(null);

  // Insert Table + Linked Cells modal state
  const [isTableModalOpen, setIsTableModalOpen] = useState(false);
  const [tableRows, setTableRows] = useState(3);
  const [tableCols, setTableCols] = useState(3);
  const [tableIncludeHeader, setTableIncludeHeader] = useState(true);
  const [tableAlign, setTableAlign] = useState<TableColumnAlign>('left');
  const [tableLinkEnabled, setTableLinkEnabled] = useState(false);
  const [tableLinkMode, setTableLinkMode] = useState<'cell' | 'table'>('cell');
  const [tableLinkSourcePath, setTableLinkSourcePath] = useState('');
  const [tableCsvSelectorMode, setTableCsvSelectorMode] = useState<'rowcol' | 'where'>('rowcol');
  const [tableCsvRow, setTableCsvRow] = useState('1');
  const [tableCsvCol, setTableCsvCol] = useState('1');
  const [tableCsvWhereCol, setTableCsvWhereCol] = useState('');
  const [tableCsvWhereVal, setTableCsvWhereVal] = useState('');
  const [tableMdSelectorMode, setTableMdSelectorMode] = useState<'yaml' | 'heading' | 'table'>('yaml');
  const [tableMdKey, setTableMdKey] = useState('');
  const [tableMdHeading, setTableMdHeading] = useState('');
  const [tableMdTableRow, setTableMdTableRow] = useState('1');
  const [tableMdTableCol, setTableMdTableCol] = useState('1');
  const [tableMdTableIndex, setTableMdTableIndex] = useState('1');
  const [tableLinkTableKind, setTableLinkTableKind] = useState<'csv' | 'md-table' | 'md-yaml'>('csv');

  // Bare `$rng$` / `/rng` inline popover state
  const [rngPopover, setRngPopover] = useState<{
    start: number;
    end: number;
    x: number;
    y: number;
  } | null>(null);
  const [rngInput, setRngInput] = useState('');

  // `@alias` Index Card modal state
  const [aliasCard, setAliasCard] = useState<{
    alias: string;
    type: AliasEntityType;
    name: string;
    role: string;
    traitsText: string;
    summary: string;
    fields: Record<string, string>;
    customEntries: Array<{ key: string; value: string }>;
    syncWorldBible: boolean;
    finalTerm: string;
    replaceScope: 'current' | 'scope' | 'vault';
  } | null>(null);

  // `+placeholder` quick-replace popover state (defaults to current document)
  const [plusReplacePopover, setPlusReplacePopover] = useState<{
    name: string;
    start: number;
    end: number;
    value: string;
    applyToVault: boolean;
    x: number;
    y: number;
  } | null>(null);

  const surfaceRef = useRef<HTMLDivElement>(null);
  const enteredBrowserFullscreenRef = useRef(false);
  const editorRef = useRef<HTMLTextAreaElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const fontInputRef = useRef<HTMLInputElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const selectionPopoverRef = useRef<HTMLDivElement>(null);
  const rngPopoverRef = useRef<HTMLDivElement>(null);
  const rngInputRef = useRef<HTMLInputElement>(null);
  const plusReplacePopoverRef = useRef<HTMLDivElement>(null);
  const plusReplaceInputRef = useRef<HTMLInputElement>(null);
  const lastTokenClickRangeRef = useRef<{ start: number; end: number } | null>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pointerDownRef = useRef<{
    x: number;
    y: number;
    pointerType: string;
    moved: boolean;
    longPressFired: boolean;
  } | null>(null);
  const savedCursorRef = useRef<number>(onboarding.cursorOffset || 0);

  const toggleFullScreenFocus = (next?: boolean) => {
    const entering = typeof next === 'boolean' ? next : !focusBox;
    setTokenPopover(null);
    setSelectionPopover(null);
    setRngPopover(null);
    setPlusReplacePopover(null);
    setFocusBox(entering);
    try {
      if (entering) {
        const el = surfaceRef.current;
        if (el && typeof el.requestFullscreen === 'function') {
          enteredBrowserFullscreenRef.current = true;
          Promise.resolve(el.requestFullscreen()).catch(() => {
            enteredBrowserFullscreenRef.current = false;
          });
        }
      } else {
        enteredBrowserFullscreenRef.current = false;
        if (
          typeof document !== 'undefined' &&
          document.fullscreenElement &&
          typeof document.exitFullscreen === 'function'
        ) {
          Promise.resolve(document.exitFullscreen()).catch(() => undefined);
        }
      }
    } catch {
      enteredBrowserFullscreenRef.current = false;
    }
  };

  const clearLongPressTimer = () => {
    if (longPressTimerRef.current !== null) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => clearLongPressTimer();
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onFsChange = () => {
      if (enteredBrowserFullscreenRef.current && !document.fullscreenElement) {
        enteredBrowserFullscreenRef.current = false;
        setFocusBox(false);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    if (
      (!tokenPopover && !selectionPopover && !rngPopover && !plusReplacePopover) ||
      typeof document === 'undefined'
    ) {
      return;
    }
    const onOutsidePointerDown = (e: Event) => {
      const target = e.target as Node | null;
      if (tokenPopover && (!popoverRef.current || !target || !popoverRef.current.contains(target))) {
        setTokenPopover(null);
      }
      if (
        selectionPopover &&
        (!selectionPopoverRef.current || !target || !selectionPopoverRef.current.contains(target))
      ) {
        setSelectionPopover(null);
      }
      if (
        plusReplacePopover &&
        (!plusReplacePopoverRef.current ||
          !target ||
          !plusReplacePopoverRef.current.contains(target))
      ) {
        setPlusReplacePopover(null);
      }
      if (
        rngPopover &&
        (!rngPopoverRef.current || !target || !rngPopoverRef.current.contains(target))
      ) {
        const endPos = rngPopover.end;
        setRngPopover(null);
        setRngInput('');
        const el = editorRef.current;
        if (el) {
          el.focus();
          el.setSelectionRange(endPos, endPos);
        }
      }
    };
    document.addEventListener('pointerdown', onOutsidePointerDown);
    return () => document.removeEventListener('pointerdown', onOutsidePointerDown);
  }, [tokenPopover, selectionPopover, rngPopover, plusReplacePopover]);

  // Keep Style Manager synced when vault styles.yaml / .anymd/styles.yaml updates externally
  useEffect(() => {
    if (stylesDirty) return;
    const loaded = loadStylePresets(files);
    if (loaded.source === 'vault') {
      setStylePresets(loaded.presets);
      setStylesPath(loaded.stylesPath);
    }
  }, [files, stylesDirty]);

  const activeTab = useMemo(
    () => docTabs.find((t) => t.id === activeTabId) ?? docTabs[0],
    [docTabs, activeTabId]
  );
  const draft = activeTab?.content ?? '';
  const fullDocumentText = useMemo(() => serializeDocTabs(docTabs), [docTabs]);

  const setDraft = (nextContent: string) => {
    const targetId = activeTab?.id ?? 'tab_main';
    setDocTabs((prev) => updateDocTabContent(prev, targetId, nextContent));
  };

  // Keep entities synced whenever vault entities.yaml changes externally (e.g. Flying Carpet / Candle Room)
  useEffect(() => {
    const entFile = resolveScopedEntitiesFile(files, cleanScopeDir);
    if (entFile) {
      setEntities(parseEntitiesYaml(entFile.content || ''));
    }
  }, [files, cleanScopeDir]);

  useEffect(() => {
    saveSurfaceConfig(surface);
  }, [surface]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (rngPopover) {
        const endPos = rngPopover.end;
        setRngPopover(null);
        setRngInput('');
        const el = editorRef.current;
        if (el) {
          el.focus();
          el.setSelectionRange(endPos, endPos);
        }
        return;
      }
      if (plusReplacePopover) {
        setPlusReplacePopover(null);
        return;
      }
      if (selectionPopover) {
        setSelectionPopover(null);
        return;
      }
      if (tokenPopover) {
        setTokenPopover(null);
        return;
      }
      if (aliasCard) {
        setAliasCard(null);
        return;
      }
      if (isStyleManagerOpen) {
        setIsStyleManagerOpen(false);
        return;
      }
      if (isTableModalOpen) {
        setIsTableModalOpen(false);
        return;
      }
      if (focusBox && !isCandleOpen && !isBakeOpen) {
        toggleFullScreenFocus(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    focusBox,
    isCandleOpen,
    isBakeOpen,
    tokenPopover,
    selectionPopover,
    rngPopover,
    plusReplacePopover,
    aliasCard,
    isStyleManagerOpen,
    isTableModalOpen,
  ]);

  const mdFiles = useMemo(() => {
    const pool = activeTagFilter ? filterFilesByVaultrTag(files, activeTagFilter) : files;
    const scopeLower = cleanScopeDir.toLowerCase();
    return pool
      .filter((f) => {
        const norm = normalizeVaultRelPath(f.relativePath);
        const lower = norm.toLowerCase();
        if (!lower.endsWith('.md') || lower.endsWith('.bak')) return false;
        if (!activeTagFilter && scopeLower) {
          return lower === scopeLower || lower.startsWith(`${scopeLower}/`);
        }
        return true;
      })
      .sort((a, b) => a.relativePath.localeCompare(b.relativePath));
  }, [files, cleanScopeDir, activeTagFilter]);

  useEffect(() => {
    if (!initialPath) return;
    const cleanInit = normalizeVaultRelPath(initialPath);
    if (!cleanInit) return;
    const target = files.find(
      (f) => normalizeVaultRelPath(f.relativePath).toLowerCase() === cleanInit.toLowerCase()
    );
    const nextTabs = parseDocTabs(target?.content ?? `# ${cleanInit}\n\n`);
    setActivePath(target?.relativePath ?? cleanInit);
    setDocTabs(nextTabs);
    setActiveTabId(nextTabs[0].id);
    setStatusMsg(`💜 Opened ${target?.relativePath ?? cleanInit}`);
  }, [initialPath]);

  useEffect(() => {
    if (!cleanScopeDir && !activeTagFilter) return;
    const activeLower = normalizeVaultRelPath(activePath).toLowerCase();
    const initLower = initialPath ? normalizeVaultRelPath(initialPath).toLowerCase() : '';
    if (
      initLower &&
      (initLower === activeLower ||
        !cleanScopeDir ||
        initLower.startsWith(`${cleanScopeDir.toLowerCase()}/`))
    ) {
      return;
    }
    if (mdFiles.length > 0) {
      const stillInScope = mdFiles.some(
        (f) => normalizeVaultRelPath(f.relativePath).toLowerCase() === activeLower
      );
      if (!stillInScope) {
        const target = mdFiles[0];
        const nextTabs = parseDocTabs(target.content || '');
        setActivePath(target.relativePath);
        setDocTabs(nextTabs);
        setActiveTabId(nextTabs[0].id);
        setStatusMsg(
          activeTagFilter
            ? `🏷️ Opened ${target.relativePath} in #${activeTagFilter}`
            : `📁 Opened ${target.relativePath} in ${cleanScopeDir}`
        );
      }
      return;
    }
    if (cleanScopeDir) {
      const info = formatJrnlrTimestamp();
      const targetPath = `${cleanScopeDir}/${info.stamp}.md`;
      const starter = `# ${info.stamp} — ${cleanScopeDir}\n\n`;
      const nextTabs = parseDocTabs(starter);
      setActivePath(targetPath);
      setDocTabs(nextTabs);
      setActiveTabId(nextTabs[0].id);
      setStatusMsg(`📁 Ready to write in ${cleanScopeDir} (${targetPath})`);
    }
  }, [cleanScopeDir, activeTagFilter, initialPath]);

  const parsed = useMemo(() => parseScrollScript(draft, entities), [draft, entities]);
  const highlightSegments = useMemo(
    () => buildScrollScriptHighlightSegments(draft, entities),
    [draft, entities]
  );
  const linkedCells = useMemo(
    () => resolveAllLinkedCells(draft, files, { basePath: activePath }),
    [draft, files, activePath, linkRefreshTick]
  );
  const docHasStyleOrLinks = useMemo(
    () =>
      draft.includes('<!-- anymd:style') ||
      fullDocumentText.includes('<!-- anymd:style') ||
      parseLinkedCellTokens(fullDocumentText).length > 0,
    [draft, fullDocumentText]
  );
  const linkSourceCandidates = useMemo(
    () =>
      files
        .filter((f) => {
          const lower = normalizeVaultRelPath(f.relativePath || f.name).toLowerCase();
          return (lower.endsWith('.csv') || lower.endsWith('.md')) && !lower.endsWith('.bak');
        })
        .sort((a, b) => a.relativePath.localeCompare(b.relativePath)),
    [files]
  );
  const vaultRngPools = useMemo(() => loadVaultRngPools(files), [files]);
  const availableRngPoolNames = useMemo(() => {
    const names = new Set<string>(Object.keys(vaultRngPools));
    for (const r of parsed.rngTokens) {
      if (r.pool) names.add(r.pool);
    }
    return Array.from(names);
  }, [vaultRngPools, parsed.rngTokens]);
  const filteredRngSuggestions = useMemo(
    () => filterRngPoolSuggestions(rngInput, availableRngPoolNames),
    [rngInput, availableRngPoolNames]
  );
  const rngMatchPreview = useMemo(
    () => rollRngPoolValue(rngInput, vaultRngPools),
    [rngInput, vaultRngPools]
  );
  const selectedStylePreset = useMemo(
    () => stylePresets.find((p) => p.id === selectedStyleId) ?? stylePresets[0] ?? null,
    [stylePresets, selectedStyleId]
  );
  const buildConfiguredLinkToken = (): string | null => {
    const cleanSource = normalizeVaultRelPath(tableLinkSourcePath);
    if (!cleanSource) return null;
    if (cleanSource.toLowerCase().endsWith('.csv')) {
      if (tableCsvSelectorMode === 'where') {
        const col = tableCsvCol.trim() || '1';
        const wCol = tableCsvWhereCol.trim();
        const wVal = tableCsvWhereVal.trim();
        if (!wVal) return null;
        return wCol
          ? `{{link:${cleanSource}#where=${wCol}:${wVal},col=${col}}}`
          : `{{link:${cleanSource}#key=${wVal},col=${col}}}`;
      }
      return `{{link:${cleanSource}#row=${tableCsvRow.trim() || '1'},col=${tableCsvCol.trim() || '1'}}}`;
    }
    if (tableMdSelectorMode === 'yaml') {
      const k = tableMdKey.trim();
      if (!k) return null;
      return `{{link:${cleanSource}#yaml:${k}}}`;
    }
    if (tableMdSelectorMode === 'heading') {
      const h = tableMdHeading.trim();
      if (!h) return null;
      return `{{link:${cleanSource}#heading:${h}}}`;
    }
    const tIdx = Number(tableMdTableIndex.trim() || '1');
    const tPrefix = tIdx > 1 ? `t=${tIdx},` : '';
    return `{{link:${cleanSource}#table:${tPrefix}row=${tableMdTableRow.trim() || '1'},col=${tableMdTableCol.trim() || '1'}}}`;
  };
  const configuredLinkToken = tableLinkEnabled ? buildConfiguredLinkToken() : null;
  const tableLiveLinkPreview = useMemo(() => {
    if (!configuredLinkToken) return null;
    const list = resolveAllLinkedCells(configuredLinkToken, files, { basePath: activePath });
    return list[0] ?? null;
  }, [configuredLinkToken, files, activePath, linkRefreshTick]);
  const bakeGate = useMemo(
    () => evaluateBakeGate(fullDocumentText, entities, { files, basePath: activePath }),
    [fullDocumentText, entities, files, activePath, linkRefreshTick]
  );
  const activeMetrics = useMemo(() => computeDocumentMetrics(draft), [draft]);
  const docMetrics = useMemo(
    () => computeDocumentMetrics(fullDocumentText),
    [fullDocumentText]
  );

  const rootTabs = useMemo(() => docTabs.filter((t) => !t.parentId), [docTabs]);
  const childTabsByParent = useMemo(() => {
    const map = new Map<string, DocTabNode[]>();
    for (const tab of docTabs) {
      if (!tab.parentId) continue;
      const arr = map.get(tab.parentId) ?? [];
      arr.push(tab);
      map.set(tab.parentId, arr);
    }
    return map;
  }, [docTabs]);

  const orderedTabs = useMemo(() => {
    const out: Array<{ tab: DocTabNode; depth: number }> = [];
    for (const root of rootTabs) {
      out.push({ tab: root, depth: 0 });
      const children = childTabsByParent.get(root.id) ?? [];
      for (const ch of children) {
        out.push({ tab: ch, depth: 1 });
      }
    }
    // Include any orphaned sub-tab safely at root depth
    for (const tab of docTabs) {
      if (tab.parentId && !rootTabs.some((r) => r.id === tab.parentId)) {
        out.push({ tab, depth: 0 });
      }
    }
    return out;
  }, [docTabs, rootTabs, childTabsByParent]);

  const updateOnboarding = (patch: Partial<WritrOnboardingState>) => {
    setOnboarding((prev) => {
      const next = { ...prev, ...patch };
      saveOnboardingState(next);
      return next;
    });
  };

  const restoreCursor = (start?: number, end?: number) => {
    const targetStart = start ?? savedCursorRef.current;
    const targetEnd = end ?? targetStart;
    requestAnimationFrame(() => {
      const el = editorRef.current;
      if (el) {
        el.focus();
        const clampedStart = Math.max(0, Math.min(el.value.length, targetStart));
        const clampedEnd = Math.max(clampedStart, Math.min(el.value.length, targetEnd));
        el.setSelectionRange(clampedStart, clampedEnd);
      }
    });
  };

  const syncBackdropScroll = () => {
    if (editorRef.current && backdropRef.current) {
      backdropRef.current.scrollTop = editorRef.current.scrollTop;
      backdropRef.current.scrollLeft = editorRef.current.scrollLeft;
    }
  };

  const persistTabsAtomically = async (nextTabs: DocTabNode[], reason: string) => {
    setDocTabs(nextTabs);
    const serialized = serializeDocTabs(nextTabs);
    const res = await atomicUpsertVaultFile(files, activePath, serialized, {
      reason,
      event: 'onDocumentSaved',
    });
    onFilesChange(res.nextFiles);
    return res;
  };

  const handleOpenNote = (path: string) => {
    const existing = files.find(
      (f) =>
        f.relativePath.replace(/\\/g, '/').toLowerCase() ===
        path.replace(/\\/g, '/').toLowerCase()
    );
    const nextTabs = parseDocTabs(existing?.content ?? `# ${path}\n\n`);
    setActivePath(path);
    setDocTabs(nextTabs);
    setActiveTabId(nextTabs[0].id);
    updateOnboarding({ activePath: path, cursorOffset: 0 });
    setStatusMsg(`💜 Opened ${path} (${nextTabs.length} tab${nextTabs.length === 1 ? '' : 's'})`);
  };

  const handleCreateTodayJournal = async () => {
    const info = formatJrnlrTimestamp();
    const targetPath = info.path;
    const cleanTag = (activeTagFilter || '').trim().replace(/^#+/, '');
    const frontmatter = cleanTag ? `---\ntags: [${cleanTag}]\n---\n\n` : '';
    const initialBody = `${frontmatter}# ${info.stamp} — Journal Entry\n\n`;
    const res = await atomicUpsertVaultFile(files, targetPath, initialBody, {
      reason: 'writr_new_journal',
    });
    AnymdHookRegistry.trigger('onNoteCreated', { path: targetPath, source: 'writr-core' });
    const nextTabs = parseDocTabs(initialBody);
    onFilesChange(res.nextFiles);
    setActivePath(targetPath);
    setDocTabs(nextTabs);
    setActiveTabId(nextTabs[0].id);
    updateOnboarding({
      step: onboarding.step === 'open' ? 'save' : onboarding.step,
      activePath: targetPath,
    });
    setStatusMsg(
      `✨ Created ${targetPath} (checksum ${res.checksum.slice(0, 8)}${res.persistedToFsa ? ' · FSA disk' : ' · localStorage mirror'})`
    );
    restoreCursor(initialBody.length);
  };

  const handleCreateNewWritrFile = async () => {
    const validation = validateNewVaultFilePath({
      rawName: newFileName,
      targetDir: cleanScopeDir,
      kind: 'md',
      existingFiles: files,
    });
    if (!validation.ok) {
      setNewFileError(validation.error || 'Invalid file name.');
      return;
    }
    if (validation.exists && !newFileConfirmOverwrite) {
      setNewFileError(
        `File "${validation.relativePath}" already exists. Check "Confirm overwrite (.bak)" to replace it.`
      );
      return;
    }
    const cleanTag = (activeTagFilter || '').trim().replace(/^#+/, '');
    const initialContent = buildDefaultNewFileContent(validation.relativePath, {
      tags: cleanTag ? [cleanTag] : [],
    });
    const res = await atomicCreateVaultFile(files, validation.relativePath, initialContent, {
      allowOverwrite: newFileConfirmOverwrite,
      reason: 'writr_new_file',
      event: 'onDocumentSaved',
    });
    if (!res.ok) {
      setNewFileError(res.error);
      return;
    }
    const nextTabs = parseDocTabs(initialContent);
    onFilesChange(res.write.nextFiles);
    setActivePath(res.write.path);
    setDocTabs(nextTabs);
    setActiveTabId(nextTabs[0].id);
    setIsNewFileOpen(false);
    setNewFileName('');
    setNewFileConfirmOverwrite(false);
    setNewFileError(null);
    setStatusMsg(
      `✨ Created ${res.write.path}${res.write.bakPath ? ' (.bak saved)' : ''} · sha=${res.write.checksum.slice(0, 8)}`
    );
    restoreCursor(initialContent.length);
  };

  const handleSave = async (contentOverride?: string) => {
    const targetContent = contentOverride ?? fullDocumentText;
    const res = await atomicUpsertVaultFile(files, activePath, targetContent, {
      reason: 'writr_save',
      event: 'onDocumentSaved',
    });
    onFilesChange(res.nextFiles);
    const cursor = editorRef.current?.selectionStart ?? savedCursorRef.current;
    savedCursorRef.current = cursor;
    updateOnboarding({
      step: onboarding.step === 'save' ? 'reopen' : onboarding.step,
      activePath,
      cursorOffset: cursor,
      lastChecksum: res.checksum,
    });
    setStatusMsg(
      `✨ Saved ${res.path}${res.bakPath ? ` (.bak snapshot)` : ''} · sha=${res.checksum.slice(0, 8)}`
    );
  };

  const handleOnboardingReopen = async () => {
    const read = await readPersistedVaultFile(files, activePath);
    if (!read.found) {
      setStatusMsg(`⏳ Could not verify ${activePath} — click Save first.`);
      return;
    }
    const nextTabs = parseDocTabs(read.content);
    setDocTabs(nextTabs);
    setActiveTabId(nextTabs[0].id);
    updateOnboarding({
      step: 'done',
      dismissed: true,
      lastSource: read.source,
    });
    setStatusMsg(
      `✨ Persistence verified! Re-opened ${activePath} from ${read.source} (${read.content.length} chars).`
    );
    restoreCursor(onboarding.cursorOffset);
  };

  const handleAddTab = async (parentId: string | null = null) => {
    const fallbackName = parentId ? `Sub-tab ${docTabs.length + 1}` : `Tab ${docTabs.length + 1}`;
    const label = newTabTitle.trim() || fallbackName;
    const added = addDocTab(docTabs, label, parentId);
    setNewTabTitle('');
    setActiveTabId(added.created.id);
    const res = await persistTabsAtomically(added.tabs, 'writr_add_tab');
    setStatusMsg(
      `✨ Added ${parentId ? 'sub-tab' : 'tab'} "${added.created.title}"${res.bakPath ? ' (.bak saved)' : ''}`
    );
  };

  const handleCommitRenameTab = async () => {
    if (!editingTabId || !editingTabTitle.trim()) {
      setEditingTabId(null);
      return;
    }
    const nextTabs = renameDocTab(docTabs, editingTabId, editingTabTitle);
    const res = await persistTabsAtomically(nextTabs, 'writr_rename_tab');
    setEditingTabId(null);
    setEditingTabTitle('');
    setStatusMsg(`✨ Renamed tab${res.bakPath ? ' (.bak saved)' : ''}`);
  };

  const handleDeleteTab = async (id: string) => {
    if (docTabs.length <= 1) return;
    const nextTabs = deleteDocTab(docTabs, id);
    if (activeTabId === id) {
      setActiveTabId(nextTabs[0].id);
    }
    const res = await persistTabsAtomically(nextTabs, 'writr_delete_tab');
    setStatusMsg(`✨ Removed tab${res.bakPath ? ' (.bak saved)' : ''}`);
  };

  const handleSnap = () => {
    const snap = createManualBakSnapshot(files, activePath, fullDocumentText);
    onFilesChange(snap.nextFiles);
    setStatusMsg(`✨ Snapshot saved to ${snap.bakPath} (${snap.checksum.slice(0, 8)})`);
  };

  const handleApplyFormat = (action: MarkdownFormatAction) => {
    const el = editorRef.current;
    const selStart = el?.selectionStart ?? draft.length;
    const selEnd = el?.selectionEnd ?? selStart;
    const formatted = applyMarkdownFormat(draft, selStart, selEnd, action);
    setDraft(formatted.nextText);
    restoreCursor(formatted.nextSelectionStart, formatted.nextSelectionEnd);
  };

  const handleStepZoom = (delta: number) => {
    setSurface((prev) => ({
      ...prev,
      zoomPercent: Math.min(150, Math.max(75, prev.zoomPercent + delta)),
    }));
  };

  const getCaretApproxCoords = (
    el: HTMLTextAreaElement,
    offset: number
  ): { x: number; y: number } => {
    const rect = el.getBoundingClientRect();
    const before = el.value.slice(0, Math.max(0, offset));
    const lines = before.split('\n');
    const lineIdx = lines.length - 1;
    const colIdx = lines[lineIdx].length;
    const scaledLine = surface.lineHeight * ((surface.fontSizePx * surface.zoomPercent) / 100);
    const charW = 0.56 * ((surface.fontSizePx * surface.zoomPercent) / 100);
    const rawX = rect.left + 32 + Math.min(colIdx * charW, Math.max(40, rect.width - 120));
    const rawY = rect.top + 28 + lineIdx * scaledLine - el.scrollTop + scaledLine;
    const maxW = typeof window !== 'undefined' ? window.innerWidth : 1024;
    const maxH = typeof window !== 'undefined' ? window.innerHeight : 768;
    return {
      x: Math.max(12, Math.min(rawX, maxW - 320)),
      y: Math.max(12, Math.min(rawY, maxH - 220)),
    };
  };

  const focusInputImmediate = (inputRef: React.RefObject<HTMLInputElement | null>) => {
    if (inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
      return;
    }
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      });
    }
  };

  const openRngPopoverAt = (start: number, end: number, x: number, y: number) => {
    setSelectionPopover(null);
    setTokenPopover(null);
    setPlusReplacePopover(null);
    setRngInput('');
    try {
      flushSync(() => {
        setRngPopover({ start, end, x, y });
      });
    } catch {
      setRngPopover({ start, end, x, y });
    }
    focusInputImmediate(rngInputRef);
  };

  const openPlusReplacePopoverAt = (
    name: string,
    start: number,
    end: number,
    clientX: number,
    clientY: number
  ) => {
    const maxW = typeof window !== 'undefined' ? window.innerWidth : 1024;
    const maxH = typeof window !== 'undefined' ? window.innerHeight : 768;
    const x = Math.max(12, Math.min(clientX, maxW - 335));
    const y = Math.max(12, Math.min(clientY, maxH - 200));
    setSelectionPopover(null);
    setTokenPopover(null);
    setRngPopover(null);
    try {
      flushSync(() => {
        setPlusReplacePopover({
          name,
          start,
          end,
          value: '',
          applyToVault: false,
          x,
          y,
        });
      });
    } catch {
      setPlusReplacePopover({
        name,
        start,
        end,
        value: '',
        applyToVault: false,
        x,
        y,
      });
    }
    focusInputImmediate(plusReplaceInputRef);
  };

  const openAliasIndexCard = (rawAlias: string) => {
    const cleanAlias = rawAlias.replace(/^@+/, '').replace(/^\++/, '').trim();
    if (!cleanAlias) return;
    const existing = entities[cleanAlias.toLowerCase()];
    const entityType: AliasEntityType = existing?.type ?? 'character';
    const existingFields = { ...(existing?.fields ?? {}) };
    if (entityType === 'character') {
      if (!existingFields.role && existing?.role) existingFields.role = existing.role;
      if (!existingFields.traits && existing?.traits?.length) {
        existingFields.traits = existing.traits.join(', ');
      }
      if (!existingFields.notes && existing?.summary) existingFields.notes = existing.summary;
    } else if (!existingFields.notes && existing?.summary) {
      existingFields.notes = existing.summary;
    }
    const schemaKeys = new Set(ALIAS_TYPE_FIELD_SCHEMAS[entityType].map((f) => f.key));
    const customEntries = Object.entries(existingFields)
      .filter(([k]) => !schemaKeys.has(k))
      .map(([key, value]) => ({ key, value }));

    setTokenPopover(null);
    setSelectionPopover(null);
    setRngPopover(null);
    setPlusReplacePopover(null);
    setAliasCard({
      alias: existing?.alias ?? cleanAlias,
      type: entityType,
      name: existing?.name ?? cleanAlias,
      role: existing?.role ?? entityType,
      traitsText: (existing?.traits ?? []).join(', '),
      summary: existing?.summary ?? '',
      fields: existingFields,
      customEntries,
      syncWorldBible: Boolean(existing?.worldBiblePath),
      finalTerm: existing?.name && existing.name !== cleanAlias ? existing.name : '',
      replaceScope: cleanScopeDir ? 'scope' : 'vault',
    });
  };

  const getSyncedVaultFiles = (): PickedVaultFile[] =>
    files.some((f) => normalizeVaultRelPath(f.relativePath) === normalizeVaultRelPath(activePath))
      ? files.map((f) =>
          normalizeVaultRelPath(f.relativePath) === normalizeVaultRelPath(activePath)
            ? { ...f, content: fullDocumentText }
            : f
        )
      : [
          ...files,
          {
            name: activePath.split('/').pop() || activePath,
            relativePath: activePath,
            content: fullDocumentText,
            lastModified: Date.now(),
          },
        ];

  const handleSaveAliasCard = async () => {
    if (!aliasCard) return;
    const mergedFields: Record<string, string> = {};
    for (const def of ALIAS_TYPE_FIELD_SCHEMAS[aliasCard.type]) {
      const val = (aliasCard.fields[def.key] ?? '').trim();
      if (val) mergedFields[def.key] = val;
    }
    for (const row of aliasCard.customEntries) {
      const k = row.key.trim();
      const v = row.value.trim();
      if (k && v) mergedFields[k] = v;
    }
    const traitsRaw =
      aliasCard.type === 'character'
        ? aliasCard.fields.traits ?? aliasCard.traitsText
        : aliasCard.traitsText;
    const traits = traitsRaw
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    const roleVal =
      aliasCard.type === 'character'
        ? (aliasCard.fields.role ?? aliasCard.role).trim() || 'character'
        : aliasCard.type;
    const summaryVal =
      (aliasCard.fields.notes ?? aliasCard.summary).trim();

    const entityRecord: ScrollEntity = {
      alias: aliasCard.alias,
      name: aliasCard.name.trim() || aliasCard.alias,
      type: aliasCard.type,
      role: roleVal,
      summary: summaryVal,
      traits,
      fields: mergedFields,
    };

    const entFile = resolveScopedEntitiesFile(files, cleanScopeDir);
    const synced = getSyncedVaultFiles();
    const res = await saveAliasIndexCardAtomic(synced, entities, entityRecord, {
      entitiesPath: entFile?.relativePath || 'entities.yaml',
      syncWorldBible: aliasCard.syncWorldBible,
    });
    setEntities(res.nextEntities);
    onFilesChange(res.nextFiles);
    setStatusMsg(
      `✨ Saved @${entityRecord.alias} Index Card to ${res.entitiesPath}${
        res.worldBiblePath ? ` & ${res.worldBiblePath}` : ''
      }${res.bakPaths.length > 0 ? ` (${res.bakPaths.length} .bak)` : ''}`
    );
  };

  const handleResolveAliasGlobally = async () => {
    if (!aliasCard) return;
    const finalText = (aliasCard.finalTerm || aliasCard.name).trim();
    if (!finalText) {
      setStatusMsg('⏳ Enter a Final Term before replacing @alias.');
      return;
    }
    const synced = getSyncedVaultFiles();
    const res = await resolveAliasGloballyAtomic(synced, aliasCard.alias, finalText, {
      scope: aliasCard.replaceScope,
      activePath,
      scopeDir: cleanScopeDir || null,
    });
    if (res.totalReplacements === 0) {
      setStatusMsg(`⏳ No matching @${aliasCard.alias} occurrences found in selected scope.`);
      return;
    }
    onFilesChange(res.nextFiles);
    const updatedActive = res.nextFiles.find(
      (f) =>
        normalizeVaultRelPath(f.relativePath).toLowerCase() ===
        normalizeVaultRelPath(activePath).toLowerCase()
    );
    if (updatedActive) {
      const nextTabs = parseDocTabs(updatedActive.content);
      setDocTabs(nextTabs);
      if (!nextTabs.some((t) => t.id === activeTabId)) setActiveTabId(nextTabs[0].id);
    }
    setStatusMsg(
      `✨ Replaced @${aliasCard.alias} → "${finalText}" (${res.totalReplacements} hit(s), ${res.bakPaths.length} .bak snapshot(s))`
    );
    setAliasCard(null);
  };

  const handleJumpToBacklink = (occ: AliasUsageOccurrence) => {
    const targetFile = files.find(
      (f) =>
        normalizeVaultRelPath(f.relativePath).toLowerCase() ===
        normalizeVaultRelPath(occ.filePath).toLowerCase()
    );
    if (targetFile) {
      const nextTabs = parseDocTabs(targetFile.content || '');
      setActivePath(targetFile.relativePath);
      setDocTabs(nextTabs);
      setActiveTabId(nextTabs[0].id);
    }
    setAliasCard(null);
    restoreCursor(occ.startOffset, occ.endOffset);
    setStatusMsg(`🔗 Jumped to ${occ.filePath}:${occ.lineNumber}`);
  };

  const handlePromotePlusToAlias = async (plusName: string, openCard = true) => {
    const clean = plusName.replace(/^\++/, '').trim();
    if (!clean) return;
    const synced = getSyncedVaultFiles();
    const renamed = await replacePlusScopedAtomic(synced, clean, `@${clean}`, {
      scope: 'vault',
      activePath,
    });
    const entityRecord: ScrollEntity = {
      alias: clean,
      name: clean,
      type: 'character',
      role: 'character',
      summary: '',
      traits: [],
    };
    const entFile = resolveScopedEntitiesFile(renamed.nextFiles, cleanScopeDir);
    const saved = await saveAliasIndexCardAtomic(renamed.nextFiles, entities, entityRecord, {
      entitiesPath: entFile?.relativePath || 'entities.yaml',
      syncWorldBible: false,
    });
    setEntities(saved.nextEntities);
    onFilesChange(saved.nextFiles);
    const updatedActive = saved.nextFiles.find(
      (f) =>
        normalizeVaultRelPath(f.relativePath).toLowerCase() ===
        normalizeVaultRelPath(activePath).toLowerCase()
    );
    if (updatedActive) {
      const nextTabs = parseDocTabs(updatedActive.content);
      setDocTabs(nextTabs);
      if (!nextTabs.some((t) => t.id === activeTabId)) setActiveTabId(nextTabs[0].id);
    }
    setPlusReplacePopover(null);
    setTokenPopover(null);
    setStatusMsg(
      `✨ Promoted +${clean} → @${clean} (${renamed.totalReplacements} hit(s), ${
        renamed.bakPaths.length + saved.bakPaths.length
      } .bak)`
    );
    if (openCard) {
      setAliasCard({
        alias: clean,
        type: 'character',
        name: clean,
        role: 'character',
        traitsText: '',
        summary: '',
        fields: { role: 'character' },
        customEntries: [],
        syncWorldBible: false,
        finalTerm: '',
        replaceScope: cleanScopeDir ? 'scope' : 'vault',
      });
    }
  };

  const handleConfirmPlusReplace = async () => {
    if (!plusReplacePopover) return;
    const rep = plusReplacePopover.value.trim();
    if (!rep) {
      setStatusMsg('⏳ Enter a replacement term first.');
      return;
    }
    const scope = plusReplacePopover.applyToVault ? 'vault' : 'current';
    const synced = getSyncedVaultFiles();
    const res = await replacePlusScopedAtomic(synced, plusReplacePopover.name, rep, {
      scope,
      activePath,
    });
    onFilesChange(res.nextFiles);
    const updatedActive = res.nextFiles.find(
      (f) =>
        normalizeVaultRelPath(f.relativePath).toLowerCase() ===
        normalizeVaultRelPath(activePath).toLowerCase()
    );
    if (updatedActive) {
      const nextTabs = parseDocTabs(updatedActive.content);
      setDocTabs(nextTabs);
      if (!nextTabs.some((t) => t.id === activeTabId)) setActiveTabId(nextTabs[0].id);
    }
    setStatusMsg(
      `✨ Replaced +${plusReplacePopover.name} → "${rep}" in ${
        scope === 'vault' ? 'whole vault' : 'current doc'
      } (${res.totalReplacements} hit(s), ${res.bakPaths.length} .bak)`
    );
    setPlusReplacePopover(null);
  };

  const handleConfirmRngPopover = (rawOverride?: string) => {
    if (!rngPopover) return;
    const inputVal = rawOverride !== undefined ? rawOverride : rngInput;
    const res = replaceBareRngRange(draft, { start: rngPopover.start, end: rngPopover.end }, inputVal);
    if (!res.ok || !res.token) {
      setStatusMsg('⏳ Enter a pool or prompt label for $rng:<label>$.');
      return;
    }
    setDraft(res.nextText);
    setRngPopover(null);
    setRngInput('');
    restoreCursor(res.caretOffset);
    setStatusMsg(`✨ Inserted ${res.token}`);
  };

  const handleRollRngNow = () => {
    if (!rngPopover) return;
    const roll = rollRngPoolValue(rngInput, vaultRngPools);
    if (!roll.matchedPool) return;
    const next = `${draft.slice(0, rngPopover.start)}${roll.value}${draft.slice(rngPopover.end)}`;
    setDraft(next);
    setRngPopover(null);
    setRngInput('');
    restoreCursor(rngPopover.start + roll.value.length);
    setStatusMsg(`🎲 Rolled ${roll.poolKey} → "${roll.value}"`);
  };

  const handleCancelRngPopover = () => {
    if (!rngPopover) return;
    const endPos = rngPopover.end;
    setRngPopover(null);
    setRngInput('');
    restoreCursor(endPos);
  };

  const handleSelectionFormat = (action: SelectionFormatAction) => {
    if (!selectionPopover) return;
    const res = applySelectionFormatAction(
      draft,
      selectionPopover.start,
      selectionPopover.end,
      action
    );
    if (!res.ok) {
      setStatusMsg(`⏳ ${res.warning || 'Selection formatting skipped.'}`);
      return;
    }
    setDraft(res.nextText);
    setSelectionPopover(null);
    restoreCursor(res.nextSelectionStart, res.nextSelectionEnd);
  };

  const handleSaveStylesToVault = async (nextPresetsOverride?: WritrStylePreset[]) => {
    const targetList = nextPresetsOverride ?? stylePresets;
    const res = await saveStylePresetsAtomic(files, targetList, {
      stylesPath,
      hasVaultMounted: files.length > 0,
    });
    if (res.savedVault) {
      onFilesChange(res.nextFiles);
    }
    setStylesDirty(false);
    setStatusMsg(
      res.savedVault
        ? `✨ Saved ${targetList.length} style(s) to ${res.stylesPath}${res.bakPath ? ' (.bak saved)' : ''}`
        : `✨ Saved ${targetList.length} style(s) locally (mount a vault to persist ${res.stylesPath})`
    );
  };

  const handleInsertTableBlock = (blockText: string, label: string) => {
    const el = editorRef.current;
    const start = el?.selectionStart ?? draft.length;
    const end = el?.selectionEnd ?? start;
    const inserted = insertBlockAtCursor(draft, start, end, blockText);
    setDraft(inserted.nextText);
    setIsTableModalOpen(false);
    restoreCursor(inserted.caretOffset);
    setStatusMsg(`✨ Inserted ${label}`);
  };

  const handleInsertStandardTable = () => {
    const mdTable = generateMarkdownTable({
      rows: tableRows,
      cols: tableCols,
      includeHeader: tableIncludeHeader,
      align: tableAlign,
    });
    handleInsertTableBlock(mdTable, `${tableRows}×${tableCols} Markdown table`);
  };

  const handleInsertLinkedCellAction = () => {
    const tok = buildConfiguredLinkToken();
    if (!tok) {
      setStatusMsg('⏳ Choose a source file and valid selector before inserting a linked cell.');
      return;
    }
    const el = editorRef.current;
    const start = el?.selectionStart ?? draft.length;
    const end = el?.selectionEnd ?? start;
    const next = `${draft.slice(0, start)}${tok}${draft.slice(end)}`;
    setDraft(next);
    setIsTableModalOpen(false);
    restoreCursor(start + tok.length);
    setStatusMsg(`🔗 Inserted linked cell ${tok}`);
  };

  const handleInsertLinkedTableAction = () => {
    const cleanSource = normalizeVaultRelPath(tableLinkSourcePath);
    const sourceFile = files.find(
      (f) => normalizeVaultRelPath(f.relativePath).toLowerCase() === cleanSource.toLowerCase()
    );
    if (!sourceFile) {
      setStatusMsg(`⏳ Source file not found: "${cleanSource}"`);
      return;
    }
    const mode = cleanSource.toLowerCase().endsWith('.csv') ? 'csv' : tableLinkTableKind;
    const mdTable = buildLinkedTableMarkdown({
      sourcePath: cleanSource,
      sourceFile,
      mode,
      maxRows: Math.max(1, tableRows),
      align: tableAlign,
    });
    if (!mdTable) {
      setStatusMsg(`⏳ No ${mode} rows/keys found in "${cleanSource}".`);
      return;
    }
    handleInsertTableBlock(mdTable, `linked ${mode} table from ${cleanSource}`);
  };

  const handleRefreshLinks = () => {
    setLinkRefreshTick((t) => t + 1);
    const list = resolveAllLinkedCells(draft, files, { basePath: activePath });
    const okCount = list.filter((l) => l.ok).length;
    const errCount = list.length - okCount;
    setStatusMsg(
      list.length === 0
        ? '🔗 No linked cells in current tab.'
        : `🔗 Refreshed ${list.length} linked cell(s): ${okCount} resolved${
            errCount > 0 ? `, ${errCount} missing/error` : ''
          }.`
    );
  };

  const handleEditorChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const nextVal = e.target.value;
    const cursorPos = e.target.selectionStart ?? nextVal.length;
    const grew = nextVal.length >= draft.length;
    setDraft(nextVal);
    setSelectionPopover(null);
    if (grew) {
      const bare = detectBareRngAtCursor(nextVal, cursorPos);
      if (bare) {
        const coords = getCaretApproxCoords(e.target, cursorPos);
        openRngPopoverAt(bare.start, bare.end, coords.x, coords.y);
      }
    }
  };

  const handleRunSlashCommand = (
    cmdLine: string,
    replaceLineRange?: { start: number; end: number }
  ) => {
    const trimmedCmd = cmdLine.trim();
    if (/^\/rng$/i.test(trimmedCmd)) {
      const el = editorRef.current;
      const start = replaceLineRange ? replaceLineRange.start : el?.selectionStart ?? draft.length;
      const end = replaceLineRange ? replaceLineRange.end : el?.selectionEnd ?? start;
      const next = `${draft.slice(0, start)}$rng$${draft.slice(end)}`;
      setDraft(next);
      const coords = el ? getCaretApproxCoords(el, start + 5) : { x: 80, y: 120 };
      openRngPopoverAt(start, start + 5, coords.x, coords.y);
      setStatusMsg('🐾 Enter a pool or prompt label for $rng:<label>$.');
      return;
    }

    try {
      const outcome = executeSlashCommand(cmdLine, { markdown: draft, entities, files });
      if (outcome.action === 'toggle_focus') {
        toggleFullScreenFocus();
      } else if (outcome.action === 'manual_snap') {
        handleSnap();
      } else if (outcome.action === 'open_candle') {
        savedCursorRef.current = editorRef.current?.selectionStart ?? 0;
        setIsCandleOpen(true);
      } else if (outcome.action === 'peek_results') {
        setPeekMatches(outcome.peekMatches ?? []);
      }

      if (outcome.insertText !== undefined) {
        if (replaceLineRange) {
          const next = `${draft.slice(0, replaceLineRange.start)}${outcome.insertText}${draft.slice(replaceLineRange.end)}`;
          setDraft(next);
          restoreCursor(replaceLineRange.start + outcome.insertText.length);
        } else {
          const el = editorRef.current;
          const pos = el?.selectionStart ?? draft.length;
          const next = `${draft.slice(0, pos)}${outcome.insertText}${draft.slice(pos)}`;
          setDraft(next);
          restoreCursor(pos + outcome.insertText.length);
        }
      }
      setStatusMsg(`🐾 ${outcome.message}`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Slash command failed');
    }
  };

  const openTokenPopoverAt = (
    token: InteractiveScrollToken,
    clickOffset: number,
    clientX: number,
    clientY: number
  ) => {
    const maxW = typeof window !== 'undefined' ? window.innerWidth : 1024;
    const maxH = typeof window !== 'undefined' ? window.innerHeight : 768;
    const x = Math.max(12, Math.min(clientX, maxW - 260));
    const y = Math.max(12, Math.min(clientY, maxH - 250));
    setSelectionPopover(null);
    setPlusReplacePopover(null);
    setTokenPopover({ token, clickOffset, x, y });
  };

  const maybeOpenSelectionPopover = (
    el: HTMLTextAreaElement,
    clientX?: number,
    clientY?: number
  ) => {
    if (tokenPopover || rngPopover || plusReplacePopover) return;
    const selStart = el.selectionStart ?? 0;
    const selEnd = el.selectionEnd ?? selStart;
    if (selEnd <= selStart) {
      setSelectionPopover(null);
      return;
    }
    const lastTok = lastTokenClickRangeRef.current;
    if (lastTok && lastTok.start === selStart && lastTok.end === selEnd) {
      return;
    }
    const coords =
      clientX !== undefined && clientY !== undefined
        ? { x: clientX, y: clientY }
        : getCaretApproxCoords(el, selStart);
    const maxW = typeof window !== 'undefined' ? window.innerWidth : 1024;
    const maxH = typeof window !== 'undefined' ? window.innerHeight : 768;
    setSelectionPopover({
      start: selStart,
      end: selEnd,
      x: Math.max(12, Math.min(coords.x, maxW - 350)),
      y: Math.max(12, Math.min(coords.y + 8, maxH - 220)),
      inFrontmatter: selectionOverlapsYamlFrontmatter(draft, selStart, selEnd),
    });
  };

  const handleEditorPointerDown = (e: React.PointerEvent<HTMLTextAreaElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    clearLongPressTimer();
    lastTokenClickRangeRef.current = null;
    const downX = e.clientX;
    const downY = e.clientY;
    pointerDownRef.current = {
      x: downX,
      y: downY,
      pointerType: e.pointerType,
      moved: false,
      longPressFired: false,
    };

    longPressTimerRef.current = setTimeout(() => {
      longPressTimerRef.current = null;
      const info = pointerDownRef.current;
      const el = editorRef.current;
      if (!info || info.moved || !el) return;
      const offset = el.selectionStart ?? 0;
      const hit = findScrollScriptTokenAtOffset(draft, offset, entities, parsed);
      if (!hit) return;
      info.longPressFired = true;
      el.focus();
      el.setSelectionRange(hit.start, hit.end);
      lastTokenClickRangeRef.current = { start: hit.start, end: hit.end };
      openTokenPopoverAt(hit, offset, downX, downY);
    }, LONG_PRESS_MS);
  };

  const handleEditorPointerMove = (e: React.PointerEvent<HTMLTextAreaElement>) => {
    const info = pointerDownRef.current;
    if (!info || info.moved) return;
    if (
      Math.abs(e.clientX - info.x) > DRAG_THRESHOLD_PX ||
      Math.abs(e.clientY - info.y) > DRAG_THRESHOLD_PX
    ) {
      info.moved = true;
      clearLongPressTimer();
    }
  };

  const handleEditorPointerEnd = (e: React.PointerEvent<HTMLTextAreaElement>) => {
    clearLongPressTimer();
    const info = pointerDownRef.current;
    const el = editorRef.current;
    if (info && info.moved && !info.longPressFired && el) {
      maybeOpenSelectionPopover(el, e.clientX, e.clientY);
    }
  };

  const handleEditorClick = (e: React.MouseEvent<HTMLTextAreaElement>) => {
    clearLongPressTimer();
    const info = pointerDownRef.current;
    if (info?.longPressFired) {
      info.longPressFired = false;
      return;
    }
    if (info?.moved) {
      return;
    }
    const el = editorRef.current;
    if (!el) return;
    const selStart = el.selectionStart ?? 0;
    const selEnd = el.selectionEnd ?? selStart;
    if (selStart !== selEnd) {
      setTokenPopover(null);
      maybeOpenSelectionPopover(el, e.clientX, e.clientY);
      return;
    }
    const hit = findScrollScriptTokenAtOffset(draft, selStart, entities, parsed);
    if (!hit) {
      setTokenPopover(null);
      setSelectionPopover(null);
      lastTokenClickRangeRef.current = null;
      return;
    }
    setTokenPopover(null);
    setSelectionPopover(null);
    if (hit.kind === 'alias') {
      openAliasIndexCard(hit.label);
      return;
    }
    if (hit.kind === 'plus') {
      openPlusReplacePopoverAt(hit.label, hit.start, hit.end, e.clientX, e.clientY);
      return;
    }
    lastTokenClickRangeRef.current = { start: hit.start, end: hit.end };
    el.focus();
    el.setSelectionRange(hit.start, hit.end);
  };

  const handleEditorContextMenu = (e: React.MouseEvent<HTMLTextAreaElement>) => {
    const el = editorRef.current;
    if (!el) return;
    const offset = el.selectionStart ?? 0;
    const hit = findScrollScriptTokenAtOffset(draft, offset, entities, parsed);
    if (!hit && !pointerDownRef.current?.longPressFired) {
      return;
    }
    e.preventDefault();
    clearLongPressTimer();
    if (hit) {
      el.focus();
      el.setSelectionRange(hit.start, hit.end);
      lastTokenClickRangeRef.current = { start: hit.start, end: hit.end };
      openTokenPopoverAt(hit, offset, e.clientX, e.clientY);
    }
  };

  const handleEditorKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const el = e.currentTarget;
    const pos = el.selectionStart;
    savedCursorRef.current = pos;

    if (e.key === 'Tab' && aliasMode === 'instant_tab_expand') {
      const expanded = expandAliasAtCursor(draft, pos, entities);
      if (expanded.expanded) {
        e.preventDefault();
        setDraft(expanded.nextText);
        restoreCursor(expanded.nextCursor);
        setStatusMsg(`✨ Tab-expanded @${expanded.entity?.alias} → ${expanded.entity?.name}`);
        return;
      }
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      const lineStart = draft.lastIndexOf('\n', pos - 1) + 1;
      const lineBeforeCursor = draft.slice(lineStart, pos);
      if (/^\s*\/(ts|scene|toc|peek|focus|snap|rng|candle)(?:\s+.*)?$/.test(lineBeforeCursor)) {
        e.preventDefault();
        handleRunSlashCommand(lineBeforeCursor, { start: lineStart, end: pos });
      }
    }
  };

  const handleEditorKeyUp = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Escape') return;
    const el = e.currentTarget;
    if (el.selectionEnd > el.selectionStart) {
      if (e.shiftKey || e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'a') {
        maybeOpenSelectionPopover(el);
      }
    } else if (selectionPopover) {
      setSelectionPopover(null);
    }
  };

  const handleGlobalRename = () => {
    if (!renameTarget || !renameValue.trim()) return;
    const syncedFiles = getSyncedVaultFiles();
    const rename = renamePlusTokenAcrossFiles(syncedFiles, renameTarget, renameValue.trim());
    if (rename.updates.length === 0) {
      setRenameTarget(null);
      return;
    }
    const commit = atomicBulkCommit(syncedFiles, rename.updates, `global_rename_${renameTarget}`);
    onFilesChange(commit.nextFiles);
    const updatedCurrent = commit.nextFiles.find((f) => f.relativePath === activePath);
    if (updatedCurrent) {
      setDocTabs(parseDocTabs(updatedCurrent.content));
    }
    setStatusMsg(
      `✨ Renamed +${renameTarget} → "${renameValue.trim()}" (${rename.totalReplacements} hit(s), ${commit.bakPaths.length} .bak snapshot(s))`
    );
    setRenameTarget(null);
    setRenameValue('');
  };

  const handleBake = async (strict: boolean) => {
    const res = bakeScrollScriptDocument(fullDocumentText, entities, {
      strict,
      rollRng: true,
      targetFormat: bakeFormat,
      files,
      basePath: activePath,
      stripStyleMarkers: stripStyleMarkersOnBake,
    });
    setBakeResult(res);
    if (!res.ok) {
      const missingCount = res.report.issues.filter((i) => i.kind === 'missing_link').length;
      setStatusMsg(
        missingCount > 0
          ? `⏳ Bake blocked — ${missingCount} missing/invalid linked source(s).`
          : `⏳ Bake blocked — ${res.report.blockingCount} unresolved token(s) flagged.`
      );
      return;
    }
    const base = activePath.replace(/\.md$/i, '');
    const outPath = `${base}.baked.md`;
    const saved = await atomicUpsertVaultFile(files, outPath, res.output, {
      reason: 'writr_bake_export',
    });
    onFilesChange(saved.nextFiles);
    if (bakeFormat !== 'md') {
      try {
        const target = `${base}.${bakeFormat}`;
        await submitRunnerJob({
          tool: bakeFormat === 'pdf' ? 'libreoffice' : 'pandoc',
          args:
            bakeFormat === 'pdf'
              ? ['--headless', '--convert-to', 'pdf', outPath]
              : [outPath, '-o', target],
          output_path: target,
        });
        setStatusMsg(`✨ Baked ${outPath} & queued ${target} via Runner Queue.`);
      } catch {
        setStatusMsg(
          `✨ Baked ${outPath} (run Runner Queue locally to convert to .${bakeFormat}).`
        );
      }
    } else {
      setStatusMsg(
        `✨ Baked clean Markdown to ${outPath} (stripped ${res.strippedNoteCount} note(s), resolved ${res.resolvedAliasCount} alias(es))`
      );
    }
  };

  const handleUploadLocalFont = async (file: File) => {
    const res = await loadLocalFontFile(file);
    if (res.ok && res.familyName) {
      setSurface((prev) => ({ ...prev, customFontFamily: res.familyName }));
      setStatusMsg(`✨ Loaded offline local font "${file.name}"`);
    } else {
      setStatusMsg(`⏳ ${res.error || 'Could not load font'}`);
    }
  };

  const updateSurface = <K extends keyof EditorSurfaceConfig>(
    key: K,
    value: EditorSurfaceConfig[K]
  ) => {
    setSurface((prev) => ({ ...prev, [key]: value }));
  };

  const rulerTicks = useMemo(() => {
    const ticks: number[] = [];
    for (let i = 0; i <= 80; i++) ticks.push(i);
    return ticks;
  }, []);

  const surfaceFont = resolveSurfaceFontFamily(surface);
  const sheetMaxWidth = resolveScaledSheetPx(surface.pageWidth, surface.zoomPercent);
  const scaledFontSize = Number(((surface.fontSizePx * surface.zoomPercent) / 100).toFixed(2));
  const padY = Math.round((28 * surface.zoomPercent) / 100);
  const padX = Math.round((36 * surface.zoomPercent) / 100);

  const sharedEditorStyle: React.CSSProperties = {
    fontFamily: surfaceFont,
    fontSize: `${scaledFontSize}px`,
    lineHeight: surface.lineHeight,
    padding: `${padY}px ${padX}px`,
  };

  const renderInlineLinks = (
    text: string,
    forPrint: boolean,
    keyPrefix: string
  ): React.ReactNode => {
    const resolved = resolveAllLinkedCells(text, files, { basePath: activePath });
    if (resolved.length === 0) return text;
    const nodes: React.ReactNode[] = [];
    let cursor = 0;
    resolved.forEach((item, idx) => {
      if (item.token.startOffset > cursor) {
        nodes.push(
          <React.Fragment key={`${keyPrefix}-t-${idx}`}>
            {text.slice(cursor, item.token.startOffset)}
          </React.Fragment>
        );
      }
      if (item.ok) {
        nodes.push(
          <span
            key={`${keyPrefix}-l-${idx}`}
            className="writr-linked-pill"
            title={forPrint ? undefined : `Linked: ${item.sourcePath}#${item.token.selector}`}
          >
            {forPrint ? item.value : `🔗 ${item.value}`}
          </span>
        );
      } else {
        nodes.push(
          <span
            key={`${keyPrefix}-e-${idx}`}
            className="writr-linked-pill-error"
            title={item.error}
          >
            {`⚠ ${item.error || item.token.raw}`}
          </span>
        );
      }
      cursor = item.token.endOffset;
    });
    if (cursor < text.length) {
      nodes.push(
        <React.Fragment key={`${keyPrefix}-end`}>{text.slice(cursor)}</React.Fragment>
      );
    }
    return nodes;
  };

  const renderRichBlockContent = (
    rawText: string,
    forPrint: boolean,
    keyPrefix: string
  ): React.ReactNode => {
    const lines = rawText.split(/\r?\n/);
    const out: React.ReactNode[] = [];
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      const nextLine = i + 1 < lines.length ? lines[i + 1] : '';
      const isSep =
        nextLine.includes('|') &&
        nextLine
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .every((c) => /^:?-{3,}:?$/.test(c.trim()));

      if (line.trim().includes('|') && isSep) {
        const tableLines = [line, nextLine];
        let j = i + 2;
        while (j < lines.length && lines[j].trim().includes('|') && !/^```/.test(lines[j].trim())) {
          tableLines.push(lines[j]);
          j += 1;
        }
        const parsedTable = parseMarkdownTables(tableLines.join('\n'))[0];
        if (parsedTable) {
          out.push(
            <table key={`${keyPrefix}-tbl-${i}`} className="writr-preview-table">
              <thead>
                <tr>
                  {parsedTable.headers.map((h, hIdx) => (
                    <th key={hIdx}>
                      {renderInlineLinks(h, forPrint, `${keyPrefix}-th-${i}-${hIdx}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {parsedTable.rows.map((r, rIdx) => (
                  <tr key={rIdx}>
                    {r.map((cell, cIdx) => (
                      <td key={cIdx}>
                        {renderInlineLinks(cell, forPrint, `${keyPrefix}-td-${i}-${rIdx}-${cIdx}`)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          );
          i = j;
          continue;
        }
      }

      out.push(
        <React.Fragment key={`${keyPrefix}-ln-${i}`}>
          {renderInlineLinks(line, forPrint, `${keyPrefix}-l-${i}`)}
          {i < lines.length - 1 ? '\n' : null}
        </React.Fragment>
      );
      i += 1;
    }
    return out;
  };

  const renderRichMarkdownPreview = (
    sourceText: string,
    forPrint: boolean
  ): React.ReactNode => {
    const blocks = parseStyledPreviewBlocks(sourceText, stylePresets);
    return blocks.map((seg, idx) => {
      if (seg.kind === 'plain') {
        return (
          <React.Fragment key={`seg-${idx}`}>
            {renderRichBlockContent(seg.text, forPrint, `p-${idx}`)}
          </React.Fragment>
        );
      }
      const css = seg.preset
        ? (resolveStylePresetCss(seg.preset, surface.customFontFamily) as React.CSSProperties)
        : undefined;
      if (seg.isBlock) {
        return (
          <div
            key={`seg-${idx}`}
            className="writr-styled-block"
            data-style-id={seg.presetId}
            style={css}
          >
            {renderRichBlockContent(seg.text, forPrint, `sb-${idx}`)}
          </div>
        );
      }
      return (
        <span
          key={`seg-${idx}`}
          className="writr-styled-inline"
          data-style-id={seg.presetId}
          style={css}
        >
          {renderInlineLinks(seg.text, forPrint, `si-${idx}`)}
        </span>
      );
    });
  };

  return (
    <div
      ref={surfaceRef}
      className={`writr-surface ${focusBox ? 'writr-focus-box' : 'rounded-none border-2 border-black shadow-[4px_4px_0px_#000]'}`}
      data-theme={surface.theme}
    >
      {/* Subtle Exit Full Screen Button */}
      {focusBox && (
        <button
          type="button"
          data-testid="writr-exit-fullscreen"
          aria-label="Exit Full Screen and restore GUI"
          title="Exit Full Screen (Esc)"
          onClick={() => toggleFullScreenFocus(false)}
          className="writr-exit-fullscreen-btn writr-no-print"
        >
          Exit Full Screen (Esc)
        </button>
      )}

      {/* Top Toolbar (hidden in Focus Box) */}
      {!focusBox && (
        <div className="writr-no-print flex flex-wrap items-center justify-between gap-2 border-b-2 border-black bg-[#2E1A47] p-2 font-mono text-xs text-[#E6E6FA]">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-bold uppercase text-[#FFFBEB]">✨ writr / Jrnlr</span>
            <code className="border border-black bg-[#1E1E2E] px-1.5 py-0.5 text-[10px] text-[#FFFBEB]">
              {activePath}
            </code>
            {(cleanScopeDir || activeTagFilter) && (
              <span className="inline-flex items-center gap-1 border border-black bg-[#E6E6FA] px-1.5 py-0.5 text-[10px] font-bold text-black">
                <span>
                  {activeTagFilter ? `🏷️ Tag: #${activeTagFilter}` : `📁 Scope: ${cleanScopeDir}`}
                </span>
                {onClearScope && (
                  <button
                    type="button"
                    onClick={onClearScope}
                    className="rounded-none border border-black bg-[#FFFBEB] px-1 text-[9px] font-bold text-black"
                  >
                    × All Vault
                  </button>
                )}
              </span>
            )}
            <button
              type="button"
              data-testid="writr-new-file-btn"
              onClick={() => {
                setNewFileError(null);
                setNewFileConfirmOverwrite(false);
                setIsNewFileOpen((o) => !o);
              }}
              className="rounded-none border border-black bg-[#FFFBEB] px-2 py-0.5 text-[10px] font-bold text-black"
            >
              + New File
            </button>
            <button
              type="button"
              onClick={() => void handleCreateTodayJournal()}
              className="rounded-none border border-black bg-[#E6E6FA] px-2 py-0.5 text-[10px] font-bold text-black"
            >
              + New Journal Entry
            </button>
            <button
              type="button"
              onClick={() => void handleSave()}
              className="rounded-none border border-black bg-[#E6E6FA] px-2 py-0.5 text-[10px] font-bold text-black"
            >
              Save (.bak)
            </button>
            <button
              type="button"
              onClick={handleSnap}
              className="rounded-none border border-black bg-[#1E1E2E] px-2 py-0.5 text-[10px]"
            >
              /snap
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                savedCursorRef.current = editorRef.current?.selectionStart ?? 0;
                setIsCandleOpen(true);
              }}
              className="rounded-none border border-black bg-[#FFFBEB] px-2 py-0.5 text-[10px] font-bold text-black"
            >
              🕯️ Candle Room ({parsed.uniquePlusTokenNames.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setBakeResult(null);
                setIsBakeOpen(true);
              }}
              className="rounded-none border border-black bg-[#E6E6FA] px-2 py-0.5 text-[10px] font-bold text-black"
            >
              Bake / Export ({bakeGate.blockingCount})
            </button>
            <button
              type="button"
              onClick={() => toggleFullScreenFocus(true)}
              className="rounded-none border border-black bg-[#1E1E2E] px-2 py-0.5 text-[10px] font-bold text-[#FFFBEB]"
            >
              Hide-Away Box
            </button>
            {onOpenFlyingCarpet && (
              <button
                type="button"
                onClick={onOpenFlyingCarpet}
                className="rounded-none border border-black bg-[#1E1E2E] px-2 py-0.5 text-[10px]"
              >
                🌸 Carpet Q&amp;A
              </button>
            )}
          </div>
        </div>
      )}

      {/* Inline + New File Composer */}
      {!focusBox && isNewFileOpen && (() => {
        const preview = newFileName.trim()
          ? validateNewVaultFilePath({
              rawName: newFileName,
              targetDir: cleanScopeDir,
              kind: 'md',
              existingFiles: files,
            })
          : null;
        return (
          <div className="writr-no-print flex flex-wrap items-center gap-2 border-b-2 border-black bg-[#1E1E2E] px-3 py-2 font-mono text-[11px] text-[#E6E6FA]">
            <span className="font-bold text-[#FFFBEB]">
              📁 {cleanScopeDir || '(vault root)'}
            </span>
            <input
              type="text"
              aria-label="New file name in writr"
              placeholder="scene-1.md"
              value={newFileName}
              onChange={(e) => {
                setNewFileName(e.target.value);
                setNewFileConfirmOverwrite(false);
                setNewFileError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleCreateNewWritrFile();
                if (e.key === 'Escape') {
                  setIsNewFileOpen(false);
                  setNewFileError(null);
                }
              }}
              className="min-w-[180px] flex-1 rounded-none border border-black bg-[#2E1A47] px-2 py-1 text-[11px] text-[#FFFBEB]"
            />
            {preview?.ok && (
              <code className="border border-black bg-[#0d0b14] px-1.5 py-0.5 text-[10px] text-emerald-300">
                → {preview.relativePath}
              </code>
            )}
            {preview?.ok && preview.exists && (
              <label className="inline-flex items-center gap-1 border border-amber-400 bg-amber-950/60 px-2 py-0.5 text-[10px] text-amber-200">
                <input
                  type="checkbox"
                  checked={newFileConfirmOverwrite}
                  onChange={(e) => setNewFileConfirmOverwrite(e.target.checked)}
                />
                <span>Confirm overwrite (.bak)</span>
              </label>
            )}
            <button
              type="button"
              onClick={() => void handleCreateNewWritrFile()}
              className="rounded-none border border-black bg-[#FFFBEB] px-2.5 py-1 text-[10px] font-bold text-black"
            >
              Create &amp; Open
            </button>
            <button
              type="button"
              onClick={() => {
                setIsNewFileOpen(false);
                setNewFileError(null);
              }}
              className="rounded-none border border-black bg-[#2E1A47] px-2 py-1 text-[10px] text-[#E6E6FA]"
            >
              Cancel
            </button>
            {(newFileError || (preview && !preview.ok)) && (
              <div role="alert" className="w-full text-[10px] font-bold text-rose-300">
                {newFileError || preview?.error}
              </div>
            )}
          </div>
        );
      })()}

      {/* First-2-Minute Onboarding Banner */}
      {!focusBox && !onboarding.dismissed && (
        <div className="writr-no-print flex flex-wrap items-center justify-between gap-2 border-b-2 border-black bg-[#FFFBEB] px-3 py-2 font-mono text-[11px] text-black">
          <div>
            <strong>First-2-Minute Walkthrough:</strong>{' '}
            <span>Open → Save → Re-open</span> · path <code>{activePath}</code> · step:{' '}
            <strong className="uppercase">{onboarding.step}</strong>
            {onboarding.lastChecksum && (
              <span> · verified sha={onboarding.lastChecksum.slice(0, 8)}</span>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => void handleCreateTodayJournal()}
              className="rounded-none border border-black bg-[#2E1A47] px-2 py-0.5 text-[10px] font-bold text-[#FFFBEB]"
            >
              1. Open
            </button>
            <button
              type="button"
              onClick={() => void handleSave()}
              className="rounded-none border border-black bg-[#2E1A47] px-2 py-0.5 text-[10px] font-bold text-[#FFFBEB]"
            >
              2. Save
            </button>
            <button
              type="button"
              onClick={() => void handleOnboardingReopen()}
              className="rounded-none border border-black bg-[#E6E6FA] px-2 py-0.5 text-[10px] font-bold text-black"
            >
              3. Re-open
            </button>
            <button
              type="button"
              onClick={() => updateOnboarding({ dismissed: true })}
              className="rounded-none border border-black bg-white px-2 py-0.5 text-[10px]"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Surface Controls + Compact Docs Formatting Toolbar (hidden in Focus Box) */}
      {!focusBox && (
        <div className="writr-no-print border-b border-black bg-[#1E1E2E] font-mono text-[10px] text-[#E6E6FA]">
          <div className="flex flex-wrap items-center gap-2 px-2 py-1.5 border-b border-black/60">
            <label className="inline-flex items-center gap-1">
              <span>Theme</span>
              <select
                aria-label="Editor surface theme"
                value={surface.theme}
                onChange={(e) => updateSurface('theme', e.target.value as SurfaceThemeId)}
                className="rounded-none border border-black bg-[#2E1A47] px-1.5 py-0.5 text-[#FFFBEB]"
              >
                {SURFACE_THEMES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="inline-flex items-center gap-1">
              <span>Font</span>
              <select
                aria-label="Local font pack"
                value={surface.fontPack}
                onChange={(e) => {
                  updateSurface('fontPack', e.target.value as LocalFontPackId);
                  updateSurface('customFontFamily', null);
                }}
                className="rounded-none border border-black bg-[#2E1A47] px-1.5 py-0.5 text-[#FFFBEB]"
              >
                {LOCAL_FONT_PACKS.map((fp) => (
                  <option key={fp.id} value={fp.id}>
                    {fp.label}
                  </option>
                ))}
              </select>
            </label>
            <input
              ref={fontInputRef}
              type="file"
              accept=".woff2,.ttf,.otf"
              className="hidden"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (f) await handleUploadLocalFont(f);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => fontInputRef.current?.click()}
              className="rounded-none border border-black bg-[#2E1A47] px-1.5 py-0.5 text-[#FFFBEB]"
            >
              Load Local Font
            </button>
            <label className="inline-flex items-center gap-1">
              <span>Sheet</span>
              <select
                aria-label="Page width"
                value={surface.pageWidth}
                onChange={(e) => updateSurface('pageWidth', e.target.value as PageWidthId)}
                className="rounded-none border border-black bg-[#2E1A47] px-1.5 py-0.5 text-[#FFFBEB]"
              >
                <option value="letter">Letter</option>
                <option value="a4">A4</option>
                <option value="fluid">Fluid</option>
              </select>
            </label>
            <label className="inline-flex items-center gap-1">
              <span>Size</span>
              <input
                type="range"
                min={14}
                max={22}
                value={surface.fontSizePx}
                onChange={(e) => updateSurface('fontSizePx', Number(e.target.value))}
                className="w-16"
              />
              <span>{surface.fontSizePx}px</span>
            </label>
            <label className="inline-flex items-center gap-1">
              <span>Leading</span>
              <select
                aria-label="Line height"
                value={surface.lineHeight}
                onChange={(e) =>
                  updateSurface('lineHeight', Number(e.target.value) as 1.5 | 1.7 | 1.95)
                }
                className="rounded-none border border-black bg-[#2E1A47] px-1 py-0.5 text-[#FFFBEB]"
              >
                {LINE_HEIGHT_OPTIONS.map((lh) => (
                  <option key={lh} value={lh}>
                    {lh}
                  </option>
                ))}
              </select>
            </label>
            <label className="inline-flex items-center gap-1">
              <input
                type="checkbox"
                checked={surface.showRuler}
                onChange={(e) => updateSurface('showRuler', e.target.checked)}
              />
              <span>Ruler</span>
            </label>
            <label className="inline-flex items-center gap-1">
              <input
                type="checkbox"
                checked={surface.showPageGuides}
                onChange={(e) => updateSurface('showPageGuides', e.target.checked)}
              />
              <span>Guides</span>
            </label>
            <label className="inline-flex items-center gap-1">
              <span>@alias:</span>
              <select
                aria-label="Alias expansion mode"
                value={aliasMode}
                onChange={(e) => setAliasMode(e.target.value as AliasExpansionMode)}
                className="rounded-none border border-black bg-[#2E1A47] px-1.5 py-0.5 text-[#FFFBEB]"
              >
                <option value="live_until_bake">Live until bake</option>
                <option value="instant_tab_expand">Tab-expand</option>
              </select>
            </label>
          </div>

          {/* Compact Docs-style Formatting Toolbar + View Zoom */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-2 py-1 bg-[#161323]">
            <div className="flex flex-wrap items-center gap-1" role="toolbar" aria-label="Markdown formatting">
              {FORMAT_BUTTONS.map((btn) => (
                <button
                  key={btn.action}
                  type="button"
                  title={btn.title}
                  onClick={() => handleApplyFormat(btn.action)}
                  className={`rounded-none border border-black bg-[#2E1A47] px-1.5 py-0.5 text-[10px] text-[#FFFBEB] hover:bg-[#432668] ${
                    btn.action === 'bold' ? 'font-bold' : btn.action === 'italic' ? 'italic' : ''
                  }`}
                >
                  {btn.label}
                </button>
              ))}
              <button
                type="button"
                data-testid="writr-styles-btn"
                title="Open Style Manager (saved font, size, spacing & indent presets)"
                onClick={() => {
                  setSelectionPopover(null);
                  setIsStyleManagerOpen(true);
                }}
                className="ml-1 rounded-none border border-black bg-[#FFFBEB] px-1.5 py-0.5 text-[10px] font-bold text-black hover:bg-[#E6E6FA]"
              >
                Styles
              </button>
              <button
                type="button"
                data-testid="writr-insert-table-btn"
                title="Insert Markdown pipe table or linked .csv/.md cell"
                onClick={() => {
                  setSelectionPopover(null);
                  if (!tableLinkSourcePath && linkSourceCandidates.length > 0) {
                    setTableLinkSourcePath(linkSourceCandidates[0].relativePath);
                  }
                  setIsTableModalOpen(true);
                }}
                className="rounded-none border border-black bg-[#E6E6FA] px-1.5 py-0.5 text-[10px] font-bold text-black hover:bg-[#FFFBEB]"
              >
                Insert Table
              </button>
              <button
                type="button"
                data-testid="writr-refresh-links-btn"
                title="Refresh live .csv / .md linked cell values"
                onClick={handleRefreshLinks}
                className="rounded-none border border-black bg-[#2E1A47] px-1.5 py-0.5 text-[10px] font-bold text-[#FFFBEB] hover:bg-[#432668]"
              >
                Refresh Links{linkedCells.length > 0 ? ` (${linkedCells.length})` : ''}
              </button>
              <button
                type="button"
                data-testid="writr-preview-toggle"
                aria-pressed={showStyledPreview}
                title="Toggle live Styled & Linked Preview"
                onClick={() => setShowStyledPreview((v) => !v)}
                className={`rounded-none border border-black px-1.5 py-0.5 text-[10px] font-bold ${
                  showStyledPreview
                    ? 'bg-[#FFFBEB] text-black'
                    : 'bg-[#2E1A47] text-[#FFFBEB] hover:bg-[#432668]'
                }`}
              >
                Preview
              </button>
            </div>
            <div className="flex items-center gap-1" aria-label="View zoom controls">
              <span>Zoom</span>
              <button
                type="button"
                aria-label="Zoom out"
                onClick={() => handleStepZoom(-10)}
                className="rounded-none border border-black bg-[#2E1A47] px-1.5 py-0.5 text-[#FFFBEB]"
              >
                −
              </button>
              <select
                aria-label="View zoom percent"
                value={surface.zoomPercent}
                onChange={(e) => updateSurface('zoomPercent', Number(e.target.value))}
                className="rounded-none border border-black bg-[#2E1A47] px-1 py-0.5 text-[#FFFBEB]"
              >
                {ZOOM_PRESETS.map((z) => (
                  <option key={z} value={z}>
                    {z}%
                  </option>
                ))}
                {!(ZOOM_PRESETS as readonly number[]).includes(surface.zoomPercent) && (
                  <option value={surface.zoomPercent}>{surface.zoomPercent}%</option>
                )}
              </select>
              <button
                type="button"
                aria-label="Zoom in"
                onClick={() => handleStepZoom(10)}
                className="rounded-none border border-black bg-[#2E1A47] px-1.5 py-0.5 text-[#FFFBEB]"
              >
                +
              </button>
              <button
                type="button"
                data-testid="writr-fullscreen-toggle"
                aria-pressed={focusBox}
                aria-label="Full Screen (hide gui)"
                title="Full Screen * (hide gui) — hides top bar, toolbar, ScrollScript rails, and status bar (/focus)"
                onClick={() => toggleFullScreenFocus()}
                className="writr-no-print ml-1 inline-flex items-center gap-1 rounded-none border border-black bg-[#2E1A47] px-2 py-0.5 text-[10px] font-bold text-[#FFFBEB] hover:bg-[#432668]"
              >
                <span>Full Screen</span>
                <span className="text-[9px] font-normal text-[#E6E6FA]">* (hide gui)</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Status Toast */}
      {!focusBox && statusMsg && (
        <div
          role="status"
          className="writr-no-print border-b border-black bg-[#2E1A47] px-3 py-1 font-mono text-[11px] text-[#FFFBEB]"
        >
          {statusMsg}
        </div>
      )}

      {/* Main Layout */}
      <div className={focusBox ? '' : 'writr-layout-grid grid grid-cols-1 lg:grid-cols-[210px_1fr_240px]'}>
        {/* Left File Rail + Nested Doc Tabs */}
        {!focusBox && (
          <aside className="writr-no-print border-b-2 border-black bg-[#1E1E2E] p-2 font-mono text-[11px] text-[#E6E6FA] lg:border-b-0 lg:border-r-2 space-y-2">
            {/* Nested Doc Tabs / Sub-Tabs */}
            <div className="space-y-1">
              <div className="font-bold uppercase text-[#FFFBEB]">Doc Tabs ({docTabs.length})</div>
              <div className="space-y-0.5">
                {orderedTabs.map(({ tab, depth }) => (
                  <div
                    key={tab.id}
                    className={`flex items-center gap-1 ${depth > 0 ? 'pl-3' : ''}`}
                  >
                    <button
                      type="button"
                      onClick={() => setActiveTabId(tab.id)}
                      className={`min-w-0 flex-1 truncate rounded-none border border-black px-1.5 py-0.5 text-left text-[10px] ${
                        tab.id === activeTab?.id
                          ? 'bg-[#FFFBEB] font-bold text-black'
                          : 'bg-[#2E1A47] text-[#E6E6FA] hover:bg-[#3f2561]'
                      }`}
                    >
                      {depth > 0 ? '↳ ' : ''}
                      {tab.title}
                    </button>
                    {depth === 0 && (
                      <button
                        type="button"
                        title={`Add sub-tab under ${tab.title}`}
                        onClick={() => void handleAddTab(tab.id)}
                        className="shrink-0 rounded-none border border-black bg-[#1E1E2E] px-1 py-0.5 text-[9px] text-[#FFFBEB]"
                      >
                        +Sub
                      </button>
                    )}
                    <button
                      type="button"
                      title={`Rename ${tab.title}`}
                      onClick={() => {
                        setEditingTabId(tab.id);
                        setEditingTabTitle(tab.title);
                      }}
                      className="shrink-0 rounded-none border border-black bg-[#1E1E2E] px-1 py-0.5 text-[9px]"
                    >
                      ✎
                    </button>
                    {docTabs.length > 1 && (
                      <button
                        type="button"
                        title={`Delete ${tab.title}`}
                        onClick={() => void handleDeleteTab(tab.id)}
                        className="shrink-0 rounded-none border border-black bg-rose-950 px-1 py-0.5 text-[9px] text-[#FFFBEB]"
                      >
                        ×
                      </button>
                    )}
                  </div>
                ))}
              </div>
              {editingTabId && (
                <div className="flex gap-1 pt-1">
                  <input
                    type="text"
                    aria-label="Rename doc tab"
                    value={editingTabTitle}
                    onChange={(e) => setEditingTabTitle(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void handleCommitRenameTab();
                      if (e.key === 'Escape') setEditingTabId(null);
                    }}
                    className="min-w-0 flex-1 rounded-none border border-black bg-[#2E1A47] px-1 py-0.5 text-[10px] text-[#FFFBEB]"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCommitRenameTab()}
                    className="rounded-none border border-black bg-[#FFFBEB] px-1.5 py-0.5 text-[9px] font-bold text-black"
                  >
                    OK
                  </button>
                </div>
              )}
              <div className="flex gap-1 pt-1">
                <input
                  type="text"
                  aria-label="New tab title"
                  placeholder="New tab..."
                  value={newTabTitle}
                  onChange={(e) => setNewTabTitle(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleAddTab(null);
                  }}
                  className="min-w-0 flex-1 rounded-none border border-black bg-[#2E1A47] px-1 py-0.5 text-[10px] text-[#FFFBEB]"
                />
                <button
                  type="button"
                  onClick={() => void handleAddTab(null)}
                  className="rounded-none border border-black bg-[#FFFBEB] px-1.5 py-0.5 text-[9px] font-bold text-black"
                >
                  +Tab
                </button>
              </div>
            </div>

            <div className="border-t border-black pt-2 space-y-1">
              <div className="font-bold uppercase text-[#FFFBEB]">Notes ({mdFiles.length})</div>
              <div className="max-h-56 overflow-y-auto space-y-0.5">
                {mdFiles.map((f) => (
                  <button
                    key={f.relativePath}
                    type="button"
                    onClick={() => handleOpenNote(f.relativePath)}
                    className={`block w-full truncate rounded-none border border-black px-1.5 py-1 text-left ${
                      f.relativePath === activePath
                        ? 'bg-[#FFFBEB] font-bold text-black'
                        : 'bg-[#2E1A47] text-[#E6E6FA] hover:bg-[#3f2561]'
                    }`}
                  >
                    {f.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="border-t border-black pt-2 space-y-1">
              <div className="text-[10px] font-bold uppercase text-[#FFFBEB]">Slash Commands</div>
              <div className="flex flex-wrap gap-1">
                {SCROLL_SLASH_COMMANDS.map((cmd) => (
                  <button
                    key={cmd}
                    type="button"
                    onClick={() => handleRunSlashCommand(`/${cmd}`)}
                    className="rounded-none border border-black bg-[#2E1A47] px-1.5 py-0.5 text-[10px] text-[#FFFBEB]"
                  >
                    /{cmd}
                  </button>
                ))}
              </div>
            </div>
          </aside>
        )}

        {/* Center Google Docs–like Writing Sheet */}
        <div className="writr-desk">
          {/* Compact Inline Tab Strip */}
          {!focusBox && (
            <div
              className="writr-no-print mx-auto mb-1 flex flex-wrap items-center gap-1 font-mono text-[10px]"
              style={{ maxWidth: sheetMaxWidth }}
              role="tablist"
              aria-label="Open document tabs"
            >
              {orderedTabs.map(({ tab, depth }) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={tab.id === activeTab?.id}
                  onClick={() => setActiveTabId(tab.id)}
                  className={`rounded-none border border-black px-2 py-0.5 ${
                    tab.id === activeTab?.id
                      ? 'bg-[#FFFBEB] font-bold text-black'
                      : 'bg-[#2E1A47] text-[#E6E6FA]'
                  }`}
                >
                  {depth > 0 ? '↳ ' : ''}
                  {tab.title}
                </button>
              ))}
            </div>
          )}

          <div
            className={`writr-sheet ${surface.showPageGuides ? 'writr-sheet-guides' : ''}`}
            style={{ maxWidth: sheetMaxWidth }}
          >
            {surface.showRuler && (
              <svg
                className="writr-ruler writr-no-print"
                viewBox="0 0 800 22"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                {rulerTicks.map((i) => {
                  const x = i * 10;
                  const major = i % 10 === 0;
                  const mid = i % 5 === 0;
                  return (
                    <g key={i}>
                      <line
                        x1={x}
                        y1={major ? 4 : mid ? 10 : 14}
                        x2={x}
                        y2={22}
                        stroke="var(--writr-ruler-tick)"
                        strokeWidth={major ? 1.2 : 0.7}
                      />
                      {major && (
                        <text
                          x={x + 2}
                          y={11}
                          fontSize={8}
                          fontFamily="monospace"
                          fill="var(--writr-muted)"
                        >
                          {i / 10}
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>
            )}

            {/* Synchronized Inline ScrollScript Highlighter + Transparent Textarea */}
            <div className="writr-editor-stack">
              <div
                ref={backdropRef}
                aria-hidden="true"
                data-dyslexic={surface.fontPack === 'dyslexic-friendly' ? 'true' : 'false'}
                style={sharedEditorStyle}
                className="writr-highlight-backdrop"
              >
                {highlightSegments.map((seg) =>
                  seg.kind === 'plain' ? (
                    <React.Fragment key={`${seg.start}-${seg.end}`}>{seg.text}</React.Fragment>
                  ) : (
                    <span
                      key={`${seg.start}-${seg.end}`}
                      className={TOKEN_CLASS_MAP[seg.kind]}
                    >
                      {seg.text}
                    </span>
                  )
                )}
                {'\u200b'}
              </div>
              <textarea
                ref={editorRef}
                aria-label="writr ScrollScript Markdown Editor"
                value={draft}
                onChange={handleEditorChange}
                onScroll={syncBackdropScroll}
                onKeyDown={handleEditorKeyDown}
                onKeyUp={handleEditorKeyUp}
                onPointerDown={handleEditorPointerDown}
                onPointerMove={handleEditorPointerMove}
                onPointerUp={handleEditorPointerEnd}
                onPointerCancel={handleEditorPointerEnd}
                onPointerLeave={handleEditorPointerEnd}
                onClick={handleEditorClick}
                onContextMenu={handleEditorContextMenu}
                data-dyslexic={surface.fontPack === 'dyslexic-friendly' ? 'true' : 'false'}
                style={sharedEditorStyle}
                className="writr-textarea writr-textarea-overlay"
              />
            </div>

            {/* Live Styled & Linked Cells Preview */}
            {!focusBox && (showStyledPreview || docHasStyleOrLinks) && (
              <section
                data-testid="writr-preview-panel"
                aria-label="Styled and linked cells preview"
                className="writr-preview-panel writr-no-print"
              >
                <div className="mb-2 flex items-center justify-between border-b border-black/25 pb-1 font-mono text-[10px]">
                  <span className="font-bold uppercase">
                    Live Styled &amp; Linked Preview ({linkedCells.length} link
                    {linkedCells.length === 1 ? '' : 's'})
                  </span>
                  <button
                    type="button"
                    onClick={handleRefreshLinks}
                    className="border border-black bg-[#2E1A47] px-1.5 py-0.5 font-bold text-[#FFFBEB]"
                  >
                    Refresh
                  </button>
                </div>
                <div
                  style={{
                    fontFamily: surfaceFont,
                    fontSize: `${surface.fontSizePx}px`,
                    lineHeight: surface.lineHeight,
                    whiteSpace: 'pre-wrap',
                    overflowWrap: 'break-word',
                  }}
                >
                  {renderRichMarkdownPreview(draft, false)}
                </div>
              </section>
            )}

            {/* Clean full-length prose container rendered solely during @media print */}
            <div
              className="writr-print-prose"
              aria-hidden="true"
              style={{
                fontFamily: surfaceFont,
                fontSize: `${surface.fontSizePx}px`,
                lineHeight: surface.lineHeight,
              }}
            >
              {renderRichMarkdownPreview(fullDocumentText, true)}
            </div>
          </div>
        </div>

        {/* Right ScrollScript Inspector Rail */}
        {!focusBox && (
          <aside className="writr-no-print border-t-2 border-black bg-[#1E1E2E] p-2 font-mono text-[11px] text-[#E6E6FA] lg:border-l-2 lg:border-t-0 space-y-2">
            {/* Silent +tokens */}
            <div className="space-y-1">
              <div className="font-bold text-[#FFFBEB]">
                +Placeholders ({parsed.uniquePlusTokenNames.length})
              </div>
              {parsed.uniquePlusTokenNames.length === 0 ? (
                <div className="text-[10px] text-[#E6E6FA]/70">No open +tokens in draft.</div>
              ) : (
                <div className="flex flex-wrap gap-1">
                  {parsed.uniquePlusTokenNames.map((name) => (
                    <button
                      key={name}
                      type="button"
                      onClick={() => {
                        setRenameTarget(name);
                        setRenameValue('');
                      }}
                      className="rounded-none border border-black bg-[#FFFBEB] px-1.5 py-0.5 text-[10px] font-bold text-black"
                    >
                      +{name}
                    </button>
                  ))}
                </div>
              )}
              {renameTarget && (
                <div className="border border-black bg-[#2E1A47] p-1.5 space-y-1">
                  <div className="text-[10px] text-[#FFFBEB]">Global rename +{renameTarget}</div>
                  <input
                    type="text"
                    value={renameValue}
                    onChange={(e) => setRenameValue(e.target.value)}
                    placeholder="Replacement..."
                    className="w-full rounded-none border border-black bg-[#1E1E2E] px-1.5 py-0.5 text-[10px]"
                  />
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={handleGlobalRename}
                      className="flex-1 rounded-none border border-black bg-[#FFFBEB] px-1 py-0.5 text-[10px] font-bold text-black"
                    >
                      Rename All (.bak)
                    </button>
                    <button
                      type="button"
                      onClick={() => setRenameTarget(null)}
                      className="rounded-none border border-black bg-[#1E1E2E] px-1.5 py-0.5 text-[10px]"
                    >
                      ×
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* @alias Peek & Index Card */}
            <div className="border-t border-black pt-2 space-y-1">
              <div className="font-bold text-[#FFFBEB]">@Aliases ({parsed.aliases.length})</div>
              <div className="flex flex-wrap gap-1">
                {parsed.aliases.map((al) => (
                  <button
                    key={`${al.alias}-${al.startOffset}`}
                    type="button"
                    onMouseEnter={() => setHoveredEntity(al.entity)}
                    onMouseLeave={() => setHoveredEntity(null)}
                    onClick={() => openAliasIndexCard(al.alias)}
                    className={`cursor-pointer border border-black px-1.5 py-0.5 text-[10px] font-bold ${
                      al.resolved ? 'bg-[#E6E6FA] text-black' : 'bg-amber-900 text-[#FFFBEB]'
                    }`}
                    title={
                      al.entity
                        ? `${al.entity.name} — ${al.entity.summary} (click for Index Card)`
                        : 'Unresolved alias (click to open Index Card)'
                    }
                  >
                    @{al.alias}
                  </button>
                ))}
              </div>
              {hoveredEntity && (
                <div className="border border-black bg-[#2E1A47] p-1.5 text-[10px]">
                  <div className="font-bold text-[#FFFBEB]">
                    @{hoveredEntity.alias} — {hoveredEntity.name}
                  </div>
                  <div>{hoveredEntity.summary || hoveredEntity.role}</div>
                </div>
              )}
            </div>

            {/* Linked Cells (.csv / .md) */}
            <div className="border-t border-black pt-2 space-y-1">
              <div className="flex items-center justify-between font-bold text-[#FFFBEB]">
                <span>🔗 Linked Cells ({linkedCells.length})</span>
                <button
                  type="button"
                  onClick={handleRefreshLinks}
                  className="border border-black bg-[#2E1A47] px-1 text-[9px] text-[#FFFBEB]"
                >
                  Refresh
                </button>
              </div>
              {linkedCells.length === 0 ? (
                <div className="text-[10px] text-[#E6E6FA]/70">No linked cells in draft.</div>
              ) : (
                <div className="space-y-1">
                  {linkedCells.slice(0, 6).map((lk, idx) => (
                    <div
                      key={`${lk.token.raw}-${idx}`}
                      className={`border border-black p-1 text-[10px] ${
                        lk.ok ? 'bg-[#133c4c] text-[#a5f3fc]' : 'bg-[#4c1d24] text-[#fecaca]'
                      }`}
                    >
                      <div className="truncate font-bold">{lk.sourcePath}</div>
                      <div className="truncate">
                        {lk.ok ? `= ${lk.value}` : lk.error}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* $rng:<pool>$ & /commands */}
            <div className="border-t border-black pt-2 space-y-1">
              <div className="font-bold text-[#FFFBEB]">
                $rng$ ({parsed.rngTokens.length}) · /cmd ({parsed.commands.length})
              </div>
              <div className="flex flex-wrap gap-1">
                {parsed.rngTokens.map((r) => (
                  <span
                    key={`${r.pool}-${r.startOffset}`}
                    className="border border-black bg-[#d1fae5] px-1.5 py-0.5 text-[10px] font-bold text-[#065f46]"
                  >
                    {r.raw}
                  </span>
                ))}
                {parsed.commands.map((c) => (
                  <button
                    key={`${c.command}-${c.startOffset}`}
                    type="button"
                    onClick={() =>
                      handleRunSlashCommand(c.raw, { start: c.startOffset, end: c.endOffset })
                    }
                    className="border border-black bg-[#e0e7ff] px-1.5 py-0.5 text-[10px] font-bold text-[#312e81]"
                  >
                    {c.raw}
                  </button>
                ))}
              </div>
            </div>

            {/* Inline {[...]} Notes */}
            <div className="border-t border-black pt-2 space-y-1">
              <div className="font-bold text-[#FFFBEB]">
                {'{[Notes]}'} ({parsed.scrollNotes.length})
              </div>
              {parsed.scrollNotes.slice(0, 6).map((note, idx) => (
                <div key={idx} className="border border-black bg-[#2E1A47] p-1 text-[10px]">
                  <span className="font-bold text-[#FFFBEB]">[{note.kind}]</span> {note.inner}
                </div>
              ))}
            </div>

            {/* /peek results */}
            {peekMatches && (
              <div className="border-t border-black pt-2 space-y-1">
                <div className="flex items-center justify-between font-bold text-[#FFFBEB]">
                  <span>/peek ({peekMatches.length})</span>
                  <button
                    type="button"
                    onClick={() => setPeekMatches(null)}
                    className="text-[10px]"
                  >
                    Clear
                  </button>
                </div>
                {peekMatches.map((m, idx) => (
                  <div key={idx} className="border border-black bg-[#2E1A47] p-1 text-[10px]">
                    <div className="font-bold text-[#FFFBEB]">{m.title}</div>
                    <div>{m.snippet}</div>
                  </div>
                ))}
              </div>
            )}
          </aside>
        )}
      </div>

      {/* Live Word, Character & Scene Count Status Bar (hidden in /focus and @media print) */}
      {!focusBox && (
        <footer
          role="status"
          aria-label="Document metrics"
          className="writr-status-bar writr-no-print"
        >
          <div className="flex flex-wrap items-center gap-3">
            <span>
              <strong className="text-[#FFFBEB]">{activeMetrics.words}</strong> words
            </span>
            <span>
              <strong className="text-[#FFFBEB]">{activeMetrics.chars}</strong> chars
            </span>
            <span>
              <strong className="text-[#FFFBEB]">{activeMetrics.scenes}</strong> scene
              {activeMetrics.scenes === 1 ? '' : 's'}
            </span>
            <span>~{activeMetrics.readingMinutes} min read</span>
            {docTabs.length > 1 && (
              <span className="border-l border-white/25 pl-3">
                All tabs: <strong className="text-[#FFFBEB]">{docMetrics.words}</strong>w ·{' '}
                {docMetrics.scenes}s
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span>Tab: {activeTab?.title ?? 'Main Draft'}</span>
            <span>{surface.zoomPercent}%</span>
            <span>{surface.theme}</span>
          </div>
        </footer>
      )}

      {/* Bake / Export Gate Modal */}
      {isBakeOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Bake and Export Gate"
          className="writr-no-print fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 font-mono text-xs text-[#E6E6FA]"
        >
          <div className="w-full max-w-xl rounded-none border-2 border-black bg-[#1E1E2E] shadow-[6px_6px_0px_#000] p-3 space-y-2">
            <div className="flex items-center justify-between border-b-2 border-black pb-2">
              <span className="font-bold uppercase text-[#FFFBEB]">Bake / Export Gate</span>
              <button
                type="button"
                onClick={() => setIsBakeOpen(false)}
                className="rounded-none border border-black bg-[#E6E6FA] px-2 py-0.5 font-bold text-black"
              >
                Close
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <span>Format:</span>
                {(['md', 'docx', 'epub', 'pdf'] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => setBakeFormat(fmt)}
                    className={`rounded-none border border-black px-2 py-0.5 font-bold ${
                      bakeFormat === fmt ? 'bg-[#FFFBEB] text-black' : 'bg-[#2E1A47]'
                    }`}
                  >
                    .{fmt}
                  </button>
                ))}
              </div>
              <label className="inline-flex items-center gap-1.5 text-[10px]">
                <input
                  type="checkbox"
                  checked={stripStyleMarkersOnBake}
                  onChange={(e) => setStripStyleMarkersOnBake(e.target.checked)}
                />
                <span>Strip style markers on export</span>
              </label>
            </div>
            <div className="max-h-48 overflow-y-auto border border-black bg-[#2E1A47] p-2 space-y-1 text-[11px]">
              {bakeGate.ready ? (
                <div className="text-[#FFFBEB]">
                  ✨ Ready to bake cleanly — zero unresolved tokens!
                </div>
              ) : (
                bakeGate.issues.map((issue, idx) => (
                  <div key={idx} className="border-b border-black/40 pb-1">
                    <strong>
                      L{issue.lineIndex + 1} [{issue.kind}]
                    </strong>{' '}
                    {issue.message}
                  </div>
                ))
              )}
            </div>
            {bakeResult?.ok && (
              <pre className="max-h-32 overflow-auto border border-black bg-black/50 p-2 text-[10px] text-[#FFFBEB]">
                {bakeResult.output.slice(0, 600)}
              </pre>
            )}
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={() => void handleBake(true)}
                className="rounded-none border-2 border-black bg-[#FFFBEB] px-3 py-1 font-bold text-black"
              >
                Strict Bake (.{bakeFormat})
              </button>
              {!bakeGate.ready && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setIsBakeOpen(false);
                      setIsCandleOpen(true);
                    }}
                    className="rounded-none border border-black bg-[#E6E6FA] px-3 py-1 font-bold text-black"
                  >
                    Open Candle Room →
                  </button>
                  {!bakeGate.issues.some((i) => i.kind === 'missing_link') && (
                    <button
                      type="button"
                      onClick={() => void handleBake(false)}
                      className="rounded-none border border-black bg-[#2E1A47] px-3 py-1 text-[#FFFBEB]"
                    >
                      Bake &amp; Strip Notes Anyway
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Lazy-Loaded Candle Room */}
      {isCandleOpen && (
        <div className="writr-no-print">
          <Suspense
            fallback={
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 font-mono text-xs text-[#FFFBEB]">
                Loading Candle Room...
              </div>
            }
          >
            <LazyCandleRoom
              files={files}
              activePath={activePath}
              entities={entities}
              onFilesChange={onFilesChange}
              onEntitiesChange={setEntities}
              onClose={() => {
                setIsCandleOpen(false);
                restoreCursor(savedCursorRef.current);
              }}
            />
          </Suspense>
        </div>
      )}

      {/* Smart ScrollScript Token Popover (long-press / right-click) */}
      {tokenPopover && (
        <div
          ref={popoverRef}
          data-testid="writr-token-popover"
          role="menu"
          aria-label={`Token options for ${tokenPopover.token.raw}`}
          className="writr-token-popover writr-no-print"
          style={{ left: tokenPopover.x, top: tokenPopover.y }}
        >
          <div className="mb-1 flex items-center justify-between gap-2 border-b border-black pb-1">
            <span className="truncate font-bold text-[#FFFBEB]" title={tokenPopover.token.raw}>
              {tokenPopover.token.raw}
            </span>
            <span className="shrink-0 border border-black bg-[#E6E6FA] px-1 text-[9px] font-bold uppercase text-black">
              {tokenPopover.token.kind}
            </span>
          </div>

          <button
            type="button"
            role="menuitem"
            className="writr-token-popover-btn"
            onClick={() => {
              const { token, clickOffset } = tokenPopover;
              const pos = Math.min(token.innerEnd, Math.max(token.innerStart, clickOffset));
              setTokenPopover(null);
              const el = editorRef.current;
              if (el) {
                el.focus();
                el.setSelectionRange(pos, pos);
              }
            }}
          >
            Place Caret Inside
          </button>

          <button
            type="button"
            role="menuitem"
            className="writr-token-popover-btn"
            onClick={() => {
              const tok = tokenPopover.token;
              savedCursorRef.current = editorRef.current?.selectionStart ?? tok.start;
              setTokenPopover(null);
              setIsCandleOpen(true);
            }}
          >
            Open in Candle Room
          </button>

          {tokenPopover.token.kind === 'alias' && (
            <button
              type="button"
              role="menuitem"
              className="writr-token-popover-btn"
              onClick={() => openAliasIndexCard(tokenPopover.token.label)}
            >
              Open Index Card
            </button>
          )}

          {tokenPopover.token.kind === 'plus' && (
            <button
              type="button"
              role="menuitem"
              className="writr-token-popover-btn"
              onClick={() => void handlePromotePlusToAlias(tokenPopover.token.label, true)}
            >
              Promote +{tokenPopover.token.label} → @alias
            </button>
          )}

          {tokenPopover.token.kind !== 'alias' && tokenPopover.token.kind !== 'plus' && (
            <button
              type="button"
              role="menuitem"
              className="writr-token-popover-btn"
              onClick={() => {
                const res = convertScrollScriptToken(draft, tokenPopover.token, 'alias');
                setDraft(res.nextText);
                restoreCursor(res.start, res.end);
                setStatusMsg(`✨ Promoted ${tokenPopover.token.raw} → ${res.replacement}`);
                setTokenPopover(null);
              }}
            >
              Promote → @alias
            </button>
          )}

          {tokenPopover.token.kind !== 'plus' && (
            <button
              type="button"
              role="menuitem"
              className="writr-token-popover-btn"
              onClick={() => {
                const res = convertScrollScriptToken(draft, tokenPopover.token, 'plus');
                setDraft(res.nextText);
                restoreCursor(res.start, res.end);
                setStatusMsg(`✨ Converted ${tokenPopover.token.raw} → ${res.replacement}`);
                setTokenPopover(null);
              }}
            >
              Convert → +name
            </button>
          )}

          {tokenPopover.token.kind !== 'note' && (
            <button
              type="button"
              role="menuitem"
              className="writr-token-popover-btn"
              onClick={() => {
                const res = convertScrollScriptToken(draft, tokenPopover.token, 'note');
                setDraft(res.nextText);
                restoreCursor(res.start, res.end);
                setStatusMsg(`✨ Parked ${tokenPopover.token.raw} → ${res.replacement}`);
                setTokenPopover(null);
              }}
            >
              Park → {'{[note]}'}
            </button>
          )}

          <button
            type="button"
            role="menuitem"
            className="writr-token-popover-btn"
            onClick={async () => {
              const raw = tokenPopover.token.raw;
              if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
                try {
                  await navigator.clipboard.writeText(raw);
                  setStatusMsg(`✨ Copied token ${raw}`);
                } catch {
                  setStatusMsg(`⏳ Clipboard unavailable — select ${raw} manually.`);
                }
              } else {
                setStatusMsg(`⏳ Clipboard unavailable — select ${raw} manually.`);
              }
              setTokenPopover(null);
            }}
          >
            Copy Token
          </button>

          <button
            type="button"
            role="menuitem"
            className="writr-token-popover-btn writr-token-popover-btn-danger"
            onClick={() => {
              const res = deleteScrollScriptToken(draft, tokenPopover.token);
              setDraft(res.nextText);
              restoreCursor(res.caretOffset);
              setStatusMsg(`🍙 Deleted token ${tokenPopover.token.raw}`);
              setTokenPopover(null);
            }}
          >
            Delete Token
          </button>
        </div>
      )}

      {/* Selection Formatting Popover (saved styles + quick toggles, frontmatter-guarded) */}
      {selectionPopover && (
        <div
          ref={selectionPopoverRef}
          data-testid="writr-selection-popover"
          role="toolbar"
          aria-label="Selection formatting menu"
          className="writr-selection-popover writr-no-print"
          style={{ left: selectionPopover.x, top: selectionPopover.y }}
        >
          {selectionPopover.inFrontmatter ? (
            <div className="space-y-1">
              <div className="border border-amber-400 bg-amber-950/70 p-1.5 text-[10px] text-amber-100">
                ⚠ Selection overlaps YAML frontmatter (<code>--- ... ---</code>). Wrapping skipped to keep YAML valid.
              </div>
              <button
                type="button"
                onClick={() => setSelectionPopover(null)}
                className="writr-selection-popover-btn w-full"
              >
                Dismiss
              </button>
            </div>
          ) : (
            <div className="space-y-1.5">
              <div className="flex flex-wrap gap-1">
                {(
                  [
                    ['bold', 'B'],
                    ['italic', 'I'],
                    ['h2', 'H2'],
                    ['quote', '❝'],
                    ['link', '🔗 Link'],
                    ['note', '{[Note]}'],
                  ] as const
                ).map(([act, label]) => (
                  <button
                    key={act}
                    type="button"
                    className="writr-selection-popover-btn"
                    onClick={() => handleSelectionFormat(act)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="border-t border-black pt-1">
                <div className="mb-1 flex items-center justify-between text-[9px] uppercase text-[#E6E6FA]/80">
                  <span>Apply Style</span>
                  <button
                    type="button"
                    className="underline text-[#FFFBEB]"
                    onClick={() => {
                      setSelectionPopover(null);
                      setIsStyleManagerOpen(true);
                    }}
                  >
                    Manage…
                  </button>
                </div>
                <div className="flex flex-wrap gap-1">
                  {stylePresets.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className="writr-selection-popover-chip"
                      onClick={() => handleSelectionFormat({ kind: 'style', presetId: p.id })}
                    >
                      {p.name}
                    </button>
                  ))}
                  <button
                    type="button"
                    className="writr-selection-popover-btn"
                    onClick={() => handleSelectionFormat({ kind: 'clear_style' })}
                  >
                    Clear Style
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Bare `$rng$` / `/rng` Inline Input Popover */}
      {rngPopover && (
        <div
          ref={rngPopoverRef}
          data-testid="writr-rng-popover"
          role="dialog"
          aria-label="Insert RNG pool token"
          className="writr-rng-popover writr-no-print"
          style={{ left: rngPopover.x, top: rngPopover.y }}
        >
          <div className="mb-1 flex items-center justify-between text-[10px] font-bold text-[#FFFBEB]">
            <span>🎲 $rng:&lt;pool&gt;$</span>
            <button
              type="button"
              onClick={handleCancelRngPopover}
              className="border border-black bg-[#2E1A47] px-1 text-[9px]"
            >
              Esc
            </button>
          </div>
          <input
            ref={rngInputRef}
            type="text"
            aria-label="RNG pool or prompt name"
            value={rngInput}
            onChange={(e) => setRngInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleConfirmRngPopover();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                handleCancelRngPopover();
              }
            }}
            placeholder="weather, twist, or custom label..."
            className="writr-rng-popover-input"
          />
          {normalizeRngPoolInput(rngInput) && (
            <div className="mt-1 text-[9px] text-emerald-300">
              Preview: <code>{`$rng:${normalizeRngPoolInput(rngInput)}$`}</code>
            </div>
          )}
          {filteredRngSuggestions.length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-1">
              {filteredRngSuggestions.slice(0, 8).map((poolName) => (
                <button
                  key={poolName}
                  type="button"
                  className="writr-rng-suggestion"
                  onClick={() => handleConfirmRngPopover(poolName)}
                >
                  {poolName}
                </button>
              ))}
            </div>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => handleConfirmRngPopover()}
              className="border border-black bg-[#FFFBEB] px-2 py-0.5 text-[10px] font-bold text-black"
            >
              Insert
            </button>
            {rngMatchPreview.matchedPool && (
              <button
                type="button"
                onClick={handleRollRngNow}
                className="border border-black bg-[#d1fae5] px-2 py-0.5 text-[10px] font-bold text-[#065f46]"
              >
                Roll Now
              </button>
            )}
            <button
              type="button"
              onClick={handleCancelRngPopover}
              className="border border-black bg-[#2E1A47] px-2 py-0.5 text-[10px] text-[#E6E6FA]"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* `+placeholder` Quick Replace Popover (defaults to Current Document) */}
      {plusReplacePopover && (() => {
        const currentDocHits = replacePlusTokenInText(
          fullDocumentText,
          plusReplacePopover.name,
          'X'
        ).count;
        const vaultHits = renamePlusTokenAcrossFiles(
          getSyncedVaultFiles(),
          plusReplacePopover.name,
          'X'
        ).totalReplacements;
        return (
          <div
            ref={plusReplacePopoverRef}
            data-testid="writr-plus-replace-popover"
            role="dialog"
            aria-label={`Replace +${plusReplacePopover.name}`}
            className="writr-plus-replace-popover writr-no-print"
            style={{ left: plusReplacePopover.x, top: plusReplacePopover.y }}
          >
            <div className="mb-1 flex items-center justify-between text-[10px] font-bold text-[#FFFBEB]">
              <span>+{plusReplacePopover.name}</span>
              <button
                type="button"
                onClick={() => setPlusReplacePopover(null)}
                className="border border-black bg-[#2E1A47] px-1 text-[9px]"
              >
                ×
              </button>
            </div>
            <input
              ref={plusReplaceInputRef}
              type="text"
              aria-label={`Final term for +${plusReplacePopover.name}`}
              value={plusReplacePopover.value}
              onChange={(e) =>
                setPlusReplacePopover((prev) =>
                  prev ? { ...prev, value: e.target.value } : null
                )
              }
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleConfirmPlusReplace();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setPlusReplacePopover(null);
                }
              }}
              placeholder="Final term..."
              className="writr-rng-popover-input"
            />
            <label className="mt-1.5 flex items-center gap-1.5 text-[10px] text-[#E6E6FA]">
              <input
                type="checkbox"
                checked={plusReplacePopover.applyToVault}
                onChange={(e) =>
                  setPlusReplacePopover((prev) =>
                    prev ? { ...prev, applyToVault: e.target.checked } : null
                  )
                }
              />
              <span>
                Apply to whole vault ({vaultHits} hit{vaultHits === 1 ? '' : 's'})
              </span>
            </label>
            <div className="mt-0.5 text-[9px] text-[#E6E6FA]/75">
              Default: current doc ({currentDocHits} hit{currentDocHits === 1 ? '' : 's'}) · saves .bak first
            </div>
            <div className="mt-2 flex flex-wrap gap-1">
              <button
                type="button"
                onClick={() => void handleConfirmPlusReplace()}
                className="border border-black bg-[#FFFBEB] px-2 py-0.5 text-[10px] font-bold text-black"
              >
                Replace (.bak)
              </button>
              <button
                type="button"
                onClick={() => void handlePromotePlusToAlias(plusReplacePopover.name, true)}
                className="border border-black bg-[#E6E6FA] px-2 py-0.5 text-[10px] font-bold text-black"
              >
                Promote → @alias
              </button>
            </div>
          </div>
        );
      })()}

      {/* Style Manager Drawer / Modal */}
      {isStyleManagerOpen && (
        <div
          data-testid="writr-style-manager"
          role="dialog"
          aria-modal="true"
          aria-label="Style Manager"
          className="writr-no-print fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 font-mono text-xs text-[#E6E6FA]"
        >
          <div className="writr-alias-card-modal w-full max-w-3xl max-h-[90vh] overflow-y-auto p-3 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-black pb-2">
              <div>
                <span className="font-bold uppercase text-[#FFFBEB]">Style Manager</span>
                <span className="ml-2 text-[10px] text-[#E6E6FA]/75">
                  Persists to <code>{stylesPath}</code> (.bak + .tmp)
                </span>
              </div>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleSaveStylesToVault()}
                  className="border border-black bg-[#FFFBEB] px-2 py-0.5 text-[10px] font-bold text-black"
                >
                  Save Styles (.bak)
                </button>
                <button
                  type="button"
                  onClick={() => setIsStyleManagerOpen(false)}
                  className="border border-black bg-[#E6E6FA] px-2 py-0.5 text-[10px] font-bold text-black"
                >
                  Close
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-[200px_1fr]">
              {/* Preset List */}
              <div className="space-y-1.5 border-b border-black pb-2 md:border-b-0 md:border-r md:pb-0 md:pr-2">
                {stylePresets.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedStyleId(p.id)}
                    className={`block w-full truncate border border-black px-2 py-1 text-left text-[11px] font-bold ${
                      p.id === selectedStylePreset?.id
                        ? 'bg-[#FFFBEB] text-black'
                        : 'bg-[#2E1A47] text-[#E6E6FA] hover:bg-[#432668]'
                    }`}
                  >
                    {p.name}
                  </button>
                ))}
                <div className="flex gap-1 pt-2">
                  <input
                    type="text"
                    aria-label="New style preset name"
                    placeholder="New style..."
                    value={newStyleName}
                    onChange={(e) => setNewStyleName(e.target.value)}
                    className="min-w-0 flex-1 border border-black bg-[#0d0b14] px-1.5 py-0.5 text-[10px] text-[#FFFBEB]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const name = newStyleName.trim() || 'Custom Style';
                      const res = createStylePreset(stylePresets, {
                        name,
                        fontFamily: 'classic-docs',
                        fontSize: 16,
                        fontSizeUnit: 'px',
                        lineHeight: 1.7,
                        marginTopPx: 4,
                        marginBottomPx: 8,
                        indentLeft: 0,
                        indentRight: 0,
                        firstLineIndent: 0,
                        indentUnit: 'ch',
                      });
                      setStylePresets(res.presets);
                      setSelectedStyleId(res.created.id);
                      setNewStyleName('');
                      setStylesDirty(true);
                    }}
                    className="border border-black bg-[#E6E6FA] px-1.5 py-0.5 text-[10px] font-bold text-black"
                  >
                    +Add
                  </button>
                </div>
                {selectedStylePreset && (
                  <div className="flex gap-1 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        const res = duplicateStylePreset(stylePresets, selectedStylePreset.id);
                        setStylePresets(res.presets);
                        if (res.created) setSelectedStyleId(res.created.id);
                        setStylesDirty(true);
                      }}
                      className="flex-1 border border-black bg-[#2E1A47] px-1 py-0.5 text-[9px]"
                    >
                      Duplicate
                    </button>
                    {stylePresets.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          const next = deleteStylePreset(stylePresets, selectedStylePreset.id);
                          setStylePresets(next);
                          setSelectedStyleId(next[0]?.id || '');
                          setStylesDirty(true);
                        }}
                        className="border border-black bg-rose-950 px-1.5 py-0.5 text-[9px] text-[#FFFBEB]"
                      >
                        Delete
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Selected Preset Editor */}
              {selectedStylePreset && (
                <div className="space-y-2 text-[11px]">
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <label className="space-y-0.5">
                      <span className="text-[10px] text-[#E6E6FA]/80">Name</span>
                      <input
                        type="text"
                        value={selectedStylePreset.name}
                        onChange={(e) => {
                          setStylePresets((prev) =>
                            updateStylePreset(prev, selectedStylePreset.id, { name: e.target.value })
                          );
                          setStylesDirty(true);
                        }}
                        className="w-full border border-black bg-[#0d0b14] px-2 py-1 text-[#FFFBEB]"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[10px] text-[#E6E6FA]/80">Font Family (Offline)</span>
                      <select
                        value={selectedStylePreset.fontFamily}
                        onChange={(e) => {
                          setStylePresets((prev) =>
                            updateStylePreset(prev, selectedStylePreset.id, {
                              fontFamily: e.target.value,
                            })
                          );
                          setStylesDirty(true);
                        }}
                        className="w-full border border-black bg-[#2E1A47] px-2 py-1 text-[#FFFBEB]"
                      >
                        {LOCAL_FONT_PACKS.map((fp) => (
                          <option key={fp.id} value={fp.id}>
                            {fp.label}
                          </option>
                        ))}
                        {surface.customFontFamily && (
                          <option value="custom">Loaded Local: {surface.customFontFamily}</option>
                        )}
                      </select>
                    </label>
                  </div>

                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <label className="space-y-0.5">
                      <span className="text-[10px]">Size</span>
                      <input
                        type="number"
                        step={selectedStylePreset.fontSizeUnit === 'rem' ? 0.05 : 1}
                        value={selectedStylePreset.fontSize}
                        onChange={(e) => {
                          setStylePresets((prev) =>
                            updateStylePreset(prev, selectedStylePreset.id, {
                              fontSize: Number(e.target.value),
                            })
                          );
                          setStylesDirty(true);
                        }}
                        className="w-full border border-black bg-[#0d0b14] px-1.5 py-0.5 text-[#FFFBEB]"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[10px]">Unit</span>
                      <select
                        value={selectedStylePreset.fontSizeUnit}
                        onChange={(e) => {
                          setStylePresets((prev) =>
                            updateStylePreset(prev, selectedStylePreset.id, {
                              fontSizeUnit: e.target.value as StyleFontSizeUnit,
                            })
                          );
                          setStylesDirty(true);
                        }}
                        className="w-full border border-black bg-[#2E1A47] px-1.5 py-0.5 text-[#FFFBEB]"
                      >
                        <option value="px">px</option>
                        <option value="rem">rem</option>
                      </select>
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[10px]">Line Height</span>
                      <input
                        type="number"
                        step="0.05"
                        value={selectedStylePreset.lineHeight}
                        onChange={(e) => {
                          setStylePresets((prev) =>
                            updateStylePreset(prev, selectedStylePreset.id, {
                              lineHeight: Number(e.target.value),
                            })
                          );
                          setStylesDirty(true);
                        }}
                        className="w-full border border-black bg-[#0d0b14] px-1.5 py-0.5 text-[#FFFBEB]"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[10px]">Indent Unit</span>
                      <select
                        value={selectedStylePreset.indentUnit}
                        onChange={(e) => {
                          setStylePresets((prev) =>
                            updateStylePreset(prev, selectedStylePreset.id, {
                              indentUnit: e.target.value as StyleIndentUnit,
                            })
                          );
                          setStylesDirty(true);
                        }}
                        className="w-full border border-black bg-[#2E1A47] px-1.5 py-0.5 text-[#FFFBEB]"
                      >
                        <option value="ch">ch</option>
                        <option value="px">px</option>
                        <option value="em">em</option>
                      </select>
                    </label>
                  </div>

                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                    <label className="space-y-0.5">
                      <span className="text-[10px]">Top (px)</span>
                      <input
                        type="number"
                        value={selectedStylePreset.marginTopPx}
                        onChange={(e) => {
                          setStylePresets((prev) =>
                            updateStylePreset(prev, selectedStylePreset.id, {
                              marginTopPx: Number(e.target.value),
                            })
                          );
                          setStylesDirty(true);
                        }}
                        className="w-full border border-black bg-[#0d0b14] px-1.5 py-0.5 text-[#FFFBEB]"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[10px]">Bottom (px)</span>
                      <input
                        type="number"
                        value={selectedStylePreset.marginBottomPx}
                        onChange={(e) => {
                          setStylePresets((prev) =>
                            updateStylePreset(prev, selectedStylePreset.id, {
                              marginBottomPx: Number(e.target.value),
                            })
                          );
                          setStylesDirty(true);
                        }}
                        className="w-full border border-black bg-[#0d0b14] px-1.5 py-0.5 text-[#FFFBEB]"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[10px]">Left</span>
                      <input
                        type="number"
                        value={selectedStylePreset.indentLeft}
                        onChange={(e) => {
                          setStylePresets((prev) =>
                            updateStylePreset(prev, selectedStylePreset.id, {
                              indentLeft: Number(e.target.value),
                            })
                          );
                          setStylesDirty(true);
                        }}
                        className="w-full border border-black bg-[#0d0b14] px-1.5 py-0.5 text-[#FFFBEB]"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[10px]">Right</span>
                      <input
                        type="number"
                        value={selectedStylePreset.indentRight}
                        onChange={(e) => {
                          setStylePresets((prev) =>
                            updateStylePreset(prev, selectedStylePreset.id, {
                              indentRight: Number(e.target.value),
                            })
                          );
                          setStylesDirty(true);
                        }}
                        className="w-full border border-black bg-[#0d0b14] px-1.5 py-0.5 text-[#FFFBEB]"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[10px]">1st Line</span>
                      <input
                        type="number"
                        value={selectedStylePreset.firstLineIndent}
                        onChange={(e) => {
                          setStylePresets((prev) =>
                            updateStylePreset(prev, selectedStylePreset.id, {
                              firstLineIndent: Number(e.target.value),
                            })
                          );
                          setStylesDirty(true);
                        }}
                        className="w-full border border-black bg-[#0d0b14] px-1.5 py-0.5 text-[#FFFBEB]"
                      />
                    </label>
                  </div>

                  {/* WCAG-Safe Color Swatches */}
                  <div className="space-y-1">
                    <div className="text-[10px] text-[#E6E6FA]/80">
                      Theme-Safe Colors (WCAG &ge; 4.5:1 across all 6 themes)
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {WCAG_STYLE_COLOR_SWATCHES.map((sw) => (
                        <button
                          key={sw.label}
                          type="button"
                          onClick={() => {
                            setStylePresets((prev) =>
                              updateStylePreset(prev, selectedStylePreset.id, {
                                textColor: sw.textColor,
                                highlightColor: sw.highlightColor,
                              })
                            );
                            setStylesDirty(true);
                          }}
                          className="border border-black bg-[#2E1A47] px-1.5 py-0.5 text-[10px] text-[#FFFBEB]"
                        >
                          {sw.label}
                        </button>
                      ))}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 pt-1 text-[10px]">
                      <input
                        type="text"
                        aria-label="Custom text hex color"
                        placeholder="#111827"
                        value={customFgHex}
                        onChange={(e) => setCustomFgHex(e.target.value)}
                        className="w-24 border border-black bg-[#0d0b14] px-1.5 py-0.5 text-[#FFFBEB]"
                      />
                      <input
                        type="text"
                        aria-label="Custom highlight hex color"
                        placeholder="#fffbeb"
                        value={customBgHex}
                        onChange={(e) => setCustomBgHex(e.target.value)}
                        className="w-24 border border-black bg-[#0d0b14] px-1.5 py-0.5 text-[#FFFBEB]"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setStylePresets((prev) =>
                            updateStylePreset(prev, selectedStylePreset.id, {
                              textColor: customFgHex.trim() || undefined,
                              highlightColor: customBgHex.trim() || undefined,
                            })
                          );
                          setStylesDirty(true);
                        }}
                        className="border border-black bg-[#E6E6FA] px-2 py-0.5 font-bold text-black"
                      >
                        Apply Hex
                      </button>
                      {customFgHex && customBgHex && (() => {
                        const ratio = computeHexContrastRatio(customFgHex, customBgHex);
                        if (ratio === null) return null;
                        return (
                          <span className={ratio >= 4.5 ? 'text-emerald-300' : 'text-amber-300'}>
                            Contrast: {ratio}:1 {ratio >= 4.5 ? '✓ AA' : '(low)'}
                          </span>
                        );
                      })()}
                    </div>
                  </div>

                  {/* Live Preview Card */}
                  <div className="border-2 border-black bg-white p-2 text-[#111827]">
                    <div className="mb-1 text-[9px] uppercase text-slate-500">Live Preview</div>
                    <div
                      style={
                        resolveStylePresetCss(
                          selectedStylePreset,
                          surface.customFontFamily
                        ) as React.CSSProperties
                      }
                    >
                      The rain smelled of iron and lantern oil along the canal lock.
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Insert Table + Linked Cells Modal */}
      {isTableModalOpen && (
        <div
          data-testid="writr-table-modal"
          role="dialog"
          aria-modal="true"
          aria-label="Insert Table and Linked Cells"
          className="writr-no-print fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 font-mono text-xs text-[#E6E6FA]"
        >
          <div className="writr-alias-card-modal w-full max-w-2xl max-h-[90vh] overflow-y-auto p-3 space-y-3">
            <div className="flex items-center justify-between border-b-2 border-black pb-2">
              <span className="font-bold uppercase text-[#FFFBEB]">
                Insert Table &amp; Linked Cells
              </span>
              <button
                type="button"
                onClick={() => setIsTableModalOpen(false)}
                className="border border-black bg-[#E6E6FA] px-2 py-0.5 text-[10px] font-bold text-black"
              >
                Close
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[auto_1fr]">
              {/* Quick 5x5 Dimension Picker */}
              <div className="space-y-1">
                <div className="text-[10px] font-bold text-[#FFFBEB]">
                  Size: {tableRows}×{tableCols}
                </div>
                <div className="grid grid-cols-5 gap-0.5">
                  {[1, 2, 3, 4, 5].map((r) =>
                    [1, 2, 3, 4, 5].map((c) => {
                      const active = r <= tableRows && c <= tableCols;
                      return (
                        <button
                          key={`${r}x${c}`}
                          type="button"
                          aria-label={`Select ${r} by ${c} table`}
                          onClick={() => {
                            setTableRows(r);
                            setTableCols(c);
                          }}
                          className={`h-5 w-5 border border-black ${
                            active ? 'bg-[#FFFBEB]' : 'bg-[#2E1A47]'
                          }`}
                        />
                      );
                    })
                  )}
                </div>
              </div>

              <div className="space-y-2 text-[11px]">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1">
                    <span>Rows</span>
                    <input
                      type="number"
                      min={1}
                      max={50}
                      value={tableRows}
                      onChange={(e) => setTableRows(Math.max(1, Number(e.target.value) || 1))}
                      className="w-14 border border-black bg-[#0d0b14] px-1 py-0.5 text-[#FFFBEB]"
                    />
                  </label>
                  <label className="inline-flex items-center gap-1">
                    <span>Cols</span>
                    <input
                      type="number"
                      min={1}
                      max={12}
                      value={tableCols}
                      onChange={(e) => setTableCols(Math.max(1, Number(e.target.value) || 1))}
                      className="w-14 border border-black bg-[#0d0b14] px-1 py-0.5 text-[#FFFBEB]"
                    />
                  </label>
                  <label className="inline-flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={tableIncludeHeader}
                      onChange={(e) => setTableIncludeHeader(e.target.checked)}
                    />
                    <span>Header Row</span>
                  </label>
                  <label className="inline-flex items-center gap-1">
                    <span>Align</span>
                    <select
                      value={tableAlign}
                      onChange={(e) => setTableAlign(e.target.value as TableColumnAlign)}
                      className="border border-black bg-[#2E1A47] px-1.5 py-0.5 text-[#FFFBEB]"
                    >
                      <option value="left">Left</option>
                      <option value="center">Center</option>
                      <option value="right">Right</option>
                    </select>
                  </label>
                </div>
                <button
                  type="button"
                  onClick={handleInsertStandardTable}
                  className="border border-black bg-[#FFFBEB] px-3 py-1 text-[10px] font-bold text-black"
                >
                  Insert {tableRows}×{tableCols} Table
                </button>
              </div>
            </div>

            {/* Optional Link Cell / Table Data Section */}
            <div className="border-t-2 border-black pt-2 space-y-2">
              <label className="inline-flex items-center gap-2 font-bold text-[#FFFBEB]">
                <input
                  type="checkbox"
                  data-testid="writr-link-cell-toggle"
                  checked={tableLinkEnabled}
                  onChange={(e) => setTableLinkEnabled(e.target.checked)}
                />
                <span>🔗 Link Cell / Table Data (.csv or .md)</span>
              </label>

              {tableLinkEnabled && (
                <div className="space-y-2 border border-black bg-[#2E1A47]/60 p-2 text-[11px]">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setTableLinkMode('cell')}
                      className={`border border-black px-2 py-0.5 text-[10px] font-bold ${
                        tableLinkMode === 'cell' ? 'bg-[#FFFBEB] text-black' : 'bg-[#1E1E2E]'
                      }`}
                    >
                      Single Linked Cell
                    </button>
                    <button
                      type="button"
                      onClick={() => setTableLinkMode('table')}
                      className={`border border-black px-2 py-0.5 text-[10px] font-bold ${
                        tableLinkMode === 'table' ? 'bg-[#FFFBEB] text-black' : 'bg-[#1E1E2E]'
                      }`}
                    >
                      Entire Linked Table
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    <select
                      aria-label="Pick linked vault file"
                      value={tableLinkSourcePath}
                      onChange={(e) => setTableLinkSourcePath(e.target.value)}
                      className="border border-black bg-[#1E1E2E] px-2 py-1 text-[#FFFBEB]"
                    >
                      <option value="">Choose .csv or .md file...</option>
                      {linkSourceCandidates.map((f) => (
                        <option key={f.relativePath} value={f.relativePath}>
                          {f.relativePath}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      aria-label="Linked file path"
                      value={tableLinkSourcePath}
                      onChange={(e) => setTableLinkSourcePath(e.target.value)}
                      placeholder="data/budget.csv or lore/city.md"
                      className="border border-black bg-[#0d0b14] px-2 py-1 text-[#FFFBEB]"
                    />
                  </div>

                  {tableLinkMode === 'cell' ? (
                    tableLinkSourcePath.toLowerCase().endsWith('.csv') ? (
                      <div className="space-y-1.5">
                        <div className="flex gap-1.5 text-[10px]">
                          <button
                            type="button"
                            onClick={() => setTableCsvSelectorMode('rowcol')}
                            className={`border border-black px-1.5 py-0.5 ${
                              tableCsvSelectorMode === 'rowcol' ? 'bg-[#E6E6FA] text-black font-bold' : 'bg-[#1E1E2E]'
                            }`}
                          >
                            Row / Col
                          </button>
                          <button
                            type="button"
                            onClick={() => setTableCsvSelectorMode('where')}
                            className={`border border-black px-1.5 py-0.5 ${
                              tableCsvSelectorMode === 'where' ? 'bg-[#E6E6FA] text-black font-bold' : 'bg-[#1E1E2E]'
                            }`}
                          >
                            Key Match
                          </button>
                        </div>
                        {tableCsvSelectorMode === 'rowcol' ? (
                          <div className="flex flex-wrap gap-2">
                            <input
                              type="text"
                              aria-label="CSV row"
                              value={tableCsvRow}
                              onChange={(e) => setTableCsvRow(e.target.value)}
                              placeholder="row (1-based)"
                              className="w-24 border border-black bg-[#0d0b14] px-1.5 py-0.5 text-[#FFFBEB]"
                            />
                            <input
                              type="text"
                              aria-label="CSV column"
                              value={tableCsvCol}
                              onChange={(e) => setTableCsvCol(e.target.value)}
                              placeholder="col name or #"
                              className="w-36 border border-black bg-[#0d0b14] px-1.5 py-0.5 text-[#FFFBEB]"
                            />
                          </div>
                        ) : (
                          <div className="flex flex-wrap gap-2">
                            <input
                              type="text"
                              value={tableCsvWhereCol}
                              onChange={(e) => setTableCsvWhereCol(e.target.value)}
                              placeholder="match col (optional)"
                              className="w-32 border border-black bg-[#0d0b14] px-1.5 py-0.5 text-[#FFFBEB]"
                            />
                            <input
                              type="text"
                              value={tableCsvWhereVal}
                              onChange={(e) => setTableCsvWhereVal(e.target.value)}
                              placeholder="match value"
                              className="w-32 border border-black bg-[#0d0b14] px-1.5 py-0.5 text-[#FFFBEB]"
                            />
                            <input
                              type="text"
                              value={tableCsvCol}
                              onChange={(e) => setTableCsvCol(e.target.value)}
                              placeholder="target col"
                              className="w-28 border border-black bg-[#0d0b14] px-1.5 py-0.5 text-[#FFFBEB]"
                            />
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <div className="flex gap-1.5 text-[10px]">
                          {(['yaml', 'heading', 'table'] as const).map((m) => (
                            <button
                              key={m}
                              type="button"
                              onClick={() => setTableMdSelectorMode(m)}
                              className={`border border-black px-1.5 py-0.5 ${
                                tableMdSelectorMode === m ? 'bg-[#E6E6FA] text-black font-bold' : 'bg-[#1E1E2E]'
                              }`}
                            >
                              {m === 'yaml' ? 'YAML Key' : m === 'heading' ? 'Heading' : 'Table Cell'}
                            </button>
                          ))}
                        </div>
                        {tableMdSelectorMode === 'yaml' && (
                          <input
                            type="text"
                            value={tableMdKey}
                            onChange={(e) => setTableMdKey(e.target.value)}
                            placeholder="frontmatter key (e.g. title or meta.status)"
                            className="w-full border border-black bg-[#0d0b14] px-1.5 py-0.5 text-[#FFFBEB]"
                          />
                        )}
                        {tableMdSelectorMode === 'heading' && (
                          <input
                            type="text"
                            value={tableMdHeading}
                            onChange={(e) => setTableMdHeading(e.target.value)}
                            placeholder="Heading title (e.g. Summary)"
                            className="w-full border border-black bg-[#0d0b14] px-1.5 py-0.5 text-[#FFFBEB]"
                          />
                        )}
                        {tableMdSelectorMode === 'table' && (
                          <div className="flex flex-wrap gap-2">
                            <input
                              type="text"
                              value={tableMdTableIndex}
                              onChange={(e) => setTableMdTableIndex(e.target.value)}
                              placeholder="table #"
                              className="w-16 border border-black bg-[#0d0b14] px-1.5 py-0.5 text-[#FFFBEB]"
                            />
                            <input
                              type="text"
                              value={tableMdTableRow}
                              onChange={(e) => setTableMdTableRow(e.target.value)}
                              placeholder="row #"
                              className="w-16 border border-black bg-[#0d0b14] px-1.5 py-0.5 text-[#FFFBEB]"
                            />
                            <input
                              type="text"
                              value={tableMdTableCol}
                              onChange={(e) => setTableMdTableCol(e.target.value)}
                              placeholder="col name/#"
                              className="w-32 border border-black bg-[#0d0b14] px-1.5 py-0.5 text-[#FFFBEB]"
                            />
                          </div>
                        )}
                      </div>
                    )
                  ) : (
                    <div className="flex flex-wrap items-center gap-2 text-[10px]">
                      <span>Source Mode:</span>
                      {(['csv', 'md-table', 'md-yaml'] as const).map((k) => (
                        <button
                          key={k}
                          type="button"
                          onClick={() => setTableLinkTableKind(k)}
                          className={`border border-black px-2 py-0.5 ${
                            tableLinkTableKind === k ? 'bg-[#E6E6FA] text-black font-bold' : 'bg-[#1E1E2E]'
                          }`}
                        >
                          {k}
                        </button>
                      ))}
                    </div>
                  )}

                  {tableLinkMode === 'cell' && configuredLinkToken && (
                    <div className="border border-black bg-[#0d0b14] p-1.5 text-[10px]">
                      <div>
                        Token: <code className="text-[#a5f3fc]">{configuredLinkToken}</code>
                      </div>
                      <div className={tableLiveLinkPreview?.ok ? 'text-emerald-300' : 'text-rose-300'}>
                        {tableLiveLinkPreview?.ok
                          ? `Resolved value: ${tableLiveLinkPreview.value}`
                          : tableLiveLinkPreview?.error || 'Select a valid file/selector'}
                      </div>
                    </div>
                  )}

                  <div className="flex gap-2">
                    {tableLinkMode === 'cell' ? (
                      <button
                        type="button"
                        onClick={handleInsertLinkedCellAction}
                        className="border border-black bg-[#FFFBEB] px-3 py-1 text-[10px] font-bold text-black"
                      >
                        Insert Linked Cell
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleInsertLinkedTableAction}
                        className="border border-black bg-[#FFFBEB] px-3 py-1 text-[10px] font-bold text-black"
                      >
                        Insert Linked Table
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* `@alias` Index Card Modal (type-adaptive fields, Final Term Replace All, Backlinks) */}
      {aliasCard && (() => {
        const schema = ALIAS_TYPE_FIELD_SCHEMAS[aliasCard.type];
        const syncedForBacklinks = getSyncedVaultFiles();
        const backlinks = findAliasBacklinks(syncedForBacklinks, aliasCard.alias, {
          activePath,
          activeContent: fullDocumentText,
        });
        const scopedMatchCount = replaceAliasAcrossFiles(
          syncedForBacklinks,
          aliasCard.alias,
          'X',
          {
            onlyPath: aliasCard.replaceScope === 'current' ? activePath : null,
            scopeDir: aliasCard.replaceScope === 'scope' ? cleanScopeDir || null : null,
          }
        ).totalReplacements;

        return (
          <div
            data-testid="writr-alias-card"
            role="dialog"
            aria-modal="true"
            aria-label={`Index Card for @${aliasCard.alias}`}
            className="writr-no-print fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 font-mono text-xs text-[#E6E6FA]"
          >
            <div className="writr-alias-card-modal w-full max-w-3xl max-h-[90vh] overflow-y-auto p-3 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-black pb-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold uppercase text-[#FFFBEB]">
                    📇 @{aliasCard.alias} Index Card
                  </span>
                  <select
                    aria-label="Alias Type"
                    value={aliasCard.type}
                    onChange={(e) => {
                      const nextType = e.target.value as AliasEntityType;
                      setAliasCard((prev) => (prev ? { ...prev, type: nextType } : null));
                    }}
                    className="border border-black bg-[#2E1A47] px-2 py-0.5 text-[11px] font-bold text-[#FFFBEB]"
                  >
                    {ALIAS_ENTITY_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  onClick={() => setAliasCard(null)}
                  className="border border-black bg-[#E6E6FA] px-2 py-0.5 text-[10px] font-bold text-black"
                >
                  Close
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-[1.25fr_1fr]">
                {/* Left: Type-Adaptive Fields + Final Term Replace */}
                <div className="space-y-2">
                  <label className="block space-y-0.5">
                    <span className="text-[10px] text-[#E6E6FA]/80">Display / Final Name</span>
                    <input
                      type="text"
                      value={aliasCard.name}
                      onChange={(e) =>
                        setAliasCard((prev) => (prev ? { ...prev, name: e.target.value } : null))
                      }
                      className="w-full border border-black bg-[#0d0b14] px-2 py-1 text-[#FFFBEB]"
                    />
                  </label>

                  {schema.map((fieldDef) => (
                    <label key={fieldDef.key} className="block space-y-0.5">
                      <span className="text-[10px] text-[#E6E6FA]/80">{fieldDef.label}</span>
                      {fieldDef.multiline ? (
                        <textarea
                          rows={3}
                          placeholder={fieldDef.placeholder}
                          value={aliasCard.fields[fieldDef.key] ?? ''}
                          onChange={(e) =>
                            setAliasCard((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    fields: { ...prev.fields, [fieldDef.key]: e.target.value },
                                  }
                                : null
                            )
                          }
                          className="w-full border border-black bg-[#0d0b14] px-2 py-1 text-[#FFFBEB]"
                        />
                      ) : (
                        <input
                          type="text"
                          placeholder={fieldDef.placeholder}
                          value={aliasCard.fields[fieldDef.key] ?? ''}
                          onChange={(e) =>
                            setAliasCard((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    fields: { ...prev.fields, [fieldDef.key]: e.target.value },
                                  }
                                : null
                            )
                          }
                          className="w-full border border-black bg-[#0d0b14] px-2 py-1 text-[#FFFBEB]"
                        />
                      )}
                    </label>
                  ))}

                  {aliasCard.type === 'custom' && (
                    <div className="space-y-1 border border-black bg-[#2E1A47]/50 p-2">
                      <div className="flex items-center justify-between text-[10px] font-bold text-[#FFFBEB]">
                        <span>Custom Key / Value Fields</span>
                        <button
                          type="button"
                          onClick={() =>
                            setAliasCard((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    customEntries: [...prev.customEntries, { key: '', value: '' }],
                                  }
                                : null
                            )
                          }
                          className="border border-black bg-[#E6E6FA] px-1.5 py-0.5 text-[9px] text-black"
                        >
                          + Field
                        </button>
                      </div>
                      {aliasCard.customEntries.map((entry, idx) => (
                        <div key={idx} className="flex gap-1">
                          <input
                            type="text"
                            placeholder="key"
                            value={entry.key}
                            onChange={(e) =>
                              setAliasCard((prev) => {
                                if (!prev) return null;
                                const next = [...prev.customEntries];
                                next[idx] = { ...next[idx], key: e.target.value };
                                return { ...prev, customEntries: next };
                              })
                            }
                            className="w-28 border border-black bg-[#0d0b14] px-1.5 py-0.5 text-[10px] text-[#FFFBEB]"
                          />
                          <input
                            type="text"
                            placeholder="value"
                            value={entry.value}
                            onChange={(e) =>
                              setAliasCard((prev) => {
                                if (!prev) return null;
                                const next = [...prev.customEntries];
                                next[idx] = { ...next[idx], value: e.target.value };
                                return { ...prev, customEntries: next };
                              })
                            }
                            className="min-w-0 flex-1 border border-black bg-[#0d0b14] px-1.5 py-0.5 text-[10px] text-[#FFFBEB]"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setAliasCard((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      customEntries: prev.customEntries.filter((_, i) => i !== idx),
                                    }
                                  : null
                              )
                            }
                            className="border border-black bg-rose-950 px-1.5 text-[10px]"
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <label className="inline-flex items-center gap-1.5 text-[10px]">
                      <input
                        type="checkbox"
                        checked={aliasCard.syncWorldBible}
                        onChange={(e) =>
                          setAliasCard((prev) =>
                            prev ? { ...prev, syncWorldBible: e.target.checked } : null
                          )
                        }
                      />
                      <span>Sync world-bible/{aliasCard.alias.toLowerCase()}.md</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => void handleSaveAliasCard()}
                      className="border border-black bg-[#FFFBEB] px-3 py-1 text-[10px] font-bold text-black"
                    >
                      Save Card (.bak)
                    </button>
                  </div>

                  {/* Prominent Final Term / Replace All */}
                  <div className="space-y-1.5 border-2 border-black bg-[#2E1A47] p-2">
                    <div className="font-bold text-[#FFFBEB]">
                      Final Term / Replace All ({scopedMatchCount} match
                      {scopedMatchCount === 1 ? '' : 'es'})
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <input
                        type="text"
                        aria-label="Final Term to replace alias"
                        placeholder={aliasCard.name || 'Final replacement text...'}
                        value={aliasCard.finalTerm}
                        onChange={(e) =>
                          setAliasCard((prev) =>
                            prev ? { ...prev, finalTerm: e.target.value } : null
                          )
                        }
                        className="min-w-0 flex-1 border border-black bg-[#0d0b14] px-2 py-1 text-[#FFFBEB]"
                      />
                      <select
                        aria-label="Alias replace scope"
                        value={aliasCard.replaceScope}
                        onChange={(e) =>
                          setAliasCard((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  replaceScope: e.target.value as 'current' | 'scope' | 'vault',
                                }
                              : null
                          )
                        }
                        className="border border-black bg-[#1E1E2E] px-1.5 py-1 text-[10px] text-[#FFFBEB]"
                      >
                        <option value="current">Current Doc</option>
                        {cleanScopeDir && <option value="scope">Scope ({cleanScopeDir})</option>}
                        <option value="vault">Whole Vault</option>
                      </select>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleResolveAliasGlobally()}
                      className="w-full border border-black bg-[#E6E6FA] px-2 py-1 text-[10px] font-bold text-black hover:bg-[#FFFBEB]"
                    >
                      Final Term / Replace All (.bak snapshot first)
                    </button>
                  </div>
                </div>

                {/* Right: Cross-Document Used In / Backlinks */}
                <div className="space-y-1.5 border-t border-black pt-2 md:border-l md:border-t-0 md:pl-3 md:pt-0">
                  <div className="font-bold text-[#FFFBEB]">
                    Used In / Backlinks ({backlinks.totalMatches} in {backlinks.files.length} file
                    {backlinks.files.length === 1 ? '' : 's'})
                  </div>
                  <div className="max-h-96 overflow-y-auto space-y-2 pr-1">
                    {backlinks.files.length === 0 ? (
                      <div className="text-[10px] text-[#E6E6FA]/75">
                        No occurrences of @{aliasCard.alias} found outside emails/code blocks.
                      </div>
                    ) : (
                      backlinks.files.map((group) => (
                        <div key={group.filePath} className="space-y-1">
                          <div className="flex items-center justify-between text-[10px] font-bold text-[#c4b5fd]">
                            <span className="truncate">{group.filePath}</span>
                            <span className="shrink-0">({group.count})</span>
                          </div>
                          {group.occurrences.map((occ, idx) => (
                            <button
                              key={`${occ.filePath}-${occ.startOffset}-${idx}`}
                              type="button"
                              onClick={() => handleJumpToBacklink(occ)}
                              className="writr-backlink-item"
                            >
                              <div className="text-[9px] text-[#FFFBEB]/80">
                                L{occ.lineNumber}
                                {occ.sectionHeading ? ` · § ${occ.sectionHeading}` : ''}
                              </div>
                              <div className="truncate">{occ.snippet}</div>
                            </button>
                          ))}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};

export default WritrWorkspace;
