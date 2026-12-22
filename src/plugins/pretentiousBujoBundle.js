/**
 * Pretentious Bujo Bundle (`bundle_pretentious_bujo`)
 *
 * Flat-file Rnote -> Excalidraw -> AnyMD bullet-journal pipeline:
 * - Zero SQLite, rclone-safe `journal/` directory conventions
 * - Editable `{[key]}` and `{[key|hint]}` placeholder areas (inline vs block)
 * - LaTeX-safe `$name$` variable interpolation (`$date$`, `$title$`, `$mood$`, etc.)
 * - Reusable `.stencil.yaml` (`type: bujo_stencil`, `pattern_id`, `mask_mode`, `placeholders[].bounds`)
 * - Rnote SVG -> Excalidraw-ready SVG / `.excalidrawlib` normalization
 * - Pillar V `art_asset` rendition sidecars & explorer thumbnail resolution
 * - Live `rclone` sync config targeting `journal/` (zero dry-run modes, zero private IPs)
 */

export const BUJO_BUNDLE_ID = 'bundle_pretentious_bujo';
export const LEGACY_BUJO_PLUGIN_ID = 'plugin-pretentious-leather-journal';
export const PATTERN_LEATHERBOUND_STENCIL = 'pattern_leatherbound_stencil';
export const STENCIL_MASK_MODES = Object.freeze(['marker_scribble', 'vector_bounds']);

export const JOURNAL_LAYOUT = Object.freeze({
  root: 'journal',
  stickers: 'journal/stickers',
  stickerMasters: 'journal/stickers/masters',
  stickerVectors: 'journal/stickers/vectors',
  stickerThumbs: 'journal/stickers/thumbs',
  stencils: 'journal/stencils',
  pages: 'journal/pages',
});

export const KNOWN_BUJO_VARIABLES = Object.freeze([
  'date',
  'title',
  'mood',
  'time',
  'serial',
  'slug',
  'weekday',
  'weather',
  'stencil',
]);

const RENDITION_SUFFIX_RE = /(_thumb|_preview|_print|_300dpi|_web|_export|@2x)$/i;
const PLACEHOLDER_KEY_RE = /^[a-zA-Z0-9_.-]+$/;
const VAR_NAME_RE = /^[a-zA-Z_][a-zA-Z0-9_-]*$/;
const BINARY_DATA_URI_RE = /data:(image|application|audio|video)\/[^;,]+;base64,[A-Za-z0-9+/=]{16,}/i;
const DEFAULT_TIME_ZONE = 'America/Los_Angeles';

function normalizeSlashPath(raw) {
  return String(raw || '')
    .replace(/\\/g, '/')
    .replace(/\/+/g, '/')
    .replace(/^\/+|\/+$/g, '');
}

function getBaseName(filePath) {
  const clean = String(filePath || '').replace(/\\/g, '/');
  const idx = clean.lastIndexOf('/');
  return idx >= 0 ? clean.slice(idx + 1) : clean;
}

function stripExtension(name) {
  const idx = name.lastIndexOf('.');
  return idx > 0 ? name.slice(0, idx) : name;
}

function ensureLeadingDotExt(ext, fallback) {
  const raw = String(ext || fallback || '').trim().toLowerCase();
  if (!raw) return fallback;
  return raw.startsWith('.') ? raw : `.${raw}`;
}

function parseSimpleYamlScalar(raw) {
  const val = String(raw ?? '').trim();
  if (val === '' || val === 'null' || val === '~') return null;
  if (val === 'true') return true;
  if (val === 'false') return false;
  if (
    (val.startsWith('"') && val.endsWith('"') && val.length >= 2) ||
    (val.startsWith("'") && val.endsWith("'") && val.length >= 2)
  ) {
    const inner = val.slice(1, -1);
    return val.startsWith('"')
      ? inner.replace(/\\"/g, '"').replace(/\\\\/g, '\\').replace(/\\n/g, '\n')
      : inner.replace(/''/g, "'");
  }
  if (val.startsWith('[') && val.endsWith(']')) {
    const inner = val.slice(1, -1).trim();
    if (!inner) return [];
    return splitTopLevelComma(inner).map((item) => parseSimpleYamlScalar(item));
  }
  if (/^-?\d+(\.\d+)?$/.test(val)) {
    return Number(val);
  }
  return val;
}

function splitTopLevelComma(text) {
  const out = [];
  let cur = '';
  let quote = null;
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      cur += ch;
      if (ch === quote && text[i - 1] !== '\\') quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
      continue;
    }
    if (ch === '{' || ch === '[') depth++;
    if (ch === '}' || ch === ']') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) {
      out.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  if (cur.trim().length > 0) out.push(cur.trim());
  return out;
}

function parseInlineObject(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return null;
  const inner = trimmed.slice(1, -1).trim();
  if (!inner) return {};
  const obj = {};
  for (const part of splitTopLevelComma(inner)) {
    const colonIdx = part.indexOf(':');
    if (colonIdx <= 0) continue;
    const key = part.slice(0, colonIdx).trim().replace(/^["']|["']$/g, '');
    const value = part.slice(colonIdx + 1).trim();
    obj[key] = parseSimpleYamlScalar(value);
  }
  return obj;
}

function getIndent(line) {
  let n = 0;
  while (n < line.length && line[n] === ' ') n++;
  return n;
}

function parseMinimalFrontmatter(markdown) {
  const text = String(markdown || '');
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return { metadata: {}, body: text };
  const yaml = m[1] || '';
  const body = m[2] || '';
  const lines = yaml.split(/\r?\n/);
  const metadata = {};
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      i++;
      continue;
    }
    const indent = getIndent(line);
    if (indent > 0) {
      i++;
      continue;
    }
    const colonIdx = trimmed.indexOf(':');
    if (colonIdx <= 0) {
      i++;
      continue;
    }
    const key = trimmed.slice(0, colonIdx).trim();
    const rest = trimmed.slice(colonIdx + 1).trim();
    if (rest === '') {
      const nested = {};
      let j = i + 1;
      let sawNested = false;
      while (j < lines.length) {
        const nl = lines[j];
        const nt = nl.trim();
        if (!nt || nt.startsWith('#')) {
          j++;
          continue;
        }
        const ni = getIndent(nl);
        if (ni === 0) break;
        const nc = nt.indexOf(':');
        if (nc > 0) {
          sawNested = true;
          nested[nt.slice(0, nc).trim()] = parseSimpleYamlScalar(nt.slice(nc + 1).trim());
        }
        j++;
      }
      metadata[key] = sawNested ? nested : null;
      i = j;
      continue;
    }
    metadata[key] = parseSimpleYamlScalar(rest);
    i++;
  }
  return { metadata, body };
}

function yamlQuote(value) {
  return JSON.stringify(String(value ?? ''));
}

/**
 * Normalizes an asset filename/stem for Pillar V rendition grouping.
 * Strips directory, extension, and rendition suffixes (`_thumb`, `_preview`, `_print`,
 * `_300dpi`, `_web`, `_export`, `@2x`), returning a lowercase slug-safe stem.
 */
export function normalizeAssetStem(raw) {
  if (!raw || typeof raw !== 'string') return '';
  const base = getBaseName(raw);
  const withoutExt = stripExtension(base);
  const stripped = withoutExt.replace(RENDITION_SUFFIX_RE, '');
  return stripped
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export function slugifyBujoSlug(raw, fallback = 'daily-bujo') {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || fallback;
}

/**
 * Formats a Date into canonical Pacific Time `YYYYMMDD-HHMM`.
 */
export function formatBujoSerial(date = new Date()) {
  const safeDate = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: DEFAULT_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(safeDate);

  const map = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  return `${map.year}${map.month}${map.day}-${map.hour}${map.minute}`;
}

function formatDatePartsPacific(date = new Date()) {
  const safeDate = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: DEFAULT_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'long',
    hourCycle: 'h23',
  }).formatToParts(safeDate);

  const map = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  return {
    date: `${map.year}-${map.month}-${map.day}`,
    time: `${map.hour}:${map.minute}`,
    serial: `${map.year}${map.month}${map.day}-${map.hour}${map.minute}`,
    weekday: map.weekday || '',
  };
}

