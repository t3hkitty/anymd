/**
 * Google Docs–Like Editor Surface, Themes, Local Font Pack, Highlighting,
 * Formatting, Nested Doc Tabs & Live Metrics (`src/extensions/editorSurface.ts`)
 *
 * Pure CSS/SVG surface system with ZERO external CDNs and ZERO heavy image assets.
 * Supports local OS font packs plus optional user-supplied `.woff2`/`.ttf`/`.otf` fonts
 * loaded offline via the browser `FontFace` API.
 */

import {
  getLastDirectoryHandle,
  type PickedVaultFile,
} from '../utils/localFilePicker';
import {
  atomicUpsertVaultFile,
  type FsaDirectoryHandleLike,
} from './atomicFlatFile';
import {
  parseLinkedCellTokens,
  parseScrollScript,
  type ScrollEntity,
} from './scrollScript';

export type SurfaceThemeId =
  | 'paper-docs'
  | 'warm-parchment'
  | 'midnight-studio'
  | 'candlelight-amber'
  | 'e-ink-mono'
  | 'kawaii-brutalist';

export type LocalFontPackId =
  | 'classic-docs'
  | 'literary-serif'
  | 'clean-sans'
  | 'typewriter-mono'
  | 'dyslexic-friendly';

export type PageWidthId = 'letter' | 'a4' | 'fluid';

export const ZOOM_PRESETS = [75, 90, 100, 115, 125, 150] as const;
export const LINE_HEIGHT_OPTIONS = [1.5, 1.7, 1.95] as const;

export interface EditorSurfaceConfig {
  theme: SurfaceThemeId;
  fontPack: LocalFontPackId;
  pageWidth: PageWidthId;
  fontSizePx: number;
  lineHeight: 1.5 | 1.7 | 1.95;
  zoomPercent: number;
  showRuler: boolean;
  showPageGuides: boolean;
  customFontFamily: string | null;
}

export const EDITOR_SURFACE_STORAGE_KEY = 'anymd_writr_surface_v1';

export const DEFAULT_SURFACE_CONFIG: EditorSurfaceConfig = {
  theme: 'paper-docs',
  fontPack: 'classic-docs',
  pageWidth: 'letter',
  fontSizePx: 16,
  lineHeight: 1.7,
  zoomPercent: 100,
  showRuler: true,
  showPageGuides: true,
  customFontFamily: null,
};

export interface SurfaceThemeMeta {
  id: SurfaceThemeId;
  label: string;
  description: string;
}

export const SURFACE_THEMES: readonly SurfaceThemeMeta[] = [
  { id: 'paper-docs', label: 'Paper Docs', description: 'Crisp sheet over subtle drafting desk' },
  { id: 'warm-parchment', label: 'Warm Parchment', description: 'Low-glare cream book paper' },
  { id: 'midnight-studio', label: 'Midnight Studio', description: 'Cool obsidian slate for night drafting' },
  { id: 'candlelight-amber', label: 'Candlelight Amber', description: 'Warm charcoal with amber ink accents' },
  { id: 'e-ink-mono', label: 'E-Ink Mono', description: 'High-contrast monochrome paper' },
  { id: 'kawaii-brutalist', label: 'Kawaii Brutalist', description: 'Hard offset shadows, 0px corners, lavender desk & amber gold sheet' },
];

export interface LocalFontPackMeta {
  id: LocalFontPackId;
  label: string;
  cssFamily: string;
}

export const LOCAL_FONT_PACKS: readonly LocalFontPackMeta[] = [
  {
    id: 'classic-docs',
    label: 'Classic Docs (Local Sans)',
    cssFamily: "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Liberation Sans', Arial, sans-serif",
  },
  {
    id: 'literary-serif',
    label: 'Literary Serif (Local)',
    cssFamily: "Georgia, 'Iowan Old Style', 'Palatino Linotype', Palatino, 'Liberation Serif', serif",
  },
  {
    id: 'clean-sans',
    label: 'Humanist Sans (Local)',
    cssFamily: "'Segoe UI', Optima, Candara, 'Noto Sans', sans-serif",
  },
  {
    id: 'typewriter-mono',
    label: 'Typewriter Mono (Local)',
    cssFamily: "ui-monospace, 'Cascadia Mono', 'SFMono-Regular', Menlo, Consolas, 'Liberation Mono', monospace",
  },
  {
    id: 'dyslexic-friendly',
    label: 'Readable Wide (Local)',
    cssFamily: "Verdana, Tahoma, 'Atkinson Hyperlegible', sans-serif",
  },
];

export function resolveSurfaceFontFamily(config: EditorSurfaceConfig): string {
  if (config.customFontFamily) {
    return `'${config.customFontFamily.replace(/'/g, '')}', ${LOCAL_FONT_PACKS[0].cssFamily}`;
  }
  return (
    LOCAL_FONT_PACKS.find((f) => f.id === config.fontPack)?.cssFamily ??
    LOCAL_FONT_PACKS[0].cssFamily
  );
}

export function resolvePageMaxWidth(pageWidth: PageWidthId): string {
  if (pageWidth === 'letter') return '816px';
  if (pageWidth === 'a4') return '794px';
  return '100%';
}

export function resolveScaledSheetPx(pageWidth: PageWidthId, zoomPercent: number): string {
  if (pageWidth === 'fluid') return '100%';
  const base = pageWidth === 'a4' ? 794 : 816;
  const clampedZoom = Math.min(150, Math.max(75, Number(zoomPercent) || 100));
  return `${Math.round((base * clampedZoom) / 100)}px`;
}

export function loadSurfaceConfig(): EditorSurfaceConfig {
  try {
    if (typeof localStorage === 'undefined') return DEFAULT_SURFACE_CONFIG;
    const raw = localStorage.getItem(EDITOR_SURFACE_STORAGE_KEY);
    if (!raw) return DEFAULT_SURFACE_CONFIG;
    const parsed = JSON.parse(raw) as Partial<EditorSurfaceConfig>;
    const lh = Number(parsed.lineHeight ?? 1.7);
    const validLineHeight: 1.5 | 1.7 | 1.95 =
      lh === 1.5 || lh === 1.7 || lh === 1.95 ? lh : 1.7;
    return {
      ...DEFAULT_SURFACE_CONFIG,
      ...parsed,
      fontSizePx: Math.min(22, Math.max(14, Number(parsed.fontSizePx ?? 16))),
      lineHeight: validLineHeight,
      zoomPercent: Math.min(150, Math.max(75, Number(parsed.zoomPercent ?? 100))),
    };
  } catch {
    return DEFAULT_SURFACE_CONFIG;
  }
}

