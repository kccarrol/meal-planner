// "Or any vegetable / fruit" recipe lines: parsing, the starter library, and the planner filling them each week.
import { describe, expect, it } from 'vitest';
import type { InventoryLot } from '../data/schema';
import { lastUses } from '../data/shopping';
import { parseIngredientLine } from '../domain/parse';
import { defaultSettings } from './defaults';
import { planFixed } from './engine';
import { lineSwapOptions } from './explain';
import { toRecords } from './plans';
import { catalog, library, realInput } from './fixtures';
import { swapQty } from './swaps';
import { prepare } from './context';

const byId = new Map(catalog.ingredients.map((i) => [i.id, i]));
const lot = (ingredientId: string, qtyBase: number, expiresAt: string): InventoryLot => ({
  id: `lot-${ingredientId}`, ingredientId, qtyBase, location: 'fridge', addedAt: '2026-12-04', expiresAt, expiryEstimated: true, frozen: false
});
const MAC = 'macCheeseBroccoli';
const macLine = library.recipeIngredients.find((l) => l.recipeId === MAC && l.swap)!;

describe('the line', () => {
  it('reads "or any vegetable" and "or any fruit", and leaves the rest of the line as it was', () => {
    expect(parseIngredientLine('12 oz frozen broccoli, or any vegetable')).toMatchObject({ qty: 12, unit: 'oz', name: 'frozen broccoli', swap: 'veg' });
    expect(parseIngredientLine('4 clementines (or any fruit)')).toMatchObject({ qty: 4, name: 'clementines', swap: 'fruit' });
    expect(parseIngredientLine('1 can peaches, drained, or other fruit')).toMatchObject({ name: 'peaches', note: 'drained', swap: 'fruit' });
    expect(parseIngredientLine('2 cups peas or any veggies')).toMatchObject({ name: 'peas', swap: 'veg' });
    expect(parseIngredientLine('2 cups frozen peas').swap).toBeUndefined();
  });

  it('marks the vegetables and fruit that go with a starter dish, from the matching pool', () => {
    expect(macLine).toMatchObject({ ingredientId: 'frozenBroccoli', swap: 'veg' });
    const flexible = library.recipeIngredients.filter((l) => l.swap);
    expect(flexible.length).toBeGreaterThanOrEqual(10);
    for (const l of flexible) expect(byId.get(l.ingredientId!)!.swapGroup, l.rawText).toBe(l.swap);
  });

  it('swaps by weight: 4 clementines are about 1.5 apples, 12 oz of broccoli is 12 oz of peas', () => {
    expect(swapQty(byId.get('clementine')!, byId.get('apple')!, 4)).toBe(2);       // 296 g → 1.6 → rounded up to the half
    expect(swapQty(byId.get('frozenBroccoli')!, byId.get('peas')!, 340)).toBe(340);
  });
});

describe('the planner fills it', () => {
  const plain = { [`1:dinner`]: { type: 'recipe' as const, recipeId: MAC } };

  it('uses a vegetable already in the fridge before it goes off', () => {
    const r = planFixed(realInput({ inventory: [lot('greenBeans', 500, '2026-12-08')] }), plain);
    const meal = r.meals.find((m) => m.slot.key === '1:dinner')!;
    expect(meal.swaps).toEqual([expect.objectContaining({ lineId: macLine.id, ingredientId: 'greenBeans' })]);
    expect(meal.explanation).toContain('with green beans as the vegetable');
    expect(r.evaluation.shopping.some((l) => l.ingredientId === 'frozenBroccoli')).toBe(false);
  });

  it('otherwise buys one of the cheapest from the pool, and the shopping list follows the pick', () => {
    const r = planFixed(realInput(), plain);
    const pick = r.meals.find((m) => m.slot.key === '1:dinner')!.swaps![0]!;
    expect(byId.get(pick.ingredientId)!.swapGroup).toBe('veg');
    expect(r.evaluation.shopping.some((l) => l.ingredientId === pick.ingredientId)).toBe(true);
  });

  it('takes turns among vegetables across the week instead of the same one every night', () => {
    const week = Object.fromEntries([1, 2, 3, 4].map((d) => [`${d}:dinner`, { type: 'recipe' as const, recipeId: d % 2 ? MAC : 'crispyFish' }]));
    const r = planFixed(realInput(), week);
    const picks = new Set(r.meals.flatMap((m) => m.swaps ?? []).map((x) => x.ingredientId));
    expect(picks.size).toBeGreaterThan(1);
  });

  it('still plans the dish when the household never wants its default vegetable', () => {
    const s = defaultSettings();
    s.excludedIngredientIds = ['frozenBroccoli'];
    expect(prepare(realInput({}, s)).candidates.get('1:dinner')).toContainEqual({ type: 'recipe', recipeId: MAC });
    const r = planFixed(realInput({}, s), plain);
    expect(r.evaluation.violations.filter((v) => v.slotKey === '1:dinner')).toEqual([]);
    expect(r.meals.find((m) => m.slot.key === '1:dinner')!.swaps![0]!.ingredientId).not.toBe('frozenBroccoli');
    expect(r.evaluation.shopping.some((l) => l.ingredientId === 'frozenBroccoli')).toBe(false);
  });

  it('keeps the pick with the saved meal, and the shopping dates follow it', () => {
    const input = realInput({ inventory: [lot('greenBeans', 500, '2026-12-08')] });
    const { meals } = toRecords(input, planFixed(input, plain), 'plan');
    const meal = meals.find((m) => m.slotKey === '1:dinner')!;
    expect(meal.swaps).toEqual([{ lineId: macLine.id, ingredientId: 'greenBeans', qtyBase: expect.closeTo(macLine.qtyBase, 0) }]);
    const last = lastUses(meals, library.recipeIngredients.filter((l) => l.recipeId === MAC));
    expect(last.get('greenBeans')).toBe(meal.date);
    expect(last.has('frozenBroccoli')).toBe(false);
  });
});

