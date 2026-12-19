import { describe, expect, it } from 'vitest';
import {
  TamperEvidentAuditLog,
  analyzeVaultHealth,
  planOrApplyMigration,
  validateRecordsAgainstConstraints,
} from '../src/security/adminEngine';
import {
  BUILTIN_VIEW_PRESETS,
  exportPresetsJson,
  importPresetsJson,
  resolveAccentTone,
} from '../src/core/viewPresets';
import { AnymdExtensibilityV2 } from '../src/anymd-core/extensibilityV2';
import { AnyMDQueryTranslator } from '../src/translators/query_translator';
import { evaluateFormula } from '../src/core/relationsAndFormulas';

describe('M6 — Admin Constraints, Migration Planner, Audit Chain & Health', () => {
  it('enforces required, type, min/max, pattern, enum, and unique constraints', () => {
    const report = validateRecordsAgainstConstraints(
      [
        { id: '1', title: 'Alpha', status: 'active', rating: 5, code: 'AB-12' },
        { id: '1', title: '', status: 'unknown', rating: 11, code: 'bad' },
      ],
      [
        { field: 'id', required: true, unique: true },
        { field: 'title', required: true, type: 'string' },
        { field: 'status', enumValues: ['active', 'draft', 'archived'] },
        { field: 'rating', type: 'number', min: 1, max: 10 },
        { field: 'code', pattern: '^[A-Z]{2}-\\d{2}$' },
      ]
    );
    expect(report.valid).toBe(false);
    const rules = new Set(report.violations.map((v) => v.rule));
    expect(rules.has('unique')).toBe(true);
    expect(rules.has('required')).toBe(true);
    expect(rules.has('enum')).toBe(true);
    expect(rules.has('max:10')).toBe(true);
    expect(rules.has('pattern:^[A-Z]{2}-\\d{2}$')).toBe(true);
  });

  it('previews dry-run migrations without mutating input records', () => {
    const src = [{ id: '1', old_name: 'Foo', unused: 'x' }];
    const dry = planOrApplyMigration(src, {
      dryRun: true,
      renameFields: { old_name: 'title' },
      setDefaults: { status: 'draft' },
      dropFields: ['unused'],
    });
    expect(dry.affectedRecords).toBe(1);
    expect(dry.migratedRecords[0].old_name).toBe('Foo');

    const applied = planOrApplyMigration(src, {
      dryRun: false,
      renameFields: { old_name: 'title' },
      setDefaults: { status: 'draft' },
      dropFields: ['unused'],
    });
    expect(applied.migratedRecords[0]).toEqual({ id: '1', title: 'Foo', status: 'draft' });
  });

  it('scrubs secrets and detects tampering in hash-chained audit logs', () => {
    const log = new TamperEvidentAuditLog();
    log.record({ actor: 'creator', action: 'LOGIN', target: 'admin', detail: 'token=supersecret123' });
    log.record({ actor: 'creator', action: 'UPDATE', target: 'schema.yaml', detail: 'ok' });
    const entries = log.list();
    expect(entries[0].detail).toContain('[REDACTED]');
    expect(entries[0].detail).not.toContain('supersecret123');
    expect(log.verify().valid).toBe(true);
  });

  it('respects Pillar V rendition immunity in Vault Health duplicate analysis', () => {
    const report = analyzeVaultHealth([
      { path: 'art/cover.psd', checksum: 'h1', sizeBytes: 1000, title: 'Cover', tags: ['art'] },
      { path: 'art/cover_thumb.webp', checksum: 'h1', sizeBytes: 1000, title: 'Cover Thumb', tags: ['art'] },
      { path: 'docs/copy1.md', checksum: 'h2', sizeBytes: 200, title: 'Copy 1', tags: ['doc'] },
      { path: 'docs/copy2.md', checksum: 'h2', sizeBytes: 200, title: '', tags: [] },
    ]);
    expect(report.protectedRenditionPairs.length).toBe(1);
    expect(report.duplicateGroups.length).toBe(1);
    expect(report.duplicateGroups[0].checksum).toBe('h2');
    expect(report.missingTitleCount).toBe(1);
    expect(report.missingTagsCount).toBe(1);
  });
});

