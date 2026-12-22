import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BUJO_BUNDLE_ID,
  JOURNAL_LAYOUT,
  PATTERN_LEATHERBOUND_STENCIL,
  PretentiousBujoBundle,
  assertPlainTextBujoContent,
  bindPlaceholdersToStencil,
  buildBujoPagePaths,
  buildDefaultBujoVariables,
  buildExcalidrawLibraryFromSvg,
  buildJournalRcloneSyncConfig,
  buildStencilPaths,
  buildStickerArtAssetSidecar,
  buildStickerAssetPaths,
  bundle_pretentious_bujo,
  createBujoPageDocument,
  extractStencilBoundsFromSvg,
  interpolateBujoVariables,
  materializeBujoPlaceholders,
  normalizeAssetStem,
  normalizeRnoteSvgForExcalidraw,
  parseBujoPlaceholders,
  parseStencilYaml,
  resolveFileExplorerThumbnail,
  resolveJournalStickerThumbnails,
  stringifyStencilYaml,
} from '../src/plugins/pretentiousBujoBundle.js';
import { isProtectedRenditionPair } from '../src/utils/zettelSerial';

describe('bundle_pretentious_bujo — Layout, Naming & Sidecars', () => {
  it('exports bundle_pretentious_bujo and PretentiousBujoBundle aliases with journal/ layout', () => {
    expect(bundle_pretentious_bujo).toBe(PretentiousBujoBundle);
    expect(bundle_pretentious_bujo.id).toBe(BUJO_BUNDLE_ID);
    expect(JOURNAL_LAYOUT).toEqual({
      root: 'journal',
      stickers: 'journal/stickers',
      stickerMasters: 'journal/stickers/masters',
      stickerVectors: 'journal/stickers/vectors',
      stickerThumbs: 'journal/stickers/thumbs',
      stencils: 'journal/stencils',
      pages: 'journal/pages',
    });
  });

  it('builds flat-file paths for pages, stickers, and stencils', () => {
    const page = buildBujoPagePaths({ serial: '20261222-1500', slug: 'Daily Log!' });
    expect(page.pagePath).toBe('journal/pages/20261222-1500_daily-log.bujo.md');
    expect(page.sidecarPath).toBe('journal/pages/20261222-1500_daily-log.bujo.md.anymd.yaml');

    const sticker = buildStickerAssetPaths({ stem: 'Buzzed_Stitch_thumb.webp', thumbExt: '.webp' });
    expect(sticker.stem).toBe('buzzed_stitch');
    expect(sticker.sidecarPath).toBe('journal/stickers/buzzed_stitch.md');
    expect(sticker.sourceMaster).toBe('journal/stickers/masters/buzzed_stitch.rnote');
    expect(sticker.vectorMaster).toBe('journal/stickers/vectors/buzzed_stitch.svg');
    expect(sticker.excalidrawLib).toBe('journal/stickers/vectors/buzzed_stitch.excalidrawlib');
    expect(sticker.webPreview).toBe('journal/stickers/thumbs/buzzed_stitch.webp');

    const stencil = buildStencilPaths({ stem: 'Daily Leatherbound.stencil' });
    expect(stencil.svgPath).toBe('journal/stencils/daily_leatherbound.svg');
    expect(stencil.yamlPath).toBe('journal/stencils/daily_leatherbound.stencil.yaml');
  });

  it('protects .rnote, .svg, .excalidrawlib, _thumb.webp/.png, and .md under Pillar V', () => {
    expect(isProtectedRenditionPair('neko_star.rnote', 'neko_star.svg')).toBe(true);
    expect(isProtectedRenditionPair('neko_star.rnote', 'neko_star_thumb.webp')).toBe(true);
    expect(isProtectedRenditionPair('neko_star.excalidrawlib', 'neko_star.png')).toBe(true);
    expect(isProtectedRenditionPair('neko_star.rnote', 'neko_star.md')).toBe(true);
    expect(isProtectedRenditionPair('other.rnote', 'neko_star.svg')).toBe(false);
    expect(normalizeAssetStem('journal/stickers/thumbs/Buzzed_Stitch_print.png')).toBe('buzzed_stitch');
  });
});

