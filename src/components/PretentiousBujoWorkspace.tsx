import React, { useMemo, useRef, useState } from 'react';
import {
  BUJO_BUNDLE_ID,
  JOURNAL_LAYOUT,
  PATTERN_LEATHERBOUND_STENCIL,
  assertPlainTextBujoContent,
  bindPlaceholdersToStencil,
  buildDefaultBujoVariables,
  buildExcalidrawLibraryFromSvg,
  buildJournalRcloneSyncConfig,
  buildStickerArtAssetSidecar,
  buildStickerAssetPaths,
  createBujoPageDocument,
  interpolateBujoVariables,
  materializeBujoPlaceholders,
  normalizeAssetStem,
  normalizeRnoteSvgForExcalidraw,
  parseBujoPlaceholders,
  parseStencilYaml,
  resolveJournalStickerThumbnails,
  type BujoStencilDefinition,
  type ParsedBujoPlaceholder,
} from '../plugins/pretentiousBujoBundle.js';
import type { PickedVaultFile } from '../utils/localFilePicker';
import { getFileExtension } from '../utils/localFilePicker';
import { parseYamlFrontmatter, stringifyYamlFrontmatter } from '../utils/yamlFrontmatterParser';
import { syncJournalFolderViaRcloneRc } from '../utils/offlineBridge';

export interface PretentiousBujoWorkspaceProps {
  files: PickedVaultFile[];
  onFilesChange: (nextFiles: PickedVaultFile[]) => void;
  activeRemoteName?: string;
  initialPagePath?: string | null;
}

const DEFAULT_STENCIL_YAML = `type: bujo_stencil
id: "daily_leatherbound"
title: "Daily Leatherbound Spread"
pattern_id: "${PATTERN_LEATHERBOUND_STENCIL}"
mask_mode: vector_bounds
svg: "${JOURNAL_LAYOUT.stencils}/daily_leatherbound.svg"
canvas:
  width: 800
  height: 1100
variables:
  title: "Daily Bujo Spread"
  mood: "focused"
placeholders:
  - key: "title"
    label: "Page Title"
    hint: "$title$"
    mode: inline
    bounds:
      x: 48
      y: 44
      w: 440
      h: 48
  - key: "mood"
    label: "Mood"
    hint: "$mood$ ($date$)"
    mode: inline
    bounds:
      x: 520
      y: 44
      w: 232
      h: 48
  - key: "top_task"
    label: "Top Focus"
    hint: "Focus for $date$"
    mode: inline
    bounds:
      x: 48
      y: 132
      w: 704
      h: 52
  - key: "reflection"
    label: "Reflection"
    hint: "Notes for $title$ on $date$"
    mode: block
    bounds:
      x: 48
      y: 232
      w: 704
      h: 220
`;

function normPath(raw: string): string {
  return String(raw || '')
    .replace(/\\/g, '/')
    .replace(/\/+/g, '/')
    .replace(/^\/+|\/+$/g, '');
}

function getBaseName(p: string): string {
  const clean = normPath(p);
  const idx = clean.lastIndexOf('/');
  return idx >= 0 ? clean.slice(idx + 1) : clean;
}

function upsertVaultFiles(existing: PickedVaultFile[], additions: PickedVaultFile[]): PickedVaultFile[] {
  const next = [...existing];
  for (const add of additions) {
    const key = normPath(add.relativePath).toLowerCase();
    const idx = next.findIndex((f) => normPath(f.relativePath).toLowerCase() === key);
    if (idx >= 0) {
      next[idx] = add;
    } else {
      next.push(add);
    }
  }
  return next;
}

function extractPlaceholderValuesFromSidecar(sidecarContent: string): Record<string, string> {
  const out: Record<string, string> = {};
  const lines = String(sidecarContent || '').split(/\r?\n/);
  let inValues = false;
  let baseIndent = 0;
  for (const line of lines) {
    const trimmed = line.trim();
    if (!inValues) {
      if (trimmed === 'placeholder_values:') {
        inValues = true;
        baseIndent = line.length - line.trimStart().length;
      }
      continue;
    }
    if (!trimmed || trimmed.startsWith('#')) continue;
    const indent = line.length - line.trimStart().length;
    if (indent <= baseIndent) break;
    const colon = trimmed.indexOf(':');
    if (colon <= 0) continue;
    const k = trimmed.slice(0, colon).trim();
    const rawVal = trimmed.slice(colon + 1).trim();
    const unquoted =
      (rawVal.startsWith('"') && rawVal.endsWith('"')) || (rawVal.startsWith("'") && rawVal.endsWith("'"))
        ? rawVal.slice(1, -1)
        : rawVal;
    out[k] = unquoted;
  }
  return out;
}

