import { describe, it, expect } from 'vitest';
import { createBakeryEggCliffBundle } from '../src/testing/monolithBundles';
import { evaluateFefoYield } from '../src/extensions/yieldCalculator';
import { stampFieldBlame, restoreFieldFromBak } from '../src/extensions/diffGuard';

describe('cookr / manufacturing_ops FEFO Bakery Stress Suite', () => {
  it('handles All-Eggs-Expire-Tomorrow cliff with selective invalidation, <30ms re-ranking, and .bak rollback', () => {
    const bundle = createBakeryEggCliffBundle();
    const tomorrow = '20261216-0800';
    const urgentCutoff = '20261217-1200';
    const nextWeek = '20261222-0800';

    // Bulk-update egg lots via ext.diff_guard to expire tomorrow (+24h)
    const stampedLotsMeta = bundle.lots.map((lot) => {
      if (lot.entity_group_id !== 'eggs') return { lot, meta: { expires_at: lot.expires_at } };
      const stamped = stampFieldBlame(
        { expires_at: lot.expires_at },
        { expires_at: tomorrow },
        'ext.yield_calculator',
        '20261215-1005'
      );
      return {
        lot: { ...lot, expires_at: tomorrow },
        meta: stamped,
      };
    });

    const updatedLots = stampedLotsMeta.map((x) => x.lot);
    const eggMeta = stampedLotsMeta[0].meta;
    expect((eggMeta.last_updated as Record<string, unknown>).by).toBe('@anymd:ext.yield_calculator');

    // Selective invalidation for 'eggs' only
    const t0 = performance.now();
    const tomorrowQueue = evaluateFefoYield(bundle.recipes, updatedLots, {
      target_production_at: tomorrow,
      urgent_window_cutoff: urgentCutoff,
      affectedIngredients: new Set(['eggs']),
    });
    const elapsedMs = performance.now() - t0;

    expect(elapsedMs).toBeLessThan(30);
    expect(tomorrowQueue.map((r) => r.recipe_id)).toEqual([
      'custard',
      'brioche',
      'meringue',
      'pancakes',
    ]);
    expect(tomorrowQueue[0].expiring_soon_units).toBe(40);

    // Next-week bake runs drop to 0 buildable units for egg-dependent recipes
    const nextWeekQueue = evaluateFefoYield(bundle.recipes, updatedLots, {
      target_production_at: nextWeek,
      urgent_window_cutoff: nextWeek,
      affectedIngredients: new Set(['eggs']),
    });
    for (const r of nextWeekQueue) {
      expect(r.buildable_units).toBe(0);
    }

    // One-click .bak rollback restores prior expiration date
    const restored = restoreFieldFromBak(eggMeta, 'expires_at');
    expect(restored.expires_at).toBe('20261225-0800');
  });
});
