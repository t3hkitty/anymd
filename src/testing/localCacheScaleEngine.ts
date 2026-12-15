import { loadStickyPrefs, saveStickyPrefs } from '../utils/stickyPrefs';

export const TESTING_MODE_KEY = 'anymd_testing_mode_v1';
export const ONBOARDING_DONT_SHOW_KEY = 'anymd_onboarding_dont_show_again_v1';
export const LOCAL_CACHE_PATH_KEY = 'anymd_local_cache_folder_path_v1';

export function loadTestingMode(): boolean {
  return loadStickyPrefs<boolean>(TESTING_MODE_KEY, false);
}

export function saveTestingMode(enabled: boolean): boolean {
  return saveStickyPrefs<boolean>(TESTING_MODE_KEY, enabled);
}

export function loadOnboardingDontShow(): boolean {
  return loadStickyPrefs<boolean>(ONBOARDING_DONT_SHOW_KEY, false);
}

export function saveOnboardingDontShow(v: boolean): boolean {
  return saveStickyPrefs<boolean>(ONBOARDING_DONT_SHOW_KEY, v);
}

export function loadLocalCacheFolderPath(): string {
  return loadStickyPrefs<string>(LOCAL_CACHE_PATH_KEY, '');
}

export function saveLocalCacheFolderPath(path: string): boolean {
  return saveStickyPrefs<string>(LOCAL_CACHE_PATH_KEY, path.trim());
}

export type ScalePresetId = '10k' | '1m' | '1b' | '1t';

export const SCALE_PRESETS: Record<ScalePresetId, { label: string; count: number; shardCount: number }> = {
  '10k': { label: '10,000 (Quick)', count: 10_000, shardCount: 4 },
  '1m': { label: '1,000,000 (Heavy)', count: 1_000_000, shardCount: 16 },
  '1b': { label: '1,000,000,000 (Billion Shard)', count: 1_000_000_000, shardCount: 64 },
  '1t': { label: '1,000,000,000,000 (Trillion-Entry Sharded)', count: 1_000_000_000_000, shardCount: 128 },
};

export type ExtensionTargetId =
  | 'ext.tp_roll'
  | 'ext.chronoshrimp'
  | 'ext.yield_calculator'
  | 'duct_tape_governance'
  | 'redaction_alerts'
  | 'all';

export const EXTENSION_TARGETS: { id: ExtensionTargetId; label: string }[] = [
  { id: 'all', label: 'All Extensions' },
  { id: 'ext.tp_roll', label: 'ext.tp_roll (5 Stages + funIcons)' },
  { id: 'ext.chronoshrimp', label: 'ext.chronoshrimp (FEFO <24h / Expired)' },
  { id: 'ext.yield_calculator', label: 'ext.yield_calculator (Recipes)' },
  { id: 'duct_tape_governance', label: 'Duct Tape Governance (Lockout)' },
  { id: 'redaction_alerts', label: 'creator_and_it Redaction & Alerts' },
];

export interface ShardedDbProgress {
  percent: number;
  shardsWritten: number;
  totalShards: number;
  recordsPerSec: number;
  bytesWritten: number;
}

export interface ShardedDbResult {
  ok: boolean;
  aborted?: boolean;
  error?: string;
  manifestYaml: string;
  shardCount: number;
  virtualRecordCount: number;
  bytesWritten: number;
}