export function buildBujoPagePaths({ serial, slug, date = new Date(), root = JOURNAL_LAYOUT.root } = {}) {
  const safeRoot = normalizeSlashPath(root) || JOURNAL_LAYOUT.root;
  const resolvedSerial = /^\d{8}-\d{4}(?:-\d+)?$/.test(String(serial || ''))
    ? String(serial)
    : formatBujoSerial(date);
  const resolvedSlug = slugifyBujoSlug(slug, 'bujo-page');
  const pagePath = `${safeRoot}/pages/${resolvedSerial}_${resolvedSlug}.bujo.md`;
  return {
    serial: resolvedSerial,
    slug: resolvedSlug,
    pagePath,
    sidecarPath: `${pagePath}.anymd.yaml`,
  };
}

export function buildStickerAssetPaths({
  stem,
  thumbExt = '.png',
  masterExt = '.rnote',
  vectorExt = '.svg',
  root = JOURNAL_LAYOUT.root,
} = {}) {
  const safeRoot = normalizeSlashPath(root) || JOURNAL_LAYOUT.root;
  const safeStem = normalizeAssetStem(stem) || 'sticker';
  const safeThumbExt = ensureLeadingDotExt(thumbExt, '.png');
  const safeMasterExt = ensureLeadingDotExt(masterExt, '.rnote');
  const safeVectorExt = ensureLeadingDotExt(vectorExt, '.svg');
  return {
    stem: safeStem,
    sidecarPath: `${safeRoot}/stickers/${safeStem}.md`,
    sourceMaster: `${safeRoot}/stickers/masters/${safeStem}${safeMasterExt}`,
    vectorMaster: `${safeRoot}/stickers/vectors/${safeStem}${safeVectorExt}`,
    excalidrawLib: `${safeRoot}/stickers/vectors/${safeStem}.excalidrawlib`,
    webPreview: `${safeRoot}/stickers/thumbs/${safeStem}${safeThumbExt}`,
  };
}

export function buildStencilPaths({ stem, root = JOURNAL_LAYOUT.root } = {}) {
  const safeRoot = normalizeSlashPath(root) || JOURNAL_LAYOUT.root;
  const safeStem = normalizeAssetStem(stem) || 'daily_leatherbound';
  return {
    stem: safeStem,
    svgPath: `${safeRoot}/stencils/${safeStem}.svg`,
    yamlPath: `${safeRoot}/stencils/${safeStem}.stencil.yaml`,
  };
}

/**
 * Builds default `$name$` variables merged with any user-provided overrides.
 */
export function buildDefaultBujoVariables(overrides = {}) {
  const nowParts = formatDatePartsPacific(
    overrides && overrides._now instanceof Date ? overrides._now : new Date()
  );
  const base = {
    date: nowParts.date,
    time: nowParts.time,
    serial: nowParts.serial,
    weekday: nowParts.weekday,
    title: 'Daily Bujo Spread',
    mood: 'focused',
    slug: 'daily-bujo',
    weather: '',
    stencil: 'daily_leatherbound',
  };
  const out = { ...base };
  for (const [k, v] of Object.entries(overrides || {})) {
    if (k === '_now') continue;
    if (v !== undefined && v !== null) {
      out[k] = String(v);
    }
  }
  return out;
}

function isEscapedAt(text, idx) {
  let backslashes = 0;
  let k = idx - 1;
  while (k >= 0 && text[k] === '\\') {
    backslashes++;
    k--;
  }
  return backslashes % 2 === 1;
}

/**
 * Splits markdown into protected code/display-math segments and normal text segments
 * so placeholder and variable parsing never corrupts code or LaTeX display math.
 */
function splitProtectedSegments(text) {
  const src = String(text || '');
  const segments = [];
  let i = 0;
  let bufStart = 0;

  const flushText = (end) => {
    if (end > bufStart) {
      segments.push({ type: 'text', value: src.slice(bufStart, end), start: bufStart, end });
    }
  };

  while (i < src.length) {
    // Fenced code blocks at start of line
    const atLineStart = i === 0 || src[i - 1] === '\n';
    if (atLineStart && (src.startsWith('```', i) || src.startsWith('~~~', i))) {
      const fence = src.slice(i, i + 3);
      flushText(i);
      const newlineAfterOpen = src.indexOf('\n', i + 3);
      let endIdx = src.length;
      if (newlineAfterOpen !== -1) {
        let searchPos = newlineAfterOpen + 1;
        while (searchPos < src.length) {
          const closePos = src.indexOf(fence, searchPos);
          if (closePos === -1) break;
          if (closePos === 0 || src[closePos - 1] === '\n') {
            const lineEnd = src.indexOf('\n', closePos);
            endIdx = lineEnd === -1 ? src.length : lineEnd + 1;
            break;
          }
          searchPos = closePos + 3;
        }
      }
      segments.push({ type: 'protected', kind: 'code_fence', value: src.slice(i, endIdx), start: i, end: endIdx });
      i = endIdx;
      bufStart = i;
      continue;
    }

    // Inline code spans
    if (src[i] === '`' && !isEscapedAt(src, i)) {
      let tickCount = 1;
      while (i + tickCount < src.length && src[i + tickCount] === '`') tickCount++;
      const delimiter = '`'.repeat(tickCount);
      const closePos = src.indexOf(delimiter, i + tickCount);
      if (closePos !== -1) {
        flushText(i);
        const endIdx = closePos + tickCount;
        segments.push({ type: 'protected', kind: 'inline_code', value: src.slice(i, endIdx), start: i, end: endIdx });
        i = endIdx;
        bufStart = i;
        continue;
      }
      i += tickCount;
      continue;
    }

    // Display LaTeX math blocks `$$...$$`
    if (src[i] === '$' && src[i + 1] === '$' && !isEscapedAt(src, i)) {
      let closePos = i + 2;
      let found = -1;
      while (closePos < src.length - 1) {
        if (src[closePos] === '$' && src[closePos + 1] === '$' && !isEscapedAt(src, closePos)) {
          found = closePos;
          break;
        }
        closePos++;
      }
      if (found !== -1) {
        flushText(i);
        const endIdx = found + 2;
        segments.push({ type: 'protected', kind: 'display_math', value: src.slice(i, endIdx), start: i, end: endIdx });
        i = endIdx;
        bufStart = i;
        continue;
      }
      i += 2;
      continue;
    }

    i++;
  }

  flushText(src.length);
  return segments;
}

function interpolateLineDollars(line, vars, scope) {
  let out = '';
  let i = 0;

  while (i < line.length) {
    const ch = line[i];

    // Preserve escaped dollar `\$` verbatim
    if (ch === '\\' && line[i + 1] === '$') {
      out += '\\$';
      i += 2;
      continue;
    }

    if (ch !== '$') {
      out += ch;
      i++;
      continue;
    }

    // Look for closing unescaped `$` on the same line
    let close = -1;
    for (let j = i + 1; j < line.length; j++) {
      if (line[j] === '\\' && line[j + 1] === '$') {
        j++;
        continue;
      }
      if (line[j] === '$') {
        close = j;
        break;
      }
    }

    if (close === -1) {
      out += '$';
      i++;
      continue;
    }

    const inner = line.slice(i + 1, close);

    // Currency or unclosed prose dollar (e.g. "$5 for $date$"): emit leading `$` literally
    if (inner.length === 0 || /^\s/.test(inner) || /\s$/.test(inner)) {
      out += '$';
      i++;
      continue;
    }

    // Inline LaTeX math span containing operators, commands, spaces, etc.: preserve verbatim
    if (!VAR_NAME_RE.test(inner)) {
      out += line.slice(i, close + 1);
      i = close + 1;
      continue;
    }

    // Pure identifier: check scope rule to avoid colliding with single-letter math like `$x$`
    const hasVar = Object.prototype.hasOwnProperty.call(vars, inner) && vars[inner] != null;
    if (scope === 'hint' || scope === 'stencil') {
      out += hasVar ? String(vars[inner]) : line.slice(i, close + 1);
    } else {
      out += inner.length >= 2 && hasVar ? String(vars[inner]) : line.slice(i, close + 1);
    }
    i = close + 1;
  }

  return out;
}

/**
 * Interpolates `$name$` variables (`$date$`, `$title$`, `$mood$`, custom keys) without
 * colliding with LaTeX display math (`$$...$$`), inline math (`$x + y = z$`, `$\alpha^2$`),
 * single-letter math vars in body scope (`$x$`), currency (`$5`), escaped dollars (`\$`),
 * or code blocks/spans.
 */
export function interpolateBujoVariables(text, variables = {}, options = {}) {
  const src = String(text ?? '');
  if (!src || !src.includes('$')) return src;
  const scope = options.scope === 'hint' || options.scope === 'stencil' ? options.scope : 'body';
  const vars = variables && typeof variables === 'object' ? variables : {};

  const segments = splitProtectedSegments(src);
  return segments
    .map((seg) => {
      if (seg.type === 'protected') return seg.value;
      return seg.value
        .split('\n')
        .map((line) => interpolateLineDollars(line, vars, scope))
        .join('\n');
    })
    .join('');
}

