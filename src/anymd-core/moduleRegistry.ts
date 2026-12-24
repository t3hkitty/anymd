import { loadStickyPrefs, saveStickyPrefs } from '../utils/stickyPrefs';

export type ModuleKind = 'preinstalled-local' | 'downloadable';

export type ModuleCategory =
  | 'core'
  | 'creative'
  | 'runner'
  | 'worldbuilding'
  | 'vault';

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
  locked?: boolean;
  category?: ModuleCategory;
  lazy?: boolean;
}

export interface ModuleEnableState {
  enabled: boolean;
  status: ModuleStatus;
  cachedManifest?: Record<string, unknown>;
}

export const MODULE_STATES_STORAGE_KEY = 'anymd_module_states_v1';

export const DEFAULT_ONBOARDING_MODULES: OnboardingModuleSpec[] = [
  {
    id: 'writr-core',
    name: 'writr / Jrnlr Core Editor',
    namespace: 'writr',
    kind: 'preinstalled-local',
    badge: 'Core · Locked On',
    defaultEnabled: true,
    locked: true,
    category: 'core',
    lazy: false,
    description:
      'Flat-file Markdown editor (journal/YYYY/MM/YYYYMMDD-HHMM.md), ScrollScript ({[]}), Hide-Away Writing Box, and lazy Candle Room.',
  },
  {
    id: 'vaultr',
    name: 'Vaultr',
    namespace: 'vaultr',
    kind: 'preinstalled-local',
    badge: 'Pre-installed · Local',
    defaultEnabled: true,
    category: 'vault',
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
    category: 'vault',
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
    category: 'vault',
    manifestUrl:
      'https://raw.githubusercontent.com/t3hkitty/anymd-plugins/main/kittlibr/anymd-ext.json',
    description:
      'Library metadata bridge under plugin_meta.kittlibr (fetched & cached for offline use).',
  },
  {
    id: 'excalidraw-board',
    name: 'Excalidraw Layout Board (MS Publisher Counter)',
    namespace: 'excalidraw',
    kind: 'preinstalled-local',
    badge: 'Optional · Lazy',
    defaultEnabled: false,
    category: 'creative',
    lazy: true,
    description:
      'Client-side layout & diagramming canvas (flyers, mockups, plot boards). Saves .excalidraw JSON + .svg/.png flat files. Zero freehand input coupling.',
  },
  {
    id: 'rnote-bridge',
    name: 'Rnote Bridge (Freehand Sketching)',
    namespace: 'rnote',
    kind: 'preinstalled-local',
    badge: 'Optional · Lazy',
    defaultEnabled: false,
    category: 'creative',
    lazy: true,
    description:
      'Stylus/ink workflow via rnote-cli and scripts/rnote_save_as_sticker.mjs. Auto-saves companion .svg/.pdf beside each .rnote.',
  },
  {
    id: 'runner-queue',
    name: 'Runner Queue (1 GB VPS / Local PC)',
    namespace: 'runner',
    kind: 'preinstalled-local',
    badge: 'Optional · Lazy',
    defaultEnabled: false,
    category: 'runner',
    lazy: true,
    description:
      'On-demand job runner invoking native rclone, pandoc, libreoffice, and rnote-cli subprocesses without persistent daemon bloat.',
  },
  {
    id: 'flying-carpet-qa',
    name: 'Flying Carpet Q&A (Worldbuilding Wizard)',
    namespace: 'flying_carpet',
    kind: 'preinstalled-local',
    badge: 'Optional · Lazy',
    defaultEnabled: false,
    category: 'worldbuilding',
    lazy: true,
    description:
      'Collapsible cascading worldbuilding wizard backed by static world-qa.yaml (quick_vibe / deep_dive / endless_carpet) with opt-in local Ollama.',
  },
];

export function getDefaultModuleStates(): Record<string, ModuleEnableState> {
  const out: Record<string, ModuleEnableState> = {};
  for (const mod of DEFAULT_ONBOARDING_MODULES) {
    const enabled = mod.locked ? true : mod.defaultEnabled;
    out[mod.id] = {
      enabled,
      status: enabled
        ? mod.kind === 'preinstalled-local'
          ? 'Ready (Local)'
          : 'Offline — queued'
        : 'Disabled',
    };
  }
  return out;
}

export function loadModuleStates(): Record<string, ModuleEnableState> {
  const defaults = getDefaultModuleStates();
  const saved = loadStickyPrefs<Record<string, ModuleEnableState>>(
    MODULE_STATES_STORAGE_KEY,
    defaults
  );
  const merged: Record<string, ModuleEnableState> = { ...defaults };
  if (saved && typeof saved === 'object') {
    for (const mod of DEFAULT_ONBOARDING_MODULES) {
      if (mod.locked) {
        merged[mod.id] = { enabled: true, status: 'Ready (Local)' };
      } else if (saved[mod.id] && typeof saved[mod.id].enabled === 'boolean') {
        merged[mod.id] = saved[mod.id];
      }
    }
  }
  return merged;
}

export function isModuleEnabled(
  states: Record<string, ModuleEnableState>,
  id: string
): boolean {
  const spec = DEFAULT_ONBOARDING_MODULES.find((m) => m.id === id);
  if (spec?.locked) return true;
  return Boolean(states[id]?.enabled);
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
    if (mod.locked) {
      next[mod.id] = { enabled: true, status: 'Ready (Local)' };
      continue;
    }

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