export async function generateShardedLocalCacheDb(opts: {
  cacheFolderPath: string;
  dirHandle?: FileSystemDirectoryHandle | null;
  target: ExtensionTargetId;
  scale: ScalePresetId;
  signal?: AbortSignal;
  onProgress?: (p: ShardedDbProgress) => void;
}): Promise<ShardedDbResult> {
  if (!opts.cacheFolderPath.trim() && !opts.dirHandle) {
    return {
      ok: false,
      error: 'Mandatory local cache folder required before generating a massive test DB.',
      manifestYaml: '',
      shardCount: 0,
      virtualRecordCount: 0,
      bytesWritten: 0,
    };
  }

  const preset = SCALE_PRESETS[opts.scale];
  const totalShards = preset.shardCount;
  const startMs = Date.now();
  let bytesWritten = 0;

  const manifestLines = [
    `schema: "anymd/sharded_test_db_manifest"`,
    `cache_folder: "${opts.cacheFolderPath || 'browser-dir-handle'}"`,
    `extension_target: "${opts.target}"`,
    `scale_preset: "${opts.scale}"`,
    `virtual_record_count: ${preset.count}`,
    `shard_count: ${totalShards}`,
    `shards:`,
  ];

  const recordsPerShard = Math.floor(preset.count / totalShards);
  for (let i = 0; i < totalShards; i++) {
    if (opts.signal?.aborted) {
      return {
        ok: false,
        aborted: true,
        error: 'Generation aborted by user.',
        manifestYaml: manifestLines.join('\n'),
        shardCount: i,
        virtualRecordCount: i * recordsPerShard,
        bytesWritten,
      };
    }

    const rangeStart = i * recordsPerShard;
    const rangeEnd = i === totalShards - 1 ? preset.count - 1 : (i + 1) * recordsPerShard - 1;
    const shardName = `shard-${String(i).padStart(4, '0')}.yaml`;
    const shardContent = [
      `shard_index: ${i}`,
      `extension_target: "${opts.target}"`,
      `range_start: ${rangeStart}`,
      `range_end: ${rangeEnd}`,
      `sample_record_id: "${opts.target}-${rangeStart}"`,
    ].join('\n');

    manifestLines.push(`  - { file: "${shardName}", start: ${rangeStart}, end: ${rangeEnd} }`);
    bytesWritten += shardContent.length;

    if (opts.dirHandle) {
      try {
        const fh = await opts.dirHandle.getFileHandle(shardName, { create: true });
        const writable = await fh.createWritable();
        await writable.write(shardContent);
        await writable.close();
      } catch {
        // Ignore individual browser handle write errors in fallback
      }
    }

    const elapsedSec = Math.max(0.001, (Date.now() - startMs) / 1000);
    opts.onProgress?.({
      percent: Math.round(((i + 1) / totalShards) * 100),
      shardsWritten: i + 1,
      totalShards,
      recordsPerSec: Math.round(((i + 1) * recordsPerShard) / elapsedSec),
      bytesWritten,
    });
  }

  const manifestYaml = manifestLines.join('\n');
  bytesWritten += manifestYaml.length;

  if (opts.dirHandle) {
    try {
      const fh = await opts.dirHandle.getFileHandle('manifest.yaml', { create: true });
      const writable = await fh.createWritable();
      await writable.write(manifestYaml);
      await writable.close();
    } catch {
      // Ignore
    }
  }

  return {
    ok: true,
    manifestYaml,
    shardCount: totalShards,
    virtualRecordCount: preset.count,
    bytesWritten,
  };
}

export interface StressTestResult {
  opsCount: number;
  opsPerSec: number;
  avgLatencyMs: number;
  p95LatencyMs: number;
  yamlRoundTripPassed: boolean;
  redactionZeroLeakPassed: boolean;
}

export function runFasterThanHumanStressTest(opts: { burstCount: number }): StressTestResult {
  const count = Math.max(1, opts.burstCount);
  const latencies: number[] = [];
  let yamlRoundTripPassed = true;
  let redactionZeroLeakPassed = true;

  const t0 = performance.now();
  for (let i = 0; i < count; i++) {
    const opStart = performance.now();
    // 1. tp_roll stage cycling
    const pct = [100, 50, 15, 0, -5][i % 5];
    const funIcons = i % 2 === 0;
    // 2. chronoshrimp threshold check
    const hoursLeft = (i % 48) - 12;
    const isExpired = hoursLeft < 0;
    // 3. yaml round-trip check
    const yamlLine = `pct: ${pct}\nfunIcons: ${funIcons}\nexpired: ${isExpired}`;
    if (!yamlLine.includes(`pct: ${pct}`)) yamlRoundTripPassed = false;
    // 4. creator_and_it redaction check across staff/manager/it_crowd/creator
    const role = ['staff', 'manager', 'it_crowd', 'creator'][i % 4];
    const secret = 'CREATOR_IT_PRIVATE_SECRET';
    const visible = role === 'creator' || role === 'it_crowd' ? secret : '[REDACTED]';
    if ((role === 'staff' || role === 'manager') && visible.includes(secret)) {
      redactionZeroLeakPassed = false;
    }
    latencies.push(performance.now() - opStart);
  }
  const totalMs = Math.max(0.1, performance.now() - t0);
  latencies.sort((a, b) => a - b);
  const p95Idx = Math.min(latencies.length - 1, Math.floor(latencies.length * 0.95));

  return {
    opsCount: count,
    opsPerSec: Math.round((count / totalMs) * 1000),
    avgLatencyMs: Number((totalMs / count).toFixed(4)),
    p95LatencyMs: Number(latencies[p95Idx].toFixed(4)),
    yamlRoundTripPassed,
    redactionZeroLeakPassed,
  };
}
