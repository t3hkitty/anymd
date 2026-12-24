import { describe, expect, it } from 'vitest';
import type { PickedVaultFile } from '../src/utils/localFilePicker';
import {
  bakeScrollScriptDocument,
  evaluateBakeGate,
  executeSlashCommand,
  expandAliasAtCursor,
  parseEntitiesYaml,
  parseScrollScript,
  renamePlusTokenAcrossFiles,
  stringifyEntitiesYaml,
} from '../src/extensions/scrollScript';
import {
  aggregatePlaceholderContext,
  buildCandleQueue,
  burnTokenGlobally,
  parkTokenAsScrollNote,
  promoteTokenToEntity,
} from '../src/extensions/candleRoomEngine';

const SAMPLE_ENTITIES_YAML = `entities:
  - alias: "lyra"
    name: "Lyra Voss"
    role: "Lantern Cartographer"
    summary: "Maps canal locks after midnight."
    traits: ["dry humor", "ink-stained gloves"]
  - alias: "dock_master"
    name: "Harbor Master Oren"
    role: "Official"
    summary: "Never accepts copper after dusk."
    traits: ["strict"]
`;

describe('ScrollScript ({[]}) parser, slash commands, boundaries & Bake Gate', () => {
  it('parses /cmd, email-safe @alias, word-start +name, {[notes]}, Bujo placeholders, and $rng:', () => {
    const entities = parseEntitiesYaml(SAMPLE_ENTITIES_YAML);
    expect(entities.lyra.name).toBe('Lyra Voss');
    const roundtrip = parseEntitiesYaml(stringifyEntitiesYaml(entities));
    expect(roundtrip.dock_master.name).toBe('Harbor Master Oren');

    const md = [
      '/ts',
      'Contact alice@example.com or foo.bar@baz.org while @lyra meets @unknown.',
      'Math 2 + 2 = 4, a+b, C++, and phone +1-555-0199 or +1 stay ignored.',
      'Meanwhile +charA handed +charA a coin near +harborGate.',
      'Inline {[mood|$mood$]} and {[margin note]} and {[Flying Carpet TODO: Why is the bell silent?]}',
      'Roll twist: $rng:twist$',
      '```md',
      '@ignored +ignored $rng:ignored$ {[ignored]}',
      '```',
    ].join('\n');

    const parsed = parseScrollScript(md, entities);
    expect(parsed.commands.map((c) => c.command)).toEqual(['ts']);
    expect(parsed.aliases.map((a) => `${a.alias}:${a.resolved}`)).toEqual([
      'lyra:true',
      'unknown:false',
    ]);
    expect(parsed.uniquePlusTokenNames).toEqual(['charA', 'harborGate']);
    expect(parsed.plusTokens).toHaveLength(3);
    expect(parsed.rngTokens.map((r) => r.pool)).toEqual(['twist']);
    expect(parsed.bujoPlaceholders.map((p) => p.key)).toEqual(['mood']);
    expect(parsed.scrollNotes.map((n) => n.kind)).toEqual([
      'bujo_placeholder',
      'scroll_note',
      'flying_carpet_todo',
    ]);
  });

  it('executes all 8 slash commands and supports Tab-expand for @alias', () => {
    const entities = parseEntitiesYaml(SAMPLE_ENTITIES_YAML);
    const fixedDate = new Date(2026, 11, 23, 14, 5);
    const md = '# Chapter One\n\n## The Lock\n\nHello @lyra';
    const files: PickedVaultFile[] = [
      {
        name: 'canal.md',
        relativePath: 'world-bible/canal.md',
        content: 'Lyra knows the northern lock schedule.',
        lastModified: 1,
      },
    ];

    expect(executeSlashCommand('/ts', { markdown: md, entities, date: fixedDate }).insertText).toBe('20261223-1405');
    expect(executeSlashCommand('/scene Dock', { markdown: md, entities, date: fixedDate }).insertText).toContain('## Scene — Dock');
    expect(executeSlashCommand('/toc', { markdown: md, entities }).insertText).toContain('- [Chapter One](#chapter-one)');
    expect(executeSlashCommand('/peek lyra', { markdown: md, entities, files }).peekMatches?.length).toBeGreaterThanOrEqual(1);
    expect(executeSlashCommand('/focus', { markdown: md, entities }).action).toBe('toggle_focus');
    expect(executeSlashCommand('/snap', { markdown: md, entities }).action).toBe('manual_snap');
    expect(executeSlashCommand('/rng weather', { markdown: md, entities }).insertText).toBe('$rng:weather$');
    expect(executeSlashCommand('/candle', { markdown: md, entities }).action).toBe('open_candle');

    const expanded = expandAliasAtCursor('Meet @lyra', 'Meet @lyra'.length, entities);
    expect(expanded.expanded).toBe(true);
    expect(expanded.nextText).toBe('Meet Lyra Voss');
  });

  it('blocks unresolved tokens in strict Bake Gate and bakes cleanly when forced or resolved', () => {
    const entities = parseEntitiesYaml(SAMPLE_ENTITIES_YAML);
    const draft = 'Hello @lyra! Meet +stranger. {[cut before print]} Weather: $rng:weather$.';

    const gate = evaluateBakeGate(draft, entities);
    expect(gate.ready).toBe(false);
    expect(gate.blockingCount).toBe(3);

    const blocked = bakeScrollScriptDocument(draft, entities, { strict: true });
    expect(blocked.ok).toBe(false);
    expect(blocked.blocked).toBe(true);

    const cleanDraft = 'Hello @lyra! {[draft note]} Weather: $rng:weather$.';
    const baked = bakeScrollScriptDocument(cleanDraft, entities, {
      strict: false,
      rngFn: () => 0,
      targetFormat: 'md',
    });
    expect(baked.ok).toBe(true);
    expect(baked.output).toContain('Lyra Voss');
    expect(baked.output).not.toContain('{[draft note]}');
    expect(baked.output).toContain('salt drizzle');
    expect(baked.strippedNoteCount).toBe(1);
    expect(baked.resolvedAliasCount).toBe(1);
  });

  it('renames +tokens globally across files while ignoring code and math', () => {
    const files: PickedVaultFile[] = [
      {
        name: 'ch1.md',
        relativePath: 'chapters/ch1.md',
        content: '+charA waved. Math: 2 + 2. `+charA` stays.',
        lastModified: 1,
      },
      {
        name: 'ch2.md',
        relativePath: 'chapters/ch2.md',
        content: 'Later, +charA returned with +charA.',
        lastModified: 1,
      },
    ];
    const rename = renamePlusTokenAcrossFiles(files, 'charA', 'Sera');
    expect(rename.totalReplacements).toBe(3);
    expect(rename.updates[0].content).toBe('Sera waved. Math: 2 + 2. `+charA` stays.');
    expect(rename.updates[1].content).toBe('Later, Sera returned with Sera.');
  });
});