export function saveSurfaceConfig(config: EditorSurfaceConfig): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    localStorage.setItem(EDITOR_SURFACE_STORAGE_KEY, JSON.stringify(config));
    return true;
  } catch {
    return false;
  }
}

/**
 * Loads a user-picked local `.woff2`, `.ttf`, or `.otf` font offline via `FontFace`.
 * Zero external CDN calls.
 */
export async function loadLocalFontFile(
  file: File
): Promise<{ ok: boolean; familyName: string | null; error?: string }> {
  if (typeof FontFace === 'undefined' || typeof document === 'undefined' || !('fonts' in document)) {
    return { ok: false, familyName: null, error: 'FontFace API unavailable in this environment.' };
  }
  try {
    const cleanName =
      file.name.replace(/\.[^.]+$/, '').replace(/[^A-Za-z0-9 _-]/g, '').trim() || 'LocalCustomFont';
    const familyName = `AnyMDLocal_${cleanName.replace(/\s+/g, '_')}`;
    const buf = await file.arrayBuffer();
    const face = new FontFace(familyName, buf);
    await face.load();
    document.fonts.add(face);
    return { ok: true, familyName };
  } catch (err) {
    return {
      ok: false,
      familyName: null,
      error: err instanceof Error ? err.message : 'Failed to load local font file',
    };
  }
}

/* -------------------------------------------------------------------------- */
/*  1. Inline ScrollScript Highlight Segmentation                             */
/* -------------------------------------------------------------------------- */

export type HighlightTokenKind =
  | 'plain'
  | 'note'
  | 'alias'
  | 'alias-unresolved'
  | 'plus'
  | 'rng'
  | 'cmd'
  | 'link';

export interface HighlightSegment {
  kind: HighlightTokenKind;
  text: string;
  start: number;
  end: number;
}

/**
 * Builds lossless inline highlight segments backed directly by `parseScrollScript`
 * so email safety (`alice@example.com`), math/`+1` phone safety (`2 + 2`, `+1-555-0199`),
 * and code fence exclusions remain 100% consistent with parser/bake semantics.
 */
export function buildScrollScriptHighlightSegments(
  markdown: string,
  entities: Record<string, ScrollEntity> = {}
): HighlightSegment[] {
  const src = String(markdown ?? '');
  if (!src) return [];

  const parsed = parseScrollScript(src, entities);
  const linked = parseLinkedCellTokens(src);
  const candidates: Array<{ start: number; end: number; kind: HighlightTokenKind }> = [];

  for (const n of parsed.scrollNotes) {
    candidates.push({ start: n.startOffset, end: n.endOffset, kind: 'note' });
  }
  for (const c of parsed.commands) {
    candidates.push({ start: c.startOffset, end: c.endOffset, kind: 'cmd' });
  }
  for (const a of parsed.aliases) {
    candidates.push({
      start: a.startOffset,
      end: a.endOffset,
      kind: a.resolved ? 'alias' : 'alias-unresolved',
    });
  }
  for (const p of parsed.plusTokens) {
    candidates.push({ start: p.startOffset, end: p.endOffset, kind: 'plus' });
  }
  for (const r of parsed.rngTokens) {
    candidates.push({ start: r.startOffset, end: r.endOffset, kind: 'rng' });
  }
  for (const lk of linked) {
    candidates.push({ start: lk.startOffset, end: lk.endOffset, kind: 'link' });
  }

  candidates.sort((a, b) => a.start - b.start || (b.end - b.start) - (a.end - a.start));

  const out: HighlightSegment[] = [];
  let cursor = 0;

  for (const span of candidates) {
    if (span.start < cursor || span.end <= span.start || span.end > src.length) continue;
    if (span.start > cursor) {
      out.push({
        kind: 'plain',
        text: src.slice(cursor, span.start),
        start: cursor,
        end: span.start,
      });
    }
    out.push({
      kind: span.kind,
      text: src.slice(span.start, span.end),
      start: span.start,
      end: span.end,
    });
    cursor = span.end;
  }

  if (cursor < src.length) {
    out.push({
      kind: 'plain',
      text: src.slice(cursor),
      start: cursor,
      end: src.length,
    });
  }

  return out;
}

/* -------------------------------------------------------------------------- */
/*  2. Compact Docs-Style Markdown Formatting Helper                          */
/* -------------------------------------------------------------------------- */

export type MarkdownFormatAction =
  | 'h1'
  | 'h2'
  | 'h3'
  | 'bold'
  | 'italic'
  | 'quote'
  | 'ul'
  | 'ol';

