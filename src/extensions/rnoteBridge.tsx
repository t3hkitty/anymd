import React, { useMemo, useRef, useState } from 'react';
import {
  buildExcalidrawLibraryFromSvg,
  buildStickerArtAssetSidecar,
  buildStickerAssetPaths,
  normalizeAssetStem,
  normalizeRnoteSvgForExcalidraw,
} from '../plugins/pretentiousBujoBundle.js';
import type { PickedVaultFile } from '../utils/localFilePicker';
import { atomicBulkCommit } from './atomicFlatFile';
import {
  buildRnoteExportSpec,
  indexRnoteFilesWithCompanions,
  type RnoteExportFormat,
  type RnoteExportMode,
} from './rnoteBridgeCore';
import { submitRunnerJob } from './runnerQueueClient';

export interface RnoteBridgePanelProps {
  files: PickedVaultFile[];
  onFilesChange: (nextFiles: PickedVaultFile[]) => void;
}

/**
 * Optional Lazy-Loaded Rnote Bridge (Freehand / Stylus Ink Sketching).
 * Reuses `scripts/rnote_save_as_sticker.mjs` and keeps companion `.svg`/`.pdf`
 * exports beside every `.rnote` file.
 */
export const RnoteBridgePanel: React.FC<RnoteBridgePanelProps> = ({ files, onFilesChange }) => {
  const [inputPath, setInputPath] = useState('journal/stickers/masters/sketch.rnote');
  const [mode, setMode] = useState<RnoteExportMode>('doc');
  const [format, setFormat] = useState<RnoteExportFormat>('svg');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const svgInputRef = useRef<HTMLInputElement>(null);

  const rnoteList = useMemo(() => indexRnoteFilesWithCompanions(files), [files]);

  const spec = useMemo(
    () =>
      buildRnoteExportSpec({
        inputPath,
        mode,
        format,
      }),
    [inputPath, mode, format]
  );

  const handleRunViaRunner = async () => {
    setIsRunning(true);
    try {
      const res = await submitRunnerJob({
        tool: 'rnote-cli',
        args: spec.rnoteCliArgs,
        output_path: spec.outputPath,
      });
      setStatusMsg(
        res.status === 'ok'
          ? `✨ rnote-cli exported ${spec.outputPath} (companion: ${spec.companionPath})`
          : `⏳ Runner returned ${res.status}: ${res.stderr || 'check rnote-cli installation'}`
      );
    } catch (err) {
      setStatusMsg(
        `⏳ Runner unreachable (${err instanceof Error ? err.message : 'offline'}). Run the CLI command below locally.`
      );
    } finally {
      setIsRunning(false);
    }
  };

  const handleImportSvgAsCompanion = async (file: File) => {
    const rawSvg = await file.text();
    const stem = normalizeAssetStem(file.name) || 'sketch';
    const normalized = normalizeRnoteSvgForExcalidraw(rawSvg);
    const lib = buildExcalidrawLibraryFromSvg(normalized.svg, { stem, name: stem });
    const paths = buildStickerAssetPaths({ stem, thumbExt: '.svg' });
    const sidecar = buildStickerArtAssetSidecar({
      stem,
      title: stem.replace(/[_-]+/g, ' '),
      sourceMaster: paths.sourceMaster,
      vectorMaster: paths.vectorMaster,
      excalidrawLib: paths.excalidrawLib,
      webPreview: paths.vectorMaster,
      tags: ['rnote', 'freehand', 'companion'],
    });
    const companionPath = inputPath.toLowerCase().endsWith('.rnote')
      ? inputPath.replace(/\.rnote$/i, '.svg')
      : paths.vectorMaster;

    const commit = atomicBulkCommit(
      files,
      [
        {
          relativePath: companionPath,
          content: normalized.svg,
          extra: {
            previewUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(normalized.svg)}`,
          },
        },
        { relativePath: paths.vectorMaster, content: normalized.svg },
        { relativePath: paths.excalidrawLib, content: JSON.stringify(lib, null, 2) },
        { relativePath: paths.sidecarPath, content: sidecar },
      ],
      'rnote_companion_import'
    );
    onFilesChange(commit.nextFiles);
    setStatusMsg(
      `✨ Saved companion ${companionPath} + .excalidrawlib + sidecar (${commit.bakPaths.length} .bak updated)`
    );
  };

  return (
    <section
      aria-label="Rnote Bridge"
      className="rounded-none border-2 border-black bg-[#1E1E2E] p-2 text-[#E6E6FA] shadow-[4px_4px_0px_#000] space-y-2 font-mono text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-2 border-black bg-[#2E1A47] p-2">
        <span className="font-bold uppercase text-[#FFFBEB]">
          🐾 Rnote Bridge — Freehand / Ink Sketching (`rnote-cli`)
        </span>
        <span className="border border-black bg-[#FFFBEB] px-1.5 py-0.5 text-[10px] font-bold text-black">
          Auto-Companion .svg / .pdf
        </span>
      </div>

      {statusMsg && (
        <div role="status" className="border border-black bg-[#2E1A47] p-2 text-[11px] text-[#FFFBEB]">
          {statusMsg}
        </div>
      )}

      <div className="grid grid-cols-1 gap-2 border-2 border-black bg-[#1E1E2E] p-2 md:grid-cols-3">
        <label className="block space-y-1">
          <span className="text-[10px] uppercase text-[#FFFBEB]">Source `.rnote` Path</span>
          <input
            type="text"
            value={inputPath}
            onChange={(e) => setInputPath(e.target.value)}
            className="w-full rounded-none border-2 border-black bg-[#2E1A47] px-2 py-1 text-[11px] text-[#E6E6FA]"
          />
        </label>
        <label className="block space-y-1">
          <span className="text-[10px] uppercase text-[#FFFBEB]">Export Mode</span>
          <select
            value={mode}
            onChange={(e) => {
              const nextMode = e.target.value as RnoteExportMode;
              setMode(nextMode);
              if (nextMode === 'doc' && format !== 'svg' && format !== 'pdf') setFormat('svg');
              if (nextMode !== 'doc' && format === 'pdf') setFormat('png');
            }}
            className="w-full rounded-none border-2 border-black bg-[#2E1A47] px-2 py-1 text-[11px]"
          >
            <option value="doc">doc (.svg / .pdf)</option>
            <option value="pages">pages (.png / .jpg)</option>
            <option value="selection">selection (.png / .jpg / .svg)</option>
          </select>
        </label>
        <label className="block space-y-1">
          <span className="text-[10px] uppercase text-[#FFFBEB]">Output Format</span>
          <select
            value={format}
            onChange={(e) => setFormat(e.target.value as RnoteExportFormat)}
            className="w-full rounded-none border-2 border-black bg-[#2E1A47] px-2 py-1 text-[11px]"
          >
            {mode === 'doc' ? (
              <>
                <option value="svg">svg</option>
                <option value="pdf">pdf</option>
              </>
            ) : (
              <>
                <option value="png">png</option>
                <option value="jpg">jpg</option>
                {mode === 'selection' && <option value="svg">svg</option>}
              </>
            )}
          </select>
        </label>
      </div>

      <div className="space-y-1.5 border-2 border-black bg-black/50 p-2 text-[11px]">
        <div className="text-[#FFFBEB]">
          Companion beside master: <code>{spec.companionPath}</code>
        </div>
        <div className="overflow-x-auto border border-black bg-[#1E1E2E] p-1.5 text-[#E6E6FA]">
          <code>{spec.rnoteCliCommand}</code>
        </div>
        <div className="overflow-x-auto border border-black bg-[#1E1E2E] p-1.5 text-[#FFFBEB]">
          <code>{spec.stickerScriptCommand}</code>
        </div>
        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            disabled={isRunning}
            onClick={() => void handleRunViaRunner()}
            className="rounded-none border-2 border-black bg-[#FFFBEB] px-2.5 py-1 font-bold text-black shadow-[2px_2px_0px_#000] disabled:opacity-50"
          >
            {isRunning ? 'Exporting...' : 'Run Export via Runner Queue'}
          </button>
          <input
            ref={svgInputRef}
            type="file"
            accept=".svg"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (f) await handleImportSvgAsCompanion(f);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => svgInputRef.current?.click()}
            className="rounded-none border-2 border-black bg-[#E6E6FA] px-2.5 py-1 font-bold text-black shadow-[2px_2px_0px_#000]"
          >
            Attach Exported .svg Companion
          </button>
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard?.writeText(spec.stickerScriptCommand);
              setStatusMsg('✨ Copied scripts/rnote_save_as_sticker.mjs command');
            }}
            className="rounded-none border border-black bg-[#2E1A47] px-2.5 py-1 text-[#FFFBEB]"
          >
            Copy Sticker Script Cmd
          </button>
        </div>
      </div>

      <div className="border-2 border-black bg-[#2E1A47] p-2 space-y-1">
        <div className="font-bold text-[#FFFBEB]">
          Indexed `.rnote` Masters ({rnoteList.length})
        </div>
        {rnoteList.length === 0 ? (
          <div className="border border-black bg-[#1E1E2E] p-2 text-[11px] text-[#E6E6FA]/80">
            ⏳ No `.rnote` files loaded in current vault yet.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-0 border border-black">
            {rnoteList.map((item) => (
              <button
                key={item.rnotePath}
                type="button"
                onClick={() => setInputPath(item.rnotePath)}
                className="flex flex-wrap items-center justify-between gap-2 border-b border-black bg-[#1E1E2E] px-2 py-1 text-left text-[11px] hover:bg-[#2E1A47]"
              >
                <span>{item.rnotePath}</span>
                <span className="flex gap-1">
                  <span className="border border-black bg-[#FFFBEB] px-1 text-[10px] font-bold text-black">
                    {item.hasCompanionSvg ? '✨ SVG' : '⏳ SVG'}
                  </span>
                  <span className="border border-black bg-[#E6E6FA] px-1 text-[10px] font-bold text-black">
                    {item.hasCompanionPdf ? '✨ PDF' : '⏳ PDF'}
                  </span>
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};

export default RnoteBridgePanel;
