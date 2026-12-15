import { loadStickyPrefs, saveStickyPrefs } from '../utils/stickyPrefs';

export type ModuleKind = 'preinstalled-local' | 'downloadable';

export type ModuleStatus =
  | 'Ready (Local)'
  | 'Downloaded & Enabled'
  | 'Offline — queued'
  | 'Disabled';

export interface OnboardingModuleSpec {
  id: string;
  name: string;
  namespace: string;
  kind: ModuleKind;
  badge: string;
  defaultEnabled: boolean;
  description: string;
  manifestUrl?: string;
}

export interface ModuleEnableState {
  enabled: boolean;
  status: ModuleStatus;
  cachedManifest?: Record<string, unknown>;
}

export const MODULE_STATES_STORAGE_KEY = 'anymd_module_states_v1';

export const DEFAULT_ONBOARDING_MODULES: OnboardingModuleSpec[] = [
  {
    id: 'vaultr',
    name: 'Vaultr',
    namespace: 'vaultr',
    kind: 'preinstalled-local',
    badge: 'Pre-installed · Local',
    defaultEnabled: true,
    description:
      'Low-latency sidecar placeholder & .agv-sidecar.yaml metadata pipeline under plugin_meta.vaultr.',
  },
  {
    id: 'anyzip',
    name: 'AnyZip',
    namespace: 'anyzip',
    kind: 'preinstalled-local',
    badge: 'Pre-installed · Local',
    defaultEnabled: true,
    description:
      'Structural wireframe, slot-beat, and YAML delta-render schema engine under plugin_meta.anyzip.',
  },
  {
    id: 'kittlibr',
    name: 'Kittlibr',
    namespace: 'kittlibr',
    kind: 'downloadable',
    badge: 'Download & Enable',
    defaultEnabled: false,
    manifestUrl:
      'https://raw.githubusercontent.com/t3hkitty/anymd-plugins/main/kittlibr/anymd-ext.json',
    description:
      'Library metadata bridge under plugin_meta.kittlibr (fetched & cached for offline use).',
  },
];

export function getDefaultModuleStates(): Record<string, ModuleEnableState> {
  const out: Record<string, ModuleEnableState> = {};
  for (const mod of DEFAULT_ONBOARDING_MODULES) {
    out[mod.id] = {
      enabled: mod.defaultEnabled,
      status: mod.defaultEnabled
        ? mod.kind === 'preinstalled-local'
          ? 'Ready (Local)'
          : 'Offline — queued'
        : 'Disabled',
    };
  }
  return out;
}

export function loadModuleStates(): Record<string, ModuleEnableState> {
  return loadStickyPrefs<Record<string, ModuleEnableState>>(
    MODULE_STATES_STORAGE_KEY,
    getDefaultModuleStates()
  );
}

export function saveModuleStates(states: Record<string, ModuleEnableState>): boolean {
  return saveStickyPrefs(MODULE_STATES_STORAGE_KEY, states);
}

export async function applyModuleSelections(
  selectedIds: string[],
  timeoutMs = 2500
): Promise<Record<string, ModuleEnableState>> {
  const selected = new Set(Array.isArray(selectedIds) ? selectedIds : []);
  const next: Record<string, ModuleEnableState> = {};

  for (const mod of DEFAULT_ONBOARDING_MODULES) {
    if (!selected.has(mod.id)) {
      next[mod.id] = { enabled: false, status: 'Disabled' };
      continue;
    }

    if (mod.kind === 'preinstalled-local') {
      next[mod.id] = { enabled: true, status: 'Ready (Local)' };
      continue;
    }

    // Downloadable module: fetch & cache manifest, or queue offline
    if (mod.manifestUrl && typeof fetch === 'function') {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetch(mod.manifestUrl, {
          method: 'GET',
          signal: controller.signal,
        });
        if (res.ok) {
          const manifest = (await res.json().catch(() => ({}))) as Record<string, unknown>;
          next[mod.id] = {
            enabled: true,
            status: 'Downloaded & Enabled',
            cachedManifest: manifest,
          };
          continue;
        }
      } catch {
        // Offline / unreachable — queue cleanly
      } finally {
        clearTimeout(timer);
      }
    }

    next[mod.id] = { enabled: true, status: 'Offline — queued' };
  }

  saveModuleStates(next);
  return next;
}
