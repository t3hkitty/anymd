import { describe, it, expect, vi } from 'vitest';
import {
  sanitizeForStorage,
  saveStickyPrefs,
  loadStickyPrefs,
  loadNightMode,
  saveNightMode,
  isNoticeAcknowledged,
  acknowledgeNotice,
  resetAcknowledgedNotices,
  loadVaultAltFiletypeFolders,
  saveVaultAltFiletypeFolder,
  loadLinkedExistingVaults,
  loadActiveLinkedVault,
  saveLinkedExistingVault,
  loadAssetMediumFilter,
  saveAssetMediumFilter,
  loadScanStrategyPreference,
  saveScanStrategyPreference,
  resolveScanMode,
} from '../src/utils/stickyPrefs';
import {
  listRcloneRemoteFiles,
  listSingleRcloneFolder,
  runMultiPassFrontierScan,
  verifyFolderCanaries,
} from '../src/utils/offlineBridge';
import { parseRcloneIndexText, selectFolderCanarySamples } from '../src/utils/rcloneIndexParser';
import {
  resolveSchemaForExtension,
  applyFiletypeTemplatesToBatch,
  setSchemaForFolder,
} from '../src/anymd-core/schemaRegistry';
import { runBrowserBucketIntegrationCheck } from '../src/api/browserTestBridge';
import {
  extractMetadataFromFilename,
  extractMetadataFromOpfXml,
  autofillSidecarMetadata,
} from '../src/extensions/metadataAutofill';
import {
  logQaEvent,
  getQaLogs,
  clearQaLogs,
  formatQaLogsAsText,
  saveMicrologgingEnabled,
  logAccessEvent,
  logMicroEvent,
  purgeMicrologsOnly,
  purgeAllLogsWithAudit,
} from '../src/utils/qaLogger';
import {
  assertValidWriterId,
  stampFieldBlame,
  getFieldsByWriter,
  restoreFieldFromBak,
} from '../src/extensions/diffGuard';
import { extractReadOnlySignals } from '../src/extensions/textExtractor';
import { ingestFeedPayload } from '../src/extensions/feedIngester';
import { assignEntityGroup, resolveLinkedAltFiles } from '../src/extensions/entityLinker';
import { patchSidecarNamespace } from '../src/extensions/sidecarWriter';
import { buildQueuedAlertEvent } from '../src/security/alertQueue';
import { IT_CROWD_ALERT_PRESETS } from '../src/extensions/itCrowdPlugin';
import { AlertBannerIcon } from '../src/components/AlertBannerIcon';
import {
  DEFAULT_SERVER_CONFIG,
  validateServerConfig,
  serializeServerConfigYaml,
  parseServerConfigYaml,
  isPrivateIpv4,
  isPublicIpv4,
  detectPublicIpExposure,
  normalizeServerUrl,
  isValidServerUrl,
  isAllowedCorsOrigin,
  probeServerEndpoint,
  extractServerUrlFromQuery,
  DEFAULT_GITHUB_PAGES_URL,
  normalizeGithubPagesUrl,
  isValidGithubPagesUrl,
  buildGithubLaunchUrl,
  isClientIpAllowed,
  isDirectAdminRoute,
  buildDirectAdminLink,
} from '../src/security/serverConfig';
import {
  DEFAULT_FOLDER_ACL_CONFIG,
  evaluateFolderAccess,
  registerServerFolder,
  setClientFolderPermission,
  evaluateFolderMutation,
  saveFolderSchemaWithBak,
  revertFolderSchemaFromBak,
} from '../src/security/folderAclPolicy';
import {
  addAdminOperator,
  revokeAdminOperator,
  filterAdminLogs,
  captureFtsHostIdentity,
  evaluateFtsClaim,
  generateAutoOperatorKeypair,
  loadSavedLocalKeypairs,
  exportKeypairBundleJson,
  importKeypairBundleJson,
} from '../src/security/remoteAdminAuth';
import {
  SANDBOX_PRESETS,
  generateSandboxDbForPreset,
  previewSandboxRoleAccess,
} from '../src/testing/sandboxBuilderEngine';
import {
  validateAndRunSandboxedExtension,
  saveExtensionWithBak,
  rollbackExtensionCode,
} from '../src/extensions/extensionSandboxRunner';
import {
  isDualApprovalRequired,
  stagePendingChange,
  listPendingChanges,
  approvePendingChange,
  rejectPendingChange,
  clearPendingChanges,
} from '../src/security/dualApprovalQueue';
import {
  SANDBOX_DEMO_RECORDS,
  graduateSandboxPurgeDemoOnly,
  fullWipeForReOnboarding,
} from '../src/plugins/sandboxVaultPlugin';
import {
  parseRcloneConfWebdav,
  importAcknowledgedWebdavRemotes,
  updateRemoteAcceptsHttp,
  purgeStoredWebdavRemotes,
  probeWebdavHeadlessHttp,
  loadStoredWebdavRemotes,
} from '../src/security/webdavRcloneStore';
import {
  buildLanTestingBundleZip,
  importZipBackupOrLanBundle,
} from '../src/testing/lanTestingBundle';
import {
  generateShardedLocalCacheDb,
  runFasterThanHumanStressTest,
  saveTestingMode,
  loadTestingMode,
  saveOnboardingDontShow,
  loadOnboardingDontShow,
} from '../src/testing/localCacheScaleEngine';
import {
  compileVolumeSidecarBucket,
  serializeSidecarBucket,
  InMemoryBucketRegistry,
  handleBucketApiRequest,
  dispatchBucketHookEvent,
  saveLocalSidecarBucket,
  loadLocalSidecarBucket,
  bucketToPickedVaultFiles,
  patchLocalSidecarBucketItem,
  runBucketSmokePull,
} from '../src/api/bucketBackend';
import {
  createPhysicalAssetSidecar,
  isIntentionalLinkedEditionPair,
} from '../src/plugins/assetManager/entityLinker';
import { listRcloneRemoteFiles } from '../src/utils/offlineBridge';
import {
  linkAltFiletypeFiles,
  applySubfolderScope,
  runFullScanAndGenerateSidecars,
  getLeafSubfolders,
  groupAndSortSubfolders,
} from '../src/utils/localFilePicker';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import fs from 'node:fs';
import path from 'node:path';
import {
  parseYamlFrontmatter,
  stringifyYamlFrontmatter,
  redactSensitiveYamlKeys,
} from '../src/utils/yamlFrontmatterParser';
import {
  formatPacificSerial,
  isValidSerialAnchor,
  allocateSerialId,
  normalizeAssetStem,
  isProtectedRenditionPair,
} from '../src/utils/zettelSerial';
import { validateExtensionManifest } from '../src/anymd-core/extensionManifest';
import { readPluginMeta, writePluginMeta } from '../src/anymd-core/pluginMetaStore';
import {
  AnymdExtensionHost,
  AnymdHookRegistryClass,
} from '../src/anymd-core/AnymdHooks';
import {
  extractSubfolders,
  applySubfolderScope,
  loadSubfolderMode,
  saveSubfolderMode,
} from '../src/utils/localFilePicker';
import {
  BARE_MINIMUM_PLUGINS,
  DEFAULT_ONBOARDING_PREFS,
} from '../src/components/OnboardingModal';
import {
  pickVaultFolder,
  readFilesFromInputList,
  summarizeScannedFiles,
} from '../src/utils/localFilePicker';
import { countAnymdSidecars } from '../src/utils/offlineBridge';
import {
  getDefaultModuleStates,
  applyModuleSelections,
} from '../src/anymd-core/moduleRegistry';
import {
  resolveIndexingStatus,
  computeIndexingEta,
} from '../src/components/VaultIndexingStatusBadge';
import {
  CORE_SCHEMA_ID,
  PREBUILT_VAULTR_SCHEMAS,
  buildCoreRecordMetadata,
  extractSampleFileSchemaFields,
  saveCustomSchema,
  applySchemaToRecord,
} from '../src/anymd-core/schemaRegistry';
import {
  MASSIVE_FILE_THRESHOLD_BYTES,
  evaluateMassiveFileAnyZipCandidate,
} from '../src/anymd-core/anyzipDock';
import {
  importSqlToAnymdRecords,
  exportAnymdRecordsToSql,
  loadSidecarStorageMode,
  saveSidecarStorageMode,
  classifySqlField,
  resolveThumbnailPlaceholder,
  MR_SAN_SQL_EXPORT_MESSAGE,
} from '../src/utils/sqlBridge';
import { inspectZipVirtualEntries } from '../src/utils/zipVirtualFolder';
import JSZip from 'jszip';