export function applyMarkdownFormat(
  text: string,
  selectionStart: number,
  selectionEnd: number,
  action: MarkdownFormatAction
): { nextText: string; nextSelectionStart: number; nextSelectionEnd: number } {
  const src = String(text ?? '');
  const start = Math.max(0, Math.min(src.length, selectionStart));
  const end = Math.max(start, Math.min(src.length, selectionEnd));

  if (action === 'bold' || action === 'italic') {
    const marker = action === 'bold' ? '**' : '*';
    const placeholder = action === 'bold' ? 'bold' : 'italic';
    const mLen = marker.length;
    const selected = src.slice(start, end);

    // Toggle off if already surrounded by exact markers
    const beforeHas =
      start >= mLen &&
      src.slice(start - mLen, start) === marker &&
      !(action === 'italic' && src.slice(start - 2, start) === '**' && src.slice(start - 3, start) !== '***');
    const afterHas =
      end + mLen <= src.length &&
      src.slice(end, end + mLen) === marker &&
      !(action === 'italic' && src.slice(end, end + 2) === '**' && src.slice(end, end + 3) !== '***');

    if (selected.length > 0 && beforeHas && afterHas) {
      const nextText = src.slice(0, start - mLen) + selected + src.slice(end + mLen);
      return {
        nextText,
        nextSelectionStart: start - mLen,
        nextSelectionEnd: end - mLen,
      };
    }

    if (selected.length === 0) {
      const wrapped = `${marker}${placeholder}${marker}`;
      return {
        nextText: src.slice(0, start) + wrapped + src.slice(end),
        nextSelectionStart: start + mLen,
        nextSelectionEnd: start + mLen + placeholder.length,
      };
    }

    const wrapped = `${marker}${selected}${marker}`;
    return {
      nextText: src.slice(0, start) + wrapped + src.slice(end),
      nextSelectionStart: start + mLen,
      nextSelectionEnd: end + mLen,
    };
  }

  // Block-level line formatting
  const blockStart = src.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
  const nextNl = src.indexOf('\n', end);
  const blockEnd = nextNl === -1 ? src.length : nextNl;
  const lines = src.slice(blockStart, blockEnd).split('\n');

  const formattedLines = lines.map((line, idx) => {
    if (action === 'h1' || action === 'h2' || action === 'h3') {
      const hashes = action === 'h1' ? '# ' : action === 'h2' ? '## ' : '### ';
      const stripped = line.replace(/^#{1,6}\s+/, '');
      return line.startsWith(hashes) ? stripped : `${hashes}${stripped}`;
    }
    if (action === 'quote') {
      return line.startsWith('> ') ? line.slice(2) : `> ${line}`;
    }
    if (action === 'ul') {
      const stripped = line.replace(/^(\d+\.\s+|-\s+)/, '');
      return line.startsWith('- ') ? stripped : `- ${stripped}`;
    }
    // ol
    const stripped = line.replace(/^(\d+\.\s+|-\s+)/, '');
    return `${idx + 1}. ${stripped}`;
  });

  const replacement = formattedLines.join('\n');
  const nextText = src.slice(0, blockStart) + replacement + src.slice(blockEnd);
  return {
    nextText,
    nextSelectionStart: blockStart,
    nextSelectionEnd: blockStart + replacement.length,
  };
}

/* -------------------------------------------------------------------------- */
/*  3. Nested Doc Tabs / Sub-Tabs (Flat-File Plain Markdown Markers)          */
/* -------------------------------------------------------------------------- */

export interface DocTabNode {
  id: string;
  title: string;
  parentId: string | null;
  content: string;
}

const DOC_TAB_MARKER_RE =
  /^<!--\s*anymd:tab\s+id="([^"]+)"\s+title="([^"]*)"(?:\s+parent="([^"]*)")?\s*-->$/;

const DOC_TAB_MARKER_GLOBAL_RE =
  /^<!--\s*anymd:tab\s+id="[^"]+"\s+title="[^"]*"(?:\s+parent="[^"]*")?\s*-->\r?\n?/gm;

function escapeAttr(raw: string): string {
  return String(raw ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '&quot;')
    .replace(/[\r\n]+/g, ' ')
    .trim();
}

function unescapeAttr(raw: string): string {
  return String(raw ?? '')
    .replace(/&quot;/g, '"')
    .replace(/\\\\/g, '\\');
}

export function stripDocTabMarkers(markdown: string): string {
  return String(markdown ?? '')
    .replace(DOC_TAB_MARKER_GLOBAL_RE, '')
    .replace(/^\n{1,2}/, '');
}

export function parseDocTabs(markdown: string): DocTabNode[] {
  const src = String(markdown ?? '');
  const lines = src.split(/\r?\n/);
  const markers: Array<{ lineIdx: number; id: string; title: string; parentId: string | null }> = [];

  for (let i = 0; i < lines.length; i++) {
    const m = DOC_TAB_MARKER_RE.exec(lines[i].trim());
    if (m) {
      markers.push({
        lineIdx: i,
        id: m[1],
        title: unescapeAttr(m[2]) || 'Untitled Tab',
        parentId: m[3] ? m[3] : null,
      });
    }
  }

  if (markers.length === 0) {
    return [{ id: 'tab_main', title: 'Main Draft', parentId: null, content: src }];
  }

  const tabs: DocTabNode[] = [];
  const prefix = lines.slice(0, markers[0].lineIdx).join('\n').trim();
  for (let i = 0; i < markers.length; i++) {
    const cur = markers[i];
    const nextLineIdx = i + 1 < markers.length ? markers[i + 1].lineIdx : lines.length;
    let body = lines.slice(cur.lineIdx + 1, nextLineIdx).join('\n');
    // Trim separator blank lines emitted by serializeDocTabs between tabs
    if (i + 1 < markers.length) {
      body = body.replace(/\n\n$/, '');
    }
    if (i === 0 && prefix) {
      body = `${prefix}\n\n${body}`;
    }
    tabs.push({
      id: cur.id,
      title: cur.title,
      parentId: cur.parentId,
      content: body,
    });
  }
  return tabs;
}

export function serializeDocTabs(tabs: DocTabNode[]): string {
  if (!Array.isArray(tabs) || tabs.length === 0) return '';
  if (
    tabs.length === 1 &&
    tabs[0].id === 'tab_main' &&
    !tabs[0].parentId &&
    tabs[0].title === 'Main Draft'
  ) {
    return tabs[0].content;
  }
  return tabs
    .map((tab) => {
      const parentAttr = tab.parentId ? ` parent="${escapeAttr(tab.parentId)}"` : '';
      return `<!-- anymd:tab id="${escapeAttr(tab.id)}" title="${escapeAttr(tab.title)}"${parentAttr} -->\n${tab.content}`;
    })
    .join('\n\n');
}

export function addDocTab(
  tabs: DocTabNode[],
  title: string,
  parentId: string | null = null
): { tabs: DocTabNode[]; created: DocTabNode } {
  const safeParent =
    parentId && tabs.some((t) => t.id === parentId) ? parentId : null;
  const slug =
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 18) || 'tab';
  let id = `tab_${slug}`;
  let n = 2;
  while (tabs.some((t) => t.id === id)) {
    id = `tab_${slug}_${n++}`;
  }
  const created: DocTabNode = {
    id,
    title: title.trim() || 'Untitled Tab',
    parentId: safeParent,
    content: '',
  };
  return { tabs: [...tabs, created], created };
}

export function renameDocTab(tabs: DocTabNode[], id: string, title: string): DocTabNode[] {
  const nextTitle = title.trim();
  if (!nextTitle) return tabs;
  return tabs.map((t) => (t.id === id ? { ...t, title: nextTitle } : t));
}

