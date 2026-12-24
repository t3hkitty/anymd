/**
 * Excalidraw Layout Board Core (`src/extensions/excalidrawBoardCore.ts`)
 *
 * Strictly scoped as a client-side layout & diagramming board (MS Publisher counter):
 * flyers, page mockups, plot boards, structured shapes, frames, arrows, and text.
 * ZERO freehand/stylus drawing-input hooks (freehand ink belongs to Rnote Bridge).
 */

export type LayoutElementType = 'rectangle' | 'ellipse' | 'diamond' | 'text' | 'arrow' | 'frame';

export type BoardPagePresetId = 'letter' | 'a4' | 'flyer' | 'plot_board';

export interface BoardPagePreset {
  id: BoardPagePresetId;
  label: string;
  width: number;
  height: number;
}

export const BOARD_PAGE_PRESETS: readonly BoardPagePreset[] = [
  { id: 'letter', label: 'US Letter (816×1056)', width: 816, height: 1056 },
  { id: 'a4', label: 'A4 Page (794×1123)', width: 794, height: 1123 },
  { id: 'flyer', label: 'Flyer (800×1000)', width: 800, height: 1000 },
  { id: 'plot_board', label: 'Plot Board (1200×760)', width: 1200, height: 760 },
];

export interface LayoutElement {
  id: string;
  type: LayoutElementType;
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  strokeColor: string;
  backgroundColor: string;
  strokeWidth: number;
  fontSize: number;
  opacity: number;
  label?: string;
}

export interface LayoutBoardScene {
  title: string;
  slug: string;
  preset: BoardPagePresetId;
  width: number;
  height: number;
  backgroundColor: string;
  elements: LayoutElement[];
}

export interface SerializedExcalidrawFile {
  type: 'excalidraw';
  version: 2;
  source: string;
  elements: Array<Record<string, unknown>>;
  appState: {
    viewBackgroundColor: string;
    gridSize: number;
    pagePreset: BoardPagePresetId;
    title: string;
  };
  files: Record<string, unknown>;
}

export function slugifyLayoutName(raw: string): string {
  const clean = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return clean || 'untitled-layout';
}

export function getPresetDimensions(presetId: BoardPagePresetId): BoardPagePreset {
  return BOARD_PAGE_PRESETS.find((p) => p.id === presetId) ?? BOARD_PAGE_PRESETS[0];
}

export function createDefaultLayoutScene(
  presetId: BoardPagePresetId = 'flyer',
  title = 'Story Layout Board'
): LayoutBoardScene {
  const preset = getPresetDimensions(presetId);
  return {
    title,
    slug: slugifyLayoutName(title),
    preset: preset.id,
    width: preset.width,
    height: preset.height,
    backgroundColor: '#FFFBEB',
    elements: [
      {
        id: 'el_frame_header',
        type: 'frame',
        x: 32,
        y: 32,
        width: preset.width - 64,
        height: 112,
        text: title,
        strokeColor: '#000000',
        backgroundColor: '#E6E6FA',
        strokeWidth: 2,
        fontSize: 24,
        opacity: 100,
        label: 'Header Band',
      },
      {
        id: 'el_box_1',
        type: 'rectangle',
        x: 32,
        y: 176,
        width: Math.round((preset.width - 88) / 2),
        height: 220,
        text: 'Act I — Setup / Hook',
        strokeColor: '#2E1A47',
        backgroundColor: '#FFFFFF',
        strokeWidth: 2,
        fontSize: 16,
        opacity: 100,
      },
      {
        id: 'el_box_2',
        type: 'rectangle',
        x: 56 + Math.round((preset.width - 88) / 2),
        y: 176,
        width: Math.round((preset.width - 88) / 2),
        height: 220,
        text: 'Act II — Turn / Complication',
        strokeColor: '#2E1A47',
        backgroundColor: '#FFFFFF',
        strokeWidth: 2,
        fontSize: 16,
        opacity: 100,
      },
    ],
  };
}