function buildLineStarts(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\n') starts.push(i + 1);
  }
  return starts;
}

function locateLine(lineStarts, lines, offset) {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lineStarts[mid] <= offset) {
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  const lineIndex = Math.max(0, hi);
  const lineStart = lineStarts[lineIndex];
  return {
    lineIndex,
    lineStart,
    columnStart: offset - lineStart,
    lineText: (lines[lineIndex] ?? '').replace(/\r$/, ''),
  };
}

/**
 * Parses `{[key]}` and `{[key|hint]}` editable placeholder areas from Bujo markdown.
 * Inline when embedded in prose/list items; block (full-width textarea) when standalone on a line.
 */
export function parseBujoPlaceholders(markdown, options = {}) {
  const src = String(markdown ?? '');
  const vars = buildDefaultBujoVariables(options.variables || {});
  const stencilSlots = new Map();
  if (options.stencil && Array.isArray(options.stencil.placeholders)) {
    for (const slot of options.stencil.placeholders) {
      if (slot && slot.key) {
        stencilSlots.set(String(slot.key), slot);
      }
    }
  }

  const lines = src.split('\n');
  const lineStarts = buildLineStarts(src);
  const segments = splitProtectedSegments(src);
  const placeholders = [];
  const tokenRe = /\{\[([^\]|]+?)(?:\|([^\]]*?))?\]\}/g;

  for (const seg of segments) {
    if (seg.type === 'protected') continue;
    tokenRe.lastIndex = 0;
    let m;
    while ((m = tokenRe.exec(seg.value)) !== null) {
      const rawToken = m[0];
      const key = (m[1] || '').trim();
      if (!PLACEHOLDER_KEY_RE.test(key)) continue;

      const rawHint = m[2] !== undefined ? m[2].trim() : '';
      const resolvedHint = rawHint
        ? interpolateBujoVariables(rawHint, vars, { scope: 'hint' })
        : '';

      const startOffset = seg.start + m.index;
      const endOffset = startOffset + rawToken.length;
      const loc = locateLine(lineStarts, lines, startOffset);
      const displayMode = loc.lineText.trim() === rawToken ? 'block' : 'inline';
      const stencilPlaceholder = stencilSlots.get(key) || null;

      placeholders.push({
        id: `${key}@${loc.lineIndex}:${loc.columnStart}`,
        key,
        rawToken,
        rawHint,
        resolvedHint,
        displayMode,
        lineIndex: loc.lineIndex,
        columnStart: loc.columnStart,
        columnEnd: loc.columnStart + rawToken.length,
        startOffset,
        endOffset,
        bounds: stencilPlaceholder?.bounds ?? null,
        stencilPlaceholder,
      });
    }
  }

  return { placeholders, lines };
}

/**
 * Matches parsed `{[key]}` placeholders against a parsed `.stencil.yaml` definition
 * so overlays can position editable inputs at `placeholders[].bounds`.
 */
export function bindPlaceholdersToStencil(parsedPlaceholders, stencil, variables = {}) {
  const vars = buildDefaultBujoVariables(variables);
  const list = Array.isArray(parsedPlaceholders)
    ? parsedPlaceholders
    : parsedPlaceholders && Array.isArray(parsedPlaceholders.placeholders)
      ? parsedPlaceholders.placeholders
      : [];

  const slots = stencil && Array.isArray(stencil.placeholders) ? stencil.placeholders : [];
  const slotMap = new Map(slots.map((s) => [String(s.key), s]));
  const matchedKeys = new Set();

  const matched = list.map((p) => {
    const slot = slotMap.get(String(p.key)) || null;
    if (slot) matchedKeys.add(String(p.key));
    const resolvedSlotHint =
      slot && slot.hint
        ? interpolateBujoVariables(String(slot.hint), vars, { scope: 'stencil' })
        : '';
    return {
      ...p,
      bounds: slot?.bounds ?? p.bounds ?? null,
      stencilPlaceholder: slot,
      resolvedHint: p.resolvedHint || resolvedSlotHint,
      displayMode:
        p.displayMode || (slot?.mode === 'block' ? 'block' : 'inline'),
    };
  });

  const unmatchedStencilSlots = slots
    .filter((s) => !matchedKeys.has(String(s.key)))
    .map((s) => ({
      ...s,
      resolvedHint: s.hint
        ? interpolateBujoVariables(String(s.hint), vars, { scope: 'stencil' })
        : '',
    }));

  return {
    pattern_id: stencil?.pattern_id || PATTERN_LEATHERBOUND_STENCIL,
    mask_mode: stencil?.mask_mode === 'marker_scribble' ? 'marker_scribble' : 'vector_bounds',
    canvas: stencil?.canvas || { width: 800, height: 1100 },
    matched,
    unmatchedStencilSlots,
  };
}

/**
 * Replaces `{[key]}` / `{[key|hint]}` with plain-text values and safely interpolates
 * `$name$` variables without contaminating LaTeX math or code blocks.
 */
export function materializeBujoPlaceholders(markdown, values = {}, variables = {}) {
  const src = String(markdown ?? '');
  const vars = buildDefaultBujoVariables(variables);
  const vals = values && typeof values === 'object' ? values : {};
  const segments = splitProtectedSegments(src);
  const tokenRe = /\{\[([^\]|]+?)(?:\|([^\]]*?))?\]\}/g;

  return segments
    .map((seg) => {
      if (seg.type === 'protected') return seg.value;
      const replacedTokens = seg.value.replace(tokenRe, (full, rawKey) => {
        const key = String(rawKey || '').trim();
        if (!PLACEHOLDER_KEY_RE.test(key)) return full;
        if (!Object.prototype.hasOwnProperty.call(vals, key)) return full;
        const nextVal = vals[key];
        if (nextVal === undefined || nextVal === null || String(nextVal) === '') return full;
        return String(nextVal);
      });
      return interpolateBujoVariables(replacedTokens, vars, { scope: 'body' });
    })
    .join('');
}

/**
 * Enforces the plain-text `.bujo.md` persistence invariant (zero binary contamination).
 */
export function assertPlainTextBujoContent(content) {
  if (typeof content !== 'string') {
    throw new Error('Invalid .bujo.md content: expected plain text string.');
  }
  if (content.includes('\u0000')) {
    throw new Error('Binary contamination rejected in .bujo.md: found NUL byte.');
  }
  if (BINARY_DATA_URI_RE.test(content)) {
    throw new Error('Binary contamination rejected in .bujo.md: embedded base64 data URI detected.');
  }
  return true;
}

/**
 * Generates a plain-text `.bujo.md` document plus its matching `.anymd.yaml` sidecar.
 */
