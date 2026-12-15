export type SandboxPresetId =
  | 'tp_roll'
  | 'chronoshrimp'
  | 'duct_tape'
  | 'yield_calculator'
  | 'creator_and_it'
  | 'vaultr'
  | 'anyzip'
  | 'kittlibr'
  | 'unlinked_demo';

export type SandboxRole = 'creator' | 'it_crowd' | 'accounting_client' | 'staff';

export interface SandboxPreset {
  id: SandboxPresetId;
  label: string;
  dbName: string;
  linked: boolean;
  readRoles: SandboxRole[];
  writeRoles: SandboxRole[];
  sampleRecords: { path: string; title: string; yaml: string; hasSensitive: boolean }[];
}

export const SANDBOX_PRESETS: SandboxPreset[] = [
  {
    id: 'tp_roll',
    label: 'ext.tp_roll (5 Stages + funIcons)',
    dbName: 'sandbox-tp_roll',
    linked: true,
    readRoles: ['creator', 'it_crowd', 'accounting_client', 'staff'],
    writeRoles: ['creator', 'it_crowd', 'staff'],
    sampleRecords: [
      {
        path: 'sandbox-tp_roll/roll-status.md',
        title: 'TP Roll Status',
        yaml: 'schema: "anymd/tp_roll"\npct: 50\nstage: "Still Kickin"',
        hasSensitive: false,
      },
    ],
  },
  {
    id: 'chronoshrimp',
    label: 'ext.chronoshrimp (FEFO <24h / Expired)',
    dbName: 'sandbox-chronoshrimp',
    linked: true,
    readRoles: ['creator', 'it_crowd', 'staff'],
    writeRoles: ['creator', 'it_crowd'],
    sampleRecords: [
      {
        path: 'sandbox-chronoshrimp/lot-tuna-time.md',
        title: 'Expiring Lot (<24h)',
        yaml: 'schema: "anymd/chronoshrimp"\nstatus: "expiring_24h"\nqty: 12',
        hasSensitive: false,
      },
    ],
  },
  {
    id: 'duct_tape',
    label: 'Duct Tape Governance (Lockout)',
    dbName: 'sandbox-duct_tape',
    linked: true,
    readRoles: ['creator', 'it_crowd', 'staff'],
    writeRoles: ['creator', 'it_crowd'],
    sampleRecords: [
      {
        path: 'sandbox-duct_tape/press-04.md',
        title: 'Press 04 Lockout',
        yaml: 'schema: "anymd/duct_tape"\nstatus: "overdue_locked"\nrequired_signoff: "expertB"',
        hasSensitive: false,
      },
    ],
  },
  {
    id: 'yield_calculator',
    label: 'ext.yield_calculator (Recipes)',
    dbName: 'sandbox-yield_calculator',
    linked: true,
    readRoles: ['creator', 'it_crowd', 'accounting_client', 'staff'],
    writeRoles: ['creator', 'accounting_client'],
    sampleRecords: [
      {
        path: 'sandbox-yield_calculator/sourdough.md',
        title: 'Sourdough Batch',
        yaml: 'schema: "anymd/yield_calculator"\ntarget_units: 24\ncost_usd: 6.40',
        hasSensitive: false,
      },
    ],
  },
  {
    id: 'creator_and_it',
    label: 'creator_and_it Redaction & Alerts',
    dbName: 'sandbox-creator_and_it',
    linked: true,
    readRoles: ['creator', 'it_crowd', 'accounting_client', 'staff'],
    writeRoles: ['creator', 'it_crowd'],
    sampleRecords: [
      {
        path: 'sandbox-creator_and_it/audit-note.md',
        title: 'Audit Note',
        yaml: 'schema: "anymd/audit"\nprivate_notes: "CREATOR_IT_ONLY"',
        hasSensitive: true,
      },
    ],
  },
  {
    id: 'vaultr',
    label: 'Vaultr Plugin (Sidecar Router)',
    dbName: 'sandbox-vaultr',
    linked: true,
    readRoles: ['creator', 'it_crowd', 'staff'],
    writeRoles: ['creator', 'it_crowd'],
    sampleRecords: [
      {
        path: 'sandbox-vaultr/index.md',
        title: 'Vaultr Index',
        yaml: 'schema: "vaultr/core"\nitems: 1',
        hasSensitive: false,
      },
    ],
  },
  {
    id: 'anyzip',
    label: 'AnyZip Plugin (Archive Virtualizer)',
    dbName: 'sandbox-anyzip',
    linked: true,
    readRoles: ['creator', 'it_crowd'],
    writeRoles: ['creator'],
    sampleRecords: [
      {
        path: 'sandbox-anyzip/archive.md',
        title: 'AnyZip Manifest',
        yaml: 'schema: "anyzip/manifest"\nthreshold_mb: 200',
        hasSensitive: false,
      },
    ],
  },
  {
    id: 'kittlibr',
    label: 'Kittlibr Plugin (Ebook Catalog)',
    dbName: 'sandbox-kittlibr',
    linked: true,
    readRoles: ['creator', 'it_crowd', 'staff'],
    writeRoles: ['creator'],
    sampleRecords: [
      {
        path: 'sandbox-kittlibr/shelf.md',
        title: 'Kittlibr Shelf',
        yaml: 'schema: "kittlibr/shelf"\nbooks: 1',
        hasSensitive: false,
      },
    ],
  },
  {
    id: 'unlinked_demo',
    label: 'Unlinked Micro-Extension (0 R / 0 RW)',
    dbName: 'sandbox-unlinked_demo',
    linked: false,
    readRoles: [],
    writeRoles: [],
    sampleRecords: [],
  },
];