export function deleteDocTab(tabs: DocTabNode[], id: string): DocTabNode[] {
  if (tabs.length <= 1) return tabs;
  const filtered = tabs
    .filter((t) => t.id !== id)
    .map((t) => (t.parentId === id ? { ...t, parentId: null } : t));
  return filtered.length > 0
    ? filtered
    : [{ id: 'tab_main', title: 'Main Draft', parentId: null, content: '' }];
}

export function updateDocTabContent(
  tabs: DocTabNode[],
  id: string,
  content: string
): DocTabNode[] {
  return tabs.map((t) => (t.id === id ? { ...t, content } : t));
}

/* -------------------------------------------------------------------------- */
/*  4. Live Word, Character & Scene Count Metrics                             */
/* -------------------------------------------------------------------------- */

export interface DocumentMetrics {
  words: number;
  chars: number;
  charsNoSpaces: number;
  scenes: number;
  readingMinutes: number;
}

export function stripStyleMarkers(markdown: string): string {
  return String(markdown ?? '').replace(/<!--\s*\/?anymd:style(?:\s+id="[^"]*")?\s*-->/g, '');
}

export function computeDocumentMetrics(markdown: string): DocumentMetrics {
  const clean = stripStyleMarkers(stripDocTabMarkers(markdown));
  const chars = clean.length;
  const charsNoSpaces = clean.replace(/\s+/g, '').length;

  // Strip leading YAML frontmatter before counting scenes & words
  const bodyWithoutFrontmatter = clean.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
  const lines = bodyWithoutFrontmatter.split(/\r?\n/);

  let scenes = 0;
  let inFence = false;
  let pendingDivider = false;
  let hasContent = false;

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (/^```/.test(trimmed)) {
      inFence = !inFence;
      pendingDivider = false;
      continue;
    }
    if (inFence) continue;

    if (!trimmed) continue;

    if (/^(?:---|\*\*\*|___)$/.test(trimmed)) {
      pendingDivider = true;
      continue;
    }

    if (/^#{1,6}\s+scene\b/i.test(trimmed)) {
      // Paired `---\n## Scene ...` counts as exactly 1 scene
      scenes += 1;
      pendingDivider = false;
      hasContent = true;
      continue;
    }

    if (pendingDivider) {
      scenes += 1;
      pendingDivider = false;
      hasContent = true;
    } else if (!hasContent) {
      scenes = 1;
      hasContent = true;
    }
  }

  const wordTokens = bodyWithoutFrontmatter
    .split(/\s+/)
    .filter((tok) => /[\p{L}\p{N}]/u.test(tok));
  const words = wordTokens.length;
  const readingMinutes = words === 0 ? 0 : Math.max(1, Math.ceil(words / 225));

  return {
    words,
    chars,
    charsNoSpaces,
    scenes,
    readingMinutes,
  };
}

/* -------------------------------------------------------------------------- */
/*  5. Style Manager (Presets, Flat-File YAML & Atomic Persistence)           */
/* -------------------------------------------------------------------------- */

export type StyleFontSizeUnit = 'px' | 'rem';
export type StyleIndentUnit = 'ch' | 'px' | 'em';

export interface WritrStylePreset {
  id: string;
  name: string;
  fontFamily: string;
  fontSize: number;
  fontSizeUnit: StyleFontSizeUnit;
  lineHeight: number;
  marginTopPx: number;
  marginBottomPx: number;
  indentLeft: number;
  indentRight: number;
  firstLineIndent: number;
  indentUnit: StyleIndentUnit;
  textColor?: string;
  highlightColor?: string;
}

export const WRITR_STYLE_PRESETS_STORAGE_KEY = 'anymd_writr_styles_v1';
export const VAULT_STYLES_CANDIDATES = ['.anymd/styles.yaml', 'styles.yaml'] as const;

export const DEFAULT_STYLE_PRESETS: readonly WritrStylePreset[] = [
  {
    id: 'body',
    name: 'Body',
    fontFamily: 'classic-docs',
    fontSize: 16,
    fontSizeUnit: 'px',
    lineHeight: 1.7,
    marginTopPx: 0,
    marginBottomPx: 12,
    indentLeft: 0,
    indentRight: 0,
    firstLineIndent: 0,
    indentUnit: 'ch',
  },
  {
    id: 'heading',
    name: 'Heading',
    fontFamily: 'literary-serif',
    fontSize: 1.45,
    fontSizeUnit: 'rem',
    lineHeight: 1.3,
    marginTopPx: 18,
    marginBottomPx: 8,
    indentLeft: 0,
    indentRight: 0,
    firstLineIndent: 0,
    indentUnit: 'ch',
    textColor: 'var(--writr-accent)',
  },
  {
    id: 'blockquote',
    name: 'Blockquote',
    fontFamily: 'literary-serif',
    fontSize: 15,
    fontSizeUnit: 'px',
    lineHeight: 1.65,
    marginTopPx: 10,
    marginBottomPx: 10,
    indentLeft: 3,
    indentRight: 2,
    firstLineIndent: 0,
    indentUnit: 'ch',
    textColor: 'var(--writr-muted)',
  },
  {
    id: 'note',
    name: 'Note',
    fontFamily: 'clean-sans',
    fontSize: 14,
    fontSizeUnit: 'px',
    lineHeight: 1.55,
    marginTopPx: 6,
    marginBottomPx: 6,
    indentLeft: 1,
    indentRight: 1,
    firstLineIndent: 0,
    indentUnit: 'ch',
    textColor: 'var(--writr-tok-note-fg)',
    highlightColor: 'var(--writr-tok-note-bg)',
  },
  {
    id: 'mono-code',
    name: 'Mono Code',
    fontFamily: 'typewriter-mono',
    fontSize: 0.92,
    fontSizeUnit: 'rem',
    lineHeight: 1.5,
    marginTopPx: 8,
    marginBottomPx: 8,
    indentLeft: 2,
    indentRight: 2,
    firstLineIndent: 0,
    indentUnit: 'ch',
    textColor: 'var(--writr-tok-cmd-fg)',
    highlightColor: 'var(--writr-tok-cmd-bg)',
  },
];