export function createBujoPageDocument({
  title = 'Daily Bujo Spread',
  slug,
  serial,
  date = new Date(),
  mood = 'focused',
  stencilId = 'daily_leatherbound',
  stencilPath,
  patternId = PATTERN_LEATHERBOUND_STENCIL,
  body,
  values = {},
  stickers = [],
  tags = ['journal', 'bujo'],
  root = JOURNAL_LAYOUT.root,
} = {}) {
  const safeDate = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  const dateParts = formatDatePartsPacific(safeDate);
  const resolvedSlug = slugifyBujoSlug(slug || title, 'daily-bujo');
  const paths = buildBujoPagePaths({
    serial: serial || dateParts.serial,
    slug: resolvedSlug,
    date: safeDate,
    root,
  });
  const resolvedStencilPath = stencilPath || `${normalizeSlashPath(root) || JOURNAL_LAYOUT.root}/stencils/${stencilId}.stencil.yaml`;
  const tagList = Array.from(new Set([...(Array.isArray(tags) ? tags : ['journal', 'bujo'])]));

  const defaultBody = [
    `# ${title}`,
    '',
    `Date: $date$ · Mood: {[mood|$mood$]}`,
    '',
    '- [ ] {[top_task|Top priority for $date$]}',
    '- [ ] {[habit_1|Hydrate or stretch]}',
    '',
    '## Reflection',
    '',
    '{[reflection|Write notes for $title$ on $date$]}',
    '',
  ].join('\n');

  const finalBody = typeof body === 'string' && body.length > 0 ? body : defaultBody;
  const pageFrontmatter = [
    '---',
    'type: bujo_page',
    `bundle: ${BUJO_BUNDLE_ID}`,
    `serial: ${yamlQuote(paths.serial)}`,
    `title: ${yamlQuote(title)}`,
    `date: ${yamlQuote(dateParts.date)}`,
    `mood: ${yamlQuote(mood)}`,
    `pattern_id: ${yamlQuote(patternId)}`,
    `stencil: ${yamlQuote(resolvedStencilPath)}`,
    `tags: [${tagList.join(', ')}]`,
    '---',
    '',
  ].join('\n');
  const pageContent = `${pageFrontmatter}${finalBody.replace(/^\r?\n/, '')}`;
  assertPlainTextBujoContent(pageContent);

  const sidecarLines = [
    'schema: "anymd/bujo_page"',
    `file_name: ${yamlQuote(getBaseName(paths.pagePath))}`,
    'ext: ".md"',
    `source_path: ${yamlQuote(paths.pagePath)}`,
    `local_uri: ${yamlQuote(`\${LOCAL_ROOT}/${paths.pagePath}`)}`,
    'plugin_meta:',
    '  pretentious_bujo:',
    `    bundle_id: ${yamlQuote(BUJO_BUNDLE_ID)}`,
    `    pattern_id: ${yamlQuote(patternId)}`,
    `    stencil_id: ${yamlQuote(stencilId)}`,
    `    stencil_path: ${yamlQuote(resolvedStencilPath)}`,
    `    serial: ${yamlQuote(paths.serial)}`,
    `    stickers: [${(Array.isArray(stickers) ? stickers : []).map((s) => yamlQuote(s)).join(', ')}]`,
  ];
  const valEntries = Object.entries(values && typeof values === 'object' ? values : {});
  if (valEntries.length > 0) {
    sidecarLines.push('    placeholder_values:');
    for (const [k, v] of valEntries) {
      if (PLACEHOLDER_KEY_RE.test(k)) {
        sidecarLines.push(`      ${k}: ${yamlQuote(v)}`);
      }
    }
  } else {
    sidecarLines.push('    placeholder_values: {}');
  }
  sidecarLines.push('');

  return {
    ...paths,
    pageContent,
    sidecarContent: sidecarLines.join('\n'),
  };
}

function normalizeBoundsValue(raw) {
  if (!raw) return null;
  if (Array.isArray(raw) && raw.length >= 4) {
    const [x, y, w, h] = raw.map((v) => Number(v));
    if ([x, y, w, h].every((n) => Number.isFinite(n))) {
      return { x, y, w, h };
    }
    return null;
  }
  if (typeof raw === 'object') {
    const x = Number(raw.x ?? 0);
    const y = Number(raw.y ?? 0);
    const w = Number(raw.w ?? raw.width ?? 0);
    const h = Number(raw.h ?? raw.height ?? 0);
    if ([x, y, w, h].every((n) => Number.isFinite(n))) {
      return { x, y, w, h };
    }
  }
  return null;
}

/**
 * Parses a `.stencil.yaml` file including nested `canvas`, `variables`, and `placeholders[]`
 * with `bounds` in nested YAML, inline object `{ x, y, w, h }`, or array `[x, y, w, h]` form.
 */
export function parseStencilYaml(yamlText) {
  const lines = String(yamlText || '').split(/\r?\n/);
  const result = {
    type: 'bujo_stencil',
    id: 'daily_leatherbound',
    title: 'Daily Leatherbound Stencil',
    pattern_id: PATTERN_LEATHERBOUND_STENCIL,
    mask_mode: 'vector_bounds',
    svg: '',
    canvas: { width: 800, height: 1100 },
    variables: {},
    placeholders: [],
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed === '---' || trimmed === '...') {
      i++;
      continue;
    }
    const indent = getIndent(line);
    if (indent !== 0) {
      i++;
      continue;
    }
    const colonIdx = trimmed.indexOf(':');
    if (colonIdx <= 0) {
      i++;
      continue;
    }
    const key = trimmed.slice(0, colonIdx).trim();
    const rest = trimmed.slice(colonIdx + 1).trim();

    if (key === 'canvas') {
      if (rest.startsWith('{')) {
        const obj = parseInlineObject(rest);
        if (obj) {
          result.canvas = {
            width: Number(obj.width ?? obj.w ?? 800) || 800,
            height: Number(obj.height ?? obj.h ?? 1100) || 1100,
          };
        }
        i++;
        continue;
      }
      const nextCanvas = { ...result.canvas };
      let j = i + 1;
      while (j < lines.length) {
        const nl = lines[j];
        const nt = nl.trim();
        if (!nt || nt.startsWith('#')) {
          j++;
          continue;
        }
        if (getIndent(nl) <= indent) break;
        const nc = nt.indexOf(':');
        if (nc > 0) {
          const ck = nt.slice(0, nc).trim();
          const cv = Number(parseSimpleYamlScalar(nt.slice(nc + 1).trim()));
          if (Number.isFinite(cv) && cv > 0) {
            if (ck === 'width' || ck === 'w') nextCanvas.width = cv;
            if (ck === 'height' || ck === 'h') nextCanvas.height = cv;
          }
        }
        j++;
      }
      result.canvas = nextCanvas;
      i = j;
      continue;
    }

    if (key === 'variables') {
      if (rest.startsWith('{')) {
        const obj = parseInlineObject(rest);
        if (obj) result.variables = obj;
        i++;
        continue;
      }
      const vars = {};
      let j = i + 1;
      while (j < lines.length) {
        const nl = lines[j];
        const nt = nl.trim();
        if (!nt || nt.startsWith('#')) {
          j++;
          continue;
        }
        if (getIndent(nl) <= indent) break;
        const nc = nt.indexOf(':');
        if (nc > 0) {
          vars[nt.slice(0, nc).trim()] = parseSimpleYamlScalar(nt.slice(nc + 1).trim());
        }
        j++;
      }
      result.variables = vars;
      i = j;
      continue;
    }

    if (key === 'placeholders') {
      if (rest === '[]') {
        result.placeholders = [];
        i++;
        continue;
      }
      const items = [];
      let j = i + 1;
      let current = null;
      let itemIndent = -1;
      let inBounds = false;
      let boundsIndent = -1;

      while (j < lines.length) {
        const nl = lines[j];
        const nt = nl.trim();
        if (!nt || nt.startsWith('#')) {
          j++;
          continue;
        }
        const ni = getIndent(nl);
        if (ni <= indent && !nt.startsWith('-')) break;

        if (nt.startsWith('- ') && (itemIndent === -1 || ni <= itemIndent)) {
          if (current) items.push(current);
          itemIndent = ni;
          inBounds = false;
          boundsIndent = -1;
          current = { key: '', label: '', hint: '', mode: 'inline', bounds: { x: 0, y: 0, w: 0, h: 0 } };
          const afterDash = nt.slice(2).trim();
          const dc = afterDash.indexOf(':');
          if (dc > 0) {
            const ik = afterDash.slice(0, dc).trim();
            const iv = afterDash.slice(dc + 1).trim();
            if (ik === 'bounds') {
              const parsedBounds = iv.startsWith('{')
                ? normalizeBoundsValue(parseInlineObject(iv))
                : normalizeBoundsValue(parseSimpleYamlScalar(iv));
              if (parsedBounds) current.bounds = parsedBounds;
            } else {
              current[ik] = parseSimpleYamlScalar(iv);
            }
          }
          j++;
          continue;
        }

        if (current) {
          if (inBounds && ni > boundsIndent) {
            const bc = nt.indexOf(':');
            if (bc > 0) {
              const bk = nt.slice(0, bc).trim();
              const bv = Number(parseSimpleYamlScalar(nt.slice(bc + 1).trim()));
              if (Number.isFinite(bv)) {
                if (bk === 'x' || bk === 'y') current.bounds[bk] = bv;
                if (bk === 'w' || bk === 'width') current.bounds.w = bv;
                if (bk === 'h' || bk === 'height') current.bounds.h = bv;
              }
            }
            j++;
            continue;
          }
          inBounds = false;

          const kc = nt.indexOf(':');
          if (kc > 0) {
            const ik = nt.slice(0, kc).trim();
            const iv = nt.slice(kc + 1).trim();
            if (ik === 'bounds') {
              if (iv === '') {
                inBounds = true;
                boundsIndent = ni;
              } else {
                const parsedBounds = iv.startsWith('{')
                  ? normalizeBoundsValue(parseInlineObject(iv))
                  : normalizeBoundsValue(parseSimpleYamlScalar(iv));
                if (parsedBounds) current.bounds = parsedBounds;
              }
            } else {
              current[ik] = parseSimpleYamlScalar(iv);
            }
          }
        }
        j++;
      }
      if (current) items.push(current);
      result.placeholders = items
        .filter((it) => it && typeof it.key === 'string' && it.key.trim().length > 0)
        .map((it) => ({
          ...it,
          key: String(it.key).trim(),
          label: it.label != null ? String(it.label) : String(it.key).trim(),
          hint: it.hint != null ? String(it.hint) : '',
          mode: it.mode === 'block' ? 'block' : 'inline',
          bounds: normalizeBoundsValue(it.bounds) || { x: 0, y: 0, w: 0, h: 0 },
        }));
      i = j;
      continue;
    }

    const parsedVal = parseSimpleYamlScalar(rest);
    if (key === 'mask_mode') {
      result.mask_mode = parsedVal === 'marker_scribble' ? 'marker_scribble' : 'vector_bounds';
    } else if (key === 'pattern_id') {
      result.pattern_id = parsedVal ? String(parsedVal) : PATTERN_LEATHERBOUND_STENCIL;
    } else if (key === 'type') {
      result.type = parsedVal ? String(parsedVal) : 'bujo_stencil';
    } else {
      result[key] = parsedVal;
    }
    i++;
  }

  if (!result.pattern_id) result.pattern_id = PATTERN_LEATHERBOUND_STENCIL;
  if (!STENCIL_MASK_MODES.includes(result.mask_mode)) result.mask_mode = 'vector_bounds';
  return result;
}