export const PretentiousBujoWorkspace: React.FC<PretentiousBujoWorkspaceProps> = ({
  files,
  onFilesChange,
  activeRemoteName = '',
  initialPagePath = null,
}) => {
  const stickerInputRef = useRef<HTMLInputElement>(null);

  const bujoPages = useMemo(
    () =>
      files
        .filter((f) => normPath(f.relativePath).toLowerCase().endsWith('.bujo.md'))
        .sort((a, b) => a.relativePath.localeCompare(b.relativePath)),
    [files]
  );

  const stencilFiles = useMemo(
    () =>
      files
        .filter((f) => normPath(f.relativePath).toLowerCase().endsWith('.stencil.yaml'))
        .sort((a, b) => a.relativePath.localeCompare(b.relativePath)),
    [files]
  );

  const parsedStencils = useMemo(() => {
    const list: Array<{ path: string; stencil: BujoStencilDefinition }> = stencilFiles.map((sf) => ({
      path: normPath(sf.relativePath),
      stencil: parseStencilYaml(sf.content || ''),
    }));
    if (list.length === 0) {
      list.push({
        path: `${JOURNAL_LAYOUT.stencils}/daily_leatherbound.stencil.yaml`,
        stencil: parseStencilYaml(DEFAULT_STENCIL_YAML),
      });
    }
    return list;
  }, [stencilFiles]);

  const [selectedPagePath, setSelectedPagePath] = useState<string>(
    initialPagePath || bujoPages[0]?.relativePath || ''
  );
  const [selectedStencilPath, setSelectedStencilPath] = useState<string>(
    parsedStencils[0]?.path || ''
  );
  const [viewMode, setViewMode] = useState<'flow' | 'stencil'>('flow');
  const [newPageTitle, setNewPageTitle] = useState('');
  const [newPageSlug, setNewPageSlug] = useState('');
  const [varOverrides, setVarOverrides] = useState<Record<string, string>>(() => ({
    date: buildDefaultBujoVariables().date,
    title: 'Daily Bujo Spread',
    mood: 'focused',
  }));
  const [placeholderValues, setPlaceholderValues] = useState<Record<string, string>>({});
  const [draftBody, setDraftBody] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [syncRemote, setSyncRemote] = useState(activeRemoteName);
  const [syncDirection, setSyncDirection] = useState<'push' | 'pull'>('push');
  const [isSyncing, setIsSyncing] = useState(false);

  const activePage = useMemo(
    () =>
      bujoPages.find((p) => p.relativePath === selectedPagePath) ||
      (initialPagePath ? bujoPages.find((p) => p.relativePath === initialPagePath) : undefined) ||
      bujoPages[0] ||
      null,
    [bujoPages, selectedPagePath, initialPagePath]
  );

  const activePageSidecar = useMemo(() => {
    if (!activePage) return null;
    const expected = `${normPath(activePage.relativePath)}.anymd.yaml`.toLowerCase();
    return files.find((f) => normPath(f.relativePath).toLowerCase() === expected) || null;
  }, [activePage, files]);

  const activePageParsed = useMemo(
    () => parseYamlFrontmatter(activePage?.content || ''),
    [activePage?.content]
  );

  const activeStencilEntry = useMemo(() => {
    const frontmatterStencil =
      typeof activePageParsed.metadata.stencil === 'string'
        ? normPath(activePageParsed.metadata.stencil)
        : '';
    if (frontmatterStencil) {
      const fmMatch = parsedStencils.find(
        (s) => s.path.toLowerCase() === frontmatterStencil.toLowerCase()
      );
      if (fmMatch && !selectedStencilPath) return fmMatch;
    }
    return (
      parsedStencils.find((s) => s.path === selectedStencilPath) ||
      parsedStencils[0]
    );
  }, [activePageParsed.metadata.stencil, parsedStencils, selectedStencilPath]);

  const activeStencil = activeStencilEntry.stencil;

  const activeStencilSvgUrl = useMemo(() => {
    const svgPath = normPath(activeStencil.svg || '').toLowerCase();
    const match = svgPath
      ? files.find((f) => normPath(f.relativePath).toLowerCase() === svgPath)
      : undefined;
    if (match?.previewUrl) return match.previewUrl;
    if (match?.content && /<svg[\s>]/i.test(match.content)) {
      return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(match.content)}`;
    }
    return '';
  }, [activeStencil.svg, files]);

  const effectiveBody = draftBody ?? activePageParsed.body;

  const activeVars = useMemo(
    () =>
      buildDefaultBujoVariables({
        ...varOverrides,
        stencil: activeStencil.id,
      }),
    [varOverrides, activeStencil.id]
  );

  const parsedPlaceholdersResult = useMemo(
    () =>
      parseBujoPlaceholders(effectiveBody, {
        variables: activeVars,
        stencil: activeStencil,
      }),
    [effectiveBody, activeVars, activeStencil]
  );

  const boundStencil = useMemo(
    () => bindPlaceholdersToStencil(parsedPlaceholdersResult, activeStencil, activeVars),
    [parsedPlaceholdersResult, activeStencil, activeVars]
  );

  const stickers = useMemo(
    () =>
      resolveJournalStickerThumbnails(files, {
        rcloneRemote: syncRemote || activeRemoteName,
      }),
    [files, syncRemote, activeRemoteName]
  );

  const syncConfig = useMemo(
    () =>
      buildJournalRcloneSyncConfig({
        remote: syncRemote || activeRemoteName,
        remoteSubpath: JOURNAL_LAYOUT.root,
        localJournalDir: JOURNAL_LAYOUT.root,
        direction: syncDirection,
      }),
    [syncRemote, activeRemoteName, syncDirection]
  );

  const loadPageState = (page: PickedVaultFile) => {
    setSelectedPagePath(page.relativePath);
    const parsed = parseYamlFrontmatter(page.content || '');
    setDraftBody(parsed.body);
    setVarOverrides((prev) => ({
      ...prev,
      date: typeof parsed.metadata.date === 'string' ? parsed.metadata.date : prev.date,
      title: typeof parsed.metadata.title === 'string' ? parsed.metadata.title : prev.title,
      mood: typeof parsed.metadata.mood === 'string' ? parsed.metadata.mood : prev.mood,
    }));
    const sidecarPath = `${normPath(page.relativePath)}.anymd.yaml`.toLowerCase();
    const sc = files.find((f) => normPath(f.relativePath).toLowerCase() === sidecarPath);
    if (sc) {
      setPlaceholderValues(extractPlaceholderValuesFromSidecar(sc.content || ''));
    } else {
      setPlaceholderValues({});
    }
    setStatusMessage(null);
  };

  const handleCreatePage = () => {
    const title = newPageTitle.trim() || varOverrides.title || 'Daily Bujo Spread';
    const doc = createBujoPageDocument({
      title,
      slug: newPageSlug.trim() || title,
      mood: varOverrides.mood || 'focused',
      stencilId: activeStencil.id,
      stencilPath: activeStencilEntry.path,
      patternId: activeStencil.pattern_id || PATTERN_LEATHERBOUND_STENCIL,
      values: placeholderValues,
    });
    const now = Date.now();
    const pageFile: PickedVaultFile = {
      name: getBaseName(doc.pagePath),
      relativePath: doc.pagePath,
      content: doc.pageContent,
      lastModified: now,
      size: doc.pageContent.length,
      ext: '.md',
      isAnymdDb: true,
    };
    const sidecarFile: PickedVaultFile = {
      name: getBaseName(doc.sidecarPath),
      relativePath: doc.sidecarPath,
      content: doc.sidecarContent,
      lastModified: now,
      size: doc.sidecarContent.length,
      ext: '.yaml',
      isAnymdDb: true,
    };
    onFilesChange(upsertVaultFiles(files, [pageFile, sidecarFile]));
    setSelectedPagePath(doc.pagePath);
    setDraftBody(parseYamlFrontmatter(doc.pageContent).body);
    setNewPageTitle('');
    setNewPageSlug('');
    setStatusMessage(`✨ Created ${doc.pagePath} + .anymd.yaml sidecar`);
  };

  const handleSavePage = (nextBodyOverride?: string) => {
    const targetBody = nextBodyOverride ?? effectiveBody;
    try {
      const targetPath =
        activePage?.relativePath ||
        createBujoPageDocument({
          title: varOverrides.title || 'Daily Bujo Spread',
          mood: varOverrides.mood || 'focused',
          stencilId: activeStencil.id,
          stencilPath: activeStencilEntry.path,
          body: targetBody,
          values: placeholderValues,
        }).pagePath;

      const nextMeta = {
        ...activePageParsed.metadata,
        type: 'bujo_page',
        bundle: BUJO_BUNDLE_ID,
        title: varOverrides.title || activePageParsed.metadata.title || 'Daily Bujo Spread',
        date: varOverrides.date || activePageParsed.metadata.date || buildDefaultBujoVariables().date,
        mood: varOverrides.mood || activePageParsed.metadata.mood || 'focused',
        pattern_id: activeStencil.pattern_id || PATTERN_LEATHERBOUND_STENCIL,
        stencil: activeStencilEntry.path,
        tags: Array.isArray(activePageParsed.metadata.tags)
          ? activePageParsed.metadata.tags
          : ['journal', 'bujo'],
      };
      const pageContent = stringifyYamlFrontmatter(nextMeta, targetBody);
      assertPlainTextBujoContent(pageContent);

      const now = Date.now();
      const pageFile: PickedVaultFile = {
        name: getBaseName(targetPath),
        relativePath: targetPath,
        content: pageContent,
        lastModified: now,
        size: pageContent.length,
        ext: '.md',
        isAnymdDb: true,
      };

      const sidecarPath = `${normPath(targetPath)}.anymd.yaml`;
      const existingValues = activePageSidecar
        ? extractPlaceholderValuesFromSidecar(activePageSidecar.content || '')
        : {};
      const mergedValues = { ...existingValues, ...placeholderValues };
      const valueLines = Object.entries(mergedValues)
        .filter(([, v]) => String(v).trim().length > 0)
        .map(([k, v]) => `      ${k}: ${JSON.stringify(String(v))}`);

      const sidecarContent = [
        'schema: "anymd/bujo_page"',
        `file_name: ${JSON.stringify(getBaseName(targetPath))}`,
        'ext: ".md"',
        `source_path: ${JSON.stringify(normPath(targetPath))}`,
        `local_uri: ${JSON.stringify(`\${LOCAL_ROOT}/${normPath(targetPath)}`)}`,
        'plugin_meta:',
        '  pretentious_bujo:',
        `    bundle_id: ${JSON.stringify(BUJO_BUNDLE_ID)}`,
        `    pattern_id: ${JSON.stringify(activeStencil.pattern_id || PATTERN_LEATHERBOUND_STENCIL)}`,
        `    stencil_id: ${JSON.stringify(activeStencil.id)}`,
        `    stencil_path: ${JSON.stringify(activeStencilEntry.path)}`,
        valueLines.length > 0 ? '    placeholder_values:\n' + valueLines.join('\n') : '    placeholder_values: {}',
        '',
      ].join('\n');

      const sidecarFile: PickedVaultFile = {
        name: getBaseName(sidecarPath),
        relativePath: sidecarPath,
        content: sidecarContent,
        lastModified: now,
        size: sidecarContent.length,
        ext: '.yaml',
        isAnymdDb: true,
      };

      onFilesChange(upsertVaultFiles(files, [pageFile, sidecarFile]));
      setSelectedPagePath(targetPath);
      setDraftBody(targetBody);
      setStatusMessage(`✨ Saved plain-text ${targetPath} (zero binary data)`);
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Failed to save .bujo.md');
    }
  };

  const handleFlattenPlaceholders = () => {
    const flattened = materializeBujoPlaceholders(effectiveBody, placeholderValues, activeVars);
    setDraftBody(flattened);
    handleSavePage(flattened);
    setStatusMessage('✨ Flattened placeholders into plain-text Markdown (LaTeX preserved).');
  };

  const handleInsertSticker = (stem: string, title: string) => {
    const snippet = `\n![${title}](../stickers/vectors/${stem}.svg)\n`;
    const next = `${effectiveBody.trimEnd()}${snippet}`;
    setDraftBody(next);
    setStatusMessage(`💜 Inserted sticker ref ../stickers/vectors/${stem}.svg`);
  };

  const handleImportRnoteSvg = async (file: File) => {
    const rawSvg = await file.text();
    const stem = normalizeAssetStem(file.name) || `sticker_${Date.now().toString(36)}`;
    const title = stem.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    const normalized = normalizeRnoteSvgForExcalidraw(rawSvg);
    const excalidrawLib = buildExcalidrawLibraryFromSvg(normalized.svg, { stem, name: title });
    const paths = buildStickerAssetPaths({ stem, thumbExt: '.svg' });
    const libJson = JSON.stringify(excalidrawLib, null, 2);
    const sidecarMd = buildStickerArtAssetSidecar({
      stem,
      title,
      sourceMaster: paths.sourceMaster,
      vectorMaster: paths.vectorMaster,
      excalidrawLib: paths.excalidrawLib,
      webPreview: paths.vectorMaster,
    });
    const svgDataUri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(normalized.svg)}`;
    const now = Date.now();
    const additions: PickedVaultFile[] = [
      {
        name: getBaseName(paths.vectorMaster),
        relativePath: paths.vectorMaster,
        content: normalized.svg,
        lastModified: now,
        size: normalized.svg.length,
        ext: '.svg',
        isAnymdDb: false,
        previewUrl: svgDataUri,
      },
      {
        name: getBaseName(paths.excalidrawLib),
        relativePath: paths.excalidrawLib,
        content: libJson,
        lastModified: now,
        size: libJson.length,
        ext: '.excalidrawlib',
        isAnymdDb: false,
      },
      {
        name: getBaseName(paths.sidecarPath),
        relativePath: paths.sidecarPath,
        content: sidecarMd,
        lastModified: now,
        size: sidecarMd.length,
        ext: getFileExtension(paths.sidecarPath),
        isAnymdDb: true,
      },
    ];
    onFilesChange(upsertVaultFiles(files, additions));
    setStatusMessage(
      `✨ Saved sticker "${stem}" (${normalized.elementCount} SVG shapes -> ${paths.vectorMaster} + .excalidrawlib + art_asset sidecar)`
    );
  };

  const handleSyncJournal = async () => {
    setIsSyncing(true);
    try {
      const res = await syncJournalFolderViaRcloneRc({
        remote: syncRemote || activeRemoteName,
        remoteSubpath: JOURNAL_LAYOUT.root,
        localJournalDir: JOURNAL_LAYOUT.root,
        direction: syncDirection,
      });
      setStatusMessage(res.ok ? `✨ ${res.message}` : `⏳ ${res.message}`);
    } finally {
      setIsSyncing(false);
    }
  };

  const renderPlaceholderInput = (ph: ParsedBujoPlaceholder) => {
    const val = placeholderValues[ph.key] ?? '';
    const hint = ph.resolvedHint || ph.key;
    if (ph.displayMode === 'block') {
      return (
        <textarea
          key={ph.id}
          aria-label={`Placeholder ${ph.key}`}
          placeholder={hint}
          value={val}
          rows={3}
          onChange={(e) => setPlaceholderValues((prev) => ({ ...prev, [ph.key]: e.target.value }))}
          className="mt-1 w-full rounded-none border-2 border-black bg-[#1E1E2E] p-2 font-mono text-xs text-[#E6E6FA] shadow-[2px_2px_0px_#000] focus:border-[#FFFBEB] focus:outline-none"
        />
      );
    }
    return (
      <input
        key={ph.id}
        type="text"
        aria-label={`Placeholder ${ph.key}`}
        placeholder={hint}
        value={val}
        onChange={(e) => setPlaceholderValues((prev) => ({ ...prev, [ph.key]: e.target.value }))}
        className="mx-1 inline-block min-w-[140px] rounded-none border-2 border-black bg-[#1E1E2E] px-2 py-0.5 font-mono text-xs text-[#FFFBEB] focus:border-[#E6E6FA] focus:outline-none"
      />
    );
  };

  const flowLines = useMemo(() => {
    const byLine = new Map<number, ParsedBujoPlaceholder[]>();
    for (const p of parsedPlaceholdersResult.placeholders) {
      const arr = byLine.get(p.lineIndex) || [];
      arr.push(p);
      byLine.set(p.lineIndex, arr);
    }
    return parsedPlaceholdersResult.lines.map((line, lineIndex) => ({
      line: line.replace(/\r$/, ''),
      lineIndex,
      tokens: (byLine.get(lineIndex) || []).sort((a, b) => a.columnStart - b.columnStart),
    }));
  }, [parsedPlaceholdersResult]);

  const stencilSlotsToRender = useMemo(() => {
    const slots = [
      ...boundStencil.matched.filter((m) => m.bounds),
      ...boundStencil.unmatchedStencilSlots.filter((s) => s.bounds),
    ];
    const seen = new Set<string>();
    return slots.filter((s) => {
      if (seen.has(s.key)) return false;
      seen.add(s.key);
      return true;
    });
  }, [boundStencil]);

  return (
    <section
      aria-label="Pretentious Bujo Studio"
      className="rounded-none border-2 border-black bg-[#1E1E2E] p-2 text-[#E6E6FA] shadow-[4px_4px_0px_#000] space-y-2"
    >
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-2 border-black bg-[#2E1A47] p-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-xs font-bold uppercase text-[#FFFBEB]">
            💜 {BUJO_BUNDLE_ID}
          </span>
          <span className="border border-black bg-[#1E1E2E] px-1.5 py-0.5 font-mono text-[10px] text-[#E6E6FA]">
            {activeStencil.pattern_id}
          </span>
          <span className="border border-black bg-[#FFFBEB] px-1.5 py-0.5 font-mono text-[10px] font-bold text-black">
            mask_mode: {activeStencil.mask_mode}
          </span>
          <span className="font-mono text-[10px] text-[#E6E6FA]">
            ✨ {bujoPages.length} page{bujoPages.length === 1 ? '' : 's'} · {stickers.length} sticker{stickers.length === 1 ? '' : 's'}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => setViewMode('flow')}
            className={`rounded-none border-2 border-black px-2 py-1 font-mono text-[11px] font-bold ${
              viewMode === 'flow' ? 'bg-[#FFFBEB] text-black' : 'bg-[#1E1E2E] text-[#E6E6FA]'
            }`}
          >
            Document Flow
          </button>
          <button
            type="button"
            onClick={() => setViewMode('stencil')}
            className={`rounded-none border-2 border-black px-2 py-1 font-mono text-[11px] font-bold ${
              viewMode === 'stencil' ? 'bg-[#FFFBEB] text-black' : 'bg-[#1E1E2E] text-[#E6E6FA]'
            }`}
          >
            Stencil Overlay
          </button>
          <button
            type="button"
            onClick={() => handleSavePage()}
            className="rounded-none border-2 border-black bg-[#E6E6FA] px-2 py-1 font-mono text-[11px] font-bold text-black shadow-[2px_2px_0px_#000]"
          >
            Save Plain-Text .bujo.md
          </button>
          <button
            type="button"
            onClick={handleFlattenPlaceholders}
            className="rounded-none border-2 border-black bg-[#2E1A47] px-2 py-1 font-mono text-[11px] font-bold text-[#FFFBEB] shadow-[2px_2px_0px_#000]"
          >
            Flatten Placeholders
          </button>
        </div>
      </div>

      {statusMessage && (
        <div
          role="status"
          aria-live="polite"
          className="border-2 border-black bg-[#2E1A47] px-2 py-1 font-mono text-[11px] text-[#FFFBEB]"
        >
          {statusMessage}
        </div>
      )}

      {/* Pages, Stencils & New Page Creator */}
      <div className="grid grid-cols-1 gap-0 border-2 border-black lg:grid-cols-2">
        <div className="flex flex-wrap items-center gap-1 border-b-2 border-black bg-[#1E1E2E] p-2 lg:border-b-0 lg:border-r-2">
          <select
            aria-label="Active Bujo Page"
            value={activePage?.relativePath || ''}
            onChange={(e) => {
              const found = bujoPages.find((p) => p.relativePath === e.target.value);
              if (found) loadPageState(found);
            }}
            className="rounded-none border-2 border-black bg-[#2E1A47] px-2 py-1 font-mono text-[11px] text-[#E6E6FA]"
          >
            {bujoPages.length === 0 && <option value="">(no .bujo.md yet — create one)</option>}
            {bujoPages.map((p) => (
              <option key={p.relativePath} value={p.relativePath}>
                🌸 {p.relativePath}
              </option>
            ))}
          </select>
          <select
            aria-label="Active Bujo Stencil"
            value={activeStencilEntry.path}
            onChange={(e) => setSelectedStencilPath(e.target.value)}
            className="rounded-none border-2 border-black bg-[#2E1A47] px-2 py-1 font-mono text-[11px] text-[#E6E6FA]"
          >
            {parsedStencils.map((s) => (
              <option key={s.path} value={s.path}>
                {s.stencil.id} ({s.stencil.mask_mode})
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-wrap items-center gap-1 bg-[#1E1E2E] p-2">
          <input
            type="text"
            aria-label="New Bujo Page Title"
            placeholder="New page title"
            value={newPageTitle}
            onChange={(e) => setNewPageTitle(e.target.value)}
            className="flex-1 min-w-[120px] rounded-none border-2 border-black bg-[#2E1A47] px-2 py-1 font-mono text-[11px] text-[#E6E6FA]"
          />
          <input
            type="text"
            aria-label="New Bujo Page Slug"
            placeholder="slug"
            value={newPageSlug}
            onChange={(e) => setNewPageSlug(e.target.value)}
            className="w-28 rounded-none border-2 border-black bg-[#2E1A47] px-2 py-1 font-mono text-[11px] text-[#E6E6FA]"
          />
          <button
            type="button"
            onClick={handleCreatePage}
            className="rounded-none border-2 border-black bg-[#FFFBEB] px-2 py-1 font-mono text-[11px] font-bold text-black shadow-[2px_2px_0px_#000]"
          >
            + New Bujo Page
          </button>
        </div>
      </div>

      {/* Live $name$ Variable Bar */}
      <div className="flex flex-wrap items-center gap-2 border-2 border-black bg-[#2E1A47] p-2 font-mono text-[11px]">
        <span className="font-bold text-[#FFFBEB]">Vars:</span>
        {(['date', 'title', 'mood'] as const).map((key) => (
          <label key={key} className="inline-flex items-center gap-1">
            <span className="text-[#E6E6FA]">${key}$</span>
            <input
              type="text"
              aria-label={`Variable ${key}`}
              value={varOverrides[key] ?? ''}
              onChange={(e) => setVarOverrides((prev) => ({ ...prev, [key]: e.target.value }))}
              className="w-32 rounded-none border-2 border-black bg-[#1E1E2E] px-1.5 py-0.5 text-[11px] text-[#FFFBEB]"
            />
          </label>
        ))}
        <span className="text-[10px] text-[#E6E6FA]/80">
          LaTeX math (<code>$x + y$</code>, <code>$$...$$</code>) stays untouched.
        </span>
      </div>

      {/* Main Editor Area: Flow vs Stencil Overlay */}
      {viewMode === 'stencil' ? (
        <div className="border-2 border-black bg-[#1E1E2E] p-2">
          <div
            className="relative mx-auto w-full max-w-[800px] border-2 border-black bg-[#2E1A47] shadow-[4px_4px_0px_#000]"
            style={{
              aspectRatio: `${activeStencil.canvas.width} / ${activeStencil.canvas.height}`,
              backgroundImage: activeStencilSvgUrl
                ? `url("${activeStencilSvgUrl}")`
                : 'radial-gradient(#E6E6FA44 1px, transparent 1px)',
              backgroundSize: activeStencilSvgUrl ? 'cover' : '20px 20px',
            }}
          >
            {stencilSlotsToRender.map((slot) => {
              const b = slot.bounds;
              if (!b) return null;
              const leftPct = (b.x / activeStencil.canvas.width) * 100;
              const topPct = (b.y / activeStencil.canvas.height) * 100;
              const widthPct = (b.w / activeStencil.canvas.width) * 100;
              const heightPct = (b.h / activeStencil.canvas.height) * 100;
              const resolvedHint =
                'resolvedHint' in slot && slot.resolvedHint
                  ? slot.resolvedHint
                  : 'stencilPlaceholder' in slot && slot.stencilPlaceholder?.hint
                    ? interpolateBujoVariables(slot.stencilPlaceholder.hint, activeVars, { scope: 'stencil' })
                    : slot.key;
              const val = placeholderValues[slot.key] ?? '';
              const isBlock =
                ('displayMode' in slot && slot.displayMode === 'block') ||
                ('mode' in slot && slot.mode === 'block') ||
                b.h >= 80;
              return (
                <div
                  key={slot.key}
                  style={{
                    position: 'absolute',
                    left: `${leftPct}%`,
                    top: `${topPct}%`,
                    width: `${widthPct}%`,
                    height: `${heightPct}%`,
                  }}
                  className="border-2 border-black bg-[#1E1E2E]/85 p-1"
                >
                  <div className="font-mono text-[9px] font-bold uppercase text-[#FFFBEB]">
                    {`{[${slot.key}]}`}
                  </div>
                  {isBlock ? (
                    <textarea
                      aria-label={`Stencil slot ${slot.key}`}
                      placeholder={resolvedHint}
                      value={val}
                      onChange={(e) =>
                        setPlaceholderValues((prev) => ({ ...prev, [slot.key]: e.target.value }))
                      }
                      className="h-[calc(100%-16px)] w-full resize-none rounded-none border border-black bg-[#1E1E2E] p-1 font-mono text-[11px] text-[#E6E6FA]"
                    />
                  ) : (
                    <input
                      type="text"
                      aria-label={`Stencil slot ${slot.key}`}
                      placeholder={resolvedHint}
                      value={val}
                      onChange={(e) =>
                        setPlaceholderValues((prev) => ({ ...prev, [slot.key]: e.target.value }))
                      }
                      className="w-full rounded-none border border-black bg-[#1E1E2E] px-1 py-0.5 font-mono text-[11px] text-[#FFFBEB]"
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-0 border-2 border-black lg:grid-cols-2">
          <div className="border-b-2 border-black bg-[#1E1E2E] p-2 lg:border-b-0 lg:border-r-2 space-y-1">
            <div className="font-mono text-[10px] font-bold uppercase text-[#FFFBEB]">
              🌸 Interactive Placeholder Flow ({parsedPlaceholdersResult.placeholders.length} field
              {parsedPlaceholdersResult.placeholders.length === 1 ? '' : 's'})
            </div>
            <div className="max-h-72 overflow-y-auto space-y-1 font-mono text-xs">
              {flowLines.map(({ line, lineIndex, tokens }) => {
                if (tokens.length === 0) {
                  return (
                    <div key={lineIndex} className="whitespace-pre-wrap text-[#E6E6FA]/85">
                      {line || '\u00a0'}
                    </div>
                  );
                }
                if (tokens.length === 1 && tokens[0].displayMode === 'block') {
                  const tok = tokens[0];
                  return (
                    <div key={lineIndex} className="border border-black bg-[#2E1A47] p-1">
                      <span className="text-[10px] font-bold text-[#FFFBEB]">{tok.rawToken}</span>
                      {renderPlaceholderInput(tok)}
                    </div>
                  );
                }
                const parts: React.ReactNode[] = [];
                let cursor = 0;
                for (const tok of tokens) {
                  if (tok.columnStart > cursor) {
                    parts.push(
                      <span key={`t-${tok.id}`}>{line.slice(cursor, tok.columnStart)}</span>
                    );
                  }
                  parts.push(renderPlaceholderInput(tok));
                  cursor = tok.columnEnd;
                }
                if (cursor < line.length) {
                  parts.push(<span key={`end-${lineIndex}`}>{line.slice(cursor)}</span>);
                }
                return (
                  <div key={lineIndex} className="flex flex-wrap items-center gap-0.5 text-[#E6E6FA]">
                    {parts}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="bg-[#1E1E2E] p-2 space-y-1">
            <div className="font-mono text-[10px] font-bold uppercase text-[#E6E6FA]">
              Raw Plain-Text `.bujo.md` Body
            </div>
            <textarea
              aria-label="Raw Bujo Markdown Body"
              value={effectiveBody}
              onChange={(e) => setDraftBody(e.target.value)}
              rows={11}
              className="w-full rounded-none border-2 border-black bg-black/50 p-2 font-mono text-xs text-[#E6E6FA] focus:border-[#FFFBEB] focus:outline-none"
            />
          </div>
        </div>
      )}

      {/* Sticker Tray & Rnote SVG -> Sticker Pass */}
      <div className="border-2 border-black bg-[#2E1A47] p-2 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono text-xs font-bold text-[#FFFBEB]">
            ✨ Journal Stickers (`{JOURNAL_LAYOUT.stickers}/`)
          </span>
          <div>
            <input
              ref={stickerInputRef}
              type="file"
              accept=".svg"
              className="hidden"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (f) await handleImportRnoteSvg(f);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => stickerInputRef.current?.click()}
              className="rounded-none border-2 border-black bg-[#FFFBEB] px-2 py-1 font-mono text-[11px] font-bold text-black shadow-[2px_2px_0px_#000]"
            >
              Save Rnote SVG as Sticker
            </button>
          </div>
        </div>

        {stickers.length === 0 ? (
          <div className="border border-black bg-[#1E1E2E] p-2 font-mono text-[11px] text-[#E6E6FA]">
            ⏳ No stickers loaded yet — upload an Rnote SVG above or load a folder containing{' '}
            <code>journal/stickers/</code>.
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-0 border-2 border-black sm:grid-cols-4 lg:grid-cols-6">
            {stickers.map((st) => (
              <button
                key={st.stem}
                type="button"
                onClick={() => handleInsertSticker(st.stem, st.title)}
                className="flex flex-col items-start gap-1 border border-black bg-[#1E1E2E] p-2 text-left hover:bg-[#2E1A47]"
              >
                {st.thumbnailUrl ? (
                  <img
                    src={st.thumbnailUrl}
                    alt={st.title}
                    className="h-16 w-full border border-black bg-[#FFFBEB] object-contain"
                  />
                ) : (
                  <div className="flex h-16 w-full items-center justify-center border border-black bg-[#2E1A47] font-mono text-[10px]">
                    {st.stem}
                  </div>
                )}
                <div className="w-full truncate font-mono text-[10px] font-bold text-[#E6E6FA]">
                  {st.title}
                </div>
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
        )}
      </div>

      {/* Live rclone journal/ Sync Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-2 border-black bg-[#1E1E2E] p-2 font-mono text-[11px]">
        <div className="flex flex-wrap items-center gap-1">
          <span className="font-bold text-[#FFFBEB]">🐾 rclone `journal/` Sync:</span>
          <input
            type="text"
            aria-label="rclone Remote for Journal Sync"
            placeholder="myremote:"
            value={syncRemote}
            onChange={(e) => setSyncRemote(e.target.value)}
            className="w-36 rounded-none border-2 border-black bg-[#2E1A47] px-2 py-1 text-[11px] text-[#E6E6FA]"
          />
          <select
            aria-label="Journal Sync Direction"
            value={syncDirection}
            onChange={(e) => setSyncDirection(e.target.value === 'pull' ? 'pull' : 'push')}
            className="rounded-none border-2 border-black bg-[#2E1A47] px-2 py-1 text-[11px] text-[#E6E6FA]"
          >
            <option value="push">push (local → remote)</option>
            <option value="pull">pull (remote → local)</option>
          </select>
          <button
            type="button"
            disabled={isSyncing}
            onClick={() => void handleSyncJournal()}
            className="rounded-none border-2 border-black bg-[#E6E6FA] px-2 py-1 font-bold text-black shadow-[2px_2px_0px_#000] disabled:opacity-50"
          >
            {isSyncing ? 'Syncing...' : 'Sync journal/ Now'}
          </button>
        </div>
        <code className="max-w-full overflow-x-auto border border-black bg-black/50 px-2 py-1 text-[10px] text-[#FFFBEB]">
          {syncConfig.command}
        </code>
      </div>
    </section>
  );
};