describe('bundle_pretentious_bujo — Placeholders & LaTeX-Safe Variables', () => {
  it('distinguishes inline placeholders from standalone block placeholders and skips code', () => {
    const md = [
      'Mood today: {[mood|$mood$]}',
      '- [ ] {[top_task|Focus for $date$]}',
      '{[reflection|Write notes for $title$ on $date$]}',
      'Inline code `{[ignored_inline]}` should stay ignored.',
      '```md',
      '{[ignored_fence]}',
      '```',
      'Plain bare key: {[note]}',
    ].join('\n');

    const vars = buildDefaultBujoVariables({
      date: '2026-12-22',
      title: 'Winter Spread',
      mood: 'calm',
    });
    const { placeholders } = parseBujoPlaceholders(md, { variables: vars });
    expect(placeholders).toHaveLength(4);

    expect(placeholders[0]).toMatchObject({
      key: 'mood',
      displayMode: 'inline',
      rawHint: '$mood$',
      resolvedHint: 'calm',
    });
    expect(placeholders[1]).toMatchObject({
      key: 'top_task',
      displayMode: 'inline',
      rawHint: 'Focus for $date$',
      resolvedHint: 'Focus for 2026-12-22',
    });
    expect(placeholders[2]).toMatchObject({
      key: 'reflection',
      displayMode: 'block',
      resolvedHint: 'Write notes for Winter Spread on 2026-12-22',
    });
    expect(placeholders[3]).toMatchObject({
      key: 'note',
      displayMode: 'inline',
      rawHint: '',
      resolvedHint: '',
    });
  });

  it('interpolates $name$ variables without colliding with LaTeX math, currency, escapes, or code', () => {
    const vars = { date: '2026-12-22', title: 'Alpha', mood: 'bright', x: 'NOPE' };
    const input = [
      'Today is $date$ — $title$ ($mood$).',
      'Cost is $5 for coffee on $date$.',
      'Escaped \\$date\\$ stays escaped.',
      'Single-letter math var $x$ stays untouched in body.',
      'Inline math $x + y = z$ and $\\alpha^2$ stay untouched.',
      'Display math $$E = mc^2$$ and $$\\text{$date$}$$ stay untouched.',
      'Code `$date$` stays untouched.',
      '```tex',
      '$title$',
      '```',
    ].join('\n');

    const out = interpolateBujoVariables(input, vars, { scope: 'body' });
    expect(out).toContain('Today is 2026-12-22 — Alpha (bright).');
    expect(out).toContain('Cost is $5 for coffee on 2026-12-22.');
    expect(out).toContain('Escaped \\$date\\$ stays escaped.');
    expect(out).toContain('Single-letter math var $x$ stays untouched in body.');
    expect(out).toContain('Inline math $x + y = z$ and $\\alpha^2$ stay untouched.');
    expect(out).toContain('Display math $$E = mc^2$$ and $$\\text{$date$}$$ stay untouched.');
    expect(out).toContain('Code `$date$` stays untouched.');
    expect(out).toContain('```tex\n$title$\n```');
  });

  it('enforces plain-text .bujo.md invariant and builds companion .anymd.yaml sidecar', () => {
    const doc = createBujoPageDocument({
      title: 'Morning Pages',
      slug: 'morning-pages',
      serial: '20261222-0830',
      mood: 'cozy',
      values: { mood: 'cozy' },
      stickers: ['neko_star'],
    });
    expect(assertPlainTextBujoContent(doc.pageContent)).toBe(true);
    expect(doc.pagePath).toBe('journal/pages/20261222-0830_morning-pages.bujo.md');
    expect(doc.sidecarPath).toBe('journal/pages/20261222-0830_morning-pages.bujo.md.anymd.yaml');
    expect(doc.pageContent).toContain('pattern_id: "pattern_leatherbound_stencil"');
    expect(doc.sidecarContent).toContain('schema: "anymd/bujo_page"');
    expect(doc.sidecarContent).toContain('local_uri: "${LOCAL_ROOT}/journal/pages/20261222-0830_morning-pages.bujo.md"');
    expect(doc.sidecarContent).toContain('bundle_id: "bundle_pretentious_bujo"');

    expect(() => assertPlainTextBujoContent('bad\u0000byte')).toThrow(/NUL byte/);
    expect(() =>
      assertPlainTextBujoContent('![x](data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAA)')
    ).toThrow(/base64 data URI/);

    const flattened = materializeBujoPlaceholders(
      'Mood: {[mood|How?]} on $date$ · $$a^2 + b^2 = c^2$$',
      { mood: 'joyful' },
      { date: '2026-12-22' }
    );
    expect(flattened).toBe('Mood: joyful on 2026-12-22 · $$a^2 + b^2 = c^2$$');
  });
});