/**
 * Serializes a stencil object into deterministic `.stencil.yaml`.
 */
export function stringifyStencilYaml(stencil) {
  const s = stencil && typeof stencil === 'object' ? stencil : {};
  const maskMode = s.mask_mode === 'marker_scribble' ? 'marker_scribble' : 'vector_bounds';
  const canvas = s.canvas && typeof s.canvas === 'object' ? s.canvas : { width: 800, height: 1100 };
  const lines = [
    'type: bujo_stencil',
    `id: ${yamlQuote(s.id || 'daily_leatherbound')}`,
    `title: ${yamlQuote(s.title || 'Daily Leatherbound Stencil')}`,
    `pattern_id: ${yamlQuote(s.pattern_id || PATTERN_LEATHERBOUND_STENCIL)}`,
    `mask_mode: ${maskMode}`,
    `svg: ${yamlQuote(s.svg || '')}`,
    'canvas:',
    `  width: ${Number(canvas.width) || 800}`,
    `  height: ${Number(canvas.height) || 1100}`,
  ];

  const varEntries = Object.entries(s.variables && typeof s.variables === 'object' ? s.variables : {});
  if (varEntries.length === 0) {
    lines.push('variables: {}');
  } else {
    lines.push('variables:');
    for (const [k, v] of varEntries) {
      lines.push(`  ${k}: ${yamlQuote(v)}`);
    }
  }

  const placeholders = Array.isArray(s.placeholders) ? s.placeholders : [];
  if (placeholders.length === 0) {
    lines.push('placeholders: []');
  } else {
    lines.push('placeholders:');
    for (const p of placeholders) {
      const bounds = normalizeBoundsValue(p.bounds) || { x: 0, y: 0, w: 0, h: 0 };
      lines.push(`  - key: ${yamlQuote(p.key || '')}`);
      if (p.label) lines.push(`    label: ${yamlQuote(p.label)}`);
      if (p.hint !== undefined && p.hint !== null && String(p.hint) !== '') {
        lines.push(`    hint: ${yamlQuote(p.hint)}`);
      }
      lines.push(`    mode: ${p.mode === 'block' ? 'block' : 'inline'}`);
      lines.push('    bounds:');
      lines.push(`      x: ${bounds.x}`);
      lines.push(`      y: ${bounds.y}`);
      lines.push(`      w: ${bounds.w}`);
      lines.push(`      h: ${bounds.h}`);
    }
  }

  return `${lines.join('\n')}\n`;
}

function parseXmlAttrs(attrString) {
  const attrs = {};
  const attrRe = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m;
  while ((m = attrRe.exec(String(attrString || ''))) !== null) {
    attrs[m[1]] = m[2] !== undefined ? m[2] : m[3];
  }
  return attrs;
}

function parseNumericAttr(attrs, name, fallback = 0) {
  if (!attrs || attrs[name] === undefined) return fallback;
  const n = parseFloat(String(attrs[name]).replace(/px|pt|mm|cm/gi, ''));
  return Number.isFinite(n) ? n : fallback;
}

function computePathBounds(d) {
  const nums = String(d || '').match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi);
  if (!nums || nums.length < 2) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i + 1 < nums.length; i += 2) {
    const x = Number(nums[i]);
    const y = Number(nums[i + 1]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY)) return null;
  return {
    x: roundCoord(minX),
    y: roundCoord(minY),
    w: roundCoord(Math.max(1, maxX - minX)),
    h: roundCoord(Math.max(1, maxY - minY)),
  };
}

function roundCoord(n) {
  return Math.round(Number(n) * 100) / 100;
}

/**
 * Pure-JS SVG placeholder bounds extractor supporting `vector_bounds` and `marker_scribble` modes.
 */
export function extractStencilBoundsFromSvg(svgText, maskMode = 'vector_bounds') {
  const src = String(svgText || '');
  const slots = [];
  const rectRe = /<rect\b([^>]*?)\/?\s*>/gi;
  let m;
  let autoIdx = 1;

  if (maskMode === 'marker_scribble') {
    const markerRe = /<(rect|path)\b([^>]*?)\/?\s*>/gi;
    while ((m = markerRe.exec(src)) !== null) {
      const tag = m[1].toLowerCase();
      const attrs = parseXmlAttrs(m[2]);
      const fillOpacity = attrs['fill-opacity'] !== undefined ? Number(attrs['fill-opacity']) : 1;
      const opacity = attrs.opacity !== undefined ? Number(attrs.opacity) : 1;
      const isMarker =
        attrs['data-mask'] === 'marker_scribble' ||
        (Number.isFinite(fillOpacity) && fillOpacity > 0 && fillOpacity < 0.6) ||
        (Number.isFinite(opacity) && opacity > 0 && opacity < 0.6);
      if (!isMarker) continue;

      const key =
        attrs['data-placeholder-key'] ||
        (attrs.id && /^(?:placeholder|slot)_(.+)$/i.exec(attrs.id)?.[1]) ||
        `mask_${autoIdx++}`;
      const bounds =
        tag === 'rect'
          ? {
              x: roundCoord(parseNumericAttr(attrs, 'x', 0)),
              y: roundCoord(parseNumericAttr(attrs, 'y', 0)),
              w: roundCoord(parseNumericAttr(attrs, 'width', 0)),
              h: roundCoord(parseNumericAttr(attrs, 'height', 0)),
            }
          : computePathBounds(attrs.d || '');
      if (bounds && bounds.w > 0 && bounds.h > 0) {
        slots.push({
          key,
          label: attrs['data-label'] || key,
          hint: attrs['data-hint'] || '',
          mode: attrs['data-mode'] === 'block' || bounds.h >= 80 ? 'block' : 'inline',
          bounds,
        });
      }
    }
    return slots;
  }

  while ((m = rectRe.exec(src)) !== null) {
    const attrs = parseXmlAttrs(m[1]);
    const key =
      attrs['data-placeholder-key'] ||
      (attrs.id && /^(?:placeholder|slot)_(.+)$/i.exec(attrs.id)?.[1]) ||
      '';
    if (!key) continue;
    const w = roundCoord(parseNumericAttr(attrs, 'width', 0));
    const h = roundCoord(parseNumericAttr(attrs, 'height', 0));
    if (w <= 0 || h <= 0) continue;
    slots.push({
      key,
      label: attrs['data-label'] || key,
      hint: attrs['data-hint'] || '',
      mode: attrs['data-mode'] === 'block' || h >= 80 ? 'block' : 'inline',
      bounds: {
        x: roundCoord(parseNumericAttr(attrs, 'x', 0)),
        y: roundCoord(parseNumericAttr(attrs, 'y', 0)),
        w,
        h,
      },
    });
  }
  return slots;
}

/**
 * Normalizes an Rnote-exported SVG into clean, Excalidraw-compatible SVG:
 * - Strips XML prolog, DOCTYPE, scripts, inline event handlers, and Rnote bg patterns
 * - Ensures explicit `xmlns`, numeric `width`/`height`, and origin-zeroed `viewBox`
 */
