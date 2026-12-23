#!/usr/bin/env node
/**
 * Rnote -> Excalidraw Save-as-Sticker CLI (`rnote_save_as_sticker.mjs`)
 *
 * Live execution only (zero dry-run flags).
 * Creates flat-file `journal/` directories, exports `.rnote` via `rnote-cli` (if input is `.rnote`),
 * normalizes SVG into Excalidraw-compatible vector output + `.excalidrawlib`, generates a
 * thumbnail under `journal/stickers/thumbs/` (via `rsvg-convert`/`cwebp`/`magick`, or pure-Node
 * PNG fallback via `node:zlib`), and writes the Pillar V `art_asset` Markdown sidecar.
 *
 * Usage:
 *   node scripts/rnote_save_as_sticker.mjs <input.rnote|input.svg>
 *     [--stem <stem>] [--title "<title>"] [--master <file.rnote>]
 *     [--journal-dir <dir>] [--thumb-format webp|png]
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import {
  buildExcalidrawLibraryFromSvg,
  buildStickerArtAssetSidecar,
  buildStickerAssetPaths,
  normalizeAssetStem,
  normalizeRnoteSvgForExcalidraw,
} from '../src/plugins/pretentiousBujoBundle.js';
import { copyFileAtomicWithBak, writeFileAtomicWithBak } from './atomic_fs.mjs';

function usage(exitCode = 1) {
  process.stderr.write(
    'Usage: node scripts/rnote_save_as_sticker.mjs <input.rnote|input.svg> [--stem <stem>] [--title "<title>"] [--master <file.rnote>] [--journal-dir <dir>] [--thumb-format webp|png] [--export-mode doc|pages|selection] [--format svg|pdf|png|jpg] [--companion-beside]\n'
  );
  process.exit(exitCode);
}

function parseArgs(argv) {
  const opts = {
    input: '',
    stem: '',
    title: '',
    master: '',
    journalDir: 'journal',
    thumbFormat: 'png',
    exportMode: 'doc',
    exportFormat: 'svg',
    companionBeside: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') usage(0);
    if (arg === '--stem' && argv[i + 1]) {
      opts.stem = argv[++i];
    } else if (arg === '--title' && argv[i + 1]) {
      opts.title = argv[++i];
    } else if (arg === '--master' && argv[i + 1]) {
      opts.master = argv[++i];
    } else if (arg === '--journal-dir' && argv[i + 1]) {
      opts.journalDir = argv[++i];
    } else if (arg === '--thumb-format' && argv[i + 1]) {
      const fmt = argv[++i].toLowerCase();
      if (fmt === 'webp' || fmt === 'png') opts.thumbFormat = fmt;
    } else if (arg === '--export-mode' && argv[i + 1]) {
      const mode = argv[++i].toLowerCase();
      if (mode === 'doc' || mode === 'pages' || mode === 'selection') opts.exportMode = mode;
    } else if (arg === '--format' && argv[i + 1]) {
      const fmt = argv[++i].toLowerCase();
      if (fmt === 'svg' || fmt === 'pdf' || fmt === 'png' || fmt === 'jpg') opts.exportFormat = fmt;
    } else if (arg === '--companion-beside') {
      opts.companionBeside = true;
    } else if (!arg.startsWith('--') && !opts.input) {
      opts.input = arg;
    }
  }
  return opts;
}

function hasBinary(cmd) {
  try {
    execFileSync('which', [cmd], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function parseHexColor(hex, fallback) {
  const m = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(String(hex || '').trim());
  if (!m) return fallback;
  const h = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1];
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16),
    255,
  ];
}

/**
 * Pure-Node fallback PNG writer used only when `rsvg-convert` / `resvg` / `magick`
 * are unavailable on the host. Emits a valid RGBA PNG preview card tinted by SVG colors.
 */