export const WCAG_STYLE_COLOR_SWATCHES: ReadonlyArray<{
  label: string;
  textColor?: string;
  highlightColor?: string;
}> = [
  { label: 'Theme Ink', textColor: undefined, highlightColor: undefined },
  { label: 'Theme Accent', textColor: 'var(--writr-accent)', highlightColor: undefined },
  { label: 'Muted Ink', textColor: 'var(--writr-muted)', highlightColor: undefined },
  { label: 'Note Tint', textColor: 'var(--writr-tok-note-fg)', highlightColor: 'var(--writr-tok-note-bg)' },
  { label: 'Alias Tint', textColor: 'var(--writr-tok-alias-fg)', highlightColor: 'var(--writr-tok-alias-bg)' },
  { label: 'Amber Tint', textColor: 'var(--writr-tok-plus-fg)', highlightColor: 'var(--writr-tok-plus-bg)' },
  { label: 'Mint Tint', textColor: 'var(--writr-tok-rng-fg)', highlightColor: 'var(--writr-tok-rng-bg)' },
  { label: 'Link Tint', textColor: 'var(--writr-tok-link-fg)', highlightColor: 'var(--writr-tok-link-bg)' },
];

function parseHexColorRgb(hex: string): [number, number, number] | null {
  const clean = String(hex || '').trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  }
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  }
  return null;
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const chan = [r, g, b].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * chan[0] + 0.7152 * chan[1] + 0.0722 * chan[2];
}

export function computeHexContrastRatio(fgHex: string, bgHex: string): number | null {
  const fg = parseHexColorRgb(fgHex);
  const bg = parseHexColorRgb(bgHex);
  if (!fg || !bg) return null;
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return Number(((hi + 0.05) / (lo + 0.05)).toFixed(2));
}

function slugifyStyleId(raw: string): string {
  return (
    String(raw || '')
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32) || 'style'
  );
}

function unquoteSimpleYaml(raw: string): string {
  const t = String(raw ?? '').trim();
  if (
    (t.startsWith('"') && t.endsWith('"') && t.length >= 2) ||
    (t.startsWith("'") && t.endsWith("'") && t.length >= 2)
  ) {
    const inner = t.slice(1, -1);
    return t.startsWith('"')
      ? inner.replace(/\\"/g, '"').replace(/\\\\/g, '\\')
      : inner.replace(/''/g, "'");
  }
  return t;
}

function normalizeStylePreset(raw: Partial<WritrStylePreset>): WritrStylePreset {
  const fontSizeUnit: StyleFontSizeUnit = raw.fontSizeUnit === 'rem' ? 'rem' : 'px';
  const indentUnit: StyleIndentUnit =
    raw.indentUnit === 'px' || raw.indentUnit === 'em' ? raw.indentUnit : 'ch';
  const fontSizeNum = Number(raw.fontSize ?? (fontSizeUnit === 'rem' ? 1 : 16));
  const clampedFontSize = Number.isFinite(fontSizeNum)
    ? fontSizeUnit === 'rem'
      ? Math.min(4, Math.max(0.6, fontSizeNum))
      : Math.min(64, Math.max(10, fontSizeNum))
    : fontSizeUnit === 'rem'
      ? 1
      : 16;
  const lhNum = Number(raw.lineHeight ?? 1.7);
  const safeNum = (v: unknown, min: number, max: number, fallback: number): number => {
    const n = Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  };

  return {
    id: slugifyStyleId(raw.id || raw.name || 'style'),
    name: String(raw.name || raw.id || 'Untitled Style').trim(),
    fontFamily: String(raw.fontFamily || 'classic-docs').trim(),
    fontSize: clampedFontSize,
    fontSizeUnit,
    lineHeight: Number.isFinite(lhNum) ? Math.min(3, Math.max(1, lhNum)) : 1.7,
    marginTopPx: safeNum(raw.marginTopPx, 0, 96, 0),
    marginBottomPx: safeNum(raw.marginBottomPx, 0, 96, 8),
    indentLeft: safeNum(raw.indentLeft, 0, 200, 0),
    indentRight: safeNum(raw.indentRight, 0, 200, 0),
    firstLineIndent: safeNum(raw.firstLineIndent, -100, 200, 0),
    indentUnit,
    ...(raw.textColor ? { textColor: String(raw.textColor).trim() } : {}),
    ...(raw.highlightColor ? { highlightColor: String(raw.highlightColor).trim() } : {}),
  };
}

export function parseStylesYaml(yamlText: string): WritrStylePreset[] {
  const lines = String(yamlText ?? '').split(/\r?\n/);
  const out: WritrStylePreset[] = [];
  let current: Partial<WritrStylePreset> | null = null;

  const commit = () => {
    if (current && (current.id || current.name)) {
      out.push(normalizeStylePreset(current));
    }
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed === '---') continue;
    if (trimmed === 'styles:' || trimmed === 'styles: []') continue;

    if (/^-\s*id:/.test(trimmed)) {
      commit();
      current = { id: unquoteSimpleYaml(trimmed.replace(/^-\s*id:/, '')) };
      continue;
    }

    if (!current) continue;
    const colon = trimmed.indexOf(':');
    if (colon <= 0) continue;
    const key = trimmed.slice(0, colon).trim();
    const val = unquoteSimpleYaml(trimmed.slice(colon + 1).trim());

    switch (key) {
      case 'id':
        current.id = val;
        break;
      case 'name':
        current.name = val;
        break;
      case 'fontFamily':
      case 'font_family':
        current.fontFamily = val;
        break;
      case 'fontSize':
      case 'font_size':
        current.fontSize = Number(val);
        break;
      case 'fontSizeUnit':
      case 'font_size_unit':
        current.fontSizeUnit = val === 'rem' ? 'rem' : 'px';
        break;
      case 'lineHeight':
      case 'line_height':
        current.lineHeight = Number(val);
        break;
      case 'marginTopPx':
      case 'margin_top_px':
        current.marginTopPx = Number(val);
        break;
      case 'marginBottomPx':
      case 'margin_bottom_px':
        current.marginBottomPx = Number(val);
        break;
      case 'indentLeft':
      case 'indent_left':
        current.indentLeft = Number(val);
        break;
      case 'indentRight':
      case 'indent_right':
        current.indentRight = Number(val);
        break;
      case 'firstLineIndent':
      case 'first_line_indent':
        current.firstLineIndent = Number(val);
        break;
      case 'indentUnit':
      case 'indent_unit':
        current.indentUnit = val === 'px' || val === 'em' ? val : 'ch';
        break;
      case 'textColor':
      case 'text_color':
        if (val) current.textColor = val;
        break;
      case 'highlightColor':
      case 'highlight_color':
        if (val) current.highlightColor = val;
        break;
      default:
        break;
    }
  }

  commit();
  return out;
}