describe('the household changes it', () => {
  const plain = { [`1:dinner`]: { type: 'recipe' as const, recipeId: MAC } };

  it('uses the chosen vegetable even over one already in the fridge, and says it was their choice', () => {
    const input = realInput({ inventory: [lot('greenBeans', 500, '2026-12-08')], chosenSwaps: { '1:dinner': { [macLine.id]: 'cauliflower' } } });
    const r = planFixed(input, plain);
    const meal = r.meals.find((m) => m.slot.key === '1:dinner')!;
    expect(meal.swaps).toEqual([expect.objectContaining({ ingredientId: 'cauliflower', chosen: true })]);
    expect(meal.explanation).toContain('with cauliflower as the vegetable (your choice)');
    expect(r.evaluation.shopping.some((l) => l.ingredientId === 'cauliflower')).toBe(true);
    expect(toRecords(input, r, 'plan').meals.find((m) => m.slotKey === '1:dinner')!.swaps![0]!.chosen).toBe(true);
  });

  it('ignores a choice that is no longer allowed (excluded since)', () => {
    const s = defaultSettings();
    s.excludedIngredientIds = ['cauliflower'];
    const r = planFixed(realInput({ chosenSwaps: { '1:dinner': { [macLine.id]: 'cauliflower' } } }, s), plain);
    expect(r.meals.find((m) => m.slot.key === '1:dinner')!.swaps![0]!.ingredientId).not.toBe('cauliflower');
  });

  it('lists every vegetable it could use, priced against the week, with what you have marked', () => {
    const input = realInput({ inventory: [lot('greenBeans', 500, '2026-12-08')] });
    const [line] = lineSwapOptions(input, plain, '1:dinner');
    expect(line).toMatchObject({ lineId: macLine.id, group: 'veg', currentId: 'greenBeans', chosen: false });
    const ids = line!.options.map((o) => o.ingredientId);
    expect(ids).toEqual(expect.arrayContaining(['frozenBroccoli', 'peas', 'carrot', 'greenBeans']));
    expect(ids.every((id) => byId.get(id)!.swapGroup === 'veg')).toBe(true);
    const beans = line!.options.find((o) => o.ingredientId === 'greenBeans')!;
    expect(beans).toMatchObject({ have: true, cashDeltaCents: 0 });
    // the beans are already paid for: anything else costs more at the till
    expect(line!.options.filter((o) => o.ingredientId !== 'greenBeans').every((o) => o.cashDeltaCents > 0)).toBe(true);
    expect(input.chosenSwaps).toBeUndefined();          // pricing leaves the input as it was
  });

  it('has nothing to change on a leftover or a dish without a flexible line', () => {
    expect(lineSwapOptions(realInput(), { ...plain, '2:lunch:adults': { type: 'leftover', fromSlot: '1:dinner' } }, '2:lunch:adults')).toEqual([]);
    expect(lineSwapOptions(realInput(), { '1:dinner': { type: 'recipe', recipeId: 'turkeyChili' } }, '1:dinner')).toEqual([]);
  });
});