function writeFallbackPngThumbnail(svgText, outPath, size = 128) {
  const strokeMatch = svgText.match(/stroke=["'](#[0-9a-fA-F]{3,6})["']/i);
  const fillMatch = svgText.match(/fill=["'](#[0-9a-fA-F]{3,6})["']/i);
  const bg = [46, 26, 71, 255]; // #2E1A47
  const border = [0, 0, 0, 255];
  const primary = parseHexColor(fillMatch?.[1] || strokeMatch?.[1], [230, 230, 250, 255]);
  const accent = parseHexColor(strokeMatch?.[1], [255, 251, 235, 255]);

  const raw = Buffer.alloc(size * (1 + size * 4));
  for (let y = 0; y < size; y++) {
    const rowStart = y * (1 + size * 4);
    raw[rowStart] = 0; // PNG filter type None
    for (let x = 0; x < size; x++) {
      let rgba = bg;
      const onBorder = x < 4 || x >= size - 4 || y < 4 || y >= size - 4;
      const dx = x - size / 2;
      const dy = y - size / 2;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (onBorder) {
        rgba = border;
      } else if (Math.abs(dist - size * 0.28) < 5) {
        rgba = accent;
      } else if (dist < size * 0.22) {
        rgba = primary;
      }
      const p = rowStart + 1 + x * 4;
      raw[p] = rgba[0];
      raw[p + 1] = rgba[1];
      raw[p + 2] = rgba[2];
      raw[p + 3] = rgba[3];
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const idat = zlib.deflateSync(raw);
  const png = Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
  writeFileAtomicWithBak(outPath, png);
}

function generateThumbnail(svgPath, svgText, thumbBasePath, requestedFormat) {
  const pngPath = `${thumbBasePath}.png`;
  const webpPath = `${thumbBasePath}.webp`;
  let renderedPng = false;

  if (hasBinary('rsvg-convert')) {
    execFileSync('rsvg-convert', ['-w', '320', '--keep-aspect-ratio', '-o', pngPath, svgPath]);
    renderedPng = true;
  } else if (hasBinary('resvg')) {
    execFileSync('resvg', ['-w', '320', svgPath, pngPath]);
    renderedPng = true;
  } else if (hasBinary('magick')) {
    execFileSync('magick', [svgPath, '-resize', '320x320>', pngPath]);
    renderedPng = true;
  } else if (hasBinary('convert')) {
    execFileSync('convert', [svgPath, '-resize', '320x320>', pngPath]);
    renderedPng = true;
  }

  if (!renderedPng) {
    writeFallbackPngThumbnail(svgText, pngPath, 128);
  }

  if (requestedFormat === 'webp' && hasBinary('cwebp')) {
    execFileSync('cwebp', ['-q', '82', pngPath, '-o', webpPath], { stdio: 'ignore' });
    fs.rmSync(pngPath, { force: true });
    return { thumbPath: webpPath, thumbExt: '.webp' };
  }

  return { thumbPath: pngPath, thumbExt: '.png' };
}

function ensureJournalDirs(journalRoot) {
  for (const sub of [
    'stickers/masters',
    'stickers/vectors',
    'stickers/thumbs',
    'stencils',
    'pages',
  ]) {
    fs.mkdirSync(path.join(journalRoot, sub), { recursive: true });
  }
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.input) usage(1);

  const inputPath = path.resolve(opts.input);
  if (!fs.existsSync(inputPath)) {
    throw new Error(`Input file not found: ${inputPath}`);
  }

  const journalRoot = path.resolve(opts.journalDir);
  ensureJournalDirs(journalRoot);

  const inputExt = path.extname(inputPath).toLowerCase();
  const stem = normalizeAssetStem(opts.stem || path.basename(inputPath));
  if (!stem) {
    throw new Error('Could not derive a valid asset stem.');
  }
  const title = opts.title || stem.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

  const masterDst = path.join(journalRoot, 'stickers/masters', `${stem}.rnote`);
  const vectorDst = path.join(journalRoot, 'stickers/vectors', `${stem}.svg`);
  const libDst = path.join(journalRoot, 'stickers/vectors', `${stem}.excalidrawlib`);
  const thumbBase = path.join(journalRoot, 'stickers/thumbs', stem);
  const sidecarDst = path.join(journalRoot, 'stickers', `${stem}.md`);

  let rawSvg = '';
  let companionPath = null;
  if (inputExt === '.rnote') {
    copyFileAtomicWithBak(inputPath, masterDst);
    if (!hasBinary('rnote-cli')) {
      throw new Error(
        'rnote-cli is not installed. Export the drawing to SVG in Rnote and re-run this script with the .svg and --master <file.rnote>.'
      );
    }
    const tmpSvg = path.join(os.tmpdir(), `anymd-rnote-${stem}-${Date.now()}.svg`);
    const desiredFmt = opts.exportFormat || 'svg';
    const exportArgs =
      opts.exportMode === 'selection'
        ? ['export', 'selection', '-o', tmpSvg, 'all', masterDst]
        : opts.exportMode === 'pages'
          ? ['export', 'doc-pages', '--output-file-stem', path.join(journalRoot, 'stickers/thumbs', stem), '--export-format', desiredFmt === 'jpg' ? 'jpg' : 'png', masterDst]
          : ['export', 'doc', '-o', tmpSvg, masterDst];
    try {
      try {
        execFileSync('rnote-cli', exportArgs, { stdio: 'inherit' });
      } catch {
        execFileSync('rnote-cli', ['export', 'doc', '-o', tmpSvg, masterDst], {
          stdio: 'inherit',
        });
      }
      if (fs.existsSync(tmpSvg)) {
        rawSvg = fs.readFileSync(tmpSvg, 'utf8');
      }
      // Companion .svg or .pdf saved beside source .rnote for format longevity
      const companionExt = desiredFmt === 'pdf' ? '.pdf' : '.svg';
      companionPath = path.join(path.dirname(inputPath), `${path.basename(inputPath, '.rnote')}${companionExt}`);
      if (companionExt === '.svg' && rawSvg) {
        writeFileAtomicWithBak(companionPath, rawSvg, 'utf8');
      } else if (companionExt === '.pdf') {
        const tmpPdf = path.join(os.tmpdir(), `anymd-rnote-${stem}-${Date.now()}.pdf`);
        try {
          execFileSync('rnote-cli', ['export', 'doc', '-o', tmpPdf, masterDst], { stdio: 'inherit' });
          copyFileAtomicWithBak(tmpPdf, companionPath);
        } finally {
          fs.rmSync(tmpPdf, { force: true });
        }
      }
    } finally {
      fs.rmSync(tmpSvg, { force: true });
    }
  } else if (inputExt === '.svg') {
    rawSvg = fs.readFileSync(inputPath, 'utf8');
    if (opts.master) {
      const masterSrc = path.resolve(opts.master);
      if (!fs.existsSync(masterSrc)) {
        throw new Error(`Master .rnote file not found: ${masterSrc}`);
      }
      copyFileAtomicWithBak(masterSrc, masterDst);
      if (opts.companionBeside) {
        companionPath = path.join(path.dirname(masterSrc), `${path.basename(masterSrc, '.rnote')}.svg`);
        writeFileAtomicWithBak(companionPath, rawSvg, 'utf8');
      }
    } else if (opts.companionBeside) {
      companionPath = path.join(path.dirname(inputPath), `${stem}.svg`);
      writeFileAtomicWithBak(companionPath, rawSvg, 'utf8');
    }
  } else {
    throw new Error(`Unsupported input extension "${inputExt}" (expected .rnote or .svg).`);
  }

  const normalized = normalizeRnoteSvgForExcalidraw(rawSvg);
  writeFileAtomicWithBak(vectorDst, `${normalized.svg}\n`, 'utf8');

  const excalidrawLib = buildExcalidrawLibraryFromSvg(normalized.svg, { stem, name: title });
  writeFileAtomicWithBak(libDst, `${JSON.stringify(excalidrawLib, null, 2)}\n`, 'utf8');

  const { thumbPath, thumbExt } = generateThumbnail(
    vectorDst,
    normalized.svg,
    thumbBase,
    opts.thumbFormat
  );

  const relPaths = buildStickerAssetPaths({ stem, thumbExt, root: 'journal' });
  const sidecarMd = buildStickerArtAssetSidecar({
    stem,
    title,
    sourceMaster: relPaths.sourceMaster,
    vectorMaster: relPaths.vectorMaster,
    excalidrawLib: relPaths.excalidrawLib,
    webPreview: relPaths.webPreview,
    thumbExt,
  });
  writeFileAtomicWithBak(sidecarDst, sidecarMd, 'utf8');

  process.stdout.write(
    [
      `[save-as-sticker] stem=${stem}`,
      `  vector:    ${vectorDst} (${normalized.elementCount} shapes, ${normalized.viewBox})`,
      `  library:   ${libDst}`,
      `  thumb:     ${thumbPath}`,
      `  sidecar:   ${sidecarDst}`,
      companionPath ? `  companion: ${companionPath}` : null,
      '',
    ]
      .filter((line) => line !== null)
      .join('\n')
  );
}

main();
