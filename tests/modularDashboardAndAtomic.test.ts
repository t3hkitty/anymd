import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_ONBOARDING_MODULES,
  applyModuleSelections,
  getDefaultModuleStates,
  isModuleEnabled,
} from '../src/settings/moduleRegistry';
import { AnymdHookRegistryClass } from '../src/anymd-core/AnymdHooks';
import { ExtensionHookRegistry } from '../src/translators/extension_hook_registry';
import {
  atomicUpsertVaultFile,
  createManualBakSnapshot,
  formatJrnlrTimestamp,
  readPersistedVaultFile,
} from '../src/extensions/atomicFlatFile';
import {
  createDefaultLayoutScene,
  exportExcalidrawSceneToSvg,
  importStructuredElementsFromLibrary,
  serializeExcalidrawScene,
} from '../src/extensions/excalidrawBoardCore';
import {
  buildRnoteExportSpec,
  indexRnoteFilesWithCompanions,
} from '../src/extensions/rnoteBridgeCore';
import {
  answerCarpetQuestion,
  createCarpetWizardState,
  parkCarpetQuestionAsPlaceholder,
  parseWorldQaYaml,
  requestOllamaFollowUp,
  rerollCarpetQuestion,
  skipCarpetQuestion,
} from '../src/extensions/flyingCarpetEngine';
import {
  DEFAULT_SURFACE_CONFIG,
  LOCAL_FONT_PACKS,
  SURFACE_THEMES,
  resolvePageMaxWidth,
} from '../src/extensions/editorSurface';
import { assertNoDryRunArgs } from '../src/extensions/runnerQueueClient';
import { DEFAULT_RSYNC_CONFIG, generateRsyncCommand } from '../src/plugins/rsyncEngine';

describe('Modular Dashboard Registry (Phase 2)', () => {
  it('locks writr-core on and defaults optional packs to disabled with zero fetches', async () => {
    const defaults = getDefaultModuleStates();
    expect(defaults['writr-core'].enabled).toBe(true);
    expect(defaults['writr-core'].status).toBe('Ready (Local)');
    expect(defaults['excalidraw-board'].enabled).toBe(false);
    expect(defaults['rnote-bridge'].enabled).toBe(false);
    expect(defaults['runner-queue'].enabled).toBe(false);
    expect(defaults['flying-carpet-qa'].enabled).toBe(false);
    expect(DEFAULT_ONBOARDING_MODULES.find((m) => m.id === 'writr-core')?.locked).toBe(true);

    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const updated = await applyModuleSelections(['excalidraw-board']);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(updated['writr-core'].enabled).toBe(true);
    expect(isModuleEnabled(updated, 'writr-core')).toBe(true);
    expect(updated['excalidraw-board'].enabled).toBe(true);
    expect(updated['rnote-bridge'].enabled).toBe(false);
  });
});

describe('Unified Hook Registry & Error Isolation (Phase 1)', () => {
  it('isolates failing listeners and bridges ExtensionHookRegistry to AnymdHookRegistryClass', async () => {
    const core = new AnymdHookRegistryClass();
    const ext = new ExtensionHookRegistry(core);
    const calls: string[] = [];

    core.register('onSidecarWrite', () => {
      throw new Error('boom');
    });
    ext.registerHook('onSidecarWrite', async (payload) => {
      calls.push(String(payload.path));
      return { verified: true };
    });

    const out = await ext.triggerHook('onSidecarWrite', { path: 'a.md' });
    expect(calls).toEqual(['a.md']);
    expect(out.verified).toBe(true);
    expect(core.lastErrors).toHaveLength(1);
    expect(core.listRegisteredHooks().onSidecarWrite).toBe(2);
  });
});

describe('Atomic Flat-File Persistence & Onboarding Round-Trip', () => {
  it('creates journal/YYYY/MM/YYYYMMDD-HHMM.md, writes .bak on overwrite, and re-opens cleanly', async () => {
    const dt = new Date(2026, 11, 23, 9, 7);
    const ts = formatJrnlrTimestamp(dt);
    expect(ts.path).toBe('journal/2026/12/20261223-0907.md');

    const first = await atomicUpsertVaultFile([], ts.path, '# Hello v1\n');
    expect(first.bakPath).toBeNull();

    const second = await atomicUpsertVaultFile(first.nextFiles, ts.path, '# Hello v2\n');
    expect(second.bakPath).toBe(`${ts.path}.bak`);
    expect(second.nextFiles.find((f) => f.relativePath === `${ts.path}.bak`)?.content).toBe('# Hello v1\n');

    const snap = createManualBakSnapshot(second.nextFiles, ts.path, '# Hello v2\n');
    expect(snap.bakPath).toBe(`${ts.path}.bak`);

    const reopened = await readPersistedVaultFile(second.nextFiles, ts.path);
    expect(reopened.found).toBe(true);
    expect(reopened.content).toBe('# Hello v2\n');
  });

  it('never emits --dry-run from rsyncEngine or runnerQueueClient', () => {
    const cmd = generateRsyncCommand({ ...DEFAULT_RSYNC_CONFIG, dryRunMode: true });
    expect(cmd).not.toContain('--dry-run');
    expect(() => assertNoDryRunArgs(['sync', '--dry-run'])).toThrow(/Dry-run/i);
  });
});