describe('bundle_pretentious_bujo — Stencils & Bounds Binding', () => {
  it('parses and round-trips .stencil.yaml across nested, inline, and tuple bounds', () => {
    const yaml = `
type: bujo_stencil
id: "custom_spread"
title: "Custom Spread"
pattern_id: "${PATTERN_LEATHERBOUND_STENCIL}"
mask_mode: marker_scribble
svg: "journal/stencils/custom_spread.svg"
canvas:
  width: 800
  height: 1000
variables:
  mood: "calm"
placeholders:
  - key: "mood"
    label: "Mood"
    hint: "$mood$"
    mode: inline
    bounds:
      x: 10
      y: 20
      w: 120
      h: 40
  - key: "focus"
    hint: "Focus for $date$"
    bounds: { x: 10, y: 80, w: 300, h: 48 }
  - key: "notes"
    mode: block
    bounds: [10, 150, 780, 220]
`;
    const parsed = parseStencilYaml(yaml);
    expect(parsed.type).toBe('bujo_stencil');
    expect(parsed.pattern_id).toBe(PATTERN_LEATHERBOUND_STENCIL);
    expect(parsed.mask_mode).toBe('marker_scribble');
    expect(parsed.canvas).toEqual({ width: 800, height: 1000 });
    expect(parsed.placeholders).toHaveLength(3);
    expect(parsed.placeholders[0].bounds).toEqual({ x: 10, y: 20, w: 120, h: 40 });
    expect(parsed.placeholders[1].bounds).toEqual({ x: 10, y: 80, w: 300, h: 48 });
    expect(parsed.placeholders[2].bounds).toEqual({ x: 10, y: 150, w: 780, h: 220 });

    const roundTrip = parseStencilYaml(stringifyStencilYaml(parsed));
    expect(roundTrip.placeholders).toEqual(parsed.placeholders);
    expect(roundTrip.mask_mode).toBe('marker_scribble');

    const mdParsed = parseBujoPlaceholders('Mood: {[mood]}\n{[notes|Freeform $date$]}', {
      stencil: parsed,
      variables: { date: '2026-12-22', mood: 'calm' },
    });
    const bound = bindPlaceholdersToStencil(mdParsed, parsed, { date: '2026-12-22', mood: 'calm' });
    expect(bound.pattern_id).toBe(PATTERN_LEATHERBOUND_STENCIL);
    expect(bound.matched[0].bounds).toEqual({ x: 10, y: 20, w: 120, h: 40 });
    expect(bound.matched[1].bounds).toEqual({ x: 10, y: 150, w: 780, h: 220 });
    expect(bound.unmatchedStencilSlots.map((s) => s.key)).toEqual(['focus']);
  });

  it('extracts placeholder bounds from SVG in vector_bounds and marker_scribble modes', () => {
    const vectorSvg = `<svg viewBox="0 0 800 600">
      <rect data-placeholder-key="header" x="20" y="30" width="400" height="50" />
      <rect id="placeholder_body" x="20" y="100" width="760" height="200" />
    </svg>`;
    const vectorSlots = extractStencilBoundsFromSvg(vectorSvg, 'vector_bounds');
    expect(vectorSlots).toHaveLength(2);
    expect(vectorSlots[0].key).toBe('header');
    expect(vectorSlots[1]).toMatchObject({
      key: 'body',
      mode: 'block',
      bounds: { x: 20, y: 100, w: 760, h: 200 },
    });

    const markerSvg = `<svg viewBox="0 0 800 600">
      <rect data-mask="marker_scribble" data-placeholder-key="mood" x="15" y="25" width="120" height="40" fill-opacity="0.3" />
    </svg>`;
    const markerSlots = extractStencilBoundsFromSvg(markerSvg, 'marker_scribble');
    expect(markerSlots).toHaveLength(1);
    expect(markerSlots[0]).toMatchObject({
      key: 'mood',
      bounds: { x: 15, y: 25, w: 120, h: 40 },
    });
  });
});

