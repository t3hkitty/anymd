/**
 * Google Docs–Like Editor Surface, Themes, Local Font Pack, Highlighting,
 * Formatting, Nested Doc Tabs & Live Metrics (`src/extensions/editorSurface.ts`)
 *
 * Pure CSS/SVG surface system with ZERO external CDNs and ZERO heavy image assets.
 * Supports local OS font packs plus optional user-supplied `.woff2`/`.ttf`/`.otf` fonts
 * loaded offline via the browser `FontFace` API.
 */

import { parseScrollScript, type ScrollEntity } from './scrollScript';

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
  | 'cmd';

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

export function computeDocumentMetrics(markdown: string): DocumentMetrics {
  const clean = stripDocTabMarkers(markdown);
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
