/**
 * Rnote Bridge Core (`src/extensions/rnoteBridgeCore.ts`)
 *
 * Dedicated freehand/ink sketching bridge backed by `rnote-cli` and
 * `scripts/rnote_save_as_sticker.mjs`.
 * Exports `.rnote` -> `.svg`/`.pdf` (docs) and `.png`/`.jpg` (pages/selections),
 * always computing a companion `.svg`/`.pdf` path beside the source `.rnote`.
 */

import {
  buildStickerArtAssetSidecar,
  buildStickerAssetPaths,
  normalizeAssetStem,
} from '../plugins/pretentiousBujoBundle.js';
import type { PickedVaultFile } from '../utils/localFilePicker';

export type RnoteExportMode = 'doc' | 'pages' | 'selection';
export type RnoteExportFormat = 'svg' | 'pdf' | 'png' | 'jpg';

export interface RnoteExportSpec {
  inputPath: string;
  stem: string;
  mode: RnoteExportMode;
  format: RnoteExportFormat;
  outputPath: string;
  companionPath: string;
  rnoteCliArgs: string[];
  rnoteCliCommand: string;
  stickerScriptCommand: string;
}

export interface RnoteFileSummary {
  rnotePath: string;
  stem: string;
  companionSvgPath: string;
  companionPdfPath: string;
  hasCompanionSvg: boolean;
  hasCompanionPdf: boolean;
}

function normPath(raw: string): string {
  return String(raw || '')
    .replace(/\\/g, '/')
    .replace(/\/+/g, '/')
    .replace(/^\/+|\/+$/g, '');
}

function dirName(p: string): string {
  const clean = normPath(p);
  const idx = clean.lastIndexOf('/');
  return idx >= 0 ? clean.slice(0, idx) : '';
}

function baseNameNoExt(p: string): string {
  const clean = normPath(p);
  const base = clean.includes('/') ? clean.slice(clean.lastIndexOf('/') + 1) : clean;
  return base.replace(/\.[^.]+$/, '');
}

export function getCompanionPaths(rnotePath: string): {
  svgPath: string;
  pdfPath: string;
} {
  const clean = normPath(rnotePath);
  const dir = dirName(clean);
  const base = baseNameNoExt(clean);
  const prefix = dir ? `${dir}/` : '';
  return {
    svgPath: `${prefix}${base}.svg`,
    pdfPath: `${prefix}${base}.pdf`,
  };
}

export function buildRnoteExportSpec(options: {
  inputPath: string;
  mode: RnoteExportMode;
  format: RnoteExportFormat;
  journalDir?: string;
}): RnoteExportSpec {
  const inputPath = normPath(options.inputPath);
  const dir = dirName(inputPath);
  const base = baseNameNoExt(inputPath);
  const stem = normalizeAssetStem(base) || 'sketch';
  const prefix = dir ? `${dir}/` : '';
  const journalDir = normPath(options.journalDir || 'journal') || 'journal';

  const mode = options.mode;
  let format: RnoteExportFormat = options.format;
  if (mode === 'doc' && format !== 'svg' && format !== 'pdf') {
    format = 'svg';
  } else if ((mode === 'pages' || mode === 'selection') && format !== 'png' && format !== 'jpg' && format !== 'svg') {
    format = 'png';
  }

  const companionExt = format === 'pdf' ? '.pdf' : '.svg';
  const companionPath = `${prefix}${base}${companionExt}`;
  const outputPath =
    mode === 'pages' ? `${prefix}${base}_page.${format}` : `${prefix}${base}.${format}`;

  let rnoteCliArgs: string[];
  if (mode === 'doc') {
    rnoteCliArgs = ['export', 'doc', '-o', outputPath, inputPath];
  } else if (mode === 'pages') {
    rnoteCliArgs = [
      'export',
      'doc-pages',
      '--output-file-stem',
      `${prefix}${base}`,
      '--export-format',
      format === 'jpg' ? 'jpg' : 'png',
      inputPath,
    ];
  } else {
    rnoteCliArgs = ['export', 'selection', '-o', outputPath, 'all', inputPath];
  }

  const quote = (s: string) => (/\s/.test(s) ? `"${s}"` : s);
  const rnoteCliCommand = ['rnote-cli', ...rnoteCliArgs.map(quote)].join(' ');
  const stickerScriptCommand = [
    'node',
    'scripts/rnote_save_as_sticker.mjs',
    quote(inputPath),
    '--stem',
    stem,
    '--journal-dir',
    quote(journalDir),
    '--export-mode',
    mode,
    '--format',
    format,
    '--companion-beside',
  ].join(' ');

  return {
    inputPath,
    stem,
    mode,
    format,
    outputPath,
    companionPath,
    rnoteCliArgs,
    rnoteCliCommand,
    stickerScriptCommand,
  };
}

export function indexRnoteFilesWithCompanions(files: PickedVaultFile[]): RnoteFileSummary[] {
  const pathSet = new Set(files.map((f) => normPath(f.relativePath).toLowerCase()));
  return files
    .filter((f) => normPath(f.relativePath).toLowerCase().endsWith('.rnote'))
    .map((f) => {
      const clean = normPath(f.relativePath);
      const companions = getCompanionPaths(clean);
      return {
        rnotePath: clean,
        stem: normalizeAssetStem(baseNameNoExt(clean)),
        companionSvgPath: companions.svgPath,
        companionPdfPath: companions.pdfPath,
        hasCompanionSvg: pathSet.has(companions.svgPath.toLowerCase()),
        hasCompanionPdf: pathSet.has(companions.pdfPath.toLowerCase()),
      };
    })
    .sort((a, b) => a.rnotePath.localeCompare(b.rnotePath));
}

export function buildRnoteSidecarStub(stem: string, title?: string): string {
  const safeStem = normalizeAssetStem(stem) || 'sketch';
  const rel = buildStickerAssetPaths({ stem: safeStem, thumbExt: '.svg' });
  return buildStickerArtAssetSidecar({
    stem: safeStem,
    title: title || safeStem.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
    sourceMaster: rel.sourceMaster,
    vectorMaster: rel.vectorMaster,
    excalidrawLib: rel.excalidrawLib,
    webPreview: rel.vectorMaster,
    tags: ['rnote', 'freehand', 'journal'],
  });
}
