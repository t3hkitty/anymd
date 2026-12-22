export const BUJO_BUNDLE_ID: 'bundle_pretentious_bujo';
export const LEGACY_BUJO_PLUGIN_ID: 'plugin-pretentious-leather-journal';
export const PATTERN_LEATHERBOUND_STENCIL: 'pattern_leatherbound_stencil';
export const STENCIL_MASK_MODES: readonly ['marker_scribble', 'vector_bounds'];

export type StencilMaskMode = 'marker_scribble' | 'vector_bounds';

export interface JournalLayoutPaths {
  readonly root: string;
  readonly stickers: string;
  readonly stickerMasters: string;
  readonly stickerVectors: string;
  readonly stickerThumbs: string;
  readonly stencils: string;
  readonly pages: string;
}

export const JOURNAL_LAYOUT: Readonly<JournalLayoutPaths>;
export const KNOWN_BUJO_VARIABLES: readonly string[];

export interface StencilBounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface StencilPlaceholderSlot {
  key: string;
  label: string;
  hint: string;
  mode: 'inline' | 'block';
  bounds: StencilBounds;
  resolvedHint?: string;
}

export interface BujoStencilDefinition {
  type: string;
  id: string;
  title: string;
  pattern_id: string;
  mask_mode: StencilMaskMode;
  svg: string;
  canvas: { width: number; height: number };
  variables: Record<string, string | number | boolean | null>;
  placeholders: StencilPlaceholderSlot[];
}

export interface ParsedBujoPlaceholder {
  id: string;
  key: string;
  rawToken: string;
  rawHint: string;
  resolvedHint: string;
  displayMode: 'inline' | 'block';
  lineIndex: number;
  columnStart: number;
  columnEnd: number;
  startOffset: number;
  endOffset: number;
  bounds: StencilBounds | null;
  stencilPlaceholder: StencilPlaceholderSlot | null;
}

export interface BujoStickerFileLike {
  name: string;
  relativePath: string;
  content?: string;
  previewUrl?: string;
}

export interface JournalStickerFamily {
  stem: string;
  title: string;
  status: string;
  sidecarPath: string;
  renditions: {
    source_master: string;
    vector_master: string;
    excalidraw_lib: string;
    web_preview: string;
  };
  pills: string[];
  thumbnailUrl: string;
}

export interface ExcalidrawLibrary {
  type: 'excalidrawlib';
  version: 2;
  source: string;
  libraryItems: Array<{
    id: string;
    status: 'published';
    created: number;
    name: string;
    elements: Array<Record<string, unknown>>;
  }>;
}

export interface JournalRcloneSyncConfig {
  direction: 'push' | 'pull' | 'bisync';
  localJournalDir: string;
  remote: string;
  remoteSubpath: string;
  remoteTarget: string;
  command: string;
  rcRequest: {
    endpoint: string;
    body: {
      srcFs: string;
      dstFs: string;
      createEmptySrcDirs: boolean;
    };
  };
}

export function normalizeAssetStem(raw: string): string;
export function slugifyBujoSlug(raw: string, fallback?: string): string;
export function formatBujoSerial(date?: Date): string;

export function buildBujoPagePaths(options?: {
  serial?: string;
  slug?: string;
  date?: Date;
  root?: string;
}): {
  serial: string;
  slug: string;
  pagePath: string;
  sidecarPath: string;
};

export function buildStickerAssetPaths(options?: {
  stem?: string;
  thumbExt?: string;
  masterExt?: string;
  vectorExt?: string;
  root?: string;
}): {
  stem: string;
  sidecarPath: string;
  sourceMaster: string;
  vectorMaster: string;
  excalidrawLib: string;
  webPreview: string;
};

export function buildStencilPaths(options?: {
  stem?: string;
  root?: string;
}): {
  stem: string;
  svgPath: string;
  yamlPath: string;
};

export function buildDefaultBujoVariables(
  overrides?: Record<string, string | number | boolean | Date | null | undefined>
): Record<string, string>;

export function interpolateBujoVariables(
  text: string,
  variables?: Record<string, string | number | boolean | null | undefined>,
  options?: { scope?: 'hint' | 'stencil' | 'body' }
): string;

export function parseBujoPlaceholders(
  markdown: string,
  options?: {
    variables?: Record<string, string | number | boolean | Date | null | undefined>;
    stencil?: Partial<BujoStencilDefinition> | null;
  }
): {
  placeholders: ParsedBujoPlaceholder[];
  lines: string[];
};

export function bindPlaceholdersToStencil(
  parsedPlaceholders: ParsedBujoPlaceholder[] | { placeholders: ParsedBujoPlaceholder[] },
  stencil: Partial<BujoStencilDefinition> | null | undefined,
  variables?: Record<string, string | number | boolean | Date | null | undefined>
): {
  pattern_id: string;
  mask_mode: StencilMaskMode;
  canvas: { width: number; height: number };
  matched: ParsedBujoPlaceholder[];
  unmatchedStencilSlots: StencilPlaceholderSlot[];
};