describe('Excalidraw Layout Board & Rnote Bridge Separation', () => {
  it('serializes structured .excalidraw v2 JSON & SVG without freehand elements', () => {
    const scene = createDefaultLayoutScene('plot_board', 'Winter Outline');
    const serialized = serializeExcalidrawScene(scene);
    expect(serialized.type).toBe('excalidraw');
    expect(serialized.version).toBe(2);
    expect(serialized.elements.some((el) => el.type === 'freedraw')).toBe(false);

    const svg = exportExcalidrawSceneToSvg(scene);
    expect(svg).toContain('<svg');
    expect(svg).toContain('Act I');

    const filtered = importStructuredElementsFromLibrary(
      JSON.stringify({
        libraryItems: [
          {
            elements: [
              { type: 'freedraw', x: 0, y: 0, width: 10, height: 10 },
              { type: 'rectangle', x: 10, y: 20, width: 100, height: 60, text: 'Card' },
            ],
          },
        ],
      })
    );
    expect(filtered).toHaveLength(1);
    expect(filtered[0].type).toBe('rectangle');
  });

  it('builds Rnote Bridge companion paths and executes rnote_save_as_sticker.mjs with .bak snapshots', () => {
    const docSpec = buildRnoteExportSpec({
      inputPath: 'journal/sketches/map.rnote',
      mode: 'doc',
      format: 'pdf',
    });
    expect(docSpec.companionPath).toBe('journal/sketches/map.pdf');
    expect(docSpec.outputPath).toBe('journal/sketches/map.pdf');

    const pageSpec = buildRnoteExportSpec({
      inputPath: 'journal/sketches/map.rnote',
      mode: 'pages',
      format: 'png',
    });
    expect(pageSpec.companionPath).toBe('journal/sketches/map.svg');
    expect(pageSpec.rnoteCliCommand).toContain('doc-pages');

    const idx = indexRnoteFilesWithCompanions([
      { name: 'map.rnote', relativePath: 'journal/sketches/map.rnote', content: '', lastModified: 1 },
      { name: 'map.svg', relativePath: 'journal/sketches/map.svg', content: '<svg/>', lastModified: 1 },
    ]);
    expect(idx[0].hasCompanionSvg).toBe(true);
    expect(idx[0].hasCompanionPdf).toBe(false);

    // Live CLI verification of atomic .bak creation
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'anymd-rnote-test-'));
    try {
      const svgPath = path.join(tmpDir, 'badge.svg');
      const journalDir = path.join(tmpDir, 'journal');
      fs.writeFileSync(
        svgPath,
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="32" cy="32" r="20" stroke="#000" fill="#FFFBEB"/></svg>',
        'utf8'
      );
      execFileSync(
        process.execPath,
        ['scripts/rnote_save_as_sticker.mjs', svgPath, '--stem', 'badge', '--journal-dir', journalDir, '--companion-beside'],
        { cwd: process.cwd() }
      );
      // Run second time to confirm .bak snapshots are written
      execFileSync(
        process.execPath,
        ['scripts/rnote_save_as_sticker.mjs', svgPath, '--stem', 'badge', '--journal-dir', journalDir, '--companion-beside'],
        { cwd: process.cwd() }
      );
      expect(fs.existsSync(path.join(journalDir, 'stickers/vectors/badge.svg.bak'))).toBe(true);
      expect(fs.existsSync(path.join(journalDir, 'stickers/badge.md.bak'))).toBe(true);
      expect(fs.existsSync(path.join(tmpDir, 'badge.svg.bak'))).toBe(true);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('Flying Carpet Q&A & Pure CSS/SVG Editor Surface', () => {
  it('parses public/data/world-qa.yaml, applies depth dials, binds world-bible, parks TODO, and guards Ollama', async () => {
    const yamlText = fs.readFileSync(path.resolve(process.cwd(), 'public/data/world-qa.yaml'), 'utf8');
    const deck = parseWorldQaYaml(yamlText);
    expect(deck.depth_dials).toEqual({ quick_vibe: 3, deep_dive: 12, endless_carpet: -1 });
    expect(deck.questions.length).toBeGreaterThanOrEqual(10);

    let state = createCarpetWizardState(deck, 'quick_vibe');
    const rerolled = rerollCarpetQuestion(deck, state);
    expect(rerolled.currentId).not.toBe(state.currentId);
    const skipped = skipCarpetQuestion(deck, state);
    expect(skipped.skippedIds).toHaveLength(1);

    const answered = answerCarpetQuestion(deck, state, [], 'Fog hangs near +saltTower.', {
      worldToken: 'mist-harbor',
      entityAlias: 'mist_harbor',
    });
    expect(answered.nextState.answeredCount).toBe(1);
    expect(answered.extractedTokens).toEqual(['saltTower']);
    expect(answered.nextFiles.find((f) => f.relativePath === 'world-bible/mist-harbor.md')?.content).toContain('+saltTower');
    expect(answered.nextFiles.find((f) => f.relativePath === 'entities.yaml')?.content).toContain('saltTower');

    const parked = parkCarpetQuestionAsPlaceholder(deck, answered.nextState, answered.nextFiles, {
      worldToken: 'mist-harbor',
    });
    expect(parked.placeholderToken).toMatch(/^\{\[Flying Carpet TODO: .+\]\}$/);

    const ollamaDisabled = await requestOllamaFollowUp('Q', 'A', { enabled: false });
    expect(ollamaDisabled.ok).toBe(false);
    expect(ollamaDisabled.disabled).toBe(true);
  });

  it('uses pure CSS/SVG themes and local OS fonts with zero external CDNs', () => {
    expect(SURFACE_THEMES.length).toBeGreaterThanOrEqual(6);
    expect(LOCAL_FONT_PACKS.length).toBeGreaterThanOrEqual(5);
    expect(resolvePageMaxWidth(DEFAULT_SURFACE_CONFIG.pageWidth)).toBe('816px');

    const css = fs.readFileSync(path.resolve(process.cwd(), 'src/extensions/editorSurface.css'), 'utf8');
    expect(css).not.toMatch(/fonts\.googleapis|fonts\.gstatic|https?:\/\//i);
  });
});