export function createLayoutElement(
  type: LayoutElementType,
  overrides: Partial<LayoutElement> = {}
): LayoutElement {
  const id = overrides.id || `el_${type}_${Date.now().toString(36)}_${Math.random().toString(16).slice(2, 6)}`;
  return {
    id,
    type,
    x: overrides.x ?? 64,
    y: overrides.y ?? 64,
    width: overrides.width ?? (type === 'arrow' ? 160 : type === 'text' ? 220 : 180),
    height: overrides.height ?? (type === 'arrow' ? 40 : type === 'text' ? 48 : 110),
    text: overrides.text ?? (type === 'text' ? 'Headline / Caption' : type === 'frame' ? 'Section Frame' : ''),
    strokeColor: overrides.strokeColor ?? '#000000',
    backgroundColor:
      overrides.backgroundColor ??
      (type === 'text' || type === 'arrow' ? 'transparent' : '#E6E6FA'),
    strokeWidth: overrides.strokeWidth ?? 2,
    fontSize: overrides.fontSize ?? 16,
    opacity: overrides.opacity ?? 100,
    label: overrides.label,
  };
}

export function serializeExcalidrawScene(scene: LayoutBoardScene): SerializedExcalidrawFile {
  const now = Date.now();
  const elements = scene.elements.map((el, idx) => {
    const base: Record<string, unknown> = {
      id: el.id,
      type: el.type,
      x: el.x,
      y: el.y,
      width: el.width,
      height: el.height,
      angle: 0,
      strokeColor: el.strokeColor,
      backgroundColor: el.backgroundColor,
      fillStyle: 'solid',
      strokeWidth: el.strokeWidth,
      strokeStyle: 'solid',
      roughness: 0,
      opacity: el.opacity,
      groupIds: [],
      frameId: null,
      seed: idx + 1,
      version: 1,
      versionNonce: idx + 101,
      isDeleted: false,
      boundElements: null,
      updated: now,
      link: null,
      locked: false,
    };
    if (el.type === 'text') {
      base.text = el.text;
      base.fontSize = el.fontSize;
      base.fontFamily = 2;
      base.textAlign = 'left';
      base.verticalAlign = 'top';
    } else if (el.type === 'arrow') {
      base.points = [
        [0, 0],
        [el.width, el.height],
      ];
      base.endArrowhead = 'arrow';
      base.startArrowhead = null;
    } else if (el.type === 'frame') {
      base.name = el.label || el.text || 'Frame';
    } else if (el.text) {
      base.label = el.text;
    }
    return base;
  });

  return {
    type: 'excalidraw',
    version: 2,
    source: 'anymd-excalidraw-layout-board',
    elements,
    appState: {
      viewBackgroundColor: scene.backgroundColor,
      gridSize: 16,
      pagePreset: scene.preset,
      title: scene.title,
    },
    files: {},
  };
}

