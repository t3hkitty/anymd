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
  addDocTab,
  applyMarkdownFormat,
  buildScrollScriptHighlightSegments,
  computeDocumentMetrics,
  deleteDocTab,
  parseDocTabs,
  renameDocTab,
  resolvePageMaxWidth,
  resolveScaledSheetPx,
  serializeDocTabs,
} from '../src/extensions/editorSurface';
import { bakeScrollScriptDocument } from '../src/extensions/scrollScript';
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

  it('builds lossless ScrollScript highlight segments preserving email, math, +1 phone, and code safety', () => {
    const entities = {
      lyra: { alias: 'lyra', name: 'Lyra Voss', role: 'guide', summary: '', traits: [] },
    };
    const sample = [
      '/scene Harbor',
      'Email alice@example.com or dial +1-555-0199; 2 + 2 = 4.',
      'Meet @lyra and @mystery with +charA, {[margin note]}, and $rng:weather$.',
      '```md',
      '@ignored +ignored $rng:ignored$ {[ignored]}',
      '```',
    ].join('\n');

    const segments = buildScrollScriptHighlightSegments(sample, entities);
    expect(segments.map((s) => s.text).join('')).toBe(sample);
    expect(segments.filter((s) => s.kind === 'cmd').map((s) => s.text)).toEqual(['/scene Harbor']);
    expect(segments.filter((s) => s.kind === 'alias').map((s) => s.text)).toEqual(['@lyra']);
    expect(segments.filter((s) => s.kind === 'alias-unresolved').map((s) => s.text)).toEqual(['@mystery']);
    expect(segments.filter((s) => s.kind === 'plus').map((s) => s.text)).toEqual(['+charA']);
    expect(segments.filter((s) => s.kind === 'note').map((s) => s.text)).toEqual(['{[margin note]}']);
    expect(segments.filter((s) => s.kind === 'rng').map((s) => s.text)).toEqual(['$rng:weather$']);

    // Ensure email, phone, and math stay plain text
    const plainJoined = segments.filter((s) => s.kind === 'plain').map((s) => s.text).join('');
    expect(plainJoined).toContain('alice@example.com');
    expect(plainJoined).toContain('+1-555-0199');
    expect(plainJoined).toContain('2 + 2 = 4');
    expect(plainJoined).toContain('@ignored +ignored');
  });

  it('applies Markdown formatting actions and scales zoom widths', () => {
    expect(applyMarkdownFormat('hello world', 0, 5, 'bold').nextText).toBe('**hello** world');
    expect(applyMarkdownFormat('**hello** world', 2, 7, 'bold').nextText).toBe('hello world');
    expect(applyMarkdownFormat('word', 0, 4, 'italic').nextText).toBe('*word*');
    expect(applyMarkdownFormat('Title', 0, 5, 'h2').nextText).toBe('## Title');
    expect(applyMarkdownFormat('## Title', 0, 8, 'h1').nextText).toBe('# Title');
    expect(applyMarkdownFormat('a\nb', 0, 3, 'quote').nextText).toBe('> a\n> b');
    expect(applyMarkdownFormat('a\nb', 0, 3, 'ul').nextText).toBe('- a\n- b');
    expect(applyMarkdownFormat('a\nb', 0, 3, 'ol').nextText).toBe('1. a\n2. b');

    expect(resolveScaledSheetPx('letter', 125)).toBe('1020px');
    expect(resolveScaledSheetPx('a4', 100)).toBe('794px');
    expect(resolveScaledSheetPx('fluid', 150)).toBe('100%');
  });

  it('round-trips nested doc tabs, persists with .bak snapshots, and strips markers on bake', async () => {
    const base = parseDocTabs('# Root Intro\n\nHello');
    expect(base).toHaveLength(1);
    expect(serializeDocTabs(base)).toBe('# Root Intro\n\nHello');

    const addedRoot = addDocTab(base, 'Chapter 2', null);
    const addedSub = addDocTab(addedRoot.tabs, 'Scene 2A', addedRoot.created.id);
    const withBody = addedSub.tabs.map((t) =>
      t.id === addedSub.created.id ? { ...t, content: 'Lantern light flickered.' } : t
    );
    const renamed = renameDocTab(withBody, addedSub.created.id, 'Scene 2A — Dock');
    const serialized = serializeDocTabs(renamed);
    expect(serialized).toContain('<!-- anymd:tab ');
    expect(serialized).toContain(`parent="${addedRoot.created.id}"`);

    const reparsed = parseDocTabs(serialized);
    expect(reparsed).toHaveLength(3);
    expect(reparsed[2].parentId).toBe(addedRoot.created.id);
    expect(reparsed[2].title).toBe('Scene 2A — Dock');
    expect(reparsed[2].content).toBe('Lantern light flickered.');

    const deletedRoot = deleteDocTab(reparsed, addedRoot.created.id);
    expect(deletedRoot.find((t) => t.id === addedSub.created.id)?.parentId).toBeNull();

    // Atomic .bak persistence check
    const save1 = await atomicUpsertVaultFile([], 'journal/2026/12/tabs.md', '# Root Intro\n\nHello');
    const save2 = await atomicUpsertVaultFile(save1.nextFiles, 'journal/2026/12/tabs.md', serialized);
    expect(save2.bakPath).toBe('journal/2026/12/tabs.md.bak');
    expect(save2.nextFiles.find((f) => f.relativePath === 'journal/2026/12/tabs.md.bak')?.content).toBe(
      '# Root Intro\n\nHello'
    );

    const baked = bakeScrollScriptDocument(serialized, {}, { strict: false });
    expect(baked.output).not.toContain('<!-- anymd:tab');
    expect(baked.output).toContain('Lantern light flickered.');
  });

  it('computes accurate word, character, and scene counts (ignoring tab markers and frontmatter)', () => {
    const doc = [
      '---',
      'title: Demo',
      '---',
      '<!-- anymd:tab id="tab_a" title="Act I" -->',
      'First scene words here.',
      '',
      '---',
      '## Scene — Dockside',
      '',
      'Second scene has five words.',
      '',
      '***',
      '',
      'Third scene closing line.',
    ].join('\n');

    const metrics = computeDocumentMetrics(doc);
    expect(metrics.scenes).toBe(3);
    expect(metrics.words).toBe(15);
    expect(metrics.chars).toBeGreaterThan(metrics.charsNoSpaces);
    expect(metrics.readingMinutes).toBe(1);

    expect(computeDocumentMetrics('').scenes).toBe(0);
    expect(computeDocumentMetrics('Only one paragraph.').scenes).toBe(1);
    expect(computeDocumentMetrics('## Scene 1\n\nOpening beat.').scenes).toBe(1);
    expect(computeDocumentMetrics('Opening beat.\n\n---\n').scenes).toBe(1);
  });

  it('enforces WCAG contrast across all 6 themes and @media print parity in editorSurface.css', () => {
    const css = fs.readFileSync(path.resolve(process.cwd(), 'src/extensions/editorSurface.css'), 'utf8');

    const hexLum = (hex: string) => {
      const h = hex.replace('#', '');
      const rgb = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
      const lin = rgb.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
      return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
    };
    const contrast = (a: string, b: string) => {
      const la = hexLum(a);
      const lb = hexLum(b);
      return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
    };

    const extractVars = (selector: string): Record<string, string> => {
      const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const m = new RegExp(`${escaped}\\s*\\{([\\s\\S]*?)\\}`).exec(css);
      const map: Record<string, string> = {};
      if (!m) return map;
      for (const vm of m[1].matchAll(/(--writr-[a-z-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) {
        map[vm[1]] = vm[2];
      }
      return map;
    };

    const base = extractVars('.writr-surface');
    for (const themeId of SURFACE_THEMES.map((t) => t.id)) {
      const vars = { ...base, ...extractVars(`.writr-surface[data-theme='${themeId}']`) };
      expect(contrast(vars['--writr-ink'], vars['--writr-sheet-bg'])).toBeGreaterThanOrEqual(7);
      expect(contrast(vars['--writr-muted'], vars['--writr-sheet-bg'])).toBeGreaterThanOrEqual(4.5);
      expect(contrast(vars['--writr-border'], vars['--writr-desk-bg'])).toBeGreaterThanOrEqual(3);
      expect(contrast(vars['--writr-ruler-tick'], vars['--writr-sheet-bg'])).toBeGreaterThanOrEqual(3);

      for (const tok of ['note', 'alias', 'alias-err', 'plus', 'rng', 'cmd']) {
        expect(
          contrast(vars[`--writr-tok-${tok}-fg`], vars[`--writr-tok-${tok}-bg`])
        ).toBeGreaterThanOrEqual(4.5);
      }
    }

    // @media print parity checks
    expect(css).toContain('@media print');
    expect(css).toContain('.writr-layout-grid');
    expect(css).toContain('.writr-print-prose');
    expect(css).toContain('.writr-editor-stack');
    expect(css).toContain('.writr-no-print');
  });
});