export function normalizeRnoteSvgForExcalidraw(svgText, options = {}) {
  const stripBackground = options.stripBackground !== false;
  let cleaned = String(svgText || '')
    .replace(/<\?xml[\s\S]*?\?>/gi, '')
    .replace(/<!DOCTYPE[\s\S]*?>/gi, '')
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .trim();

  const openMatch = cleaned.match(/<svg\b([^>]*)>/i);
  if (!openMatch) {
    const emptySvg = '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256"></svg>';
    return { svg: emptySvg, width: 256, height: 256, viewBox: '0 0 256 256', elementCount: 0 };
  }

  const svgAttrs = parseXmlAttrs(openMatch[1]);
  const closeIdx = cleaned.toLowerCase().lastIndexOf('</svg>');
  let inner =
    closeIdx !== -1
      ? cleaned.slice(openMatch.index + openMatch[0].length, closeIdx)
      : '';

  if (stripBackground) {
    inner = inner.replace(/<pattern\b[\s\S]*?<\/pattern>/gi, '');
    inner = inner.replace(/<rect\b([^>]*?)(?:\/>|><\/rect>)/gi, (full, rawAttrs) => {
      const a = parseXmlAttrs(rawAttrs);
      const idOrClass = `${a.id || ''} ${a.class || ''}`;
      const fill = String(a.fill || '');
      if (
        /rnote.*(bg|background|pattern|page)|^bg$/i.test(idOrClass) ||
        /^url\(#.*pattern.*\)$/i.test(fill.trim())
      ) {
        return '';
      }
      return full;
    });
  }

  let minX = 0;
  let minY = 0;
  let width = parseNumericAttr(svgAttrs, 'width', 0);
  let height = parseNumericAttr(svgAttrs, 'height', 0);

  if (svgAttrs.viewBox) {
    const parts = svgAttrs.viewBox.trim().split(/[\s,]+/).map(Number);
    if (parts.length === 4 && parts.every((n) => Number.isFinite(n))) {
      [minX, minY] = parts;
      if (parts[2] > 0) width = parts[2];
      if (parts[3] > 0) height = parts[3];
    }
  }

  if (width <= 0) width = 256;
  if (height <= 0) height = 256;
  width = roundCoord(width);
  height = roundCoord(height);

  if (minX !== 0 || minY !== 0) {
    const tx = roundCoord(-minX);
    const ty = roundCoord(-minY);
    inner = `<g transform="translate(${tx} ${ty})">${inner}</g>`;
  }

  const shapeMatches = inner.match(/<(path|rect|circle|ellipse|line|polyline|polygon)\b/gi);
  const elementCount = shapeMatches ? shapeMatches.length : 0;
  const viewBox = `0 0 ${width} ${height}`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${viewBox}">${inner.trim()}</svg>`;

  return { svg, width, height, viewBox, elementCount };
}

function deterministicHash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function makeBaseExcalidrawElement({ id, type, x, y, width, height, strokeColor, backgroundColor, strokeWidth, groupId }) {
  return {
    id,
    type,
    x: roundCoord(x),
    y: roundCoord(y),
    width: roundCoord(Math.max(1, width)),
    height: roundCoord(Math.max(1, height)),
    angle: 0,
    strokeColor: strokeColor || '#e6e6fa',
    backgroundColor: backgroundColor || 'transparent',
    fillStyle: 'solid',
    strokeWidth: Number.isFinite(strokeWidth) && strokeWidth > 0 ? strokeWidth : 2,
    strokeStyle: 'solid',
    roughness: 1,
    opacity: 100,
    groupIds: [groupId],
    frameId: null,
    roundness: null,
    seed: parseInt(deterministicHash(id).slice(0, 6), 36) || 1,
    version: 1,
    versionNonce: parseInt(deterministicHash(`${id}:v`).slice(0, 6), 36) || 2,
    isDeleted: false,
    boundElements: null,
    updated: 1734883200000,
    link: null,
    locked: false,
  };
}

function sampleSvgPathPoints(d) {
  const tokens = String(d || '').match(/[a-zA-Z]|-?\d*\.?\d+(?:e[-+]?\d+)?/g);
  if (!tokens) return [];
  const points = [];
  let idx = 0;
  let cmd = '';
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  const readNum = () => {
    if (idx >= tokens.length) return 0;
    const n = Number(tokens[idx++]);
    return Number.isFinite(n) ? n : 0;
  };
  const isCmd = (tok) => /^[a-zA-Z]$/.test(tok);

  while (idx < tokens.length) {
    if (isCmd(tokens[idx])) {
      cmd = tokens[idx++];
    }
    if (cmd === 'M' || cmd === 'm') {
      const x = readNum();
      const y = readNum();
      cx = cmd === 'm' ? cx + x : x;
      cy = cmd === 'm' ? cy + y : y;
      sx = cx;
      sy = cy;
      points.push([cx, cy]);
      cmd = cmd === 'm' ? 'l' : 'L';
    } else if (cmd === 'L' || cmd === 'l') {
      const x = readNum();
      const y = readNum();
      cx = cmd === 'l' ? cx + x : x;
      cy = cmd === 'l' ? cy + y : y;
      points.push([cx, cy]);
    } else if (cmd === 'H' || cmd === 'h') {
      const x = readNum();
      cx = cmd === 'h' ? cx + x : x;
      points.push([cx, cy]);
    } else if (cmd === 'V' || cmd === 'v') {
      const y = readNum();
      cy = cmd === 'v' ? cy + y : y;
      points.push([cx, cy]);
    } else if (cmd === 'Q' || cmd === 'q') {
      const x1 = readNum();
      const y1 = readNum();
      const x = readNum();
      const y = readNum();
      const px1 = cmd === 'q' ? cx + x1 : x1;
      const py1 = cmd === 'q' ? cy + y1 : y1;
      const px2 = cmd === 'q' ? cx + x : x;
      const py2 = cmd === 'q' ? cy + y : y;
      for (let t = 0.25; t <= 1.001; t += 0.25) {
        const mt = 1 - t;
        points.push([
          mt * mt * cx + 2 * mt * t * px1 + t * t * px2,
          mt * mt * cy + 2 * mt * t * py1 + t * t * py2,
        ]);
      }
      cx = px2;
      cy = py2;
    } else if (cmd === 'C' || cmd === 'c') {
      const x1 = readNum();
      const y1 = readNum();
      const x2 = readNum();
      const y2 = readNum();
      const x = readNum();
      const y = readNum();
      const px1 = cmd === 'c' ? cx + x1 : x1;
      const py1 = cmd === 'c' ? cy + y1 : y1;
      const px2 = cmd === 'c' ? cx + x2 : x2;
      const py2 = cmd === 'c' ? cy + y2 : y2;
      const px3 = cmd === 'c' ? cx + x : x;
      const py3 = cmd === 'c' ? cy + y : y;
      for (let t = 0.25; t <= 1.001; t += 0.25) {
        const mt = 1 - t;
        points.push([
          mt ** 3 * cx + 3 * mt ** 2 * t * px1 + 3 * mt * t ** 2 * px2 + t ** 3 * px3,
          mt ** 3 * cy + 3 * mt ** 2 * t * py1 + 3 * mt * t ** 2 * py2 + t ** 3 * py3,
        ]);
      }
      cx = px3;
      cy = py3;
    } else if (cmd === 'Z' || cmd === 'z') {
      points.push([sx, sy]);
      cx = sx;
      cy = sy;
      cmd = '';
    } else {
      idx++;
    }
  }
  return points;
}

function buildRelativePointsElement(type, id, absPoints, attrs, groupId) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [px, py] of absPoints) {
    if (px < minX) minX = px;
    if (py < minY) minY = py;
    if (px > maxX) maxX = px;
    if (py > maxY) maxY = py;
  }
  const rel = absPoints.map(([px, py]) => [roundCoord(px - minX), roundCoord(py - minY)]);
  const strokeWidth = parseNumericAttr(attrs, 'stroke-width', 2);
  const strokeColor = attrs.stroke && attrs.stroke !== 'none' ? attrs.stroke : '#e6e6fa';
  const base = makeBaseExcalidrawElement({
    id,
    type,
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY,
    strokeColor,
    backgroundColor: attrs.fill && attrs.fill !== 'none' ? attrs.fill : 'transparent',
    strokeWidth,
    groupId,
  });
  if (type === 'freedraw') {
    return {
      ...base,
      points: rel,
      pressures: [],
      simulatePressure: true,
      lastCommittedPoint: rel[rel.length - 1] || null,
    };
  }
  return {
    ...base,
    points: rel,
    lastCommittedPoint: rel[rel.length - 1] || null,
    startBinding: null,
    endBinding: null,
    startArrowhead: null,
    endArrowhead: null,
  };
}