export function stringifyStylesYaml(presets: readonly WritrStylePreset[]): string {
  if (!presets || presets.length === 0) {
    return 'styles: []\n';
  }
  const lines = ['styles:'];
  for (const raw of presets) {
    const p = normalizeStylePreset(raw);
    lines.push(`  - id: ${JSON.stringify(p.id)}`);
    lines.push(`    name: ${JSON.stringify(p.name)}`);
    lines.push(`    font_family: ${JSON.stringify(p.fontFamily)}`);
    lines.push(`    font_size: ${p.fontSize}`);
    lines.push(`    font_size_unit: ${JSON.stringify(p.fontSizeUnit)}`);
    lines.push(`    line_height: ${p.lineHeight}`);
    lines.push(`    margin_top_px: ${p.marginTopPx}`);
    lines.push(`    margin_bottom_px: ${p.marginBottomPx}`);
    lines.push(`    indent_left: ${p.indentLeft}`);
    lines.push(`    indent_right: ${p.indentRight}`);
    lines.push(`    first_line_indent: ${p.firstLineIndent}`);
    lines.push(`    indent_unit: ${JSON.stringify(p.indentUnit)}`);
    if (p.textColor) {
      lines.push(`    text_color: ${JSON.stringify(p.textColor)}`);
    }
    if (p.highlightColor) {
      lines.push(`    highlight_color: ${JSON.stringify(p.highlightColor)}`);
    }
  }
  lines.push('');
  return lines.join('\n');
}

export function createStylePreset(
  presets: readonly WritrStylePreset[],
  input: Omit<WritrStylePreset, 'id'> & { id?: string }
): { presets: WritrStylePreset[]; created: WritrStylePreset } {
  const baseId = slugifyStyleId(input.id || input.name || 'custom-style');
  let id = baseId;
  let n = 2;
  while (presets.some((p) => p.id === id)) {
    id = `${baseId}-${n++}`;
  }
  const created = normalizeStylePreset({ ...input, id });
  return { presets: [...presets, created], created };
}

export function updateStylePreset(
  presets: readonly WritrStylePreset[],
  id: string,
  patch: Partial<Omit<WritrStylePreset, 'id'>>
): WritrStylePreset[] {
  return presets.map((p) => (p.id === id ? normalizeStylePreset({ ...p, ...patch, id }) : p));
}

export function duplicateStylePreset(
  presets: readonly WritrStylePreset[],
  id: string
): { presets: WritrStylePreset[]; created: WritrStylePreset | null } {
  const source = presets.find((p) => p.id === id);
  if (!source) return { presets: [...presets], created: null };
  return createStylePreset(presets, {
    ...source,
    id: `${source.id}-copy`,
    name: `${source.name} Copy`,
  });
}

export function deleteStylePreset(
  presets: readonly WritrStylePreset[],
  id: string
): WritrStylePreset[] {
  return presets.filter((p) => p.id !== id);
}

export function resolveVaultStylesPath(files: PickedVaultFile[] = []): string {
  for (const candidate of VAULT_STYLES_CANDIDATES) {
    const lower = candidate.toLowerCase();
    const hit = files.find(
      (f) => String(f.relativePath || f.name).replace(/\\/g, '/').toLowerCase() === lower
    );
    if (hit) return hit.relativePath.replace(/\\/g, '/');
  }
  return VAULT_STYLES_CANDIDATES[0];
}

export function saveStylePresetsLocal(presets: readonly WritrStylePreset[]): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    localStorage.setItem(WRITR_STYLE_PRESETS_STORAGE_KEY, JSON.stringify(presets));
    return true;
  } catch {
    return false;
  }
}

export function loadStylePresets(files: PickedVaultFile[] = []): {
  presets: WritrStylePreset[];
  source: 'vault' | 'localStorage' | 'default';
  stylesPath: string;
} {
  const stylesPath = resolveVaultStylesPath(files);
  const vaultFile = files.find(
    (f) =>
      String(f.relativePath || f.name).replace(/\\/g, '/').toLowerCase() ===
      stylesPath.toLowerCase()
  );
  if (vaultFile && vaultFile.content) {
    const parsed = parseStylesYaml(vaultFile.content);
    if (parsed.length > 0) {
      return { presets: parsed, source: 'vault', stylesPath };
    }
  }

  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(WRITR_STYLE_PRESETS_STORAGE_KEY);
      if (raw) {
        const list = JSON.parse(raw) as Partial<WritrStylePreset>[];
        if (Array.isArray(list) && list.length > 0) {
          return {
            presets: list.map((p) => normalizeStylePreset(p)),
            source: 'localStorage',
            stylesPath,
          };
        }
      }
    }
  } catch {
    // Fallback to defaults
  }

  return {
    presets: DEFAULT_STYLE_PRESETS.map((p) => ({ ...p })),
    source: 'default',
    stylesPath,
  };
}

export async function saveStylePresetsAtomic(
  files: PickedVaultFile[],
  presets: readonly WritrStylePreset[],
  options?: {
    stylesPath?: string;
    dirHandle?: FsaDirectoryHandleLike | null;
    hasVaultMounted?: boolean;
  }
): Promise<{
  savedLocal: boolean;
  savedVault: boolean;
  stylesPath: string;
  bakPath: string | null;
  nextFiles: PickedVaultFile[];
}> {
  const stylesPath = options?.stylesPath ?? resolveVaultStylesPath(files);
  const savedLocal = saveStylePresetsLocal(presets);
  const shouldPersistVault = Boolean(
    options?.hasVaultMounted ||
      files.length > 0 ||
      options?.dirHandle ||
      getLastDirectoryHandle()
  );

  if (!shouldPersistVault) {
    return {
      savedLocal,
      savedVault: false,
      stylesPath,
      bakPath: null,
      nextFiles: files,
    };
  }

  const yaml = stringifyStylesYaml(presets);
  const write = await atomicUpsertVaultFile(files, stylesPath, yaml, {
    dirHandle: options?.dirHandle,
    event: 'onDocumentSaved',
    reason: 'writr_styles_save',
  });

  return {
    savedLocal,
    savedVault: true,
    stylesPath: write.path,
    bakPath: write.bakPath,
    nextFiles: write.nextFiles,
  };
}

