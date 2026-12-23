/**
 * Google Docs–Like Editor Surface, Themes & Local Font Pack (`src/extensions/editorSurface.ts`)
 *
 * Pure CSS/SVG surface system with ZERO external CDNs and ZERO heavy image assets.
 * Supports local OS font packs plus optional user-supplied `.woff2`/`.ttf`/`.otf` fonts
 * loaded offline via the browser `FontFace` API.
 */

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

export interface EditorSurfaceConfig {
  theme: SurfaceThemeId;
  fontPack: LocalFontPackId;
  pageWidth: PageWidthId;
  fontSizePx: number;
  lineHeight: 1.5 | 1.7 | 1.95;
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
  { id: 'kawaii-brutalist', label: 'Kawaii Brutalist', description: 'Hard offset shadows, 0px corners, indigo & gold' },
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

export function loadSurfaceConfig(): EditorSurfaceConfig {
  try {
    if (typeof localStorage === 'undefined') return DEFAULT_SURFACE_CONFIG;
    const raw = localStorage.getItem(EDITOR_SURFACE_STORAGE_KEY);
    if (!raw) return DEFAULT_SURFACE_CONFIG;
    const parsed = JSON.parse(raw) as Partial<EditorSurfaceConfig>;
    return {
      ...DEFAULT_SURFACE_CONFIG,
      ...parsed,
      fontSizePx: Math.min(22, Math.max(14, Number(parsed.fontSizePx ?? 16))),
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
    const cleanName = file.name.replace(/\.[^.]+$/, '').replace(/[^A-Za-z0-9 _-]/g, '').trim() || 'LocalCustomFont';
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