describe('bundle_pretentious_bujo — Rnote -> Excalidraw, Thumbnails & rclone Sync', () => {
  it('normalizes Rnote SVG, emits Excalidraw v2 library, and writes art_asset sidecar', () => {
    const dirtyRnoteSvg = `<?xml version="1.0" encoding="UTF-8"?>
      <svg viewBox="10 20 200 100" onclick="alert(1)">
        <script>alert("bad")</script>
        <defs><pattern id="rnote-pattern" width="10" height="10"></pattern></defs>
        <rect id="rnote-background" x="10" y="20" width="200" height="100" fill="url(#rnote-pattern)"/>
        <path d="M20 30 L80 30 L80 70 Z" stroke="#2e1a47" fill="#fffbeb" stroke-width="3"/>
        <circle cx="140" cy="60" r="18" stroke="#000" fill="none"/>
        <rect x="20" y="80" width="40" height="20" stroke="#000" fill="#e6e6fa"/>
      </svg>`;

    const norm = normalizeRnoteSvgForExcalidraw(dirtyRnoteSvg);
    expect(norm.svg).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(norm.svg).toContain('viewBox="0 0 200 100"');
    expect(norm.svg).toContain('translate(-10 -20)');
    expect(norm.svg).not.toContain('<script');
    expect(norm.svg).not.toContain('onclick');
    expect(norm.svg).not.toContain('rnote-background');
    expect(norm.elementCount).toBe(3);

    const lib = buildExcalidrawLibraryFromSvg(dirtyRnoteSvg, { stem: 'neko_badge', name: 'Neko Badge' });
    expect(lib.type).toBe('excalidrawlib');
    expect(lib.version).toBe(2);
    expect(lib.libraryItems[0].elements).toHaveLength(3);
    expect(lib.libraryItems[0].elements.map((e) => e.type)).toEqual(['freedraw', 'ellipse', 'rectangle']);

    const sidecar = buildStickerArtAssetSidecar({
      stem: 'neko_badge',
      title: 'Neko Badge',
      thumbExt: '.webp',
    });
    expect(sidecar).toContain('type: art_asset');
    expect(sidecar).toContain('asset_stem: neko_badge');
    expect(sidecar).toContain('source_master: "journal/stickers/masters/neko_badge.rnote"');
    expect(sidecar).toContain('vector_master: "journal/stickers/vectors/neko_badge.svg"');
    expect(sidecar).toContain('web_preview: "journal/stickers/thumbs/neko_badge.webp"');
  });

  it('resolves journal/stickers/ thumbnails and builds live rclone sync configs with zero dry-run', () => {
    const sampleSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><circle cx="32" cy="32" r="20"/></svg>';
    const sidecar = buildStickerArtAssetSidecar({ stem: 'neko_star', title: 'Neko Star', thumbExt: '.png' });
    const files = [
      { name: 'neko_star.md', relativePath: 'journal/stickers/neko_star.md', content: sidecar },
      { name: 'neko_star.svg', relativePath: 'journal/stickers/vectors/neko_star.svg', content: sampleSvg },
      { name: 'neko_star.rnote', relativePath: 'journal/stickers/masters/neko_star.rnote', content: '' },
      {
        name: 'neko_star.png',
        relativePath: 'journal/stickers/thumbs/neko_star.png',
        content: '',
        previewUrl: 'blob:local-neko-thumb',
      },
    ];

    const families = resolveJournalStickerThumbnails(files);
    expect(families).toHaveLength(1);
    expect(families[0].thumbnailUrl).toBe('blob:local-neko-thumb');
    expect(families[0].pills).toEqual(['RNOTE', 'SVG', 'EXCALIDRAWLIB', 'THUMB', 'MD']);

    const rowThumb = resolveFileExplorerThumbnail(files[0], files);
    expect(rowThumb).toBe('blob:local-neko-thumb');

    const remoteThumb = resolveFileExplorerThumbnail(
      { name: 'neko_star.md', relativePath: 'journal/stickers/neko_star.md', content: sidecar },
      [],
      { rcloneRemote: 'mycloud:' }
    );
    expect(remoteThumb).toBe('/rclone-rc/[mycloud:]/journal/stickers/thumbs/neko_star.png');

    const pushCfg = buildJournalRcloneSyncConfig({ remote: 'mycloud', direction: 'push' });
    expect(pushCfg.command).toBe('rclone sync "journal" "mycloud:journal" --create-empty-src-dirs --transfers 4 --fast-list');
    expect(pushCfg.command).not.toMatch(/dry-run/i);
    expect(pushCfg.command).not.toMatch(/192\.168\./);
    expect(pushCfg.rcRequest.endpoint).toBe('/sync/sync');

    const pullCfg = buildJournalRcloneSyncConfig({ remote: 'mycloud:', direction: 'pull' });
    expect(pullCfg.command).toContain('rclone copy "mycloud:journal" "journal"');
  });

  it('loads starter journal/ files cleanly from disk', () => {
    const root = process.cwd();
    const pagePath = path.join(root, 'journal/pages/20261222-1500_daily-bujo.bujo.md');
    const stencilPath = path.join(root, 'journal/stencils/daily_leatherbound.stencil.yaml');
    const stickerSidecarPath = path.join(root, 'journal/stickers/neko_star.md');
    const thumbPath = path.join(root, 'journal/stickers/thumbs/neko_star.png');

    const pageText = fs.readFileSync(pagePath, 'utf8');
    expect(assertPlainTextBujoContent(pageText)).toBe(true);

    const stencil = parseStencilYaml(fs.readFileSync(stencilPath, 'utf8'));
    expect(stencil.pattern_id).toBe(PATTERN_LEATHERBOUND_STENCIL);
    expect(stencil.placeholders.length).toBeGreaterThanOrEqual(4);

    const stickerText = fs.readFileSync(stickerSidecarPath, 'utf8');
    expect(stickerText).toContain('type: art_asset');

    const pngHeader = fs.readFileSync(thumbPath).subarray(0, 8);
    expect(Array.from(pngHeader)).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  });
});
