import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { AnymdHookRegistry } from '../anymd-core/AnymdHooks';
import type { PickedVaultFile } from '../utils/localFilePicker';
import {
  atomicBulkCommit,
  atomicUpsertVaultFile,
  createManualBakSnapshot,
  formatJrnlrTimestamp,
  readPersistedVaultFile,
} from './atomicFlatFile';
import {
  LOCAL_FONT_PACKS,
  SURFACE_THEMES,
  loadLocalFontFile,
  loadSurfaceConfig,
  resolvePageMaxWidth,
  resolveSurfaceFontFamily,
  saveSurfaceConfig,
  type EditorSurfaceConfig,
  type LocalFontPackId,
  type PageWidthId,
  type SurfaceThemeId,
} from './editorSurface';
import './editorSurface.css';
import {
  SCROLL_SLASH_COMMANDS,
  bakeScrollScriptDocument,
  evaluateBakeGate,
  executeSlashCommand,
  expandAliasAtCursor,
  parseEntitiesYaml,
  parseScrollScript,
  renamePlusTokenAcrossFiles,
  type AliasExpansionMode,
  type BakeResult,
  type ScrollEntity,
} from './scrollScript';
import { submitRunnerJob } from './runnerQueueClient';

const LazyCandleRoom = lazy(() => import('./candleRoom'));

const ONBOARDING_STORAGE_KEY = 'anymd_writr_onboarding_v1';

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
}

