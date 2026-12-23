import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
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
  ZOOM_PRESETS,
  addDocTab,
  applyMarkdownFormat,
  buildScrollScriptHighlightSegments,
  computeDocumentMetrics,
  deleteDocTab,
  loadLocalFontFile,
  loadSurfaceConfig,
  parseDocTabs,
  renameDocTab,
  resolveScaledSheetPx,
  resolveSurfaceFontFamily,
  saveSurfaceConfig,
  serializeDocTabs,
  stripDocTabMarkers,
  updateDocTabContent,
  type DocTabNode,
  type EditorSurfaceConfig,
  type HighlightTokenKind,
  type LocalFontPackId,
  type MarkdownFormatAction,
  type PageWidthId,
  type SurfaceThemeId,
} from './editorSurface';
import './editorSurface.css';
import {
  SCROLL_SLASH_COMMANDS,
  bakeScrollScriptDocument,
  convertScrollScriptToken,
  deleteScrollScriptToken,
  evaluateBakeGate,
  executeSlashCommand,
  expandAliasAtCursor,
  findScrollScriptTokenAtOffset,
  parseEntitiesYaml,
  parseScrollScript,
  renamePlusTokenAcrossFiles,
  type AliasExpansionMode,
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

  const surfaceRef = useRef<HTMLDivElement>(null);
  const enteredBrowserFullscreenRef = useRef(false);
  const editorRef = useRef<HTMLTextAreaElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const fontInputRef = useRef<HTMLInputElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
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
    if (!tokenPopover || typeof document === 'undefined') return;
    const onOutsidePointerDown = (e: Event) => {
      const target = e.target as Node | null;
      if (popoverRef.current && target && popoverRef.current.contains(target)) {
        return;
      }
      setTokenPopover(null);
    };
    document.addEventListener('pointerdown', onOutsidePointerDown);
    return () => document.removeEventListener('pointerdown', onOutsidePointerDown);
  }, [tokenPopover]);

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
      if (tokenPopover) {
        setTokenPopover(null);
        return;
      }
      if (focusBox && !isCandleOpen && !isBakeOpen) {
        toggleFullScreenFocus(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [focusBox, isCandleOpen, isBakeOpen, tokenPopover]);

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
  const bakeGate = useMemo(
    () => evaluateBakeGate(fullDocumentText, entities),
    [fullDocumentText, entities]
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

  const handleRunSlashCommand = (
    cmdLine: string,
    replaceLineRange?: { start: number; end: number }
  ) => {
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
    const y = Math.max(12, Math.min(clientY, maxH - 230));
    setTokenPopover({ token, clickOffset, x, y });
  };

  const handleEditorPointerDown = (e: React.PointerEvent<HTMLTextAreaElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    clearLongPressTimer();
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

  const handleEditorPointerEnd = () => {
    clearLongPressTimer();
  };

  const handleEditorClick = () => {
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
      return;
    }
    const hit = findScrollScriptTokenAtOffset(draft, selStart, entities, parsed);
    if (!hit) {
      setTokenPopover(null);
      return;
    }
    setTokenPopover(null);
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

  const handleGlobalRename = () => {
    if (!renameTarget || !renameValue.trim()) return;
    const syncedFiles = files.some((f) => f.relativePath === activePath)
      ? files.map((f) => (f.relativePath === activePath ? { ...f, content: fullDocumentText } : f))
      : [
          ...files,
          {
            name: activePath.split('/').pop() || activePath,
            relativePath: activePath,
            content: fullDocumentText,
            lastModified: Date.now(),
          },
        ];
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
    });
    setBakeResult(res);
    if (!res.ok) {
      setStatusMsg(`⏳ Bake blocked — ${res.report.blockingCount} unresolved token(s) flagged.`);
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
                onChange={(e) => setDraft(e.target.value)}
                onScroll={syncBackdropScroll}
                onKeyDown={handleEditorKeyDown}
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
              {stripDocTabMarkers(fullDocumentText)}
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

            {/* @alias Peek */}
            <div className="border-t border-black pt-2 space-y-1">
              <div className="font-bold text-[#FFFBEB]">@Aliases ({parsed.aliases.length})</div>
              <div className="flex flex-wrap gap-1">
                {parsed.aliases.map((al) => (
                  <span
                    key={`${al.alias}-${al.startOffset}`}
                    onMouseEnter={() => setHoveredEntity(al.entity)}
                    onMouseLeave={() => setHoveredEntity(null)}
                    className={`cursor-help border border-black px-1.5 py-0.5 text-[10px] font-bold ${
                      al.resolved ? 'bg-[#E6E6FA] text-black' : 'bg-amber-900 text-[#FFFBEB]'
                    }`}
                    title={
                      al.entity ? `${al.entity.name} — ${al.entity.summary}` : 'Unresolved alias'
                    }
                  >
                    @{al.alias}
                  </span>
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
                  <button
                    type="button"
                    onClick={() => void handleBake(false)}
                    className="rounded-none border border-black bg-[#2E1A47] px-3 py-1 text-[#FFFBEB]"
                  >
                    Bake &amp; Strip Notes Anyway
                  </button>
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

          {tokenPopover.token.kind !== 'alias' && (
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
    </div>
  );
};

export default WritrWorkspace;