export function materializeBujoPlaceholders(
  markdown: string,
  values?: Record<string, string | number | boolean | null | undefined>,
  variables?: Record<string, string | number | boolean | Date | null | undefined>
): string;

export function assertPlainTextBujoContent(content: string): boolean;

export function createBujoPageDocument(options?: {
  title?: string;
  slug?: string;
  serial?: string;
  date?: Date;
  mood?: string;
  stencilId?: string;
  stencilPath?: string;
  patternId?: string;
  body?: string;
  values?: Record<string, string>;
  stickers?: string[];
  tags?: string[];
  root?: string;
}): {
  serial: string;
  slug: string;
  pagePath: string;
  sidecarPath: string;
  pageContent: string;
  sidecarContent: string;
};

export function parseStencilYaml(yamlText: string): BujoStencilDefinition;
export function stringifyStencilYaml(stencil: Partial<BujoStencilDefinition>): string;
export function extractStencilBoundsFromSvg(
  svgText: string,
  maskMode?: StencilMaskMode
): StencilPlaceholderSlot[];

export function normalizeRnoteSvgForExcalidraw(
  svgText: string,
  options?: { stripBackground?: boolean }
): {
  svg: string;
  width: number;
  height: number;
  viewBox: string;
  elementCount: number;
};

export function buildExcalidrawLibraryFromSvg(
  svgText: string,
  options?: { stem?: string; name?: string; created?: number; stripBackground?: boolean }
): ExcalidrawLibrary;

export function buildStickerArtAssetSidecar(options: {
  stem: string;
  title?: string;
  sourceMaster?: string;
  vectorMaster?: string;
  excalidrawLib?: string;
  webPreview?: string;
  tags?: string[];
  status?: string;
  thumbExt?: string;
  root?: string;
}): string;

export function resolveJournalStickerThumbnails(
  files: BujoStickerFileLike[],
  options?: { rcloneRemote?: string; rcBase?: string }
): JournalStickerFamily[];

export function resolveFileExplorerThumbnail(
  file: BujoStickerFileLike | null | undefined,
  allFiles?: BujoStickerFileLike[],
  options?: { rcloneRemote?: string; rcBase?: string }
): string | null;

export function buildJournalRcloneSyncConfig(options?: {
  remote?: string;
  remoteSubpath?: string;
  localJournalDir?: string;
  direction?: 'push' | 'pull' | 'bisync';
}): JournalRcloneSyncConfig;

export interface PretentiousBujoBundleApi {
  readonly id: typeof BUJO_BUNDLE_ID;
  readonly legacyPluginId: typeof LEGACY_BUJO_PLUGIN_ID;
  readonly patternId: typeof PATTERN_LEATHERBOUND_STENCIL;
  readonly maskModes: typeof STENCIL_MASK_MODES;
  readonly layout: typeof JOURNAL_LAYOUT;
  readonly knownVariables: typeof KNOWN_BUJO_VARIABLES;
  normalizeAssetStem: typeof normalizeAssetStem;
  slugifyBujoSlug: typeof slugifyBujoSlug;
  formatBujoSerial: typeof formatBujoSerial;
  buildBujoPagePaths: typeof buildBujoPagePaths;
  buildStickerAssetPaths: typeof buildStickerAssetPaths;
  buildStencilPaths: typeof buildStencilPaths;
  buildDefaultBujoVariables: typeof buildDefaultBujoVariables;
  interpolateBujoVariables: typeof interpolateBujoVariables;
  parseBujoPlaceholders: typeof parseBujoPlaceholders;
  bindPlaceholdersToStencil: typeof bindPlaceholdersToStencil;
  materializeBujoPlaceholders: typeof materializeBujoPlaceholders;
  assertPlainTextBujoContent: typeof assertPlainTextBujoContent;
  createBujoPageDocument: typeof createBujoPageDocument;
  parseStencilYaml: typeof parseStencilYaml;
  stringifyStencilYaml: typeof stringifyStencilYaml;
  extractStencilBoundsFromSvg: typeof extractStencilBoundsFromSvg;
  normalizeRnoteSvgForExcalidraw: typeof normalizeRnoteSvgForExcalidraw;
  buildExcalidrawLibraryFromSvg: typeof buildExcalidrawLibraryFromSvg;
  buildStickerArtAssetSidecar: typeof buildStickerArtAssetSidecar;
  resolveJournalStickerThumbnails: typeof resolveJournalStickerThumbnails;
  resolveFileExplorerThumbnail: typeof resolveFileExplorerThumbnail;
  buildJournalRcloneSyncConfig: typeof buildJournalRcloneSyncConfig;
}

export const bundle_pretentious_bujo: Readonly<PretentiousBujoBundleApi>;
export const PretentiousBujoBundle: Readonly<PretentiousBujoBundleApi>;
export default bundle_pretentious_bujo;
