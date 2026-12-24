import React, { useMemo, useRef, useState } from 'react';
import {
  BOARD_PAGE_PRESETS,
  buildLayoutArtifactPaths,
  createDefaultLayoutScene,
  createLayoutElement,
  exportExcalidrawSceneToSvg,
  exportSvgToPngDataUrl,
  getPresetDimensions,
  importStructuredElementsFromLibrary,
  serializeExcalidrawScene,
  slugifyLayoutName,
  type BoardPagePresetId,
  type LayoutBoardScene,
  type LayoutElement,
  type LayoutElementType,
} from './excalidrawBoardCore';
import { atomicBulkCommit } from './atomicFlatFile';
import type { PickedVaultFile } from '../utils/localFilePicker';

export interface ExcalidrawLayoutBoardProps {
  files: PickedVaultFile[];
  onFilesChange: (nextFiles: PickedVaultFile[]) => void;
}

/**
 * Optional Lazy-Loaded Excalidraw Layout Board (MS Publisher Counter).
 * Scoped strictly to structured layouts, flyers, page mockups, plot boards, and diagrams.
 * Freehand/stylus sketching is intentionally handled by the separate Rnote Bridge module.
 */
export const ExcalidrawLayoutBoard: React.FC<ExcalidrawLayoutBoardProps> = ({
  files,
  onFilesChange,
}) => {
  const [scene, setScene] = useState<LayoutBoardScene>(() =>
    createDefaultLayoutScene('flyer', 'Story Layout Board')
  );
  const [selectedId, setSelectedId] = useState<string>('el_box_1');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [dragState, setDragState] = useState<{
    id: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const selectedEl = useMemo(
    () => scene.elements.find((e) => e.id === selectedId) ?? null,
    [scene.elements, selectedId]
  );

  const libraryFiles = useMemo(
    () => files.filter((f) => f.relativePath.toLowerCase().endsWith('.excalidrawlib')),
    [files]
  );

  const updateElement = (id: string, patch: Partial<LayoutElement>) => {
    setScene((prev) => ({
      ...prev,
      elements: prev.elements.map((el) => (el.id === id ? { ...el, ...patch } : el)),
    }));
  };

  const handleAddElement = (type: LayoutElementType) => {
    const offset = (scene.elements.length % 6) * 24;
    const el = createLayoutElement(type, { x: 48 + offset, y: 80 + offset });
    setScene((prev) => ({ ...prev, elements: [...prev.elements, el] }));
    setSelectedId(el.id);
    setStatusMsg(`Added structured ${type} block`);
  };

  const handleDeleteSelected = () => {
    if (!selectedId) return;
    setScene((prev) => ({
      ...prev,
      elements: prev.elements.filter((el) => el.id !== selectedId),
    }));
    setSelectedId('');
    setStatusMsg('Removed selected layout element');
  };

  const handleChangePreset = (presetId: BoardPagePresetId) => {
    const preset = getPresetDimensions(presetId);
    setScene((prev) => ({
      ...prev,
      preset: preset.id,
      width: preset.width,
      height: preset.height,
    }));
    setStatusMsg(`Canvas resized to ${preset.label}`);
  };

  const handleMoveOrder = (direction: 'up' | 'down') => {
    if (!selectedId) return;
    setScene((prev) => {
      const idx = prev.elements.findIndex((e) => e.id === selectedId);
      if (idx < 0) return prev;
      const targetIdx = direction === 'up' ? idx + 1 : idx - 1;
      if (targetIdx < 0 || targetIdx >= prev.elements.length) return prev;
      const next = [...prev.elements];
      const [item] = next.splice(idx, 1);
      next.splice(targetIdx, 0, item);
      return { ...prev, elements: next };
    });
  };

  const handleImportLibrary = (libFile: PickedVaultFile) => {
    try {
      const imported = importStructuredElementsFromLibrary(libFile.content || '{}');
      if (imported.length === 0) {
        setStatusMsg(
          `⏳ ${libFile.name} contains only freehand strokes (use Rnote Bridge for ink assets).`
        );
        return;
      }
      setScene((prev) => ({ ...prev, elements: [...prev.elements, ...imported] }));
      setSelectedId(imported[0].id);
      setStatusMsg(`✨ Imported ${imported.length} structured shape(s) from ${libFile.name}`);
    } catch {
      setStatusMsg(`Could not parse ${libFile.name} as .excalidrawlib JSON`);
    }
  };

  const handleSaveArtifacts = async () => {
    const slug = slugifyLayoutName(scene.slug || scene.title);
    const paths = buildLayoutArtifactPaths(slug);
    const excalidrawJson = JSON.stringify(serializeExcalidrawScene({ ...scene, slug }), null, 2);
    const svgText = exportExcalidrawSceneToSvg({ ...scene, slug });
    const pngDataUrl = await exportSvgToPngDataUrl(svgText, scene.width, scene.height);

    const sidecarYaml = [
      'schema: "anymd/layout_board"',
      `title: ${JSON.stringify(scene.title)}`,
      `preset: ${JSON.stringify(scene.preset)}`,
      `width: ${scene.width}`,
      `height: ${scene.height}`,
      'renditions:',
      `  layout_json: ${JSON.stringify(paths.excalidrawPath)}`,
      `  vector_export: ${JSON.stringify(paths.svgPath)}`,
      `  raster_export: ${JSON.stringify(paths.pngPath)}`,
      `png_exported: ${pngDataUrl ? 'true' : 'false'}`,
      '',
    ].join('\n');

    const updates = [
      { relativePath: paths.excalidrawPath, content: excalidrawJson },
      {
        relativePath: paths.svgPath,
        content: svgText,
        extra: { previewUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgText)}` },
      },
      { relativePath: paths.metaPath, content: sidecarYaml },
    ];

    if (pngDataUrl) {
      updates.push({
        relativePath: paths.pngPath,
        content: pngDataUrl,
        extra: { previewUrl: pngDataUrl },
      });
    }

    const commit = atomicBulkCommit(files, updates, 'excalidraw_layout_save');
    onFilesChange(commit.nextFiles);
    setStatusMsg(
      `✨ Saved ${paths.excalidrawPath} + ${paths.svgPath}${pngDataUrl ? ` + ${paths.pngPath}` : ''} (${commit.bakPaths.length} .bak updated)`
    );
  };

  const handleDownloadBlob = (filename: string, content: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const beginDrag = (el: LayoutElement, e: React.MouseEvent<SVGElement>) => {
    e.stopPropagation();
    setSelectedId(el.id);
    setDragState({
      id: el.id,
      startX: e.clientX,
      startY: e.clientY,
      origX: el.x,
      origY: el.y,
    });
  };

  const onCanvasMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!dragState || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const scaleX = rect.width > 0 ? scene.width / rect.width : 1;
    const scaleY = rect.height > 0 ? scene.height / rect.height : 1;
    const dx = Math.round((e.clientX - dragState.startX) * scaleX);
    const dy = Math.round((e.clientY - dragState.startY) * scaleY);
    updateElement(dragState.id, {
      x: Math.max(0, Math.min(scene.width - 20, dragState.origX + dx)),
      y: Math.max(0, Math.min(scene.height - 20, dragState.origY + dy)),
    });
  };

  const endDrag = () => setDragState(null);

  return (
    <section
      aria-label="Excalidraw Layout Board"
      className="rounded-none border-2 border-black bg-[#1E1E2E] p-2 text-[#E6E6FA] shadow-[4px_4px_0px_#000] space-y-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-2 border-black bg-[#2E1A47] p-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-xs font-bold uppercase text-[#FFFBEB]">
            💜 Excalidraw Layout Board (MS Publisher Counter)
          </span>
          <span className="border border-black bg-[#1E1E2E] px-1.5 py-0.5 font-mono text-[10px]">
            Client-Side · Zero Freehand Hooks
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <input
            type="text"
            aria-label="Layout board title"
            value={scene.title}
            onChange={(e) =>
              setScene((prev) => ({
                ...prev,
                title: e.target.value,
                slug: slugifyLayoutName(e.target.value),
              }))
            }
            className="w-40 rounded-none border-2 border-black bg-[#1E1E2E] px-2 py-1 font-mono text-[11px] text-[#FFFBEB]"
          />
          <select
            aria-label="Page preset"
            value={scene.preset}
            onChange={(e) => handleChangePreset(e.target.value as BoardPagePresetId)}
            className="rounded-none border-2 border-black bg-[#1E1E2E] px-2 py-1 font-mono text-[11px] text-[#E6E6FA]"
          >
            {BOARD_PAGE_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => void handleSaveArtifacts()}
            className="rounded-none border-2 border-black bg-[#FFFBEB] px-2.5 py-1 font-mono text-[11px] font-bold text-black shadow-[2px_2px_0px_#000]"
          >
            Save .excalidraw + .svg/.png
          </button>
        </div>
      </div>

      {statusMsg && (
        <div
          role="status"
          className="border border-black bg-[#2E1A47] px-2 py-1 font-mono text-[11px] text-[#FFFBEB]"
        >
          {statusMsg}
        </div>
      )}

      {/* Structured Element Toolbar (no freehand/stylus pen tools) */}
      <div className="flex flex-wrap items-center gap-1 border-2 border-black bg-[#1E1E2E] p-1.5 font-mono text-[11px]">
        {(['rectangle', 'ellipse', 'diamond', 'text', 'arrow', 'frame'] as LayoutElementType[]).map(
          (type) => (
            <button
              key={type}
              type="button"
              onClick={() => handleAddElement(type)}
              className="rounded-none border border-black bg-[#2E1A47] px-2 py-1 text-[#FFFBEB] hover:bg-[#3f2561]"
            >
              + {type}
            </button>
          )
        )}
        <button
          type="button"
          onClick={() =>
            handleDownloadBlob(
              `${slugifyLayoutName(scene.slug)}.excalidraw`,
              JSON.stringify(serializeExcalidrawScene(scene), null, 2),
              'application/json'
            )
          }
          className="ml-auto rounded-none border border-black bg-[#E6E6FA] px-2 py-1 font-bold text-black"
        >
          Export .excalidraw
        </button>
        <button
          type="button"
          onClick={() =>
            handleDownloadBlob(
              `${slugifyLayoutName(scene.slug)}.svg`,
              exportExcalidrawSceneToSvg(scene),
              'image/svg+xml'
            )
          }
          className="rounded-none border border-black bg-[#FFFBEB] px-2 py-1 font-bold text-black"
        >
          Export .svg
        </button>
      </div>

      <div className="grid grid-cols-1 gap-0 border-2 border-black lg:grid-cols-[1fr_260px]">
        <div className="overflow-auto bg-[#0d0b14] p-2">
          <svg
            ref={svgRef}
            viewBox={`0 0 ${scene.width} ${scene.height}`}
            onMouseMove={onCanvasMouseMove}
            onMouseUp={endDrag}
            onMouseLeave={endDrag}
            onClick={() => setSelectedId('')}
            className="mx-auto block w-full max-w-[780px] border-2 border-black bg-[#FFFBEB] shadow-[4px_4px_0px_#000]"
          >
            <rect x={0} y={0} width={scene.width} height={scene.height} fill={scene.backgroundColor} />
            {scene.elements.map((el) => {
              const isSel = el.id === selectedId;
              const cx = el.x + el.width / 2;
              const cy = el.y + el.height / 2;
              const fill = el.backgroundColor === 'transparent' ? 'none' : el.backgroundColor;
              return (
                <g
                  key={el.id}
                  onMouseDown={(e) => beginDrag(el, e)}
                  style={{ cursor: 'move' }}
                >
                  {(el.type === 'rectangle' || el.type === 'frame') && (
                    <>
                      <rect
                        x={el.x}
                        y={el.y}
                        width={el.width}
                        height={el.height}
                        fill={fill}
                        stroke={isSel ? '#8B5CF6' : el.strokeColor}
                        strokeWidth={isSel ? el.strokeWidth + 2 : el.strokeWidth}
                        strokeDasharray={el.type === 'frame' ? '6 4' : undefined}
                      />
                      {el.text && (
                        <text
                          x={el.x + 12}
                          y={el.y + Math.min(34, el.height / 2 + 6)}
                          fontSize={el.fontSize}
                          fontFamily="sans-serif"
                          fill="#1E1E2E"
                        >
                          {el.text}
                        </text>
                      )}
                    </>
                  )}
                  {el.type === 'ellipse' && (
                    <>
                      <ellipse
                        cx={cx}
                        cy={cy}
                        rx={el.width / 2}
                        ry={el.height / 2}
                        fill={fill}
                        stroke={isSel ? '#8B5CF6' : el.strokeColor}
                        strokeWidth={isSel ? el.strokeWidth + 2 : el.strokeWidth}
                      />
                      {el.text && (
                        <text x={cx} y={cy + 5} textAnchor="middle" fontSize={el.fontSize} fill="#1E1E2E">
                          {el.text}
                        </text>
                      )}
                    </>
                  )}
                  {el.type === 'diamond' && (
                    <>
                      <polygon
                        points={`${cx},${el.y} ${el.x + el.width},${cy} ${cx},${el.y + el.height} ${el.x},${cy}`}
                        fill={fill}
                        stroke={isSel ? '#8B5CF6' : el.strokeColor}
                        strokeWidth={isSel ? el.strokeWidth + 2 : el.strokeWidth}
                      />
                      {el.text && (
                        <text x={cx} y={cy + 5} textAnchor="middle" fontSize={el.fontSize} fill="#1E1E2E">
                          {el.text}
                        </text>
                      )}
                    </>
                  )}
                  {el.type === 'arrow' && (
                    <line
                      x1={el.x}
                      y1={el.y}
                      x2={el.x + el.width}
                      y2={el.y + el.height}
                      stroke={isSel ? '#8B5CF6' : el.strokeColor}
                      strokeWidth={isSel ? el.strokeWidth + 2 : el.strokeWidth}
                    />
                  )}
                  {el.type === 'text' && (
                    <text
                      x={el.x}
                      y={el.y + el.fontSize}
                      fontSize={el.fontSize}
                      fontFamily="sans-serif"
                      fill={isSel ? '#8B5CF6' : el.strokeColor}
                    >
                      {el.text}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        </div>

        {/* Property Inspector */}
        <aside className="border-t-2 border-black bg-[#2E1A47] p-2 font-mono text-[11px] lg:border-l-2 lg:border-t-0 space-y-2">
          <div className="font-bold uppercase text-[#FFFBEB]">Element Inspector</div>
          {!selectedEl ? (
            <div className="border border-black bg-[#1E1E2E] p-2 text-[#E6E6FA]/80">
              Select a structured block on the page or add one above.
            </div>
          ) : (
            <div className="space-y-1.5">
              <div className="border border-black bg-[#1E1E2E] px-2 py-1 text-[#FFFBEB]">
                {selectedEl.type} · {selectedEl.id}
              </div>
              <label className="block">
                <span className="text-[10px] text-[#E6E6FA]">Label / Text</span>
                <input
                  type="text"
                  value={selectedEl.text}
                  onChange={(e) => updateElement(selectedEl.id, { text: e.target.value })}
                  className="mt-0.5 w-full rounded-none border border-black bg-[#1E1E2E] px-1.5 py-1 text-[#FFFBEB]"
                />
              </label>
              <div className="grid grid-cols-2 gap-1">
                {(['x', 'y', 'width', 'height'] as const).map((dim) => (
                  <label key={dim} className="block">
                    <span className="text-[10px] uppercase">{dim}</span>
                    <input
                      type="number"
                      value={selectedEl[dim]}
                      onChange={(e) =>
                        updateElement(selectedEl.id, { [dim]: Number(e.target.value) || 0 })
                      }
                      className="mt-0.5 w-full rounded-none border border-black bg-[#1E1E2E] px-1.5 py-1 text-[#FFFBEB]"
                    />
                  </label>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-1">
                <label className="block">
                  <span className="text-[10px]">Fill</span>
                  <input
                    type="text"
                    value={selectedEl.backgroundColor}
                    onChange={(e) =>
                      updateElement(selectedEl.id, { backgroundColor: e.target.value })
                    }
                    className="mt-0.5 w-full rounded-none border border-black bg-[#1E1E2E] px-1.5 py-1"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px]">Stroke</span>
                  <input
                    type="text"
                    value={selectedEl.strokeColor}
                    onChange={(e) => updateElement(selectedEl.id, { strokeColor: e.target.value })}
                    className="mt-0.5 w-full rounded-none border border-black bg-[#1E1E2E] px-1.5 py-1"
                  />
                </label>
              </div>
              <div className="flex gap-1 pt-1">
                <button
                  type="button"
                  onClick={() => handleMoveOrder('up')}
                  className="flex-1 rounded-none border border-black bg-[#1E1E2E] px-1 py-1"
                >
                  Bring Fwd
                </button>
                <button
                  type="button"
                  onClick={() => handleMoveOrder('down')}
                  className="flex-1 rounded-none border border-black bg-[#1E1E2E] px-1 py-1"
                >
                  Send Back
                </button>
                <button
                  type="button"
                  onClick={handleDeleteSelected}
                  className="rounded-none border border-black bg-rose-900 px-2 py-1 text-white"
                >
                  Del
                </button>
              </div>
            </div>
          )}

          {libraryFiles.length > 0 && (
            <div className="border-t border-black pt-2 space-y-1">
              <div className="font-bold text-[#FFFBEB]">Vault .excalidrawlib Assets</div>
              {libraryFiles.map((lf) => (
                <button
                  key={lf.relativePath}
                  type="button"
                  onClick={() => handleImportLibrary(lf)}
                  className="block w-full truncate rounded-none border border-black bg-[#1E1E2E] px-2 py-1 text-left hover:bg-[#3f2561]"
                >
                  + {lf.name}
                </button>
              ))}
            </div>
          )}
        </aside>
      </div>
    </section>
  );
};

export default ExcalidrawLayoutBoard;