/**
 * Converts an Rnote SVG into an Excalidraw v2 `.excalidrawlib` JSON object.
 */
export function buildExcalidrawLibraryFromSvg(svgText, options = {}) {
  const stem = normalizeAssetStem(options.stem || options.name || 'sticker') || 'sticker';
  const name = options.name || stem;
  const normalized = normalizeRnoteSvgForExcalidraw(svgText, options);
  const groupId = `grp_${deterministicHash(stem)}`;
  const elements = [];
  const tagRe = /<(path|rect|circle|ellipse|line|polyline|polygon)\b([^>]*?)(?:\/>|><\/\1>)/gi;
  let m;
  let seq = 0;

  while ((m = tagRe.exec(normalized.svg)) !== null) {
    const tag = m[1].toLowerCase();
    const attrs = parseXmlAttrs(m[2]);
    const elId = `${stem}_${tag}_${++seq}`;
    const strokeColor = attrs.stroke && attrs.stroke !== 'none' ? attrs.stroke : '#e6e6fa';
    const backgroundColor = attrs.fill && attrs.fill !== 'none' ? attrs.fill : 'transparent';
    const strokeWidth = parseNumericAttr(attrs, 'stroke-width', 2);

    if (tag === 'rect') {
      elements.push(
        makeBaseExcalidrawElement({
          id: elId,
          type: 'rectangle',
          x: parseNumericAttr(attrs, 'x', 0),
          y: parseNumericAttr(attrs, 'y', 0),
          width: parseNumericAttr(attrs, 'width', 10),
          height: parseNumericAttr(attrs, 'height', 10),
          strokeColor,
          backgroundColor,
          strokeWidth,
          groupId,
        })
      );
    } else if (tag === 'circle') {
      const cx = parseNumericAttr(attrs, 'cx', 0);
      const cy = parseNumericAttr(attrs, 'cy', 0);
      const r = parseNumericAttr(attrs, 'r', 5);
      elements.push(
        makeBaseExcalidrawElement({
          id: elId,
          type: 'ellipse',
          x: cx - r,
          y: cy - r,
          width: r * 2,
          height: r * 2,
          strokeColor,
          backgroundColor,
          strokeWidth,
          groupId,
        })
      );
    } else if (tag === 'ellipse') {
      const cx = parseNumericAttr(attrs, 'cx', 0);
      const cy = parseNumericAttr(attrs, 'cy', 0);
      const rx = parseNumericAttr(attrs, 'rx', 5);
      const ry = parseNumericAttr(attrs, 'ry', 5);
      elements.push(
        makeBaseExcalidrawElement({
          id: elId,
          type: 'ellipse',
          x: cx - rx,
          y: cy - ry,
          width: rx * 2,
          height: ry * 2,
          strokeColor,
          backgroundColor,
          strokeWidth,
          groupId,
        })
      );
    } else if (tag === 'line') {
      const x1 = parseNumericAttr(attrs, 'x1', 0);
      const y1 = parseNumericAttr(attrs, 'y1', 0);
      const x2 = parseNumericAttr(attrs, 'x2', 0);
      const y2 = parseNumericAttr(attrs, 'y2', 0);
      elements.push(buildRelativePointsElement('line', elId, [[x1, y1], [x2, y2]], attrs, groupId));
    } else if (tag === 'polyline' || tag === 'polygon') {
      const coords = String(attrs.points || '')
        .trim()
        .split(/[\s,]+/)
        .map(Number)
        .filter((n) => Number.isFinite(n));
      const pts = [];
      for (let k = 0; k + 1 < coords.length; k += 2) {
        pts.push([coords[k], coords[k + 1]]);
      }
      if (tag === 'polygon' && pts.length > 2) pts.push([...pts[0]]);
      if (pts.length >= 2) {
        elements.push(buildRelativePointsElement('freedraw', elId, pts, attrs, groupId));
      }
    } else if (tag === 'path') {
      const pts = sampleSvgPathPoints(attrs.d || '');
      if (pts.length >= 2) {
        elements.push(buildRelativePointsElement('freedraw', elId, pts, attrs, groupId));
      }
    }
  }

  return {
    type: 'excalidrawlib',
    version: 2,
    source: `anymd/${BUJO_BUNDLE_ID}`,
    libraryItems: [
      {
        id: `lib_${deterministicHash(stem)}`,
        status: 'published',
        created: Number(options.created) || 1734883200000,
        name,
        elements,
      },
    ],
  };
}

/**
 * Generates a Pillar V `art_asset` Markdown sidecar matching `buzzed_stitch.md`.
 */
export function buildStickerArtAssetSidecar({
  stem,
  title,
  sourceMaster,
  vectorMaster,
  excalidrawLib,
  webPreview,
  tags = ['journal', 'sticker', 'rnote', 'excalidraw'],
  status = 'ready',
  thumbExt = '.png',
  root = JOURNAL_LAYOUT.root,
} = {}) {
  const paths = buildStickerAssetPaths({ stem, thumbExt, root });
  const resolvedTitle = String(title || paths.stem.replace(/[_-]+/g, ' '));
  const resolvedTags = Array.from(new Set(Array.isArray(tags) ? tags : ['journal', 'sticker', 'rnote', 'excalidraw']));
  const renditions = {
    source_master: sourceMaster || paths.sourceMaster,
    vector_master: vectorMaster || paths.vectorMaster,
    excalidraw_lib: excalidrawLib || paths.excalidrawLib,
    web_preview: webPreview || paths.webPreview,
  };

  return [
    '---',
    'type: art_asset',
    `asset_stem: ${paths.stem}`,
    `title: ${yamlQuote(resolvedTitle)}`,
    `status: ${status || 'ready'}`,
    'rendition_role: source_master',
    'renditions:',
    `  source_master: ${yamlQuote(renditions.source_master)}`,
    `  vector_master: ${yamlQuote(renditions.vector_master)}`,
    `  excalidraw_lib: ${yamlQuote(renditions.excalidraw_lib)}`,
    `  web_preview: ${yamlQuote(renditions.web_preview)}`,
    `tags: [${resolvedTags.join(', ')}]`,
    '---',
    '',
    `# ${resolvedTitle}`,
    '',
    `Sticker rendition family for \`${paths.stem}\` (Rnote master -> Excalidraw SVG -> thumbnail).`,
    '',
  ].join('\n');
}