function escapeXml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function exportExcalidrawSceneToSvg(scene: LayoutBoardScene): string {
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${scene.width}" height="${scene.height}" viewBox="0 0 ${scene.width} ${scene.height}">`,
    `  <defs>`,
    `    <marker id="anymd-arrow" markerWidth="10" markerHeight="10" refX="8" refY="3" orient="auto">`,
    `      <path d="M0,0 L0,6 L9,3 z" fill="#000000" />`,
    `    </marker>`,
    `  </defs>`,
    `  <rect x="0" y="0" width="${scene.width}" height="${scene.height}" fill="${escapeXml(scene.backgroundColor)}" />`,
  ];

  for (const el of scene.elements) {
    const stroke = escapeXml(el.strokeColor);
    const fill = escapeXml(el.backgroundColor === 'transparent' ? 'none' : el.backgroundColor);
    const op = Math.max(0, Math.min(1, el.opacity / 100));
    const cx = el.x + el.width / 2;
    const cy = el.y + el.height / 2;

    if (el.type === 'rectangle' || el.type === 'frame') {
      const dash = el.type === 'frame' ? ' stroke-dasharray="6 4"' : '';
      parts.push(
        `  <rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" fill="${fill}" stroke="${stroke}" stroke-width="${el.strokeWidth}" opacity="${op}"${dash} />`
      );
      if (el.text) {
        parts.push(
          `  <text x="${el.x + 12}" y="${el.y + Math.min(34, el.height / 2 + 6)}" font-family="sans-serif" font-size="${el.fontSize}" fill="#1E1E2E">${escapeXml(el.text)}</text>`
        );
      }
    } else if (el.type === 'ellipse') {
      parts.push(
        `  <ellipse cx="${cx}" cy="${cy}" rx="${el.width / 2}" ry="${el.height / 2}" fill="${fill}" stroke="${stroke}" stroke-width="${el.strokeWidth}" opacity="${op}" />`
      );
      if (el.text) {
        parts.push(
          `  <text x="${cx}" y="${cy + 5}" text-anchor="middle" font-family="sans-serif" font-size="${el.fontSize}" fill="#1E1E2E">${escapeXml(el.text)}</text>`
        );
      }
    } else if (el.type === 'diamond') {
      const pts = `${cx},${el.y} ${el.x + el.width},${cy} ${cx},${el.y + el.height} ${el.x},${cy}`;
      parts.push(
        `  <polygon points="${pts}" fill="${fill}" stroke="${stroke}" stroke-width="${el.strokeWidth}" opacity="${op}" />`
      );
      if (el.text) {
        parts.push(
          `  <text x="${cx}" y="${cy + 5}" text-anchor="middle" font-family="sans-serif" font-size="${el.fontSize}" fill="#1E1E2E">${escapeXml(el.text)}</text>`
        );
      }
    } else if (el.type === 'arrow') {
      parts.push(
        `  <line x1="${el.x}" y1="${el.y}" x2="${el.x + el.width}" y2="${el.y + el.height}" stroke="${stroke}" stroke-width="${el.strokeWidth}" marker-end="url(#anymd-arrow)" opacity="${op}" />`
      );
    } else if (el.type === 'text') {
      parts.push(
        `  <text x="${el.x}" y="${el.y + el.fontSize}" font-family="sans-serif" font-size="${el.fontSize}" fill="${stroke}" opacity="${op}">${escapeXml(el.text)}</text>`
      );
    }
  }

  parts.push('</svg>');
  return parts.join('\n');
}

export function buildLayoutArtifactPaths(slug: string): {
  excalidrawPath: string;
  svgPath: string;
  pngPath: string;
  metaPath: string;
} {
  const safe = slugifyLayoutName(slug);
  return {
    excalidrawPath: `layouts/${safe}.excalidraw`,
    svgPath: `layouts/${safe}.svg`,
    pngPath: `layouts/${safe}.png`,
    metaPath: `layouts/${safe}.excalidraw.anymd.yaml`,
  };
}

/**
 * Renders SVG markup to a PNG data URL in the browser via an offscreen canvas.
 * Returns null in headless Node environments without canvas/Image support.
 */
export async function exportSvgToPngDataUrl(
  svgText: string,
  width: number,
  height: number
): Promise<string | null> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return null;
  }
  return new Promise((resolve) => {
    const img = new Image();
    const encoded = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgText)}`;
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = encoded;
  });
}

/**
 * Imports structured non-freehand shapes from an `.excalidrawlib` JSON asset.
 * Freehand (`freedraw`) elements are explicitly filtered out to preserve the
 * Excalidraw layout/diagramming boundary (Rnote owns freehand ink).
 */
export function importStructuredElementsFromLibrary(libJson: string): LayoutElement[] {
  const parsed = JSON.parse(libJson) as {
    libraryItems?: Array<{ elements?: Array<Record<string, unknown>> }>;
  };
  const items = Array.isArray(parsed.libraryItems) ? parsed.libraryItems : [];
  const out: LayoutElement[] = [];
  for (const item of items) {
    const els = Array.isArray(item.elements) ? item.elements : [];
    for (const raw of els) {
      const type = String(raw.type || '');
      if (
        type !== 'rectangle' &&
        type !== 'ellipse' &&
        type !== 'diamond' &&
        type !== 'text' &&
        type !== 'arrow' &&
        type !== 'frame'
      ) {
        continue;
      }
      out.push(
        createLayoutElement(type, {
          x: Number(raw.x ?? 48),
          y: Number(raw.y ?? 48),
          width: Math.max(24, Number(raw.width ?? 120)),
          height: Math.max(20, Number(raw.height ?? 80)),
          strokeColor: String(raw.strokeColor || '#000000'),
          backgroundColor: String(raw.backgroundColor || 'transparent'),
          strokeWidth: Math.max(1, Number(raw.strokeWidth ?? 2)),
          text: String(raw.text || raw.label || ''),
        })
      );
    }
  }
  return out;
}
