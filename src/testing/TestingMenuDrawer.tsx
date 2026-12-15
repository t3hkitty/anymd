import React, { useRef, useState } from 'react';
import {
  EXTENSION_TARGETS,
  SCALE_PRESETS,
  generateShardedLocalCacheDb,
  loadLocalCacheFolderPath,
  runFasterThanHumanStressTest,
  saveLocalCacheFolderPath,
  type ExtensionTargetId,
  type ScalePresetId,
  type ShardedDbProgress,
  type StressTestResult,
} from './localCacheScaleEngine';
import { buildLanTestingBundleZip } from './lanTestingBundle';
import { logQaEvent } from '../utils/qaLogger';

export interface TestingMenuDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  testingMode: boolean;
  onToggleTestingMode: (enabled: boolean) => void;
}

export const TestingMenuDrawer: React.FC<TestingMenuDrawerProps> = ({
  isOpen,
  onClose,
  testingMode,
  onToggleTestingMode,
}) => {
  const [cacheFolderPath, setCacheFolderPath] = useState<string>(() => loadLocalCacheFolderPath());
  const [dirHandle, setDirHandle] = useState<FileSystemDirectoryHandle | null>(null);
  const [target, setTarget] = useState<ExtensionTargetId>('all');
  const [scale, setScale] = useState<ScalePresetId>('10k');
  const [progress, setProgress] = useState<ShardedDbProgress | null>(null);
  const [genStatus, setGenStatus] = useState<string>('');
  const [burstCount, setBurstCount] = useState<number>(1000);
  const [stressResult, setStressResult] = useState<StressTestResult | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm">
      <div className="h-full w-full max-w-xl overflow-y-auto border-l border-[#8B5CF6]/40 bg-[#151221] p-5 text-slate-100 shadow-2xl space-y-4">
        <div className="flex items-center justify-between border-b border-neutral-800 pb-3">
          <div>
            <h2 className="text-base font-bold text-[#C4B5FD]">anyMD Testing Lab</h2>
            <p className="text-[11px] text-slate-400">
              Sharded Local Cache DB Generator, LAN Bundle, &amp; Faster-Than-Human Stress Runner
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-neutral-700 px-2.5 py-1 text-xs text-slate-300 hover:border-[#8B5CF6]"
          >
            Close
          </button>
        </div>

        <label className="flex cursor-pointer items-center justify-between rounded-lg border border-amber-500/40 bg-amber-950/25 p-3 text-xs">
          <div>
            <div className="font-bold text-amber-200">Testing Mode (Suppress Popups)</div>
            <div className="text-[10px] text-amber-300/80">
              Suppresses onboarding on refresh, Pages splash, and repetitive confirmation dialogs.
            </div>
          </div>
          <input
            type="checkbox"
            checked={testingMode}
            onChange={(e) => onToggleTestingMode(e.target.checked)}
            className="h-4 w-4 accent-[#8B5CF6]"
          />
        </label>

        <div className="space-y-2 rounded-lg border border-[#8B5CF6]/30 bg-[#0d0b14] p-3">
          <div className="text-xs font-bold text-[#C4B5FD]">
            1. Mandatory Local Cache Folder (Hard Gate)
          </div>
          <div className="flex flex-wrap gap-1.5">
            <input
              type="text"
              aria-label="Local Cache Folder Path"
              value={cacheFolderPath}
              onChange={(e) => {
                setCacheFolderPath(e.target.value);
                saveLocalCacheFolderPath(e.target.value);
              }}
              placeholder="M:\meow-vault\anymd-test-cache"
              className="flex-1 rounded border border-neutral-700 bg-[#151221] px-2 py-1 font-mono text-[11px] text-slate-100"
            />
            <button
              type="button"
              onClick={async () => {
                try {
                  const picker = (window as unknown as {
                    showDirectoryPicker?: (o: { mode: string }) => Promise<FileSystemDirectoryHandle>;
                  }).showDirectoryPicker;
                  if (picker) {
                    const h = await picker({ mode: 'readwrite' });
                    setDirHandle(h);
                    setCacheFolderPath(h.name);
                    saveLocalCacheFolderPath(h.name);
                    setGenStatus(`Mounted local cache folder: ${h.name} ✓`);
                  }
                } catch {
                  setGenStatus('Directory picker cancelled or unavailable.');
                }
              }}
              className="rounded border border-[#8B5CF6]/50 bg-[#151221] px-2.5 py-1 text-[11px] font-semibold text-[#C4B5FD]"
            >
              Pick Folder
            </button>
            <button
              type="button"
              onClick={() => {
                if (!cacheFolderPath.trim() && !dirHandle) {
                  setGenStatus('Enter or pick a local cache folder first.');
                  return;
                }
                setGenStatus(`Loaded existing local cache: ${cacheFolderPath || dirHandle?.name} ✓`);
              }}
              className="rounded border border-emerald-500/40 bg-emerald-950/30 px-2.5 py-1 text-[11px] font-semibold text-emerald-200"
            >
              Load Existing Local Cache Folder
            </button>
          </div>
        </div>

        <div className="space-y-2 rounded-lg border border-[#8B5CF6]/30 bg-[#0d0b14] p-3">
          <div className="text-xs font-bold text-[#C4B5FD]">
            2. Extension-Scoped Massive DB Generator
          </div>
          <div className="grid grid-cols-2 gap-2 text-[11px]">
            <select
              aria-label="Extension Target"
              value={target}
              onChange={(e) => setTarget(e.target.value as ExtensionTargetId)}
              className="rounded border border-neutral-700 bg-[#151221] px-2 py-1 text-slate-100"
            >
              {EXTENSION_TARGETS.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
            <select
              aria-label="Scale Preset"
              value={scale}
              onChange={(e) => setScale(e.target.value as ScalePresetId)}
              className="rounded border border-neutral-700 bg-[#151221] px-2 py-1 text-slate-100"
            >
              {(Object.keys(SCALE_PRESETS) as ScalePresetId[]).map((k) => (
                <option key={k} value={k}>
                  {SCALE_PRESETS[k].label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                abortRef.current = new AbortController();
                setGenStatus('Generating sharded DB...');
                const res = await generateShardedLocalCacheDb({
                  cacheFolderPath,
                  dirHandle,
                  target,
                  scale,
                  signal: abortRef.current.signal,
                  onProgress: setProgress,
                });
                if (!res.ok) {
                  setGenStatus(res.error || 'Generation failed');
                  return;
                }
                setGenStatus(
                  `Generated ${res.shardCount} shards (${res.virtualRecordCount.toLocaleString()} virtual records, ${res.bytesWritten} bytes) ✓`
                );
              }}
              className="rounded bg-[#8B5CF6] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#7C3AED]"
            >
              Generate Massive Test DB
            </button>
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className="rounded border border-rose-500/50 bg-rose-950/30 px-2.5 py-1.5 text-xs font-semibold text-rose-200"
            >
              Abort
            </button>
            <button
              type="button"
              onClick={async () => {
                const bytes = await buildLanTestingBundleZip();
                const blob = new Blob([bytes as unknown as BlobPart], { type: 'application/zip' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = 'anymd-lan-testing-bundle.zip';
                a.click();
                URL.revokeObjectURL(url);
                setGenStatus('Downloaded LAN Testing Bundle (.zip) ✓');
              }}
              className="rounded border border-emerald-500/40 bg-emerald-950/30 px-2.5 py-1.5 text-xs font-semibold text-emerald-200"
            >
              Download LAN Testing Bundle (.zip)
            </button>
          </div>
          {progress && (
            <div className="space-y-1">
              <div className="h-2 w-full overflow-hidden rounded bg-neutral-800">
                <div
                  className="h-full bg-[#8B5CF6] transition-all"
                  style={{ width: `${progress.percent}%` }}
                />
              </div>
              <div className="font-mono text-[10px] text-slate-400">
                {progress.percent}% · {progress.shardsWritten}/{progress.totalShards} shards ·{' '}
                {progress.recordsPerSec.toLocaleString()} records/sec · {progress.bytesWritten} bytes
              </div>
            </div>
          )}
          {genStatus && <div className="font-mono text-[10px] text-emerald-300">{genStatus}</div>}
        </div>

        <div className="space-y-2 rounded-lg border border-[#8B5CF6]/30 bg-[#0d0b14] p-3">
          <div className="text-xs font-bold text-[#C4B5FD]">
            3. Faster-Than-Human Interactive Stress Test
          </div>
          <div className="flex items-center gap-2 text-[11px]">
            <select
              aria-label="Stress Burst Count"
              value={burstCount}
              onChange={(e) => setBurstCount(Number(e.target.value))}
              className="rounded border border-neutral-700 bg-[#151221] px-2 py-1 text-slate-100"
            >
              <option value={250}>250 bursts</option>
              <option value={1000}>1,000 bursts</option>
              <option value={5000}>5,000 bursts</option>
            </select>
            <button
              type="button"
              onClick={() => {
                const res = runFasterThanHumanStressTest({ burstCount });
                setStressResult(res);
                logQaEvent(
                  'info',
                  'testing-lab',
                  `Stress test: ${res.opsCount} ops @ ${res.opsPerSec} ops/sec (P95 ${res.p95LatencyMs}ms, zeroLeak=${res.redactionZeroLeakPassed})`
                );
              }}
              className="rounded bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
            >
              Run Faster-Than-Human Stress Test
            </button>
          </div>
          {stressResult && (
            <div className="grid grid-cols-2 gap-1.5 rounded border border-neutral-800 bg-[#151221] p-2 font-mono text-[10px] text-emerald-300">
              <div>Ops/sec: {stressResult.opsPerSec.toLocaleString()}</div>
              <div>Avg / P95: {stressResult.avgLatencyMs}ms / {stressResult.p95LatencyMs}ms</div>
              <div>YAML Round-Trip: {stressResult.yamlRoundTripPassed ? 'PASS ✓' : 'FAIL'}</div>
              <div>Zero-Leak Redaction: {stressResult.redactionZeroLeakPassed ? 'PASS ✓' : 'FAIL'}</div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
