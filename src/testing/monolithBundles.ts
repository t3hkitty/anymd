import type { InventoryLot, RecipeSheet } from '../extensions/yieldCalculator';

export function createBakeryEggCliffBundle(): {
  recipes: RecipeSheet[];
  lots: InventoryLot[];
} {
  return {
    recipes: [
      { id: 'brioche', name: 'Brioche Loaf', requirements: { eggs: 6, flour: 500, butter: 200 } },
      { id: 'custard', name: 'Vanilla Custard', requirements: { eggs: 8, sugar: 150 } },
      { id: 'pancakes', name: 'Buttermilk Pancakes', requirements: { eggs: 2, flour: 250 } },
      { id: 'meringue', name: 'Crisp Meringue', requirements: { eggs: 4, sugar: 200 } },
      { id: 'sourdough', name: 'Country Sourdough', requirements: { flour: 600 } },
      { id: 'focaccia', name: 'Rosemary Focaccia', requirements: { flour: 500 } },
    ],
    lots: [
      { lot_id: 'egg-lot-1', entity_group_id: 'eggs', qty: 24, expires_at: '20261225-0800' },
      { lot_id: 'egg-lot-2', entity_group_id: 'eggs', qty: 16, expires_at: '20261226-0800' },
      { lot_id: 'flour-lot-1', entity_group_id: 'flour', qty: 10000, expires_at: '20270301-0800' },
      { lot_id: 'butter-lot-1', entity_group_id: 'butter', qty: 5000, expires_at: '20270115-0800' },
      { lot_id: 'sugar-lot-1', entity_group_id: 'sugar', qty: 5000, expires_at: '20270601-0800' },
    ],
  };
}