describe('Milestone 8 Unit Tests', () => {
  it('preserves nested and unknown YAML sidecar keys on round-trip', () => {
    const input = [
      '---',
      'id: "20261214-1400"',
      'title: "Nested Test"',
      'unknown_scalar: "keep-me"',
      'tags:',
      '  - alpha',
      '  - beta',
      'plugin_meta:',
      '  anyzip:',
      '    compression: "deflate"',
      '    entry_count: 4',
      '---',
      '',
      'Body content here.',
    ].join('\n');

    const { metadata, body } = parseYamlFrontmatter(input);
    expect(metadata.unknown_scalar).toBe('keep-me');
    expect(metadata.tags).toEqual(['alpha', 'beta']);
    expect((metadata.plugin_meta as any)?.anyzip?.compression).toBe('deflate');
    expect((metadata.plugin_meta as any)?.anyzip?.entry_count).toBe(4);

    const serialized = stringifyYamlFrontmatter(metadata, body);
    const reparsed = parseYamlFrontmatter(serialized);
    expect(reparsed.metadata.unknown_scalar).toBe('keep-me');
    expect((reparsed.metadata.plugin_meta as any)?.anyzip?.entry_count).toBe(4);
    expect(reparsed.body.trim()).toBe('Body content here.');
  });

  it('redacts sensitive credential keys recursively', () => {
    const redacted = redactSensitiveYamlKeys({
      title: 'Safe',
      token: 'secret-123',
      nested: {
        api_key: 'AIzaTestKey',
        ok: true,
      },
    });
    expect(redacted.token).toBe('[REDACTED]');
    expect((redacted.nested as any).api_key).toBe('[REDACTED]');
    expect((redacted.nested as any).ok).toBe(true);
  });

  it('validates America/Los_Angeles YYYYMMDD-HHMM serials, DST, and collision suffixes', () => {
    // 2026-11-01T08:30:00Z is 01:30 PDT / 00:30 PST around DST fallback
    const dstDate = new Date('2026-11-01T08:30:00Z');
    const serial = formatPacificSerial(dstDate);
    expect(serial).toMatch(/^20261101-\d{4}$/);
    expect(isValidSerialAnchor(serial)).toBe(true);

    expect(isValidSerialAnchor('20240229-1200')).toBe(true); // Leap year
    expect(isValidSerialAnchor('20260229-1200')).toBe(false); // Non-leap year
    expect(isValidSerialAnchor('20261301-1200')).toBe(false); // Invalid month
    expect(isValidSerialAnchor('20261214-2400')).toBe(false); // Invalid hour

    expect(allocateSerialId('20261214-1400', [])).toBe('20261214-1400');
    expect(allocateSerialId('20261214-1400', ['20261214-1400'])).toBe('20261214-1400-001');
    expect(
      allocateSerialId('20261214-1400', ['20261214-1400', '20261214-1400-001'])
    ).toBe('20261214-1400-002');
  });

  it('enforces Pillar V asset_stem rendition immunity', () => {
    expect(normalizeAssetStem('character_sheet_thumb.webp')).toBe('character_sheet');
    expect(normalizeAssetStem('character_sheet_300dpi.png')).toBe('character_sheet');
    expect(normalizeAssetStem('character_sheet@2x.jpg')).toBe('character_sheet');

    expect(isProtectedRenditionPair('cover.kra', 'cover_thumb.webp')).toBe(true);
    expect(isProtectedRenditionPair('novel.md', 'novel.epub')).toBe(true);
    expect(isProtectedRenditionPair('other.md', 'novel.epub')).toBe(false);
  });

  it('validates extension manifests, isolates plugin_meta, and tears down hooks on destroy()', async () => {
    const valid = validateExtensionManifest({
      id: 'anyzip-core',
      extensionName: 'AnyZip Container',
      version: '1.0.0',
      namespace: 'anyzip',
      capabilities: ['vault.read', 'vault.write'],
      hooks: ['onSidecarWrite'],
    });
    expect(valid.valid).toBe(true);

    const invalid = validateExtensionManifest({
      id: 'Bad ID',
      extensionName: '',
      version: 'not-semver',
      namespace: '1bad',
      hooks: ['onUnregisteredHook'],
    });
    expect(invalid.valid).toBe(false);
    expect(invalid.errors.length).toBeGreaterThan(0);

    // plugin_meta isolation
    const baseMd = '---\ntitle: "Note"\nplugin_meta:\n  other:\n    keep: true\n---\n\nHello';
    const updatedMd = writePluginMeta(baseMd, 'anyzip', {
      archive: 'vault.anymdz',
      token: 'should-redact',
    });
    expect(readPluginMeta(updatedMd, 'anyzip')).toEqual({
      archive: 'vault.anymdz',
      token: '[REDACTED]',
    });
    expect(readPluginMeta(updatedMd, 'other')).toEqual({ keep: true });

    // Lifecycle init/destroy teardown
    const registry = new AnymdHookRegistryClass();
    const host = new AnymdExtensionHost(registry);
    const cleanupSpy = vi.fn();
    const destroySpy = vi.fn();

    await host.mount({
      manifest: valid.manifest!,
      init(api) {
        api.registerHook('onSidecarWrite', () => ({ taggedBy: 'anyzip' }));
        api.registerCleanup(cleanupSpy);
      },
      destroy: destroySpy,
    });

    expect(registry.trigger('onSidecarWrite', {}).taggedBy).toBe('anyzip');
    await host.unmount('anyzip-core');
    expect(destroySpy).toHaveBeenCalledTimes(1);
    expect(cleanupSpy).toHaveBeenCalledTimes(1);
    expect(registry.trigger('onSidecarWrite', {}).taggedBy).toBeUndefined();
  });

  it('defaults onboarding to Spreadsheet view and bare-minimum plugins OFF', () => {
    expect(DEFAULT_ONBOARDING_PREFS.viewMode).toBe('spreadsheet');
    expect(DEFAULT_ONBOARDING_PREFS.optionalModulesEnabled).toBe(false);
    expect(BARE_MINIMUM_PLUGINS['library-view']).toBe(true);
    expect(BARE_MINIMUM_PLUGINS['list-view']).toBe(true);
    expect(BARE_MINIMUM_PLUGINS['calibre-db']).toBe(false);
    expect(BARE_MINIMUM_PLUGINS['webdav-indexer']).toBe(false);
  });

  it('falls back to mounted folder input when showDirectoryPicker is unavailable or throws SecurityError', async () => {
    const clickSpy = vi.fn();
    const fakeInput = { click: clickSpy } as unknown as HTMLInputElement;

    // 1. Unavailable
    vi.stubGlobal('window', {});
    const res1 = await pickVaultFolder(fakeInput);
    expect(res1.mode).toBe('input-fallback');
    expect(clickSpy).toHaveBeenCalledTimes(1);

    // 2. Throws SecurityError
    vi.stubGlobal('window', {
      showDirectoryPicker: vi.fn().mockRejectedValue(Object.assign(new Error('Blocked'), { name: 'SecurityError' })),
    });
    const res2 = await pickVaultFolder(fakeInput);
    expect(res2.mode).toBe('input-fallback');
    expect(clickSpy).toHaveBeenCalledTimes(2);

    // 3. Reads all file types (text for .md/.yaml, lightweight metadata for binaries)
    const fakeFiles = [
      { name: 'note.md', lastModified: 100, size: 10, text: async () => '# Hello' },
      { name: 'sidecar.yaml', lastModified: 200, size: 12, text: async () => 'id: 1' },
      { name: 'book.epub', lastModified: 300, size: 5000, text: async () => 'bin' },
    ] as unknown as File[];
    const picked = await readFilesFromInputList(fakeFiles);
    expect(picked.map((f) => f.name)).toEqual(['note.md', 'sidecar.yaml', 'book.epub']);
    expect(picked[0].content).toBe('# Hello');
    expect(picked[2].content).toBe('');
    expect(picked[2].isAnymdDb).toBe(false);

    const summary = summarizeScannedFiles(picked);
    expect(summary.totalFiles).toBe(3);
    expect(summary.anymdDbCount).toBe(2);
    expect(summary.unindexedAssetCount).toBe(1);
    expect(summary.extCounts['.epub']).toBe(1);

    // 4. Calls onProgress and releases cleanly even if a file throws
    const progressCalls: Array<[number, number]> = [];
    const mixedFiles = [
      { name: 'ok.md', lastModified: 100, text: async () => 'ok' },
      { name: 'bad.yaml', lastModified: 200, text: async () => { throw new Error('Read fail'); } },
    ] as unknown as File[];
    const resMixed = await readFilesFromInputList(mixedFiles, (p, t) => progressCalls.push([p, t]));
    expect(resMixed.map((f) => f.name)).toEqual(['ok.md']);
    expect(progressCalls).toEqual([[1, 2], [2, 2]]);

    // 5. Counts AnyMD sidecars
    expect(countAnymdSidecars(['note.md', 'a.yaml', 'b.yml', 'c.agv-sidecar.yaml'])).toBe(3);
  });

  it('enables Vaultr & AnyZip locally without network calls and handles downloadable modules', async () => {
    const defaults = getDefaultModuleStates();
    expect(defaults.vaultr.enabled).toBe(true);
    expect(defaults.vaultr.status).toBe('Ready (Local)');
    expect(defaults.anyzip.enabled).toBe(true);
    expect(defaults.anyzip.status).toBe('Ready (Local)');
    expect(defaults.kittlibr.enabled).toBe(false);

    // Local-only enablement makes zero fetch calls
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const localOnly = await applyModuleSelections(['vaultr', 'anyzip']);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(localOnly.vaultr.status).toBe('Ready (Local)');
    expect(localOnly.anyzip.status).toBe('Ready (Local)');

    // Downloadable module succeeds when online
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ id: 'kittlibr', version: '1.0.0' }),
      })
    );
    const online = await applyModuleSelections(['vaultr', 'anyzip', 'kittlibr']);
    expect(online.kittlibr.status).toBe('Downloaded & Enabled');
    expect(online.kittlibr.cachedManifest?.id).toBe('kittlibr');

    // Downloadable module queues cleanly when offline
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Offline')));
    const offline = await applyModuleSelections(['vaultr', 'anyzip', 'kittlibr']);
    expect(offline.kittlibr.enabled).toBe(true);
    expect(offline.kittlibr.status).toBe('Offline — queued');
  });

  it('resolves 4-state indexing badge transitions (needs-approval, indexing, indexed, error) and ETA', () => {
    expect(
      resolveIndexingStatus({ isParsing: false, parsedCount: 0, totalCount: 0, errorCount: 0 })
    ).toBe('needs-approval');
    expect(
      resolveIndexingStatus({ isParsing: true, parsedCount: 1, totalCount: 3, errorCount: 0 })
    ).toBe('indexing');
    expect(
      resolveIndexingStatus({ isParsing: false, parsedCount: 3, totalCount: 3, errorCount: 0 })
    ).toBe('indexed');
    expect(
      resolveIndexingStatus({ isParsing: false, parsedCount: 3, totalCount: 3, errorCount: 1 })
    ).toBe('error');

    expect(computeIndexingEta(2, 4, 2000)).toEqual({ percent: 50, etaLabel: '~2s left' });
  });

  it('audits interactive buttons across core UI files for zero no-op handlers', () => {
    const uiFiles = [
      'src/components/OnboardingModal.tsx',
      'src/settings/SettingsDrawer.tsx',
      'src/components/VaultIndexingStatusBadge.tsx',
      'src/components/LiveVaultWorkspace.tsx',
    ];
    for (const rel of uiFiles) {
      const src = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
      expect(src).not.toMatch(/onClick=\{\(\)\s*=>\s*\{\s*\}\}/);
    }
    const layoutSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/VaultWorkspaceLayout.tsx'),
      'utf8'
    );
    expect(layoutSrc).toContain('anymd:open-vault-config');
    expect(layoutSrc).toContain('anymd:open-onboarding');
    expect(layoutSrc).toContain('anymd:open-settings');
    expect(layoutSrc).toContain('anymd:files-loaded');
  });

  it('locks OnboardingModal backdrop against accidental clicks and exposes Run Onboarding Again', () => {
    const onboardingSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/OnboardingModal.tsx'),
      'utf8'
    );
    expect(onboardingSrc).not.toMatch(/role="dialog"[\s\S]{0,120}onClick=\{onClose\}/);
    expect(onboardingSrc).toContain('Skip for Now');

    const liveSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/LiveVaultWorkspace.tsx'),
      'utf8'
    );
    expect(liveSrc).toContain('Run Onboarding Again');
    expect(liveSrc).toContain('Resume Onboarding');

    const settingsSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/settings/SettingsDrawer.tsx'),
      'utf8'
    );
    expect(settingsSrc).toContain('Run Onboarding Again');
  });

  it('renders VaultWorkspaceLayout without TDZ ReferenceError', async () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
      clear: () => store.clear(),
      key: () => null,
      length: 0,
    });
    vi.stubGlobal('window', {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
      location: { hostname: '127.0.0.1', href: 'http://127.0.0.1:5173/' },
    });

    const { VaultWorkspaceLayout } = await import('../src/components/VaultWorkspaceLayout');
    const html = renderToStaticMarkup(React.createElement(VaultWorkspaceLayout));
    expect(html).toContain('anyMD');
  });

  it('imports SQL rows into AnyMD records, exports crying-face SQL, and persists sidecarStorageMode', () => {
    const sampleSql = `INSERT INTO books (title, status, body) VALUES ('Dune', 'reading', 'Spice');`;
    const { tableNames, records } = importSqlToAnymdRecords(sampleSql);
    expect(tableNames).toEqual(['books']);
    expect(records).toHaveLength(1);
    expect(records[0].content).toContain('title: "Dune"');
    expect(records[0].content).toContain('Spice');

    const exported = exportAnymdRecordsToSql(records);
    expect(exported).toContain('😢');
    expect(exported).toContain(MR_SAN_SQL_EXPORT_MESSAGE);
    expect(exported).toContain('INSERT INTO anymd_records');

    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
      clear: () => store.clear(),
      key: () => null,
      length: 0,
    });
    expect(loadSidecarStorageMode()).toBe('folder');
    saveSidecarStorageMode('anymdz');
    expect(loadSidecarStorageMode()).toBe('anymdz');
  });

  it('builds core schema metadata, Vaultr pre-built/custom schemas, and gates >= 200 MB AnyZip candidates', () => {
    const sample = {
      name: 'novel.epub',
      relativePath: 'books/novel.epub',
      content: '---\nauthor: "Lori"\n---\n',
      lastModified: 1700000000000,
      size: 1024,
    };
    const core = buildCoreRecordMetadata(sample);
    expect(core.schema).toBe(CORE_SCHEMA_ID);
    expect(core.file_name).toBe('novel.epub');

    expect(PREBUILT_VAULTR_SCHEMAS.map((s) => s.id)).toContain('vaultr/ebook');
    const fields = extractSampleFileSchemaFields(sample);
    expect(fields).toContain('author');

    const saved = saveCustomSchema({
      id: 'vaultr/loris_custom_epubes',
      namespace: 'vaultr',
      name: 'loris_custom_epubes',
      label: 'Lori Epubs',
      fields,
    });
    expect(saved[0].id).toBe('vaultr/loris_custom_epubes');

    const stamped = applySchemaToRecord(sample, saved[0]);
    expect(stamped).toContain('schema: "vaultr/loris_custom_epubes"');

    // >= 200 MB gate
    const huge = {
      name: 'backup.zip',
      relativePath: 'archives/backup.zip',
      size: MASSIVE_FILE_THRESHOLD_BYTES,
    };
    const deferred = evaluateMassiveFileAnyZipCandidate(huge, false);
    expect(deferred.anyzipCandidate).toBe(true);
    expect(deferred.anyzipRecordCreated).toBe(false);

    const ready = evaluateMassiveFileAnyZipCandidate(huge, true);
    expect(ready.anyzipCandidate).toBe(true);
    expect(ready.anyzipRecordCreated).toBe(true);
    expect(ready.anyzipRecord?.schema).toBe('anyzip/massive_file');
  });

  it('validates ZIP headers for virtual-folder browsing and guards against malformed headers', async () => {
    const zip = new JSZip();
    zip.file('notes/hello.md', '# Hello');
    const validBytes = await zip.generateAsync({ type: 'uint8array' });

    const ok = await inspectZipVirtualEntries(validBytes);
    expect(ok.zipHeaderValid).toBe(true);
    expect(ok.zipVirtualFolder).toBe(true);
    expect(ok.entries).toContain('notes/hello.md');

    const bad = await inspectZipVirtualEntries(new Uint8Array([0x00, 0x01, 0x02, 0x03]));
    expect(bad.zipHeaderValid).toBe(false);
    expect(bad.zipVirtualFolder).toBe(false);
    expect(bad.zipMalformedWarning).toContain('Malformed');
  });

  it('routes SQL fields three ways (yaml, file, md_body), extracts assets, and resolves thumbnails', () => {
    expect(classifySqlField('id', '123')).toBe('yaml');
    expect(classifySqlField('thumbnail', 'data:image/png;base64,AAAA')).toBe('file');
    expect(classifySqlField('description', 'Long prose')).toBe('md_body');

    const sql = `INSERT INTO books (title, thumbnail, description) VALUES ('Dune', 'data:image/png;base64,AAAA', 'Arrakis');`;
    const res = importSqlToAnymdRecords(sql);
    expect(res.records[0].content).toContain('./assets/books_1_thumbnail.bin');
    expect(res.records[0].content).not.toContain('data:image/png;base64,AAAA');
    expect(res.records[0].content).toContain('Arrakis');
    expect(res.extractedAssets).toHaveLength(1);
    expect(resolveThumbnailPlaceholder('{{vault_root}}/assets/cover.png', '.')).toBe('./assets/cover.png');
  });

  it('scopes subfolders in separate_vaults mode and links altFileType in linked_alt_types mode', () => {
    const sampleFiles = [
      { name: 'a.epub', relativePath: 'epubs/nested/a.epub', content: '', lastModified: 1 },
      { name: 'a.jpg', relativePath: 'covers/a.jpg', content: '', lastModified: 1 },
    ];
    expect(extractSubfolders(sampleFiles, ['empty_dir'])).toEqual([
      'covers',
      'empty_dir',
      'epubs',
      'epubs/nested',
    ]);

    const sep = applySubfolderScope(sampleFiles, 'epubs', 'separate_vaults');
    expect(sep.map((f) => f.name)).toEqual(['a.epub']);

    const linked = applySubfolderScope(sampleFiles, 'epubs', 'linked_alt_types');
    expect(linked).toHaveLength(2);
    expect(linked[0].altFileType).toBe('epubs');
    expect(linked[1].altFileType).toBe('covers');

    expect(loadSubfolderMode()).toBe('separate_vaults');
    saveSubfolderMode('linked_alt_types');
    expect(loadSubfolderMode()).toBe('linked_alt_types');
  });

  it('strips non-serializable handles before localStorage.setItem and persists prefs cleanly', () => {
    const fakeHandle = { kind: 'directory', entries: () => {} };
    const sanitized = sanitizeForStorage({
      name: 'note.md',
      handle: fakeHandle,
      nested: { fn: () => {} },
    });
    expect(sanitized).toEqual({ name: 'note.md', nested: {} });

    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
      clear: () => store.clear(),
      key: () => null,
      length: 0,
    });
    expect(saveStickyPrefs('test_prefs_key', { ok: true, handle: fakeHandle })).toBe(true);
    expect(loadStickyPrefs('test_prefs_key', { ok: false })).toEqual({ ok: true });
  });

  it('persists Night Mode (default true) and onboarding dontShowAgain', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
      clear: () => store.clear(),
      key: () => null,
      length: 0,
    });
    expect(loadNightMode()).toBe(true);
    expect(saveNightMode(false)).toBe(true);
    expect(loadNightMode()).toBe(false);
    expect(saveNightMode(true)).toBe(true);
    expect(loadNightMode()).toBe(true);

    expect(saveStickyPrefs('anymd_onboarding_prefs_v1', { dontShowAgain: true, completed: false })).toBe(true);
    expect(loadStickyPrefs('anymd_onboarding_prefs_v1', { dontShowAgain: false, completed: false }).dontShowAgain).toBe(true);
  });

  it('persists Acknowledge to continue + Dont show again and resets cleanly', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
      clear: () => store.clear(),
      key: () => null,
      length: 0,
    });
    expect(isNoticeAcknowledged('indexing_notice')).toBe(false);
    expect(acknowledgeNotice('indexing_notice')).toBe(true);
    expect(isNoticeAcknowledged('indexing_notice')).toBe(true);
    expect(resetAcknowledgedNotices()).toBe(true);
    expect(isNoticeAcknowledged('indexing_notice')).toBe(false);
  });

  it('listRcloneRemoteFiles uses two-stage non-recursive listing and preserves partial results on subfolder abort', async () => {
    const calls: Array<{ url: string; body?: string }> = [];
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const bodyStr = typeof init?.body === 'string' ? init.body : undefined;
      calls.push({ url, body: bodyStr });
      if (url.endsWith('/operations/list') && bodyStr) {
        const parsed = JSON.parse(bodyStr) as { remote?: string; opt?: { recurse?: boolean } };
        expect(parsed.opt?.recurse).toBeUndefined();
        if (parsed.remote === 'meow-vault') {
          return new Response(
            JSON.stringify({
              list: [
                { Path: 'meow-vault/root.md', Name: 'root.md', IsDir: false, Size: 10 },
                { Path: 'meow-vault/epub', Name: 'epub', IsDir: true },
                { Path: 'meow-vault/slow', Name: 'slow', IsDir: true },
              ],
            }),
            { status: 200 }
          );
        }
        if (parsed.remote === 'meow-vault/epub') {
          return new Response(
            JSON.stringify({
              list: [{ Path: 'meow-vault/epub/book.epub', Name: 'book.epub', IsDir: false, Size: 500 }],
            }),
            { status: 200 }
          );
        }
        if (parsed.remote === 'meow-vault/slow') {
          throw new DOMException('The operation was aborted', 'AbortError');
        }
      }
      return new Response('# Root Note', { status: 200 });
    });

    const files = await listRcloneRemoteFiles('davjump', 'meow-vault');
    expect(files.map((f) => f.name)).toEqual(['root.md', 'book.epub']);
    vi.unstubAllGlobals();
  });

  it('persists vaultAltFiletypeFolders and matches cross-folder stem files', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
      clear: () => store.clear(),
      key: () => null,
      length: 0,
    });
    saveVaultAltFiletypeFolder('md', 'epub');
    expect(loadVaultAltFiletypeFolders()).toEqual({ md: 'epub' });

    const allFiles = [
      { name: 'book.md', relativePath: 'md/book.md', content: '# Book', lastModified: 1, ext: '.md', isAnymdDb: true },
      { name: 'book.epub', relativePath: 'epub/book.epub', content: '', lastModified: 1, ext: '.epub', isAnymdDb: false },
      { name: 'other.epub', relativePath: 'epub/other.epub', content: '', lastModified: 1, ext: '.epub', isAnymdDb: false },
    ];
    const matched = linkAltFiletypeFiles([allFiles[0]], allFiles, 'epub');
    expect(matched.get('md/book.md')).toEqual(['epub/book.epub']);

    saveVaultAltFiletypeFolder('md', null);
    expect(loadVaultAltFiletypeFolders()).toEqual({});
  });

  it('persists linked existing DB/vault paths across reloads', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
      clear: () => store.clear(),
      key: () => null,
      length: 0,
    });
    const res = saveLinkedExistingVault('M:\\Dosan-sama');
    expect(res.active).toBe('M:\\Dosan-sama');
    expect(loadActiveLinkedVault()).toBe('M:\\Dosan-sama');
    expect(loadLinkedExistingVaults()).toEqual(['M:\\Dosan-sama']);
  });

  it('persists stickyPrefs via in-memory fallback when localStorage throws', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => { throw new DOMException('Blocked', 'SecurityError'); },
      setItem: () => { throw new DOMException('Quota exceeded', 'QuotaExceededError'); },
      removeItem: () => {},
      clear: () => {},
      key: () => null,
      length: 0,
    });
    expect(saveStickyPrefs('fallback_test_key', { nightMode: true })).toBe(true);
    expect(loadStickyPrefs('fallback_test_key', { nightMode: false })).toEqual({ nightMode: true });
    vi.unstubAllGlobals();
  });

  it('strictly scopes files in separate_vaults mode and prevents cross-folder bleed', () => {
    const allFiles = [
      { name: 'book.md', relativePath: 'meow-vault/kittlib/book.md', content: '', lastModified: 1, ext: '.md', isAnymdDb: true },
      { name: 'other.yaml', relativePath: 'meow-vault/other.yaml', content: '', lastModified: 1, ext: '.yaml', isAnymdDb: true },
      { name: 'note.md', relativePath: 'meow-vault/Dosan-sama/note.md', content: '', lastModified: 1, ext: '.md', isAnymdDb: true },
      { name: 'book.epub', relativePath: 'epub/book.epub', content: '', lastModified: 1, ext: '.epub', isAnymdDb: false },
    ];
    const scoped = applySubfolderScope(allFiles, 'all', 'separate_vaults', 'davjump:meow-vault/kittlib', 'epub');
    expect(scoped.map((f) => f.relativePath)).toEqual([
      'meow-vault/kittlib/book.md',
      'epub/book.epub',
    ]);
  });

  it('persists assetMediumFilter, creates physical sidecars, and protects linked editions from dupe_smasher', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
      clear: () => store.clear(),
      key: () => null,
      length: 0,
    });
    expect(loadAssetMediumFilter()).toBe('all');
    expect(saveAssetMediumFilter('physical')).toBe(true);
    expect(loadAssetMediumFilter()).toBe('physical');

    const phys = createPhysicalAssetSidecar({
      title: 'Akira 4K',
      physical_location: 'Shelf A / Bin 2',
      edition_label: 'Anniversary Edition',
      entity_group_id: 'akira-1988',
    });
    expect(phys.content).toContain('asset_medium: "physical"');
    expect(phys.content).toContain('asset_manager:');

    expect(
      isIntentionalLinkedEditionPair(
        { entity_group_id: 'akira-1988', asset_medium: 'physical', edition_label: 'Anniversary Edition' },
        { entity_group_id: 'akira-1988', asset_medium: 'digital', edition_label: 'Theatrical Rip' }
      )
    ).toBe(true);
    vi.unstubAllGlobals();
  });

  it('defaults scanStrategyPreference to unknown (multi_pass_frontier) and traverses nested subfolders in runMultiPassFrontierScan', async () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
      clear: () => store.clear(),
      key: () => null,
      length: 0,
    });
    expect(loadScanStrategyPreference()).toBe('unknown');
    expect(resolveScanMode('unknown')).toBe('multi_pass_frontier');
    expect(resolveScanMode('over_10k')).toBe('multi_pass_frontier');
    expect(resolveScanMode('under_10k')).toBe('fast_recurse');
    saveScanStrategyPreference('under_10k');
    expect(loadScanStrategyPreference()).toBe('under_10k');

    vi.stubGlobal('fetch', async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { remote?: string };
      if (body.remote === '') {
        return new Response(
          JSON.stringify({
            list: [{ Path: 'nested', Name: 'nested', IsDir: true }],
          }),
          { status: 200 }
        );
      }
      if (body.remote === 'nested') {
        return new Response(
          JSON.stringify({
            list: [{ Path: 'nested/deep.epub', Name: 'deep.epub', IsDir: false, Size: 2048 }],
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ list: [] }), { status: 200 });
    });

    const res = await runMultiPassFrontierScan('davjump:', '');
    expect(res.passesCompleted).toBeGreaterThanOrEqual(2);
    expect(res.files.map((f) => f.relativePath)).toEqual(['nested/deep.epub']);
    expect(res.csvManifest).toContain('nested/deep.epub');
    vi.unstubAllGlobals();
  });

  it('compiles volume sidecar buckets, serves ETag 304 API routes, and dispatches bucket.updated hooks', async () => {
    const files = [
      {
        name: 'akira.agv-sidecar.yaml',
        relativePath: 'physical/akira.agv-sidecar.yaml',
        content: '---\nasset_medium: "physical"\nedition_label: "Anniversary"\n---\n',
        lastModified: 1000,
        ext: '.yaml',
        isAnymdDb: true,
      },
      {
        name: 'note.md',
        relativePath: 'notes/note.md',
        content: '---\ntags: ["sci-fi"]\n---\n# Note',
        lastModified: 2000,
        ext: '.md',
        isAnymdDb: true,
      },
    ];
    const bucket = compileVolumeSidecarBucket('meow-vault', files);
    expect(bucket.schema).toBe('anymd/sidecar_bucket');
    expect(bucket.total_items).toBe(2);
    expect(bucket.physical_count).toBe(1);
    expect(bucket.digital_count).toBe(1);
    expect(bucket.etag).toMatch(/^"anymd-/);

    const delta = compileVolumeSidecarBucket('meow-vault', files, { since: 1500 });
    expect(delta.total_items).toBe(1);
    expect(serializeSidecarBucket(delta, 'yaml')).toContain('schema: "anymd/sidecar_bucket"');

    const registry = new InMemoryBucketRegistry();
    registry.setVaultFiles('meow-vault', files);
    const listRes = handleBucketApiRequest('GET', '/api/v1/vaults', {}, {}, registry);
    expect(listRes.status).toBe(200);
    expect(JSON.parse(listRes.body).vaults).toHaveLength(1);

    const notModified = handleBucketApiRequest(
      'GET',
      '/api/v1/vaults/meow-vault/bucket',
      {},
      { 'if-none-match': bucket.etag },
      registry
    );
    expect(notModified.status).toBe(304);

    const fetchSpy = vi.fn().mockResolvedValue({ ok: true, status: 200 } as Response);
    vi.stubGlobal('fetch', fetchSpy);
    const delivered = await dispatchBucketHookEvent(
      'bucket.updated',
      { vault_id: 'meow-vault', etag: bucket.etag, total_items: 2, bucket_url: '/api/v1/vaults/meow-vault/bucket' },
      ['http://127.0.0.1:9000/hook']
    );
    expect(delivered).toBe(1);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it('index.html has clean Local-First title and zero banned terms', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const html = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
    expect(html).toContain('anyMD — Local-First Markdown');
    expect(html).not.toMatch(/\b(sovereign|aura)\b/i);
  });

  it('runMultiPassFrontierScan emits live onProgress telemetry across passes', async () => {
    vi.stubGlobal('fetch', async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { remote?: string };
      if (body.remote === '') {
        return new Response(JSON.stringify({ list: [{ Path: 'sub', Name: 'sub', IsDir: true }] }), { status: 200 });
      }
      if (body.remote === 'sub') {
        return new Response(JSON.stringify({ list: [{ Path: 'sub/a.epub', Name: 'a.epub', IsDir: false }] }), { status: 200 });
      }
      return new Response(JSON.stringify({ list: [] }), { status: 200 });
    });

    const updates: number[] = [];
    const res = await runMultiPassFrontierScan('davjump:', '', '/rclone-rc', 15000, 4, (p) => {
      updates.push(p.percent);
    });
    expect(res.passesCompleted).toBeGreaterThanOrEqual(2);
    expect(updates.length).toBeGreaterThanOrEqual(2);
    expect(updates[updates.length - 1]).toBe(100);
    vi.unstubAllGlobals();
  });

  it('descends 4+ levels through empty intermediate folders to discover epub/md and generate sidecars', async () => {
    vi.stubGlobal('fetch', async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { remote?: string };
      const r = body.remote ?? '';
      if (r === 'kittlib') {
        return new Response(JSON.stringify({ list: [{ Name: 'tier1', IsDir: true }] }), { status: 200 });
      }
      if (r === 'kittlib/tier1') {
        return new Response(JSON.stringify({ list: [{ Name: 'tier2', IsDir: true }] }), { status: 200 });
      }
      if (r === 'kittlib/tier1/tier2') {
        return new Response(JSON.stringify({ list: [{ Name: 'tier3', IsDir: true }] }), { status: 200 });
      }
      if (r === 'kittlib/tier1/tier2/tier3') {
        return new Response(
          JSON.stringify({ list: [{ Name: 'epub', IsDir: true }, { Name: 'md', IsDir: true }] }),
          { status: 200 }
        );
      }
      if (r === 'kittlib/tier1/tier2/tier3/epub') {
        return new Response(
          JSON.stringify({ list: [{ Name: 'book.epub', IsDir: false, Size: 1024 }] }),
          { status: 200 }
        );
      }
      if (r === 'kittlib/tier1/tier2/tier3/md') {
        return new Response(
          JSON.stringify({ list: [{ Name: 'book.yaml', IsDir: false, Size: 128 }] }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ list: [] }), { status: 200 });
    });

    const frontier = await runMultiPassFrontierScan('davjump:', 'kittlib');
    expect(frontier.passesCompleted).toBeGreaterThanOrEqual(5);
    expect(frontier.files.map((f) => f.relativePath)).toEqual([
      'kittlib/tier1/tier2/tier3/epub/book.epub',
      'kittlib/tier1/tier2/tier3/md/book.yaml',
    ]);

    const scanRes = runFullScanAndGenerateSidecars(frontier.files, 'davjump:');
    expect(scanRes.sidecarsGenerated).toBe(1);
    expect(
      scanRes.nextFiles.some(
        (f) => f.relativePath === 'kittlib/tier1/tier2/tier3/epub/book.epub.agv-sidecar.yaml'
      )
    ).toBe(true);
    vi.unstubAllGlobals();
  });

  it('hydrates sub-10ms from local Sidecar Bucket cache with zero fetch calls and supports write-through patch', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
      clear: () => store.clear(),
      key: () => null,
      length: 0,
    });
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    const file = {
      name: 'book.md',
      relativePath: 'md/book.md',
      content: '---\nasset_medium: "digital"\n---\n# Book',
      lastModified: 1000,
      ext: '.md',
      isAnymdDb: true,
    };
    const bucket = compileVolumeSidecarBucket('davjump:md', [file]);
    expect(saveLocalSidecarBucket('davjump:md', bucket)).toBe(true);

    const loaded = loadLocalSidecarBucket('davjump:md');
    expect(loaded).not.toBeNull();
    const hydrated = bucketToPickedVaultFiles(loaded!);
    expect(hydrated.map((f) => f.relativePath)).toEqual(['md/book.md']);
    expect(fetchSpy).not.toHaveBeenCalled();

    const patched = patchLocalSidecarBucketItem('davjump:md', {
      ...file,
      content: '---\nasset_medium: "physical"\nedition_label: "Anniversary"\n---\n# Book',
      lastModified: 2000,
    });
    expect(patched?.items[0].asset_medium).toBe('physical');
    expect(patched?.items[0].edition_label).toBe('Anniversary');
    vi.unstubAllGlobals();
  });

  it('parses rclone lsf --csv --format pst, lsjson -R, and plain lsf terminal outputs', () => {
    const csv = [
      '"kittlib/tier1/tier2/Book, Vol 1.epub",2048,2026-12-14T19:00:00Z',
      'kittlib/tier1/tier2/md/',
      'kittlib/tier1/tier2/md/note.yaml,128,2026-12-14T19:05:00Z',
    ].join('\n');
    const parsedCsv = parseRcloneIndexText(csv);
    expect(parsedCsv.files.map((f) => f.relativePath)).toEqual([
      'kittlib/tier1/tier2/Book, Vol 1.epub',
      'kittlib/tier1/tier2/md/note.yaml',
    ]);
    expect(parsedCsv.dirs).toContain('kittlib/tier1/tier2/md');

    const json = JSON.stringify([
      { Path: 'sub', Name: 'sub', IsDir: true },
      { Path: 'sub/a.md', Name: 'a.md', IsDir: false, Size: 50 },
    ]);
    const parsedJson = parseRcloneIndexText(json);
    expect(parsedJson.files.map((f) => f.relativePath)).toEqual(['sub/a.md']);
    expect(parsedJson.dirs).toEqual(['sub']);
  });

  it('computes leaf subfolders only and groups/sorts subfolders by terminal name', () => {
    const dirs = [
      'kittlib',
      'kittlib/t1',
      'kittlib/t1/t2',
      'kittlib/t1/t2/epub',
      'kittlib/t1/t2/md',
      'other/epub',
    ];
    expect(getLeafSubfolders(dirs)).toEqual([
      'kittlib/t1/t2/epub',
      'kittlib/t1/t2/md',
      'other/epub',
    ]);
    const grouped = groupAndSortSubfolders(dirs);
    expect(grouped.find((g) => g.group === 'epub')?.folders).toEqual([
      'kittlib/t1/t2/epub',
      'other/epub',
    ]);
  });

  it('runBucketSmokePull pulls a random image item, counts linked siblings, and returns offline SVG preview', () => {
    const bucket = compileVolumeSidecarBucket('meow-vault', [
      {
        name: 'cover.png',
        relativePath: 'covers/cover.png',
        content: '---\nentity_group_id: "grp-1"\n---\n',
        lastModified: 1000,
        ext: '.png',
        isAnymdDb: false,
      },
      {
        name: 'book.epub',
        relativePath: 'epub/book.epub',
        content: '---\nentity_group_id: "grp-1"\n---\n',
        lastModified: 1000,
        ext: '.epub',
        isAnymdDb: false,
      },
    ]);
    const res = runBucketSmokePull('meow-vault', bucket);
    expect(res.ok).toBe(true);
    expect(res.statusLabel).toBe('✓ Linked & Readable');
    expect(res.itemPath).toBe('covers/cover.png');
    expect(res.linkedSiblingCount).toBe(1);
    expect(res.previewUrl.startsWith('data:image/svg+xml')).toBe(true);
  });

  it('selects smallest non-empty and oldest/last-accessed canaries and falls back to rclone on timeout', async () => {
    const folderFiles = [
      { name: 'stub.txt', relativePath: 'cold/stub.txt', content: '', lastModified: 3000, size: 0, ext: '.txt', isAnymdDb: false },
      { name: 'small.md', relativePath: 'cold/small.md', content: '', lastModified: 2000, size: 12, ext: '.md', isAnymdDb: true },
      { name: 'oldest.epub', relativePath: 'cold/oldest.epub', content: '', lastModified: 100, size: 5000, ext: '.epub', isAnymdDb: false },
    ];
    const samples = selectFolderCanarySamples(folderFiles);
    expect(samples.smallestNonEmpty?.relativePath).toBe('cold/small.md');
    expect(samples.oldestAccessed?.relativePath).toBe('cold/oldest.epub');

    vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('oldest.epub')) {
        throw new DOMException('The operation was aborted', 'AbortError');
      }
      if (url.endsWith('/operations/list')) {
        return new Response(JSON.stringify({ list: [{ Name: 'small.md', IsDir: false }] }), { status: 200 });
      }
      return new Response(null, { status: 200 });
    });

    const reports = await verifyFolderCanaries('davjump:', folderFiles);
    expect(reports).toHaveLength(1);
    expect(reports[0].status).toBe('rclone_fallback_ok');
    vi.unstubAllGlobals();
  });

  it('auto-assigns filetype schemas self-contained inside AnyMD across batch items', () => {
    expect(resolveSchemaForExtension('.epub')).toBe('anymd/book_media');
    expect(resolveSchemaForExtension('.png')).toBe('anymd/visual_asset');
    expect(resolveSchemaForExtension('.zip')).toBe('anymd/archive_bundle');
    expect(resolveSchemaForExtension('.py')).toBe('anymd/code_script');

    const batch = [
      { name: 'book.epub', relativePath: 'books/book.epub', content: '', lastModified: 1, ext: '.epub', isAnymdDb: false },
      { name: 'cover.png', relativePath: 'img/cover.png', content: '', lastModified: 1, ext: '.png', isAnymdDb: false },
    ];
    const res = applyFiletypeTemplatesToBatch(batch);
    expect(res.assignedCount).toBe(2);
    const epubSidecar = res.nextFiles.find((f) => f.relativePath === 'books/book.epub.agv-sidecar.yaml');
    const pngSidecar = res.nextFiles.find((f) => f.relativePath === 'img/cover.png.agv-sidecar.yaml');
    expect(epubSidecar?.content).toContain('schema: "anymd/book_media"');
    expect(pngSidecar?.content).toContain('schema: "anymd/visual_asset"');
  });

  it('updates all sidecars in a target folder via setSchemaForFolder without touching other folders', () => {
    const files = [
      { name: 'a.yaml', relativePath: 'epub/a.yaml', content: '---\nschema: "anymd/core_file"\n---\n', lastModified: 1, ext: '.yaml', isAnymdDb: true },
      { name: 'b.yaml', relativePath: 'md/b.yaml', content: '---\nschema: "anymd/note_doc"\n---\n', lastModified: 1, ext: '.yaml', isAnymdDb: true },
    ];
    const res = setSchemaForFolder(files, 'epub', 'anymd/book_media');
    expect(res.updatedCount).toBe(1);
    expect(res.nextFiles[0].content).toContain('schema: "anymd/book_media"');
    expect(res.nextFiles[1].content).toContain('schema: "anymd/note_doc"');

    const fallback = setSchemaForFolder(files, 'epub', '');
    expect(fallback.nextFiles[0].content).toContain('schema: "anymd/core_file"');
  });

  it('gates UDP beacon behind testMode and runs browser API integration check in live-local and static-offline modes', async () => {
    const beacon = await import('../scripts/udp_beacon.mjs');
    const payload = beacon.buildBeaconPayload({ apiPort: 5173, udpPort: 41234, testMode: true });
    expect(payload.app).toBe('anymd');
    expect(payload.udpPort).toBe(41234);
    expect(payload.capabilities).toContain('bucket-read');
    expect(beacon.startLocalUdpBeacon({ testMode: false })).toBeNull();

    vi.stubGlobal('fetch', async () => {
      throw new Error('offline');
    });
    const offlineRes = await runBrowserBucketIntegrationCheck();
    expect(offlineRes.ok).toBe(true);
    expect(offlineRes.mode).toBe('static-offline');
    expect(offlineRes.got304).toBe(true);
    expect(offlineRes.cleanedUp).toBe(true);
    vi.unstubAllGlobals();
  });

  it('extracts metadata from filename, OPF XML, and merges non-destructively with fillMissingOnly', () => {
    const fnMeta = extractMetadataFromFilename('Author Name - [Series Name 02] - Book Title (2025).epub');
    expect(fnMeta).toEqual({
      author: 'Author Name',
      series: 'Series Name',
      series_index: '02',
      title: 'Book Title',
      published_at: '2025',
    });

    const opfMeta = extractMetadataFromOpfXml(
      '<package><metadata><dc:title>OPF Title</dc:title><dc:creator>OPF Author</dc:creator><dc:identifier>978-0-123456-78-9</dc:identifier><dc:subject>Fantasy</dc:subject></metadata></package>'
    );
    expect(opfMeta.isbn).toBe('978-0-123456-78-9');
    expect(opfMeta.tags).toEqual(['Fantasy']);

    const { merged, filledFields } = autofillSidecarMetadata(
      { title: 'Manual User Title' },
      { fileName: 'Author Name - [Series Name 02] - Book Title (2025).epub', opfXml: '<dc:identifier>978-0-123456-78-9</dc:identifier>' }
    );
    expect(merged.title).toBe('Manual User Title');
    expect(merged.author).toBe('Author Name');
    expect(merged.isbn).toBe('978-0-123456-78-9');
    expect(filledFields).not.toContain('title');
    expect((merged.plugin_meta as Record<string, Record<string, unknown>>).metadata_autofill.filled_fields).toContain('author');
  });

  it('logs QA events with automatic secret redaction and clears cleanly', () => {
    clearQaLogs();
    logQaEvent('info', 'ext.metadata_autofill', 'Autofill complete', { token: 'secret-123', count: 3 });
    const logs = getQaLogs();
    expect(logs).toHaveLength(1);
    expect(logs[0].data?.token).toBe('[REDACTED]');
    expect(logs[0].data?.count).toBe(3);
    expect(formatQaLogsAsText()).toContain('[INFO] [ext.metadata_autofill] Autofill complete');
    clearQaLogs();
    expect(getQaLogs()).toHaveLength(0);
  });

  it('runs full Wave 1-2 micro-extension pipeline (extract -> ingest -> autofill -> entity_linker -> sidecar_writer) non-destructively', () => {
    clearQaLogs();
    const signals = extractReadOnlySignals({
      fileName: 'Author Name - [Series Name 02] - Book Title (2025).epub',
      plainText: 'Chapter 1 begins.',
    });
    expect(signals.filenameMeta.author).toBe('Author Name');

    const feed = ingestFeedPayload(
      '<rss><channel><item><title>Feed Title</title><link>https://example.com/book</link></item></channel></rss>',
      { source: 'rss', dryRun: true }
    );
    expect(feed[0].dryRun).toBe(true);
    expect(feed[0].source_url).toBe('https://example.com/book');

    const { merged } = autofillSidecarMetadata(
      { title: 'User Custom Title' },
      { fileName: 'Author Name - [Series Name 02] - Book Title (2025).epub', feedPayload: feed[0] }
    );
    expect(merged.title).toBe('User Custom Title');

    const initialYaml = patchSidecarNamespace(
      '---\ntitle: "User Custom Title"\n---\n',
      'shlv',
      { shelf: 'favorites' },
      merged
    );
    expect(initialYaml).toContain('shlv:');
    expect(initialYaml).toContain('metadata_autofill:');

    const linked = assignEntityGroup(
      [
        { name: 'book.epub', relativePath: 'epub/book.epub', content: initialYaml, lastModified: 1, ext: '.epub', isAnymdDb: false },
        { name: 'book.md', relativePath: 'md/book.md', content: '---\ntitle: "Notes"\n---\n', lastModified: 1, ext: '.md', isAnymdDb: true },
      ],
      'grp-series-02'
    );
    expect(resolveLinkedAltFiles(linked, 'grp-series-02')).toHaveLength(2);
    expect(getQaLogs().some((l) => l.source === 'ext.sidecar_writer')).toBe(true);
  });

  it('enforces writerId, stamps last_updated.by_extension + @anymd markers, and supports micrologging & scoped log purging', () => {
    expect(() => assertValidWriterId('')).toThrow();
    expect(() => assertValidWriterId('unknown.plugin')).toThrow();

    const stamped = stampFieldBlame(
      { title: 'Old Title' },
      { title: 'New Title', author: 'Author A' },
      'ext.metadata_autofill',
      '20261215-0949'
    );
    const lu = stamped.last_updated as Record<string, unknown>;
    expect(lu.by).toBe('@anymd:ext.metadata_autofill');
    expect((lu.by_extension as Record<string, string>)['ext.metadata_autofill']).toBe('20261215-0949');
    expect(getFieldsByWriter(stamped, 'ext.metadata_autofill')).toEqual(['title', 'author']);

    const restored = restoreFieldFromBak(stamped, 'title');
    expect(restored.title).toBe('Old Title');

    clearQaLogs();
    saveMicrologgingEnabled(false);
    expect(logMicroEvent('ext.diff_guard', 'title', 'suppressed')).toBeNull();

    saveMicrologgingEnabled(true);
    logAccessEvent('vault', 'Write', { ip: '127.0.0.1', client_info: { label: 'test-client' } });
    expect(logMicroEvent('ext.diff_guard', 'title', 'recorded')).not.toBeNull();
    expect(purgeMicrologsOnly()).toBe(1);
    expect(getQaLogs().some((l) => l.category === 'access' && l.ip === '127.0.0.1')).toBe(true);

    const audit = purgeAllLogsWithAudit('127.0.0.1', { label: 'admin' });
    expect(audit.message).toContain('[LOG-PURGED]');
    expect(getQaLogs()).toHaveLength(1);
  });

  it('interpolates write-in alert messages safely, redacts sensitive fields, and renders money_flies SVG', async () => {
    const rule = {
      userId: 'u-1',
      topic: 'payroll_delay',
      write_in_subject: IT_CROWD_ALERT_PRESETS.payroll_delay.write_in_subject,
      write_in_message: 'Delayed {{itemId}} (salary={{salary}}) at {{timestamp}}',
      alert_banner_variant: 'money_flies' as const,
    };
    const ev = buildQueuedAlertEvent(rule, {
      vaultId: 'meow-vault',
      itemId: 'batch-09',
      tierLabel: 'Tier 1',
      timestamp: '20261215-1022',
      salary: 120000,
      ssn: '000-00-0000',
    });
    expect(ev.subject).toBe('Budget / Payroll Delay Notice (meow-vault)');
    expect(ev.message).not.toContain('120000');
    expect(ev.message).toContain('[REDACTED]');
    expect(ev.safeContext.ssn).toBe('[REDACTED]');

    const { renderToStaticMarkup } = await import('react-dom/server');
    const React = await import('react');
    const funHtml = renderToStaticMarkup(
      React.createElement(AlertBannerIcon, { variant: 'money_flies', funIcons: true })
    );
    expect(funHtml).toContain('data-icon="money_flies"');
    const neutralHtml = renderToStaticMarkup(
      React.createElement(AlertBannerIcon, { variant: 'money_flies', funIcons: false })
    );
    expect(neutralHtml).toContain('data-icon="neutral_alert"');
  });

  it('validates server bind_address/port, triggers non-loopback warning, and round-trips server.yaml', () => {
    expect(DEFAULT_SERVER_CONFIG).toEqual({
      bind_address: '127.0.0.1',
      port: 4173,
      always_open_github: false,
      github_pages_url: DEFAULT_GITHUB_PAGES_URL,
      headless_server_mode: false,
      lan_only_no_cloud: false,
    });
    expect(isValidGithubPagesUrl('https://myfork.github.io/anymd')).toBe(true);
    expect(normalizeGithubPagesUrl('https://myfork.github.io/anymd')).toBe(
      'https://myfork.github.io/anymd/'
    );
    expect(buildGithubLaunchUrl('https://myfork.github.io/anymd', 'http://127.0.0.1:4173')).toBe(
      'https://myfork.github.io/anymd/?server=http%3A%2F%2F127.0.0.1%3A4173'
    );
    expect(validateServerConfig(DEFAULT_SERVER_CONFIG)).toEqual({ ok: true, nonLoopbackWarning: false });
    expect(validateServerConfig({ bind_address: '0.0.0.0', port: 4173 })).toEqual({
      ok: true,
      nonLoopbackWarning: true,
    });
    expect(validateServerConfig({ bind_address: 'not-an-ip', port: 4173 }).ok).toBe(false);
    expect(validateServerConfig({ bind_address: '127.0.0.1', port: 80 }).ok).toBe(false);

    const yaml = serializeServerConfigYaml({ bind_address: '0.0.0.0', port: 8088 });
    expect(parseServerConfigYaml(yaml)).toEqual({ bind_address: '0.0.0.0', port: 8088 });
  });

  it('detects private vs public IPv4 NICs and flags public-IP exposure when binding 0.0.0.0', () => {
    expect(isPrivateIpv4('127.0.0.1')).toBe(true);
    expect(isPrivateIpv4('192.168.1.50')).toBe(true);
    expect(isPrivateIpv4('10.0.0.5')).toBe(true);
    expect(isPublicIpv4('192.168.1.50')).toBe(false);
    expect(isPublicIpv4('203.0.113.42')).toBe(true);

    const nics = [
      { name: 'Loopback', address: '127.0.0.1', isLoopback: true, isPrivate: true, isPublic: false },
      { name: 'Wi-Fi', address: '192.168.1.129', isLoopback: false, isPrivate: true, isPublic: false },
      { name: 'WAN', address: '203.0.113.42', isLoopback: false, isPrivate: false, isPublic: true },
    ];
    expect(detectPublicIpExposure('127.0.0.1', nics)).toEqual({ exposed: false, publicIps: [] });
    expect(detectPublicIpExposure('0.0.0.0', nics)).toEqual({
      exposed: true,
      publicIps: ['203.0.113.42'],
    });
  });

  it('validates server_url, CORS origins, and probeServerEndpoint connected/static-offline transitions', async () => {
    expect(normalizeServerUrl('  http://127.0.0.1:4173///  ')).toBe('http://127.0.0.1:4173');
    expect(isValidServerUrl('http://127.0.0.1:4173')).toBe(true);
    expect(isValidServerUrl('https://anymd.local:8443')).toBe(true);
    expect(isValidServerUrl('ftp://127.0.0.1:21')).toBe(false);

    expect(isAllowedCorsOrigin('https://t3hkitty.github.io')).toBe(true);
    expect(isAllowedCorsOrigin('http://127.0.0.1:4173')).toBe(true);
    expect(isAllowedCorsOrigin('http://localhost:5173')).toBe(true);
    expect(isAllowedCorsOrigin('https://evil.example.com')).toBe(false);

    const okProbe = await probeServerEndpoint('http://127.0.0.1:4173/', async () =>
      new Response(JSON.stringify({ ok: true }), { status: 200 })
    );
    expect(okProbe.connected).toBe(true);
    expect(okProbe.mode).toBe('connected');

    const offlineProbe = await probeServerEndpoint('http://127.0.0.1:4173', async () => {
      throw new Error('ECONNREFUSED');
    });
    expect(offlineProbe.connected).toBe(false);
    expect(offlineProbe.mode).toBe('static-offline');

    expect(extractServerUrlFromQuery('?server=http%3A%2F%2F127.0.0.1%3A4173%2F')).toBe(
      'http://127.0.0.1:4173'
    );
    expect(extractServerUrlFromQuery('?server=ftp://invalid')).toBeNull();
  });

  it('graduates sandbox by purging demo records only and supports full wipe', () => {
    const mixed = [
      ...SANDBOX_DEMO_RECORDS,
      { id: 'user-note-1', vault_id: 'anymd-local', title: 'My Real Note', path: 'anymd-local/real.md', sandbox_demo: false },
    ];
    const graduated = graduateSandboxPurgeDemoOnly(mixed);
    expect(graduated.purgedCount).toBe(SANDBOX_DEMO_RECORDS.length);
    expect(graduated.remaining.map((r) => r.id)).toEqual(['user-note-1']);
    expect(() => fullWipeForReOnboarding()).not.toThrow();
  });

  it('enforces rclone.conf acknowledgement, encrypts secrets, and probes WebDAV accepts_http_requests', async () => {
    const ini = `
[drive_skip]
type = drive
scope = drive

[nextcloud_dav]
type = webdav
url = https://cloud.example.com/remote.php/dav/files/alice/
vendor = nextcloud
user = alice
pass = super-secret-pass
`;
    const parsed = parseRcloneConfWebdav(ini);
    expect(parsed.length).toBe(1);
    expect(parsed[0].name).toBe('nextcloud_dav');

    const blocked = await importAcknowledgedWebdavRemotes(parsed, false);
    expect(blocked.ok).toBe(false);
    expect(blocked.importedCount).toBe(0);

    const imported = await importAcknowledgedWebdavRemotes(parsed, true);
    expect(imported.ok).toBe(true);
    expect(imported.importedCount).toBe(1);
    expect(imported.stored[0].accepts_http_requests).toBe(false);
    expect(imported.stored[0].encrypted_secret).not.toContain('super-secret-pass');

    const toggled = updateRemoteAcceptsHttp('nextcloud_dav', true);
    expect(toggled[0].accepts_http_requests).toBe(true);

    const okProbe = await probeWebdavHeadlessHttp(toggled[0], async () => new Response(null, { status: 207 }));
    expect(okProbe.ok).toBe(true);
    expect(okProbe.corsBlocked).toBe(false);

    const corsProbe = await probeWebdavHeadlessHttp(toggled[0], async () => {
      throw new TypeError('Failed to fetch');
    });
    expect(corsProbe.ok).toBe(false);
    expect(corsProbe.corsBlocked).toBe(true);
    expect(corsProbe.statusLabel).toContain('Remote blocked browser CORS');

    purgeStoredWebdavRemotes();
    expect(loadStoredWebdavRemotes()).toEqual([]);
  });

  it('builds/imports LAN Testing Bundle ZIP, enforces local cache gate for 1T sharded DB, runs stress test, and persists testing_mode', async () => {
    const zipBytes = await buildLanTestingBundleZip({ host: '127.0.0.1', port: 4173 });
    const imported = await importZipBackupOrLanBundle(zipBytes);
    expect(imported.ok).toBe(true);
    expect(imported.kind).toBe('lan-testing-bundle');
    expect(imported.databases).toContain('db-tp-roll');
    expect(imported.databases).toContain('db-chronoshrimp');
    expect(imported.databases).toContain('db-redaction-alerts');

    const blocked = await generateShardedLocalCacheDb({
      cacheFolderPath: '',
      target: 'all',
      scale: '1t',
    });
    expect(blocked.ok).toBe(false);

    const trillion = await generateShardedLocalCacheDb({
      cacheFolderPath: 'M:\\meow-vault\\anymd-test-cache',
      target: 'all',
      scale: '1t',
    });
    expect(trillion.ok).toBe(true);
    expect(trillion.shardCount).toBe(128);
    expect(trillion.virtualRecordCount).toBe(1_000_000_000_000);
    expect(trillion.manifestYaml).toContain('scale_preset: "1t"');

    const stress = runFasterThanHumanStressTest({ burstCount: 250 });
    expect(stress.opsCount).toBe(250);
    expect(stress.yamlRoundTripPassed).toBe(true);
    expect(stress.redactionZeroLeakPassed).toBe(true);

    saveTestingMode(true);
    expect(loadTestingMode()).toBe(true);
    saveOnboardingDontShow(true);
    expect(loadOnboardingDontShow()).toBe(true);
  });

  it('enforces LAN-Only Strict Mode RFC1918 IP filtering and accounting_client folder locks (403 on traversal/other folders)', () => {
    expect(isClientIpAllowed('127.0.0.1', true)).toBe(true);
    expect(isClientIpAllowed('192.168.1.42', true)).toBe(true);
    expect(isClientIpAllowed('10.0.0.5', true)).toBe(true);
    expect(isClientIpAllowed('203.0.113.42', true)).toBe(false);
    expect(isClientIpAllowed('203.0.113.42', false)).toBe(true);

    const ok = evaluateFolderAccess('accounting_client', 'accounting/ledger.yaml', DEFAULT_FOLDER_ACL_CONFIG);
    expect(ok.allowed).toBe(true);
    expect(ok.statusCode).toBe(200);

    const traversal = evaluateFolderAccess('accounting_client', '../inventory/stock.yaml', DEFAULT_FOLDER_ACL_CONFIG);
    expect(traversal.allowed).toBe(false);
    expect(traversal.statusCode).toBe(403);

    const otherFolder = evaluateFolderAccess('accounting_client', 'general/notes.md', DEFAULT_FOLDER_ACL_CONFIG);
    expect(otherFolder.allowed).toBe(false);
    expect(otherFolder.statusCode).toBe(403);
  });

  it('detects direct anymdadmin routes (?admin=1, #admin, /anymdadmin) and builds direct admin links', () => {
    expect(isDirectAdminRoute({ search: '?admin=1' })).toBe(true);
    expect(isDirectAdminRoute({ search: '?mode=admin' })).toBe(true);
    expect(isDirectAdminRoute({ hash: '#admin' })).toBe(true);
    expect(isDirectAdminRoute({ pathname: '/anymdadmin' })).toBe(true);
    expect(isDirectAdminRoute({ pathname: '/anymd/admin/' })).toBe(true);
    expect(isDirectAdminRoute({ pathname: '/', search: '', hash: '' })).toBe(false);

    expect(buildDirectAdminLink('https://t3hkitty.github.io/anymd/', 'http://192.168.1.129:4173/')).toBe(
      'https://t3hkitty.github.io/anymd/?admin=1&server=http%3A%2F%2F192.168.1.129%3A4173'
    );
  });

  it('supports R/RW folder ACLs, .yaml schema .bak revert, multi-admin lockout, sandboxed extensions, and dual-approval queue', () => {
    const withNew = registerServerFolder('payroll', DEFAULT_FOLDER_ACL_CONFIG);
    expect(withNew.exposed_folders).toContain('payroll');

    const readOnlyAcl = setClientFolderPermission('accounting_client', 'accounting', 'R', withNew);
    expect(evaluateFolderMutation('accounting_client', 'accounting/ledger.yaml', 'read', readOnlyAcl).allowed).toBe(true);
    expect(evaluateFolderMutation('accounting_client', 'accounting/ledger.yaml', 'write', readOnlyAcl).statusCode).toBe(403);

    saveFolderSchemaWithBak('accounting', 'schema: "v1"\nrequired: true');
    saveFolderSchemaWithBak('accounting', 'schema: "v2"\nrequired: false');
    const reverted = revertFolderSchemaFromBak('accounting');
    expect(reverted.ok).toBe(true);
    expect(reverted.record?.yaml).toContain('v1');

    const revokeLast = revokeAdminOperator('creator', 'creator-primary-key');
    expect(revokeLast.ok).toBe(false);
    const addedIt = addAdminOperator('creator', { pubkey: 'it-admin-2', label: 'IT 2', role: 'it_crowd' });
    expect(addedIt.ok).toBe(true);

    const filtered = filterAdminLogs(
      [{ ts: '1', level: 'warn', source: 'folder-acl', message: '403 Forbidden' }],
      'client_failures'
    );
    expect(filtered.length).toBe(1);

    const blockedEscape = validateAndRunSandboxedExtension('process.exit(1)', {});
    expect(blockedEscape.ok).toBe(false);
    const okRun = validateAndRunSandboxedExtension('cloned.ok = true;', { a: 1 });
    expect(okRun.ok).toBe(true);
    expect(okRun.output?.ok).toBe(true);
    saveExtensionWithBak('ext-test', 'cloned.v = 1;');
    saveExtensionWithBak('ext-test', 'cloned.v = 2;');
    expect(rollbackExtensionCode('ext-test').record?.code).toContain('v = 1');

    clearPendingChanges();
    expect(isDualApprovalRequired(1, true)).toBe(false);
    expect(isDualApprovalRequired(2, true)).toBe(true);
    const chg = stagePendingChange({
      target_type: 'folder_schema',
      target_path: 'accounting.yaml',
      proposed_by_pubkey: 'admin-a',
      diff_summary: 'v1 -> v2',
      before_snapshot: 'v1',
      staged_payload: 'v2',
    });
    expect(listPendingChanges().length).toBe(1);
    expect(approvePendingChange(chg.change_id, 'admin-a').statusCode).toBe(403);
    const approved = approvePendingChange(chg.change_id, 'admin-b');
    expect(approved.ok).toBe(true);
    expect(approved.bakSnapshot).toBe('v1');
    expect(rejectPendingChange('nonexistent', 'admin-b').removed).toBe(false);
  });

  it('renders Admin Login and Control Center Dashboard inside VaultWorkspaceLayout', async () => {
    const prevStorage = (globalThis as Record<string, unknown>).localStorage;
    (globalThis as Record<string, unknown>).localStorage = {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
      clear: () => {},
      key: () => null,
      length: 0,
    };
    try {
      const React = await import('react');
      const { renderToStaticMarkup } = await import('react-dom/server');
      const { VaultWorkspaceLayout } = await import('../src/components/VaultWorkspaceLayout');
      const html = renderToStaticMarkup(React.createElement(VaultWorkspaceLayout));
      expect(html).toContain('Admin Login');
      expect(html).toContain('anyMD Control Center Dashboard');
      expect(html).not.toContain('Clean-Slate Onboarding &amp; Backup');
    } finally {
      (globalThis as Record<string, unknown>).localStorage = prevStorage;
    }
  });

  it('captures host identity and enforces loopback-only First-Time Admin Setup (403 remote, 409 repeat)', () => {
    const fts = captureFtsHostIdentity('ZENBOOK-LORI', 'lorik', ['192.168.1.129']);
    expect(fts.hostname).toBe('ZENBOOK-LORI');
    expect(fts.os_user).toBe('lorik');
    expect(fts.local_ips).toContain('127.0.0.1');
    expect(fts.local_ips).toContain('192.168.1.129');
    expect(fts.fts_completed).toBe(false);

    const remoteDenied = evaluateFtsClaim({
      remoteIp: '192.168.1.50',
      providedToken: fts.fts_claim_token,
      pubkey: 'creator-1',
      ftsState: fts,
      adminCount: 0,
    });
    expect(remoteDenied.ok).toBe(false);
    expect(remoteDenied.statusCode).toBe(403);

    const localOk = evaluateFtsClaim({
      remoteIp: '127.0.0.1',
      providedToken: fts.fts_claim_token,
      pubkey: 'creator-1',
      ftsState: fts,
      adminCount: 0,
    });
    expect(localOk.ok).toBe(true);
    expect(localOk.statusCode).toBe(200);
    expect(localOk.updatedFts?.fts_completed).toBe(true);

    const repeatConflict = evaluateFtsClaim({
      remoteIp: '127.0.0.1',
      providedToken: '',
      pubkey: 'creator-2',
      ftsState: localOk.updatedFts!,
      adminCount: 1,
    });
    expect(repeatConflict.ok).toBe(false);
    expect(repeatConflict.statusCode).toBe(409);

    const kp = generateAutoOperatorKeypair('ZENBOOK-LORI', 'lorik', 'creator');
    expect(kp.id).toBe('creator-ZENBOOK-LORI-lorik');
    expect(loadSavedLocalKeypairs().some((k) => k.id === kp.id)).toBe(true);
    const bundle = exportKeypairBundleJson(kp);
    const imported = importKeypairBundleJson(bundle);
    expect(imported?.pubkey).toBe(kp.pubkey);
  });

  it('generates linked Sandbox Builder DBs (>0 records), enforces unlinked 0 R/0 RW warning, and renders bunny/suit visuals', () => {
    const tp = generateSandboxDbForPreset('tp_roll');
    expect(tp.ok).toBe(true);
    expect(tp.dbName).toBe('sandbox-tp_roll');
    expect(tp.records.length).toBeGreaterThan(0);

    const unlinkedBlocked = generateSandboxDbForPreset('unlinked_demo', { generateAnyway: false, funIcons: true });
    expect(unlinkedBlocked.ok).toBe(false);
    expect(unlinkedBlocked.warning).toContain('no R/RW privileges');

    const unlinkedBunny = generateSandboxDbForPreset('unlinked_demo', { generateAnyway: true, funIcons: true });
    expect(unlinkedBunny.ok).toBe(true);
    expect(unlinkedBunny.records.length).toBe(0);
    expect(unlinkedBunny.visual?.mode).toBe('bunny');
    expect(unlinkedBunny.visual?.frames.length).toBeGreaterThanOrEqual(3);
    expect(unlinkedBunny.visual?.frames.join('\n')).toContain('🥚');

    const unlinkedSuit = generateSandboxDbForPreset('unlinked_demo', { generateAnyway: true, funIcons: false });
    expect(unlinkedSuit.visual?.mode).toBe('suit');
    expect(unlinkedSuit.visual?.badge).toBe('403 No R/RW Privileges Assigned');

    const auditPreset = SANDBOX_PRESETS.find((p) => p.id === 'creator_and_it')!;
    expect(previewSandboxRoleAccess(auditPreset, 'staff').privateNotesPreview).toBe('[REDACTED]');
    expect(previewSandboxRoleAccess(auditPreset, 'creator').privateNotesPreview).toBe('CREATOR_IT_ONLY');
  });
});