export const ASCII_BUNNY_EGG_FRAMES: string[] = [
  ' (\\_/)  *hop*\n ( •_•)\n / >   ',
  '  (\\_/) *hop!*\n  ( •_•)\n  / > 🌸',
  '   (\\_/) *plop*\n   ( •_•)\n  🌸🥚🌸',
];

export function getUnlinkedPrivilegeVisual(funIcons: boolean): {
  mode: 'bunny' | 'suit';
  badge: string;
  frames: string[];
} {
  if (funIcons) {
    return {
      mode: 'bunny',
      badge: '0 R / 0 RW — Unlinked Extension',
      frames: ASCII_BUNNY_EGG_FRAMES,
    };
  }
  return {
    mode: 'suit',
    badge: '403 No R/RW Privileges Assigned',
    frames: [],
  };
}

export function generateSandboxDbForPreset(
  presetId: SandboxPresetId,
  opts: { generateAnyway?: boolean; funIcons?: boolean } = {}
): {
  ok: boolean;
  warning?: string;
  dbName: string;
  records: { path: string; title: string; yaml: string; hasSensitive: boolean }[];
  visual?: { mode: 'bunny' | 'suit'; badge: string; frames: string[] };
} {
  const preset = SANDBOX_PRESETS.find((p) => p.id === presetId) || SANDBOX_PRESETS[0];
  if (!preset.linked) {
    const visual = getUnlinkedPrivilegeVisual(opts.funIcons ?? true);
    if (!opts.generateAnyway) {
      return {
        ok: false,
        warning: 'Unlinked Micro-Extension grants no R/RW privileges (R: none, RW: none).',
        dbName: preset.dbName,
        records: [],
        visual,
      };
    }
    return {
      ok: true,
      warning: '0 R / 0 RW privileges enforced — unlinked extension remains blocked.',
      dbName: preset.dbName,
      records: [],
      visual,
    };
  }
  return {
    ok: true,
    dbName: preset.dbName,
    records: preset.sampleRecords,
  };
}

export function previewSandboxRoleAccess(
  preset: SandboxPreset,
  role: SandboxRole
): {
  canRead: boolean;
  canWrite: boolean;
  statusCode: 200 | 403;
  privateNotesPreview: string;
} {
  const canRead = preset.readRoles.includes(role);
  const canWrite = preset.writeRoles.includes(role);
  const privateNotesPreview =
    role === 'creator' || role === 'it_crowd' ? 'CREATOR_IT_ONLY' : '[REDACTED]';
  return {
    canRead,
    canWrite,
    statusCode: canRead ? 200 : 403,
    privateNotesPreview,
  };
}