export function resolveStylePresetFontFamily(
  fontFamilyKey: string,
  customFontFamily?: string | null
): string {
  if (fontFamilyKey === 'custom' && customFontFamily) {
    return `'${customFontFamily.replace(/'/g, '')}', ${LOCAL_FONT_PACKS[0].cssFamily}`;
  }
  const match = LOCAL_FONT_PACKS.find((p) => p.id === fontFamilyKey);
  if (match) return match.cssFamily;
  return fontFamilyKey || LOCAL_FONT_PACKS[0].cssFamily;
}

export function resolveStylePresetCss(
  preset: WritrStylePreset,
  customFontFamily?: string | null
): Record<string, string | number> {
  const style: Record<string, string | number> = {
    fontFamily: resolveStylePresetFontFamily(preset.fontFamily, customFontFamily),
    fontSize: `${preset.fontSize}${preset.fontSizeUnit}`,
    lineHeight: preset.lineHeight,
    marginTop: `${preset.marginTopPx}px`,
    marginBottom: `${preset.marginBottomPx}px`,
    paddingLeft: `${preset.indentLeft}${preset.indentUnit}`,
    paddingRight: `${preset.indentRight}${preset.indentUnit}`,
    textIndent: `${preset.firstLineIndent}${preset.indentUnit}`,
  };
  if (preset.textColor) style.color = preset.textColor;
  if (preset.highlightColor) style.backgroundColor = preset.highlightColor;
  return style;
}

/* -------------------------------------------------------------------------- */
/*  6. Non-Destructive Style Markers & Styled Preview Parser                  */
/* -------------------------------------------------------------------------- */

const STYLE_OPEN_RE = /<!--\s*anymd:style\s+id="([^"]+)"\s*-->/g;
const STYLE_PAIR_RE = /<!--\s*anymd:style\s+id="([^"]+)"\s*-->([\s\S]*?)<!--\s*\/anymd:style\s*-->/g;

export interface StyledPreviewSegment {
  kind: 'plain' | 'styled';
  text: string;
  presetId?: string;
  preset?: WritrStylePreset;
  isBlock: boolean;
}

export function applyStylePresetToRange(
  text: string,
  start: number,
  end: number,
  presetId: string
): { nextText: string; nextSelectionStart: number; nextSelectionEnd: number } {
  const src = String(text ?? '');
  const s = Math.max(0, Math.min(src.length, start));
  const e = Math.max(s, Math.min(src.length, end));
  const safeId = slugifyStyleId(presetId);
  const openTag = `<!-- anymd:style id="${safeId}" -->`;
  const closeTag = '<!-- /anymd:style -->';
  const selected = src.slice(s, e);

  // If the selected range is already wrapped cleanly, replace the marker id instead of nesting
  const beforeSlice = src.slice(0, s);
  const afterSlice = src.slice(e);
  const openBeforeMatch = /<!--\s*anymd:style\s+id="([^"]+)"\s*-->$/.exec(beforeSlice);
  const closeAfterMatch = /^<!--\s*\/anymd:style\s*-->/.exec(afterSlice);
  if (openBeforeMatch && closeAfterMatch) {
    const newBefore = beforeSlice.slice(0, openBeforeMatch.index) + openTag;
    const newText = `${newBefore}${selected}${afterSlice}`;
    return {
      nextText: newText,
      nextSelectionStart: newBefore.length,
      nextSelectionEnd: newBefore.length + selected.length,
    };
  }

  // If selection itself starts with open tag and ends with close tag, swap the id
  const innerWrapMatch = /^<!--\s*anymd:style\s+id="([^"]+)"\s*-->([\s\S]*?)<!--\s*\/anymd:style\s*-->$/.exec(
    selected
  );
  if (innerWrapMatch) {
    const replacement = `${openTag}${innerWrapMatch[2]}${closeTag}`;
    return {
      nextText: `${beforeSlice}${replacement}${afterSlice}`,
      nextSelectionStart: s,
      nextSelectionEnd: s + replacement.length,
    };
  }

  const wrapped = `${openTag}${selected}${closeTag}`;
  return {
    nextText: `${beforeSlice}${wrapped}${afterSlice}`,
    nextSelectionStart: s + openTag.length,
    nextSelectionEnd: s + openTag.length + selected.length,
  };
}

export function clearStyleMarkersInRange(
  text: string,
  start: number,
  end: number
): { nextText: string; nextSelectionStart: number; nextSelectionEnd: number } {
  const src = String(text ?? '');
  const s = Math.max(0, Math.min(src.length, start));
  const e = Math.max(s, Math.min(src.length, end));
  let before = src.slice(0, s);
  const middle = src.slice(s, e);
  let after = src.slice(e);

  const openBefore = /<!--\s*anymd:style\s+id="([^"]+)"\s*-->$/.exec(before);
  const closeAfter = /^<!--\s*\/anymd:style\s*-->/.exec(after);
  if (openBefore && closeAfter) {
    before = before.slice(0, openBefore.index);
    after = after.slice(closeAfter[0].length);
  }

  const cleanedMiddle = stripStyleMarkers(middle);
  return {
    nextText: `${before}${cleanedMiddle}${after}`,
    nextSelectionStart: before.length,
    nextSelectionEnd: before.length + cleanedMiddle.length,
  };
}

export function parseStyledPreviewBlocks(
  markdown: string,
  presets: readonly WritrStylePreset[]
): StyledPreviewSegment[] {
  const src = stripDocTabMarkers(markdown);
  if (!src) return [];
  const byId = new Map<string, WritrStylePreset>(presets.map((p) => [p.id, p]));
  const out: StyledPreviewSegment[] = [];
  let cursor = 0;

  STYLE_PAIR_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = STYLE_PAIR_RE.exec(src)) !== null) {
    if (m.index > cursor) {
      out.push({
        kind: 'plain',
        text: src.slice(cursor, m.index),
        isBlock: true,
      });
    }
    const presetId = m[1];
    const body = m[2];
    const charBefore = m.index > 0 ? src[m.index - 1] : '\n';
    const charAfter = m.index + m[0].length < src.length ? src[m.index + m[0].length] : '\n';
    const isBlock =
      body.includes('\n') || (charBefore === '\n' && (charAfter === '\n' || charAfter === '\r'));
    out.push({
      kind: 'styled',
      text: body,
      presetId,
      preset: byId.get(presetId),
      isBlock,
    });
    cursor = m.index + m[0].length;
  }

  if (cursor < src.length) {
    out.push({
      kind: 'plain',
      text: src.slice(cursor).replace(STYLE_OPEN_RE, ''),
      isBlock: true,
    });
  }

  return out;
}