export const WritrWorkspace: React.FC<WritrWorkspaceProps> = ({
  files,
  onFilesChange,
  onOpenFlyingCarpet,
}) => {
  const initialJrnlPath = useMemo(() => formatJrnlrTimestamp().path, []);
  const [onboarding, setOnboarding] = useState<WritrOnboardingState>(() =>
    loadOnboardingState(initialJrnlPath)
  );
  const [activePath, setActivePath] = useState<string>(() => onboarding.activePath || initialJrnlPath);
  const [draft, setDraft] = useState<string>(() => {
    const existing = files.find(
      (f) => f.relativePath.replace(/\\/g, '/').toLowerCase() === (onboarding.activePath || initialJrnlPath).toLowerCase()
    );
    return (
      existing?.content ??
      `# ${formatJrnlrTimestamp().stamp} — Daily Draft\n\nWrite here using ScrollScript: @alias, +newChar, {[inline note]}, or /ts.\n`
    );
  });
  const [entities, setEntities] = useState<Record<string, ScrollEntity>>(() => {
    const entFile = files.find((f) => f.relativePath.replace(/\\/g, '/').toLowerCase() === 'entities.yaml');
    return parseEntitiesYaml(entFile?.content || '');
  });
  const [aliasMode, setAliasMode] = useState<AliasExpansionMode>('live_until_bake');
  const [focusBox, setFocusBox] = useState(false);
  const [isCandleOpen, setIsCandleOpen] = useState(false);
  const [surface, setSurface] = useState<EditorSurfaceConfig>(() => loadSurfaceConfig());
  const [peekMatches, setPeekMatches] = useState<Array<{ source: string; title: string; snippet: string }> | null>(null);
  const [hoveredEntity, setHoveredEntity] = useState<ScrollEntity | null>(null);
  const [renameTarget, setRenameTarget] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [isBakeOpen, setIsBakeOpen] = useState(false);
  const [bakeFormat, setBakeFormat] = useState<'md' | 'docx' | 'epub' | 'pdf'>('md');
  const [bakeResult, setBakeResult] = useState<BakeResult | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const editorRef = useRef<HTMLTextAreaElement>(null);
  const fontInputRef = useRef<HTMLInputElement>(null);
  const savedCursorRef = useRef<number>(onboarding.cursorOffset || 0);

  // Keep entities synced whenever vault entities.yaml changes externally (e.g. Flying Carpet / Candle Room)
  useEffect(() => {
    const entFile = files.find((f) => f.relativePath.replace(/\\/g, '/').toLowerCase() === 'entities.yaml');
    if (entFile) {
      setEntities(parseEntitiesYaml(entFile.content || ''));
    }
  }, [files]);

  useEffect(() => {
    saveSurfaceConfig(surface);
  }, [surface]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && focusBox && !isCandleOpen && !isBakeOpen) {
        setFocusBox(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [focusBox, isCandleOpen, isBakeOpen]);

  const mdFiles = useMemo(
    () =>
      files
        .filter((f) => {
          const lower = f.relativePath.toLowerCase();
          return lower.endsWith('.md') && !lower.endsWith('.bak');
        })
        .sort((a, b) => a.relativePath.localeCompare(b.relativePath)),
    [files]
  );

  const parsed = useMemo(() => parseScrollScript(draft, entities), [draft, entities]);
  const bakeGate = useMemo(() => evaluateBakeGate(draft, entities), [draft, entities]);

  const updateOnboarding = (patch: Partial<WritrOnboardingState>) => {
    setOnboarding((prev) => {
      const next = { ...prev, ...patch };
      saveOnboardingState(next);
      return next;
    });
  };

  const restoreCursor = (pos?: number) => {
    const target = pos ?? savedCursorRef.current;
    requestAnimationFrame(() => {
      const el = editorRef.current;
      if (el) {
        el.focus();
        const clamped = Math.max(0, Math.min(el.value.length, target));
        el.setSelectionRange(clamped, clamped);
      }
    });
  };

  const handleOpenNote = (path: string) => {
    const existing = files.find(
      (f) => f.relativePath.replace(/\\/g, '/').toLowerCase() === path.replace(/\\/g, '/').toLowerCase()
    );
    setActivePath(path);
    setDraft(existing?.content ?? `# ${path}\n\n`);
    updateOnboarding({ activePath: path, cursorOffset: 0 });
    setStatusMsg(`💜 Opened ${path}`);
  };

  const handleCreateTodayJournal = async () => {
    const info = formatJrnlrTimestamp();
    const initialBody = `# ${info.stamp} — Journal Entry\n\n`;
    const res = await atomicUpsertVaultFile(files, info.path, initialBody, {
      reason: 'writr_new_journal',
    });
    AnymdHookRegistry.trigger('onNoteCreated', { path: info.path, source: 'writr-core' });
    onFilesChange(res.nextFiles);
    setActivePath(info.path);
    setDraft(initialBody);
    updateOnboarding({ step: onboarding.step === 'open' ? 'save' : onboarding.step, activePath: info.path });
    setStatusMsg(
      `✨ Created ${info.path} (checksum ${res.checksum.slice(0, 8)}${res.persistedToFsa ? ' · FSA disk' : ' · localStorage mirror'})`
    );
    restoreCursor(initialBody.length);
  };

  const handleSave = async (contentOverride?: string) => {
    const contentToSave = contentOverride ?? draft;
    const res = await atomicUpsertVaultFile(files, activePath, contentToSave, {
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
    setDraft(read.content);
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

  const handleSnap = () => {
    const snap = createManualBakSnapshot(files, activePath, draft);
    onFilesChange(snap.nextFiles);
    setStatusMsg(`✨ Snapshot saved to ${snap.bakPath} (${snap.checksum.slice(0, 8)})`);
  };

  const handleRunSlashCommand = (cmdLine: string, replaceLineRange?: { start: number; end: number }) => {
    try {
      const outcome = executeSlashCommand(cmdLine, { markdown: draft, entities, files });
      if (outcome.action === 'toggle_focus') {
        setFocusBox((f) => !f);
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
      ? files.map((f) => (f.relativePath === activePath ? { ...f, content: draft } : f))
      : [...files, { name: activePath.split('/').pop() || activePath, relativePath: activePath, content: draft, lastModified: Date.now() }];
    const rename = renamePlusTokenAcrossFiles(syncedFiles, renameTarget, renameValue.trim());
    if (rename.updates.length === 0) {
      setRenameTarget(null);
      return;
    }
    const commit = atomicBulkCommit(syncedFiles, rename.updates, `global_rename_${renameTarget}`);
    onFilesChange(commit.nextFiles);
    const updatedCurrent = commit.nextFiles.find((f) => f.relativePath === activePath);
    if (updatedCurrent) setDraft(updatedCurrent.content);
    setStatusMsg(
      `✨ Renamed +${renameTarget} → "${renameValue.trim()}" (${rename.totalReplacements} hit(s), ${commit.bakPaths.length} .bak snapshot(s))`
    );
    setRenameTarget(null);
    setRenameValue('');
  };

  const handleBake = async (strict: boolean) => {
    const res = bakeScrollScriptDocument(draft, entities, {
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
        setStatusMsg(`✨ Baked ${outPath} (run Runner Queue locally to convert to .${bakeFormat}).`);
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
  const sheetMaxWidth = resolvePageMaxWidth(surface.pageWidth);

  return (
    <div
      className={`writr-surface ${focusBox ? 'writr-focus-box' : 'rounded-none border-2 border-black shadow-[4px_4px_0px_#000]'}`}
      data-theme={surface.theme}
    >
      {/* Hide-Away Focus Box Exit Chip */}
      {focusBox && (
        <button
          type="button"
          onClick={() => setFocusBox(false)}
          className="writr-no-print fixed right-4 top-3 z-50 rounded-none border-2 border-black bg-[#FFFBEB] px-2.5 py-1 font-mono text-[11px] font-bold text-black shadow-[2px_2px_0px_#000]"
        >
          Exit Focus Box (Esc)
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
            <button
              type="button"
              onClick={() => void handleCreateTodayJournal()}
              className="rounded-none border border-black bg-[#FFFBEB] px-2 py-0.5 text-[10px] font-bold text-black"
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
              onClick={() => setFocusBox(true)}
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

      {/* Surface Controls Strip (hidden in Focus Box) */}
      {!focusBox && (
        <div className="writr-no-print flex flex-wrap items-center gap-2 border-b border-black bg-[#1E1E2E] px-2 py-1.5 font-mono text-[10px] text-[#E6E6FA]">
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
              className="rounded-none border border-black bg-[#2E1A47] px-1.5 py-0.5"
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
            <input
              type="checkbox"
              checked={surface.showRuler}
              onChange={(e) => updateSurface('showRuler', e.target.checked)}
            />
            <span>Ruler</span>
          </label>
          <label className="inline-flex items-center gap-1">
            <span>@alias:</span>
            <select
              aria-label="Alias expansion mode"
              value={aliasMode}
              onChange={(e) => setAliasMode(e.target.value as AliasExpansionMode)}
              className="rounded-none border border-black bg-[#2E1A47] px-1.5 py-0.5"
            >
              <option value="live_until_bake">Live until bake</option>
              <option value="instant_tab_expand">Tab-expand</option>
            </select>
          </label>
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
      <div className={focusBox ? '' : 'grid grid-cols-1 lg:grid-cols-[200px_1fr_240px]'}>
        {/* Left File Rail */}
        {!focusBox && (
          <aside className="writr-no-print border-b-2 border-black bg-[#1E1E2E] p-2 font-mono text-[11px] text-[#E6E6FA] lg:border-b-0 lg:border-r-2 space-y-1">
            <div className="font-bold uppercase text-[#FFFBEB]">Notes ({mdFiles.length})</div>
            <div className="max-h-96 overflow-y-auto space-y-0.5">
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
            <textarea
              ref={editorRef}
              aria-label="writr ScrollScript Markdown Editor"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={handleEditorKeyDown}
              data-dyslexic={surface.fontPack === 'dyslexic-friendly' ? 'true' : 'false'}
              style={{
                fontFamily: surfaceFont,
                fontSize: `${surface.fontSizePx}px`,
                lineHeight: surface.lineHeight,
              }}
              className="writr-textarea"
            />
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
                    title={al.entity ? `${al.entity.name} — ${al.entity.summary}` : 'Unresolved alias'}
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
                  <button type="button" onClick={() => setPeekMatches(null)} className="text-[10px]">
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

      {/* Bake / Export Gate Modal */}
      {isBakeOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Bake and Export Gate"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 font-mono text-xs text-[#E6E6FA]"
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
                <div className="text-[#FFFBEB]">✨ Ready to bake cleanly — zero unresolved tokens!</div>
              ) : (
                bakeGate.issues.map((issue, idx) => (
                  <div key={idx} className="border-b border-black/40 pb-1">
                    <strong>L{issue.lineIndex + 1} [{issue.kind}]</strong> {issue.message}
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
      )}
    </div>
  );
};

export default WritrWorkspace;
