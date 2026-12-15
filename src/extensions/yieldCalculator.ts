export interface InventoryLot {
  lot_id: string;
  entity_group_id: string;
  qty: number;
  expires_at: string; // YYYYMMDD-HHMM
}

export interface RecipeSheet {
  id: string;
  name: string;
  requirements: Record<string, number>; // entity_group_id -> units per batch
}

export interface YieldEvaluation {
  recipe_id: string;
  name: string;
  buildable_units: number;
  expiring_soon_units: number;
  urgent_salvage_score: number;
}

export function evaluateFefoYield(
  recipes: RecipeSheet[],
  lots: InventoryLot[],
  options: {
    target_production_at: string;
    urgent_window_cutoff: string;
    affectedIngredients?: Set<string>;
  }
): YieldEvaluation[] {
  const { target_production_at, urgent_window_cutoff, affectedIngredients } = options;

  const usableByGroup = new Map<string, number>();
  const expiringByGroup = new Map<string, number>();

  for (const lot of lots) {
    if (lot.expires_at < target_production_at) {
      continue; // Expired before target production
    }
    usableByGroup.set(lot.entity_group_id, (usableByGroup.get(lot.entity_group_id) ?? 0) + lot.qty);
    if (lot.expires_at <= urgent_window_cutoff) {
      expiringByGroup.set(
        lot.entity_group_id,
        (expiringByGroup.get(lot.entity_group_id) ?? 0) + lot.qty
      );
    }
  }

  const results: YieldEvaluation[] = [];

  for (const recipe of recipes) {
    const reqEntries = Object.entries(recipe.requirements);
    if (
      affectedIngredients &&
      !reqEntries.some(([groupId]) => affectedIngredients.has(groupId))
    ) {
      continue;
    }

    let buildable = Number.MAX_SAFE_INTEGER;
    let expiringSoonUnits = 0;
    let salvagePerBatch = 0;

    for (const [groupId, needed] of reqEntries) {
      if (needed <= 0) continue;
      const usable = usableByGroup.get(groupId) ?? 0;
      buildable = Math.min(buildable, Math.floor(usable / needed));
      const expQty = expiringByGroup.get(groupId) ?? 0;
      if (expQty > 0) {
        expiringSoonUnits += expQty;
        salvagePerBatch += needed;
      }
    }

    const finalBuildable = buildable === Number.MAX_SAFE_INTEGER ? 0 : buildable;
    results.push({
      recipe_id: recipe.id,
      name: recipe.name,
      buildable_units: finalBuildable,
      expiring_soon_units: expiringSoonUnits,
      urgent_salvage_score: finalBuildable > 0 ? salvagePerBatch : 0,
    });
  }

  return results.sort((a, b) => {
    if (b.urgent_salvage_score !== a.urgent_salvage_score) {
      return b.urgent_salvage_score - a.urgent_salvage_score;
    }
    return b.buildable_units - a.buildable_units;
  });
}
