/**
 * Runner Queue Client (`src/extensions/runnerQueueClient.ts`)
 *
 * Talks to the unified on-demand `/api/runner/*` endpoints exposed by
 * `src/daemon/anymd_daemon.py` (local PC or `kittzlow` 1 GB VPS runner).
 */

export type RunnerToolName = 'rclone' | 'pandoc' | 'libreoffice' | 'rnote-cli';

export interface RunnerToolStatus {
  available: boolean;
  path: string | null;
  status?: 'available' | 'unavailable';
  note?: string | null;
}

export interface RunnerCapabilitiesResponse {
  tools: Record<RunnerToolName, RunnerToolStatus>;
  checked_at: string;
}

export interface RunnerJobRecord {
  id: string;
  tool: RunnerToolName;
  args: string[];
  status: 'ok' | 'error' | 'unavailable' | 'skipped' | 'tool_missing' | 'timeout';
  availability?: 'available' | 'unavailable';
  skipped?: boolean;
  binary?: string;
  returncode: number;
  stdout: string;
  stderr: string;
  output_path: string | null;
  bak_path: string | null;
  started_at: string;
  duration_ms: number;
}

export interface RunnerJobRequest {
  tool: RunnerToolName;
  args: string[];
  output_path?: string;
  timeout_s?: number;
}

export const DEFAULT_RUNNER_BASE_URL = 'http://localhost:3050';
export const RUNNER_BASE_STORAGE_KEY = 'anymd_runner_base_url_v1';

export function loadRunnerBaseUrl(): string {
  try {
    if (typeof localStorage === 'undefined') return DEFAULT_RUNNER_BASE_URL;
    return localStorage.getItem(RUNNER_BASE_STORAGE_KEY) || DEFAULT_RUNNER_BASE_URL;
  } catch {
    return DEFAULT_RUNNER_BASE_URL;
  }
}

export function saveRunnerBaseUrl(url: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(RUNNER_BASE_STORAGE_KEY, url.trim().replace(/\/+$/, ''));
  } catch {
    // Ignore storage errors
  }
}

export function assertNoDryRunArgs(args: string[]): void {
  if (args.some((a) => a.trim() === '--dry-run')) {
    throw new Error('Dry-run flags are forbidden on Runner Queue jobs.');
  }
}

export async function fetchRunnerCapabilities(
  baseUrl = loadRunnerBaseUrl()
): Promise<RunnerCapabilitiesResponse> {
  const cleanBase = baseUrl.trim().replace(/\/+$/, '');
  const res = await fetch(`${cleanBase}/api/runner/capabilities`);
  if (!res.ok) {
    throw new Error(`Runner capabilities check failed (HTTP ${res.status})`);
  }
  return (await res.json()) as RunnerCapabilitiesResponse;
}

export async function fetchRunnerJobs(
  baseUrl = loadRunnerBaseUrl()
): Promise<RunnerJobRecord[]> {
  const cleanBase = baseUrl.trim().replace(/\/+$/, '');
  const res = await fetch(`${cleanBase}/api/runner/jobs`);
  if (!res.ok) {
    throw new Error(`Runner job history fetch failed (HTTP ${res.status})`);
  }
  const data = (await res.json()) as { jobs?: RunnerJobRecord[] };
  return Array.isArray(data.jobs) ? data.jobs : [];
}

export async function submitRunnerJob(
  req: RunnerJobRequest,
  baseUrl = loadRunnerBaseUrl()
): Promise<RunnerJobRecord> {
  assertNoDryRunArgs(req.args);
  const cleanBase = baseUrl.trim().replace(/\/+$/, '');
  const res = await fetch(`${cleanBase}/api/runner/jobs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(req),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Runner job failed (HTTP ${res.status})${errText ? `: ${errText}` : ''}`);
  }
  return (await res.json()) as RunnerJobRecord;
}