function buildSvgDataUri(svgText) {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(String(svgText || ''))}`;
}

function buildRclonePreviewUrl(relPath, options = {}) {
  const remote = String(options.rcloneRemote || '').trim();
  if (!remote || !relPath) return '';
  const fsName = remote.endsWith(':') ? remote : `${remote}:`;
  const base = String(options.rcBase || '/rclone-rc').replace(/\/+$/, '');
  return `${base}/[${fsName}]/${normalizeSlashPath(relPath)}`;
}

/**
 * Groups `journal/stickers/` files by normalized `asset_stem` and resolves fast
 * explorer thumbnails (`previewUrl`, SVG data URI, rclone RC URL, or relative path).
 */
export function resolveJournalStickerThumbnails(files, options = {}) {
  const list = Array.isArray(files) ? files : [];
  const byPath = new Map();
  for (const f of list) {
    if (f && f.relativePath) {
      byPath.set(normalizeSlashPath(f.relativePath).toLowerCase(), f);
    }
  }

  const families = new Map();
  const ensure = (stem) => {
    if (!families.has(stem)) {
      families.set(stem, {
        stem,
        title: stem.replace(/[_-]+/g, ' '),
        status: 'ready',
        sidecarPath: '',
        renditions: {
          source_master: '',
          vector_master: '',
          excalidraw_lib: '',
          web_preview: '',
        },
        pills: [],
        thumbnailUrl: '',
      });
    }
    return families.get(stem);
  };

  for (const f of list) {
    const norm = normalizeSlashPath(f?.relativePath || f?.name || '');
    const lower = norm.toLowerCase();
    const isStickerPath = /(?:^|\/)journal\/stickers\//.test(lower);
    if (!isStickerPath) continue;

    if (/\/stickers\/[^/]+\.md$/i.test(lower)) {
      const { metadata } = parseMinimalFrontmatter(f.content || '');
      if (metadata.type && metadata.type !== 'art_asset') continue;
      const stem = normalizeAssetStem(String(metadata.asset_stem || f.name));
      if (!stem) continue;
      const entry = ensure(stem);
      entry.sidecarPath = norm;
      if (metadata.title) entry.title = String(metadata.title);
      if (metadata.status) entry.status = String(metadata.status);
      const r = metadata.renditions && typeof metadata.renditions === 'object' ? metadata.renditions : {};
      if (r.source_master) entry.renditions.source_master = normalizeSlashPath(r.source_master);
      if (r.vector_master) entry.renditions.vector_master = normalizeSlashPath(r.vector_master);
      if (r.excalidraw_lib) entry.renditions.excalidraw_lib = normalizeSlashPath(r.excalidraw_lib);
      if (r.web_preview) entry.renditions.web_preview = normalizeSlashPath(r.web_preview);
      continue;
    }

    const stem = normalizeAssetStem(f.name);
    if (!stem) continue;
    const entry = ensure(stem);
    if (lower.endsWith('.rnote')) {
      entry.renditions.source_master = entry.renditions.source_master || norm;
    } else if (lower.endsWith('.svg')) {
      entry.renditions.vector_master = entry.renditions.vector_master || norm;
    } else if (lower.endsWith('.excalidrawlib')) {
      entry.renditions.excalidraw_lib = entry.renditions.excalidraw_lib || norm;
    } else if (/\.(webp|png|jpe?g|gif)$/i.test(lower)) {
      entry.renditions.web_preview = entry.renditions.web_preview || norm;
    }
  }

  const results = [];
  for (const entry of families.values()) {
    const thumbFile = entry.renditions.web_preview
      ? byPath.get(entry.renditions.web_preview.toLowerCase())
      : null;
    const vectorFile = entry.renditions.vector_master
      ? byPath.get(entry.renditions.vector_master.toLowerCase())
      : null;

    if (thumbFile?.previewUrl) {
      entry.thumbnailUrl = thumbFile.previewUrl;
    } else if (vectorFile?.previewUrl) {
      entry.thumbnailUrl = vectorFile.previewUrl;
    } else if (vectorFile?.content && /<svg[\s>]/i.test(vectorFile.content)) {
      entry.thumbnailUrl = buildSvgDataUri(vectorFile.content);
    } else if (entry.renditions.web_preview) {
      entry.thumbnailUrl =
        buildRclonePreviewUrl(entry.renditions.web_preview, options) ||
        `./${entry.renditions.web_preview}`;
    } else if (entry.renditions.vector_master) {
      entry.thumbnailUrl =
        buildRclonePreviewUrl(entry.renditions.vector_master, options) ||
        `./${entry.renditions.vector_master}`;
    }

    const pills = [];
    if (entry.renditions.source_master) pills.push('RNOTE');
    if (entry.renditions.vector_master) pills.push('SVG');
    if (entry.renditions.excalidraw_lib) pills.push('EXCALIDRAWLIB');
    if (entry.renditions.web_preview) pills.push('THUMB');
    if (entry.sidecarPath) pills.push('MD');
    entry.pills = pills;
    results.push(entry);
  }

  return results.sort((a, b) => a.stem.localeCompare(b.stem));
}

/**
 * Resolves an explorer `<img>` thumbnail URL for any sticker row, `art_asset` sidecar,
 * `.svg` file, or image preview file. Returns `null` if no image thumbnail applies.
 */
export function resolveFileExplorerThumbnail(file, allFiles = [], options = {}) {
  if (!file) return null;
  if (file.previewUrl) return file.previewUrl;

  const norm = normalizeSlashPath(file.relativePath || file.name || '');
  const lower = norm.toLowerCase();

  if (lower.endsWith('.svg') && file.content && /<svg[\s>]/i.test(file.content)) {
    return buildSvgDataUri(file.content);
  }

  if (/\.(webp|png|jpe?g|gif|svg)$/i.test(lower)) {
    const rcloneUrl = buildRclonePreviewUrl(norm, options);
    return rcloneUrl || `./${norm}`;
  }

  if (lower.endsWith('.md')) {
    const { metadata } = parseMinimalFrontmatter(file.content || '');
    const r = metadata.renditions && typeof metadata.renditions === 'object' ? metadata.renditions : null;
    const candidatePath =
      (r && r.web_preview ? normalizeSlashPath(r.web_preview) : '') ||
      (typeof metadata.thumbnail === 'string' ? normalizeSlashPath(metadata.thumbnail) : '') ||
      (r && r.vector_master ? normalizeSlashPath(r.vector_master) : '');

    if (candidatePath) {
      const target = (allFiles || []).find(
        (f) => normalizeSlashPath(f.relativePath).toLowerCase() === candidatePath.toLowerCase()
      );
      if (target?.previewUrl) return target.previewUrl;
      if (target?.content && /\.svg$/i.test(target.name) && /<svg[\s>]/i.test(target.content)) {
        return buildSvgDataUri(target.content);
      }
      const rcloneUrl = buildRclonePreviewUrl(candidatePath, options);
      return rcloneUrl || `./${candidatePath}`;
    }

    if (metadata.type === 'art_asset' || /(?:^|\/)journal\/stickers\/[^/]+\.md$/i.test(lower)) {
      const stem = normalizeAssetStem(String(metadata.asset_stem || file.name));
      const matched = resolveJournalStickerThumbnails(allFiles, options).find((s) => s.stem === stem);
      if (matched?.thumbnailUrl) return matched.thumbnailUrl;
    }
  }

  return null;
}

/**
 * Generates live `rclone` sync commands and RC payloads strictly scoped to `journal/`.
 * Live execution only: zero dry-run flags and zero hardcoded private IPs.
 */
export function buildJournalRcloneSyncConfig({
  remote = '',
  remoteSubpath = JOURNAL_LAYOUT.root,
  localJournalDir = JOURNAL_LAYOUT.root,
  direction = 'push',
} = {}) {
  const cleanRemote = String(remote || '').trim().replace(/:+$/, '');
  const safeRemote = cleanRemote ? `${cleanRemote}:` : '';
  const safeSubpath = normalizeSlashPath(remoteSubpath) || JOURNAL_LAYOUT.root;
  const safeLocal = normalizeSlashPath(localJournalDir) || JOURNAL_LAYOUT.root;
  const remoteTarget = safeRemote ? `${safeRemote}${safeSubpath}` : `<remote>:${safeSubpath}`;

  let command;
  let endpoint = '/sync/sync';
  let srcFs = safeLocal;
  let dstFs = remoteTarget;

  if (direction === 'pull') {
    endpoint = '/sync/copy';
    srcFs = remoteTarget;
    dstFs = safeLocal;
    command = `rclone copy "${remoteTarget}" "${safeLocal}" --transfers 4 --fast-list`;
  } else if (direction === 'bisync') {
    endpoint = '/sync/bisync';
    srcFs = safeLocal;
    dstFs = remoteTarget;
    command = `rclone bisync "${safeLocal}" "${remoteTarget}" --create-empty-src-dirs`;
  } else {
    endpoint = '/sync/sync';
    srcFs = safeLocal;
    dstFs = remoteTarget;
    command = `rclone sync "${safeLocal}" "${remoteTarget}" --create-empty-src-dirs --transfers 4 --fast-list`;
  }

  return {
    direction,
    localJournalDir: safeLocal,
    remote: safeRemote,
    remoteSubpath: safeSubpath,
    remoteTarget,
    command,
    rcRequest: {
      endpoint,
      body: {
        srcFs,
        dstFs,
        createEmptySrcDirs: true,
      },
    },
  };
}

export const bundle_pretentious_bujo = Object.freeze({
  id: BUJO_BUNDLE_ID,
  legacyPluginId: LEGACY_BUJO_PLUGIN_ID,
  patternId: PATTERN_LEATHERBOUND_STENCIL,
  maskModes: STENCIL_MASK_MODES,
  layout: JOURNAL_LAYOUT,
  knownVariables: KNOWN_BUJO_VARIABLES,
  normalizeAssetStem,
  slugifyBujoSlug,
  formatBujoSerial,
  buildBujoPagePaths,
  buildStickerAssetPaths,
  buildStencilPaths,
  buildDefaultBujoVariables,
  interpolateBujoVariables,
  parseBujoPlaceholders,
  bindPlaceholdersToStencil,
  materializeBujoPlaceholders,
  assertPlainTextBujoContent,
  createBujoPageDocument,
  parseStencilYaml,
  stringifyStencilYaml,
  extractStencilBoundsFromSvg,
  normalizeRnoteSvgForExcalidraw,
  buildExcalidrawLibraryFromSvg,
  buildStickerArtAssetSidecar,
  resolveJournalStickerThumbnails,
  resolveFileExplorerThumbnail,
  buildJournalRcloneSyncConfig,
});

export const PretentiousBujoBundle = bundle_pretentious_bujo;
export default bundle_pretentious_bujo;