describe('Candle Room triage queue, .bak safety & Context Aggregator', () => {
  const sampleFiles: PickedVaultFile[] = [
    {
      name: 'ch1.md',
      relativePath: 'chapters/ch1.md',
      content: 'Dawn broke. +charA knocked twice on the green door. Nobody answered.',
      lastModified: 1,
    },
    {
      name: 'ch2.md',
      relativePath: 'chapters/ch2.md',
      content: 'At dusk +charA dropped a brass key in the well. +itemA gleamed.',
      lastModified: 2,
    },
  ];

  it('builds sequential queue, aggregates chapter mentions, and creates .bak snapshots on burn & park', () => {
    const queue = buildCandleQueue(sampleFiles, 'chapters/ch1.md', {});
    expect(queue.map((q) => q.token)).toEqual(['charA', 'itemA']);
    expect(queue[0].occurrences).toBe(2);

    const ledger = aggregatePlaceholderContext(sampleFiles, 'charA');
    expect(ledger).toHaveLength(2);
    expect(ledger[0].sentence).toContain('+charA knocked twice');
    expect(ledger[1].sentence).toContain('dropped a brass key');

    const burned = burnTokenGlobally(sampleFiles, 'charA', 'Mara');
    expect(burned.totalReplacements).toBe(2);
    expect(burned.bakPaths).toEqual(['chapters/ch1.md.bak', 'chapters/ch2.md.bak']);
    expect(burned.nextFiles.find((f) => f.relativePath === 'chapters/ch1.md.bak')?.content).toContain('+charA');
    expect(burned.nextFiles.find((f) => f.relativePath === 'chapters/ch1.md')?.content).toContain('Mara knocked twice');

    const parked = parkTokenAsScrollNote(burned.nextFiles, 'itemA', 'pick a relic later');
    expect(parked.totalReplacements).toBe(1);
    expect(parked.nextFiles.find((f) => f.relativePath === 'chapters/ch2.md')?.content).toContain('{[pick a relic later]}');
    expect(parked.bakPaths).toContain('chapters/ch2.md.bak');
  });

  it('promotes +charA to @alias in entities.yaml and writes world-bible/<slug>.md with action ledger', () => {
    const res = promoteTokenToEntity(sampleFiles, {}, 'charA', {
      alias: 'mara',
      name: 'Mara Quinn',
      role: 'Courier',
      traits: ['quiet boots', 'brass-key collector'],
      summary: 'Delivers sealed letters across the lower wards.',
    });
    expect(res.nextEntities.mara.name).toBe('Mara Quinn');
    expect(res.worldBiblePath).toBe('world-bible/mara.md');
    expect(res.totalReplacements).toBe(2);

    const bible = res.nextFiles.find((f) => f.relativePath === 'world-bible/mara.md');
    expect(bible?.content).toContain('## Action Ledger');
    expect(bible?.content).toContain('knocked twice on the green door');

    const entFile = res.nextFiles.find((f) => f.relativePath === 'entities.yaml');
    expect(entFile?.content).toContain('Mara Quinn');

    expect(res.nextFiles.find((f) => f.relativePath === 'chapters/ch1.md')?.content).toContain('@mara knocked twice');
    expect(res.bakPaths).toEqual(['chapters/ch1.md.bak', 'chapters/ch2.md.bak']);
  });
});
