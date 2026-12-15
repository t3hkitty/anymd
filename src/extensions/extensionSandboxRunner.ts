import { loadStickyPrefs, saveStickyPrefs } from '../utils/stickyPrefs';

export interface CustomExtensionRecord {
  id: string;
  enabled: boolean;
  code: string;
  snapshots: { ts: string; code: string }[];
}

const CUSTOM_EXTENSIONS_KEY = 'anymd_custom_extensions_v1';

const FORBIDDEN_HOST_TOKENS = [
  'process',
  'require',
  'child_process',
  'fs',
  'eval',
  'Function',
  'fetch',
  'XMLHttpRequest',
  'window',
  'globalThis',
];

export function loadCustomExtensions(): CustomExtensionRecord[] {
  return loadStickyPrefs<CustomExtensionRecord[]>(CUSTOM_EXTENSIONS_KEY, []);
}

export function validateExtensionSandboxAst(code: string): { ok: boolean; error?: string } {
  const src = (code || '').trim();
  if (!src) return { ok: false, error: 'Extension code cannot be empty.' };
  for (const token of FORBIDDEN_HOST_TOKENS) {
    const re = new RegExp(`\\b${token}\\b`);
    if (re.test(src)) {
      return {
        ok: false,
        error: `Sandbox security violation: forbidden host token "${token}" is blocked.`,
      };
    }
  }
  return { ok: true };
}

export function validateAndRunSandboxedExtension(
  code: string,
  sampleRecord: Record<string, unknown>
): { ok: boolean; error?: string; output?: Record<string, unknown> } {
  const astCheck = validateExtensionSandboxAst(code);
  if (!astCheck.ok) return { ok: false, error: astCheck.error };

  try {
    // Execute constrained transform in isolated function scope with shadowed globals
    const fn = new Function(
      'record',
      'process',
      'require',
      'window',
      'globalThis',
      'fetch',
      `"use strict"; const cloned = JSON.parse(JSON.stringify(record)); ${code}; return cloned;`
    );
    const output = fn(sampleRecord, undefined, undefined, undefined, undefined, undefined) as Record<
      string,
      unknown
    >;
    return { ok: true, output };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Extension sandbox execution failed',
    };
  }
}

export function saveExtensionWithBak(
  id: string,
  code: string,
  enabled = true
): { ok: boolean; error?: string; record?: CustomExtensionRecord } {
  const astCheck = validateExtensionSandboxAst(code);
  if (!astCheck.ok) return { ok: false, error: astCheck.error };

  const all = loadCustomExtensions();
  const prev = all.find((e) => e.id === id);
  const now = new Date().toISOString();
  const snapshots = prev ? [...prev.snapshots, { ts: now, code: prev.code }] : [];
  const record: CustomExtensionRecord = { id, enabled, code, snapshots };
  const next = [...all.filter((e) => e.id !== id), record];
  saveStickyPrefs(CUSTOM_EXTENSIONS_KEY, next);
  return { ok: true, record };
}

export function rollbackExtensionCode(
  id: string
): { ok: boolean; error?: string; record?: CustomExtensionRecord } {
  const all = loadCustomExtensions();
  const cur = all.find((e) => e.id === id);
  if (!cur || cur.snapshots.length === 0) {
    return { ok: false, error: `No .bak snapshot available for extension "${id}".` };
  }
  const last = cur.snapshots[cur.snapshots.length - 1];
  const record: CustomExtensionRecord = {
    ...cur,
    code: last.code,
    snapshots: cur.snapshots.slice(0, -1),
  };
  const next = [...all.filter((e) => e.id !== id), record];
  saveStickyPrefs(CUSTOM_EXTENSIONS_KEY, next);
  return { ok: true, record };
}
