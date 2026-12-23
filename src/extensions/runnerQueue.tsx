import React, { useState } from 'react';
import {
  fetchRunnerCapabilities,
  fetchRunnerJobs,
  loadRunnerBaseUrl,
  saveRunnerBaseUrl,
  submitRunnerJob,
  type RunnerCapabilitiesResponse,
  type RunnerJobRecord,
  type RunnerToolName,
} from './runnerQueueClient';

const ALLOWED_TOOLS: RunnerToolName[] = ['rclone', 'pandoc', 'libreoffice', 'rnote-cli'];

/**
 * Optional Lazy-Loaded Runner Queue panel (1 GB VPS / Local PC).
 * Calls native `rclone`, `pandoc`, `libreoffice`, and `rnote-cli` on demand.
 */
export const RunnerQueuePanel: React.FC = () => {
  const [baseUrl, setBaseUrl] = useState<string>(() => loadRunnerBaseUrl());
  const [caps, setCaps] = useState<RunnerCapabilitiesResponse | null>(null);
  const [jobs, setJobs] = useState<RunnerJobRecord[]>([]);
  const [tool, setTool] = useState<RunnerToolName>('pandoc');
  const [rawArgs, setRawArgs] = useState('input.md -o output.docx');
  const [outputPath, setOutputPath] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleProbe = async () => {
    setBusy(true);
    saveRunnerBaseUrl(baseUrl);
    try {
      const [c, j] = await Promise.all([
        fetchRunnerCapabilities(baseUrl),
        fetchRunnerJobs(baseUrl).catch(() => []),
      ]);
      setCaps(c);
      setJobs(j);
      setStatusMsg(`✨ Probed runner at ${baseUrl}`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Runner unreachable');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async () => {
    setBusy(true);
    saveRunnerBaseUrl(baseUrl);
    const args = rawArgs.trim().split(/\s+/).filter(Boolean);
    try {
      const result = await submitRunnerJob(
        {
          tool,
          args,
          output_path: outputPath.trim() || undefined,
        },
        baseUrl
      );
      setJobs((prev) => [result, ...prev]);
      setStatusMsg(
        result.status === 'ok'
          ? `✨ ${result.tool} finished (${result.duration_ms}ms)`
          : result.status === 'skipped'
            ? `⏳ ${result.tool} skipped (unavailable): ${result.stderr}`
            : `⏳ ${result.tool} returned ${result.status}: ${result.stderr}`
      );
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Job submission failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-label="Runner Queue"
      className="rounded-none border-2 border-black bg-[#1E1E2E] p-2 text-[#E6E6FA] shadow-[4px_4px_0px_#000] space-y-2 font-mono text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-2 border-black bg-[#2E1A47] p-2">
        <span className="font-bold uppercase text-[#FFFBEB]">
          🐾 Runner Queue — On-Demand Native Jobs (No Docker)
        </span>
        <div className="flex items-center gap-1">
          <input
            type="text"
            aria-label="Runner base URL"
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            className="w-52 rounded-none border-2 border-black bg-[#1E1E2E] px-2 py-1 text-[11px] text-[#FFFBEB]"
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleProbe()}
            className="rounded-none border-2 border-black bg-[#FFFBEB] px-2 py-1 text-[11px] font-bold text-black shadow-[2px_2px_0px_#000]"
          >
            Probe Tools
          </button>
        </div>
      </div>

      {statusMsg && (
        <div role="status" className="border border-black bg-[#2E1A47] px-2 py-1 text-[11px] text-[#FFFBEB]">
          {statusMsg}
        </div>
      )}

      {caps && (
        <div className="grid grid-cols-2 gap-0 border-2 border-black sm:grid-cols-4">
          {ALLOWED_TOOLS.map((t) => {
            const info = caps.tools[t];
            return (
              <div key={t} className="border border-black bg-[#1E1E2E] p-2 text-[11px]">
                <div className="font-bold text-[#FFFBEB]">{t}</div>
                <div className="text-[10px] break-all">
                  {info?.available ? `✨ ${info.path}` : `⏳ ${info?.status ?? 'unavailable'}`}
                </div>
                {!info?.available && info?.note && (
                  <div className="mt-0.5 text-[9px] text-amber-200">{info.note}</div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className="grid grid-cols-1 gap-2 border-2 border-black bg-[#2E1A47] p-2 md:grid-cols-[160px_1fr_200px_auto]">
        <select
          aria-label="Runner tool"
          value={tool}
          onChange={(e) => setTool(e.target.value as RunnerToolName)}
          className="rounded-none border-2 border-black bg-[#1E1E2E] px-2 py-1 text-[11px]"
        >
          {ALLOWED_TOOLS.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
        <input
          type="text"
          aria-label="Runner arguments"
          value={rawArgs}
          onChange={(e) => setRawArgs(e.target.value)}
          placeholder="input.md -o output.docx"
          className="rounded-none border-2 border-black bg-[#1E1E2E] px-2 py-1 text-[11px] text-[#FFFBEB]"
        />
        <input
          type="text"
          aria-label="Output path for .bak snapshot"
          value={outputPath}
          onChange={(e) => setOutputPath(e.target.value)}
          placeholder="Output path (.bak)"
          className="rounded-none border-2 border-black bg-[#1E1E2E] px-2 py-1 text-[11px]"
        />
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleSubmit()}
          className="rounded-none border-2 border-black bg-[#E6E6FA] px-3 py-1 font-bold text-black shadow-[2px_2px_0px_#000] disabled:opacity-50"
        >
          Run Live
        </button>
      </div>

      <div className="border-2 border-black bg-[#1E1E2E] p-2 space-y-1">
        <div className="font-bold text-[#FFFBEB]">Recent Jobs ({jobs.length})</div>
        {jobs.length === 0 ? (
          <div className="text-[11px] text-[#E6E6FA]/75">
            No jobs executed in this session yet. Start <code>src/daemon/anymd_daemon.py</code> and click Probe Tools.
          </div>
        ) : (
          <div className="max-h-48 overflow-y-auto space-y-1">
            {jobs.map((j) => (
              <div key={j.id} className="border border-black bg-[#2E1A47] p-1.5 text-[10px]">
                <div className="flex justify-between font-bold text-[#FFFBEB]">
                  <span>
                    {j.status === 'ok' ? '✨' : j.status === 'skipped' ? '⏭️' : '⏳'} {j.tool}{' '}
                    {j.args.join(' ')}
                  </span>
                  <span>
                    {j.status} · rc={j.returncode} · {j.duration_ms}ms
                  </span>
                </div>
                {j.stderr && <pre className="mt-1 whitespace-pre-wrap text-amber-200">{j.stderr}</pre>}
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};

export default RunnerQueuePanel;
