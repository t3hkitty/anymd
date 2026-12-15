import JSZip from 'jszip';
import {
  DEFAULT_GITHUB_PAGES_URL,
  loadServerConfig,
  serializeServerConfigYaml,
} from '../security/serverConfig';
import { loadStoredWebdavRemotes } from '../security/webdavRcloneStore';

export interface LanTestingBundleOptions {
  host?: string;
  port?: number;
}

export async function buildLanTestingBundleZip(
  options: LanTestingBundleOptions = {}
): Promise<Uint8Array> {
  const zip = new JSZip();
  const host = options.host || '127.0.0.1';
  const port = options.port || 4173;

  const serverYaml = [
    `bind_address: "${host}"`,
    `port: ${port}`,
    `always_open_github: true`,
    `github_pages_url: "${DEFAULT_GITHUB_PAGES_URL}"`,
    `bundle_type: "lan-testing-bundle"`,
  ].join('\n');

  zip.file('anymd-lan-bundle.json', JSON.stringify({ kind: 'lan-testing-bundle', version: 1, host, port }, null, 2));
  zip.file('server.yaml', serverYaml);

  // db-tp-roll: all 5 devolution stages + funIcons suit mode
  zip.file(
    'db-tp-roll/tp-roll-stages.yaml',
    [
      'schema: "anymd/tp_roll_test_db"',
      'funIcons: true',
      'stages:',
      '  - { id: "stage-1", label: "Phat Roll", pct: 100 }',
      '  - { id: "stage-2", label: "Still Kickin", pct: 50 }',
      '  - { id: "stage-3", label: "Weak Sauce", pct: 15 }',
      '  - { id: "stage-4", label: "Cardboard Tube", pct: 0 }',
      '  - { id: "stage-5", label: "Rainbow Shitpile", pct: 0, overrun: true }',
    ].join('\n')
  );

  // db-chronoshrimp: <24h expiring, active, expired
  zip.file(
    'db-chronoshrimp/shrimp-lots.yaml',
    [
      'schema: "anymd/chronoshrimp_test_db"',
      'lots:',
      '  - { id: "lot-tuna-time", status: "expiring_24h", badge: "Tuna Time", qty: 12 }',
      '  - { id: "lot-active", status: "active", qty: 40 }',
      '  - { id: "lot-shrimpinator", status: "expired_locked", badge: "Shrimpinator", qty: 5 }',
    ].join('\n')
  );

  // db-yield-calculator
  zip.file(
    'db-yield-calculator/recipes.yaml',
    [
      'schema: "anymd/yield_calculator_test_db"',
      'recipes:',
      '  - { id: "batch-sourdough", target_units: 24, flour_g: 1200, water_g: 840, cost_usd: 6.40 }',
    ].join('\n')
  );

  // db-duct-tape-governance
  zip.file(
    'db-duct-tape-governance/lockout.yaml',
    [
      'schema: "anymd/duct_tape_governance_test_db"',
      'equipment_id: "press-04"',
      'status: "overdue_locked"',
      'blocked_role: "thingbuilderA"',
      'required_signoff_role: "expertB"',
    ].join('\n')
  );

  // db-redaction-alerts
  zip.file(
    'db-redaction-alerts/redaction-matrix.yaml',
    [
      'schema: "anymd/redaction_alerts_test_db"',
      'private_notes: "CREATOR_AND_IT_ONLY_NOTE"',
      'manager_remarks: "MANAGER_ONLY_REMARK"',
      'sensitive: "SENSITIVE_FIELD_VALUE"',
      'alert_template: "Alert for {field} to audience"',
      'audiences: ["staff", "manager", "it_crowd", "creator"]',
    ].join('\n')
  );

  return zip.generateAsync({ type: 'uint8array' });
}

export function formatBackupZipFilename(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `anymd-backup-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}.zip`;
}

export async function exportAllLocalDataZip(): Promise<Uint8Array> {
  const zip = new JSZip();
  const cfg = loadServerConfig();
  zip.file('server.yaml', serializeServerConfigYaml(cfg));

  const webdavRemotes = loadStoredWebdavRemotes().map((r) => ({
    name: r.name,
    url: r.url,
    vendor: r.vendor,
    user: r.user,
    accepts_http_requests: r.accepts_http_requests,
  }));
  zip.file('webdav-remotes-meta.json', JSON.stringify(webdavRemotes, null, 2));

  if (typeof window !== 'undefined' && window.localStorage) {
    const pickedRaw = window.localStorage.getItem('anymd_last_picked_files_v1');
    if (pickedRaw) {
      zip.file('vault-files.json', pickedRaw);
    }
    const sandboxRaw = window.localStorage.getItem('lc_md_books_sandbox_v3');
    if (sandboxRaw) {
      zip.file('sandbox-books.json', sandboxRaw);
    }
  }

  return zip.generateAsync({ type: 'uint8array' });
}

export async function importZipBackupOrLanBundle(
  data: ArrayBuffer | Uint8Array
): Promise<{
  ok: boolean;
  kind: 'lan-testing-bundle' | 'backup';
  filesCount: number;
  databases: string[];
  serverYaml?: string;
}> {
  const zip = await JSZip.loadAsync(data);
  const names = Object.keys(zip.files).filter((n) => !zip.files[n].dir);
  const isLanBundle = names.includes('anymd-lan-bundle.json');
  const databases = Array.from(
    new Set(
      names
        .filter((n) => n.startsWith('db-') && n.includes('/'))
        .map((n) => n.split('/')[0])
    )
  );
  let serverYaml: string | undefined;
  if (zip.files['server.yaml']) {
    serverYaml = await zip.files['server.yaml'].async('string');
  }
  return {
    ok: true,
    kind: isLanBundle ? 'lan-testing-bundle' : 'backup',
    filesCount: names.length,
    databases,
    serverYaml,
  };
}
