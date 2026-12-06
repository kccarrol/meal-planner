// Pantry groupings: storage place first, then kind of food.
import { describe, expect, it } from 'vitest';
import { pantryRows } from '../data/inventory';
import { byId, catalog } from '../data/testDb';
import type { Ingredient, Location } from '../data/schema';
import { foodGroup, groupPantry } from './pantryGroups';

const TODAY = '2026-12-05';

describe('pantry groups', () => {
  it('puts every catalog food in a named group (none land in Other)', () => {
    const other = catalog.ingredients.filter((i) => foodGroup(i) === 'other').map((i) => i.id);
    expect(other).toEqual([]);
  });

  it('sorts catalog foods into sensible groups', () => {
    const g = (id: string) => foodGroup(byId.get(id)!);
    expect([g('spinach'), g('banana'), g('frozenBerries'), g('peas')]).toEqual(['veg', 'fruit', 'fruit', 'veg']);
    expect([g('rice'), g('blackBeans'), g('chickenBroth'), g('almonds')]).toEqual(['grains', 'beans', 'canned', 'nuts']);
    expect([g('oliveOil'), g('ketchup'), g('sugar'), g('cumin')]).toEqual(['oils', 'sauces', 'baking', 'spices']);
    expect([g('shrimp'), g('iceCream'), g('egg'), g('flourTortilla'), g('tacoShells')]).toEqual(['meat', 'ready', 'dairy', 'bread', 'bread']);
  });

  it('falls back on the aisle for foods the household added', () => {
    const mine = (aisle: Ingredient['aisle'], extra: Partial<Ingredient> = {}) =>
      foodGroup({ id: 'custom-1', aisle, trackMode: 'quantity', isProduce: false, ...extra });
    expect(mine('produce')).toBe('veg');
    expect(mine('frozen', { isProduce: true })).toBe('veg');
    expect(mine('frozen')).toBe('ready');
    expect(mine('pantry', { trackMode: 'status' })).toBe('sauces');
    expect(mine('pantry')).toBe('other');
  });

  it('splits by place, then by food group, keeping soonest-to-expire order', () => {
    const lot = (ingredientId: string, location: Location, expiresAt: string, extra = {}) => ({
      id: `${ingredientId}-${location}`, ingredientId, qtyBase: 100, location, addedAt: '2026-11-20', expiresAt,
      expiryEstimated: true, frozen: location === 'freezer', ...extra
    });
    const rows = pantryRows([
      lot('carrot', 'fridge', '2026-12-20'), lot('spinach', 'fridge', '2026-12-07'), lot('egg', 'fridge', '2026-12-30'),
      lot('chickenThighs', 'freezer', '2027-03-01'), lot('peas', 'freezer', '2027-06-01'),
      lot('rice', 'pantry', '2027-06-01'), lot('oliveOil', 'pantry', '2028-01-01', { status: 'have', qtyBase: 0 }),
      lot('cumin', 'spice', '2028-01-01', { status: 'low', qtyBase: 0 })
    ], byId, TODAY);

    const sections = groupPantry(rows, ['fridge', 'freezer', 'pantry', 'spice']);
    const shape = sections.map((s) => [s.location, s.groups.map((g) => [g.group, g.rows.map((r) => r.ingredient.id)])]);
    expect(shape[0]).toEqual(['fridge', [['veg', ['spinach', 'carrot']], ['dairy', ['egg']]]]);
    expect(shape[1]).toEqual(['freezer', [['veg', ['peas']], ['meat', ['chickenThighs']]]]);
    expect(shape[2]).toEqual(['pantry', [['grains', ['rice']], ['oils', ['oliveOil']]]]);
    expect(shape[3]).toEqual(['spice', [['spices', ['cumin']]]]);
    expect(sections.reduce((n, s) => n + s.rows.length, 0)).toBe(rows.length);
  });

  it('leaves out empty places', () => {
    expect(groupPantry([], ['fridge', 'freezer'])).toEqual([]);
  });
});