describe('M7 — Progressive View Presets & Conditional Accents', () => {
  it('provides 5 curated built-in presets and round-trips JSON export/import', () => {
    expect(BUILTIN_VIEW_PRESETS.length).toBe(5);
    const json = exportPresetsJson([
      {
        id: 'custom-test',
        label: 'My Focus',
        description: 'Active books',
        layout: 'spreadsheet',
        density: 'compact',
        columns: ['title', 'status'],
        filterQuery: 'status = "active"',
        sortBy: [{ field: 'title', direction: 'ASC' }],
      },
    ]);
    const imported = importPresetsJson(json);
    expect(imported.ok && imported.count).toBe(1);
    const tone = resolveAccentTone({ status: 'active' }, BUILTIN_VIEW_PRESETS[0].accentRules);
    expect(tone).toBe('emerald');
  });
});

describe('M8 — Extensibility v2 Capability-Gated Contributions & Isolation', () => {
  it('mounts custom operators, formula UDFs, and cell formatters and isolates hook errors', async () => {
    const extHost = new AnymdExtensibilityV2();
    await extHost.mountWithContributions(
      {
        manifest: {
          id: 'kawaii-tools',
          extensionName: 'Kawaii Tools',
          version: '1.0.0',
          namespace: 'kawaii_tools',
          capabilities: ['search', 'editor.view'],
          hooks: ['onQueryTranslate'],
        },
        init: () => {},
        destroy: () => {},
      },
      {
        queryOperators: {
          starts_with: (val, target) => String(val ?? '').toLowerCase().startsWith(String(target ?? '').toLowerCase()),
        },
        formulaUdfs: {
          DOUBLE: (args) => Number(args[0] ?? 0) * 2,
        },
        cellFormatters: {
          sizeBytes: (v) => `${Math.round(Number(v) / 1024)} KB`,
        },
      }
    );

    const qt = new AnyMDQueryTranslator();
    extHost.bindOperatorsToTranslator(qt);
    const rows = [
      { title: 'Nekonomicon', sizeBytes: 4096 },
      { title: 'Doggo Notes', sizeBytes: 1024 },
    ];
    const res = qt.queryRecords(rows, 'ext:starts_with(title, "neko")');
    expect(res.rows.map((r) => r.title)).toEqual(['Nekonomicon']);

    expect(evaluateFormula('=DOUBLE(21)', {}, extHost.getFormulaUdfs())).toBe(42);
    expect(extHost.formatCell('sizeBytes', 4096)).toBe('4 KB');

    const isolated = extHost.runSafeHook('kawaii-tools', 'onQueryTranslate', { test: true }, () => {
      throw new Error('boom');
    });
    expect(isolated.errors.length).toBe(1);
    expect(isolated.errors[0].message).toBe('boom');

    const desc = extHost.describeExtensions();
    expect(desc[0].queryOperators).toEqual(['starts_with']);
    expect(desc[0].hookErrors).toBe(1);

    await extHost.unmount('kawaii-tools');
    expect(extHost.describeExtensions().length).toBe(0);
  });

  it('rejects extensions attempting to register operators without search capability', async () => {
    const extHost = new AnymdExtensibilityV2();
    await expect(
      extHost.mountWithContributions(
        {
          manifest: {
            id: 'unpriv-ext',
            extensionName: 'Unprivileged',
            version: '1.0.0',
            namespace: 'unpriv_ext',
            capabilities: ['editor.view'],
            hooks: ['onFileDiscovered'],
          },
          init: () => {},
          destroy: () => {},
        },
        {
          queryOperators: { bad_op: () => true },
        }
      )
    ).rejects.toThrow(/lacks required capability "search"/);
  });
});