/* -------------------------------------------------------------------------- */
/*  7. YAML Frontmatter Guard & Selection Formatting Popover Helper           */
/* -------------------------------------------------------------------------- */

export function getYamlFrontmatterRange(
  markdown: string
): { start: number; end: number } | null {
  const src = String(markdown ?? '');
  const m = /^\uFEFF?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/.exec(src);
  if (!m) return null;
  return { start: 0, end: m[0].length };
}

export function selectionOverlapsYamlFrontmatter(
  markdown: string,
  start: number,
  end: number
): boolean {
  const fm = getYamlFrontmatterRange(markdown);
  if (!fm) return false;
  const s = Math.max(0, Math.min(start, end));
  const e = Math.max(s, Math.max(start, end));
  if (s === e) {
    return s < fm.end;
  }
  return s < fm.end && e > fm.start;
}

export type SelectionFormatAction =
  | 'bold'
  | 'italic'
  | 'h2'
  | 'quote'
  | 'link'
  | 'note'
  | { kind: 'style'; presetId: string }
  | { kind: 'clear_style' };

export function applySelectionFormatAction(
  markdown: string,
  start: number,
  end: number,
  action: SelectionFormatAction,
  options?: { allowFrontmatter?: boolean }
): {
  ok: boolean;
  blockedByFrontmatter: boolean;
  warning?: string;
  nextText: string;
  nextSelectionStart: number;
  nextSelectionEnd: number;
} {
  const src = String(markdown ?? '');
  const s = Math.max(0, Math.min(src.length, start));
  const e = Math.max(s, Math.min(src.length, end));

  if (!options?.allowFrontmatter && selectionOverlapsYamlFrontmatter(src, s, e)) {
    return {
      ok: false,
      blockedByFrontmatter: true,
      warning: 'Selection overlaps YAML frontmatter (--- ... ---). Formatting skipped to keep YAML valid.',
      nextText: src,
      nextSelectionStart: s,
      nextSelectionEnd: e,
    };
  }

  if (typeof action === 'object') {
    const res =
      action.kind === 'style'
        ? applyStylePresetToRange(src, s, e, action.presetId)
        : clearStyleMarkersInRange(src, s, e);
    return { ok: true, blockedByFrontmatter: false, ...res };
  }

  if (action === 'link') {
    const selected = src.slice(s, e) || 'label';
    const url = 'https://';
    const replacement = `[${selected}](${url})`;
    return {
      ok: true,
      blockedByFrontmatter: false,
      nextText: `${src.slice(0, s)}${replacement}${src.slice(e)}`,
      nextSelectionStart: s + selected.length + 3,
      nextSelectionEnd: s + replacement.length - 1,
    };
  }

  if (action === 'note') {
    const selected = src.slice(s, e) || 'note';
    const replacement = `{[${selected}]}`;
    return {
      ok: true,
      blockedByFrontmatter: false,
      nextText: `${src.slice(0, s)}${replacement}${src.slice(e)}`,
      nextSelectionStart: s + 2,
      nextSelectionEnd: s + 2 + selected.length,
    };
  }

  const fmt = applyMarkdownFormat(src, s, e, action);
  return { ok: true, blockedByFrontmatter: false, ...fmt };
}

/* -------------------------------------------------------------------------- */
/*  8. Markdown Pipe Table Generator & Block Insertion Helper                 */
/* -------------------------------------------------------------------------- */

export type TableColumnAlign = 'left' | 'center' | 'right';

export interface MarkdownTableOptions {
  rows: number;
  cols: number;
  includeHeader?: boolean;
  align?: TableColumnAlign | TableColumnAlign[];
  headers?: string[];
  cells?: string[][];
}

function escapeTableCellPipe(raw: string): string {
  return String(raw ?? '')
    .replace(/\r?\n+/g, ' ')
    .replace(/(?<!\\)\|/g, '\\|')
    .trim();
}

export function generateMarkdownTable(options: MarkdownTableOptions): string {
  const cols = Math.max(1, Math.min(12, Math.floor(options.cols || 1)));
  const rows = Math.max(1, Math.min(50, Math.floor(options.rows || 1)));
  const includeHeader = options.includeHeader ?? true;

  const sepFor = (idx: number): string => {
    const a = Array.isArray(options.align) ? options.align[idx] ?? 'left' : options.align ?? 'left';
    if (a === 'center') return ':---:';
    if (a === 'right') return '---:';
    return ':---';
  };

  const headerCells = Array.from({ length: cols }, (_, c) =>
    escapeTableCellPipe(
      options.headers?.[c] !== undefined ? options.headers[c] : includeHeader ? `Column ${c + 1}` : ''
    )
  );
  const sepCells = Array.from({ length: cols }, (_, c) => sepFor(c));

  const dataRowCount = includeHeader ? rows : Math.max(1, rows);
  const dataLines: string[] = [];
  for (let r = 0; r < dataRowCount; r++) {
    const lineCells = Array.from({ length: cols }, (_, c) =>
      escapeTableCellPipe(options.cells?.[r]?.[c] ?? `Cell ${r + 1},${c + 1}`)
    );
    dataLines.push(`| ${lineCells.join(' | ')} |`);
  }

  return [
    `| ${headerCells.join(' | ')} |`,
    `| ${sepCells.join(' | ')} |`,
    ...dataLines,
  ].join('\n');
}

export function insertBlockAtCursor(
  markdown: string,
  start: number,
  end: number,
  blockText: string
): { nextText: string; caretOffset: number } {
  const src = String(markdown ?? '');
  const s = Math.max(0, Math.min(src.length, start));
  const e = Math.max(s, Math.min(src.length, end));
  const before = src.slice(0, s);
  const after = src.slice(e);
  const lead = before.length === 0 ? '' : before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
  const trail = after.length === 0 ? '\n' : after.startsWith('\n\n') ? '' : after.startsWith('\n') ? '\n' : '\n\n';
  const nextText = `${before}${lead}${blockText}${trail}${after}`;
  return {
    nextText,
    caretOffset: before.length + lead.length + blockText.length,
  };
}
