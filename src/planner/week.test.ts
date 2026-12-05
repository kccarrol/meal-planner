// The week's loop through the database (M6): plan → shop → cook → replan, with the pantry following along.
import { describe, expect, it } from 'vitest';
import { addExtra, doneShopping, setPrice, storageFor, storeLists, toggleBought } from '../data/shopping';
import type { Id, PlannedMeal } from '../data/schema';
import type { MealPlannerDB } from '../data/db';
import { byId, catalog, library, seededDb } from '../data/testDb';
import { addDays } from '../domain/dates';
import { defaultSettings } from './defaults';
import { acceptPlan, chooseLineSwap, lineSwapChoices, shuffleRest, swapChoices, swapMeal, underWay } from './edits';
import { generatePlan, loadPlan } from './plans';
import {
  autoComplete, changeLunches, confirmWeek, refreshList, replanFromToday, setOutcome, weekToCheck
} from './week';

const week = '2026-12-05';
const day = (i: number) => addDays(week, i);

async function planned() {
  const d = await seededDb();
  await d.settings.put({ key: 'settings', value: { ...defaultSettings(), setupCompletedAt: '2026-12-01' } });
  await d.stores.put({ id: 'store', name: 'Aldi', sortOrder: 0 });
  const { records } = await generatePlan(d, { startDate: week, seed: 1, timeBudgetMs: 200 });
  await acceptPlan(d, records.plan.id);
  return { d, planId: records.plan.id };
}
async function buyEverything(d: MealPlannerDB, planId: Id) {
  for (const i of await d.shoppingItems.where('planId').equals(planId).toArray()) await toggleBought(d, i.id, week);
}
const stock = async (d: MealPlannerDB) => {
  const m = new Map<string, number>();
  for (const l of await d.inventoryLots.toArray()) m.set(l.ingredientId, (m.get(l.ingredientId) ?? 0) + l.qtyBase);
  return m;
};
const meal = async (d: MealPlannerDB, planId: Id, key: string) => (await loadPlan(d, planId)).meals.find((m) => m.slotKey === key)!;

describe('shopping', () => {
  it('lists by aisle, puts bought food in the pantry at its price, and takes it out again when unchecked', async () => {
    const { d, planId } = await planned();
    const items = await d.shoppingItems.where('planId').equals(planId).toArray();

    const [list] = storeLists(items, byId, await d.stores.toArray());
    expect(list!.aisles.map((a) => a.label)[0]).toBe('Produce');
    expect(list!.totalCents).toBe(items.reduce((t, i) => t + i.estCents, 0));

    const rice = items.find((i) => byId.get(i.ingredientId!)!.trackMode === 'quantity')!;
    await toggleBought(d, rice.id, week);
    const bought = (await d.shoppingItems.get(rice.id))!;
    expect(bought.state).toBe('bought');
    const lot = (await d.inventoryLots.get(bought.lotId!))!;
    expect(lot.qtyBase).toBe(rice.packages.reduce((t, p) => t + p.qtyBase * p.count, 0));
    expect(lot.valueCents).toBe(rice.estCents);

    await setPrice(d, rice.id, rice.estCents + 50, week);
    expect((await d.inventoryLots.get(lot.id))!.valueCents).toBe(rice.estCents + 50);
    if (rice.packages.length === 1) expect((await d.prices.where('[ingredientId+storeId]').equals([rice.ingredientId!, rice.storeId]).toArray()).some((p) => p.source === 'checkoff')).toBe(true);

    await toggleBought(d, rice.id, week);
    expect(await d.inventoryLots.get(lot.id)).toBeUndefined();
    expect((await d.shoppingItems.get(rice.id))!.state).toBe('open');
  });

  it('extras aren’t counted; done shopping marks what’s left as not bought', async () => {
    const { d, planId } = await planned();
    await addExtra(d, planId, 'store', 'Paper towels');
    const items = await d.shoppingItems.where('planId').equals(planId).toArray();
    const planItems = items.filter((i) => !i.isExtra);
    await toggleBought(d, planItems[0]!.id, week);
    const missed = await doneShopping(d, planId, week);
    expect(missed).toHaveLength(planItems.length - 1);
    expect(missed.every((i) => !i.isExtra)).toBe(true);
    expect((await d.shoppingItems.where('planId').equals(planId).toArray()).filter((i) => i.state === 'open')).toEqual([]);
    expect((await d.mealPlans.get(planId))!.doneShoppingAt).toBe(week);
  });

  it('food the plan needs after it would go off in the fridge goes in the freezer', () => {
    const turkey = catalog.ingredients.find((i) => i.id === 'groundTurkey')!;
    expect(storageFor(turkey, week, day(1))).toBe('fridge');
    expect(storageFor(turkey, week, day(5))).toBe('freezer');
    const rice = catalog.ingredients.find((i) => i.id === 'rice')!;
    expect(storageFor(rice, week, day(6))).toBe('pantry');
  });

  it('refresh: once everything is bought, nothing is left to buy', async () => {
    const { d, planId } = await planned();
    await buyEverything(d, planId);
    await refreshList(d, planId, week);
    const open = (await d.shoppingItems.where('planId').equals(planId).toArray()).filter((i) => i.state === 'open');
    expect(open.map((i) => i.ingredientId)).toEqual([]);
  });
});

describe('cooking', () => {
  it('making a meal takes what it used from the pantry; undoing puts it all back', async () => {
    const { d, planId } = await planned();
    await buyEverything(d, planId);
    const before = await stock(d);
    const dinner = await meal(d, planId, '0:dinner');
    await setOutcome(d, dinner.id, 'made', week);
    const made = (await d.plannedMeals.get(dinner.id))!;
    expect(made.outcome).toBe('cooked');
    expect(made.deducted!.length).toBeGreaterThan(0);
    const after = await stock(d);
    for (const [id, q] of before) expect(after.get(id)!).toBeLessThanOrEqual(q + 1e-9);
    expect([...after.values()].every((q) => q >= -1e-9)).toBe(true);

    await setOutcome(d, dinner.id, 'half', week);
    const half = await stock(d);
    const used = (m: Map<string, number>) => [...before].reduce((t, [id, q]) => t + (q - (m.get(id) ?? 0)), 0);
    expect(used(half)).toBeCloseTo(used(after) / 2, 3);

    await setOutcome(d, dinner.id, 'planned', week);
    const back = await stock(d);
    for (const [id, q] of before) expect(back.get(id)).toBeCloseTo(q, 6);
    expect((await d.plannedMeals.get(dinner.id))!.deducted).toBeUndefined();
  });

  it('an "or any vegetable/fruit" line takes what was picked for the meal, not the recipe’s default', async () => {
    const { d, planId } = await planned();
    await buyEverything(d, planId);
    const r = await loadPlan(d, planId);
    const m = r.meals.find((x) => x.swaps?.some((s) => s.ingredientId !== library.recipeIngredients.find((l) => l.id === s.lineId)!.ingredientId));
    expect(m, 'the plan swaps a vegetable or fruit somewhere').toBeDefined();
    const pick = m!.swaps!.find((s) => s.ingredientId !== library.recipeIngredients.find((l) => l.id === s.lineId)!.ingredientId)!;
    const def = library.recipeIngredients.find((l) => l.id === pick.lineId)!.ingredientId!;
    const before = await stock(d);
    await setOutcome(d, m!.id, 'made', week);
    const after = await stock(d);
    expect(after.get(pick.ingredientId)!).toBeLessThan(before.get(pick.ingredientId)!);
    expect(after.get(def) ?? 0).toBeCloseTo(before.get(def) ?? 0, 6);
  });

  it('a dinner cooked with extra for lunches uses enough for those lunches too', async () => {
    const { d, planId } = await planned();
    await buyEverything(d, planId);
    const r = await loadPlan(d, planId);
    const src = r.meals.find((m) => m.kind === 'recipe' && r.meals.some((x) => x.leftoverOfMealId === m.id))!;
    const lines = library.recipeIngredients.filter((l) => l.recipeId === src.recipeId && !l.optional && l.ingredientId);
    const recipe = library.recipes.find((x) => x.id === src.recipeId)!;
    const servings = r.meals.filter((m) => m.id === src.id || m.leftoverOfMealId === src.id).reduce((t, m) => t + m.servings, 0);
    const line = lines.find((l) => catalog.ingredients.find((i) => i.id === l.ingredientId)!.trackMode === 'quantity')!;
    const before = (await stock(d)).get(line.ingredientId!)!;
    await setOutcome(d, src.id, 'made', week);
    const used = before - (await stock(d)).get(line.ingredientId!)!;
    expect(used).toBeGreaterThan(0);
    expect(used).toBeLessThanOrEqual((line.qtyBase * servings) / recipe.servings + 1e-6);
  });

  it('meals whose day has passed are assumed made; the end-of-week check corrects and closes the week', async () => {
    const { d, planId } = await planned();
    await buyEverything(d, planId);
    expect(await autoComplete(d, day(3))).toBeGreaterThan(0);
    const r = await loadPlan(d, planId);
    expect(r.meals.filter((m) => m.date < day(3)).every((m) => m.outcome === 'unknown')).toBe(true);
    expect(r.meals.filter((m) => m.date >= day(3)).every((m) => m.outcome === 'planned')).toBe(true);
    expect(await autoComplete(d, day(3))).toBe(0);              // only once

    expect(await weekToCheck(d, day(5))).toBeUndefined();       // the week isn't over yet
    await autoComplete(d, day(7));                              // the rest of the week passes
    const check = (await weekToCheck(d, day(7)))!;
    expect(check.plan.id).toBe(planId);
    const dinner = check.meals.find((m) => m.slotKey === '1:dinner')!;
    const before = await stock(d);
    await confirmWeek(d, planId, { [dinner.id]: 'ateOut' }, day(7));
    const after = await stock(d);
    const back = (dinner.deducted ?? []).length;
    expect(back).toBeGreaterThan(0);
    expect([...after.values()].reduce((a, b) => a + b, 0)).toBeGreaterThan([...before.values()].reduce((a, b) => a + b, 0) - 1e-6);
    expect((await d.plannedMeals.get(dinner.id))!.outcome).toBe('ateOut');
    expect((await d.mealPlans.get(planId))!.status).toBe('done');
    expect(await weekToCheck(d, day(7))).toBeUndefined();
  });
});

describe('replan from today', () => {
  it('keeps what’s been eaten, eats cooked leftovers, and re-plans the rest', async () => {
    const { d, planId } = await planned();
    await buyEverything(d, planId);
    const r0 = await loadPlan(d, planId);
    // Saturday: everything made; Sunday breakfast made
    for (const m of r0.meals.filter((x) => x.date === day(0))) await setOutcome(d, m.id, 'made', day(0));
    const sunBreakfast = r0.meals.find((m) => m.slotKey === '1:breakfast')!;
    await setOutcome(d, sunBreakfast.id, 'made', day(1));
    const satDinner = r0.meals.find((m) => m.slotKey === '0:dinner')!;
    const result = await replanFromToday(d, planId, day(1), 300);
    expect(result.evaluation.violations).toEqual([]);

    const r = await loadPlan(d, planId);
    // settled meals are untouched
    for (const m of r0.meals.filter((x) => x.date === day(0) || x.id === sunBreakfast.id)) {
      expect(r.meals.find((x) => x.id === m.id)).toMatchObject({ recipeId: m.recipeId, outcome: 'cooked' });
    }
    // still one meal per slot
    expect(new Set(r.meals.map((m) => m.slotKey)).size).toBe(r.meals.length);
    expect(r.meals.length).toBe(r0.meals.length);
    // leftovers of Saturday's dinner, if still planned, come from the fridge and point at it
    for (const m of r.meals.filter((x) => x.leftoverOfMealId === satDinner.id)) expect(m.kind).toBe('leftover');
    expect((await d.mealPlans.get(planId))!.replannedAt).toBe(day(1));
    // bought items stay bought
    expect((await d.shoppingItems.where('planId').equals(planId).toArray()).filter((i) => i.state === 'bought').length)
      .toBe(r0.shopping.length);
  });

  it('a skipped dinner’s leftover lunches are planned again', async () => {
    const { d, planId } = await planned();
    const r0 = await loadPlan(d, planId);
    const src = r0.meals.find((m) => m.kind === 'recipe' && m.date === day(1) && r0.meals.some((x) => x.leftoverOfMealId === m.id))
      ?? r0.meals.find((m) => m.kind === 'recipe' && r0.meals.some((x) => x.leftoverOfMealId === m.id && x.date > day(1)))!;
    for (const m of r0.meals.filter((x) => x.date < src.date)) await setOutcome(d, m.id, 'made', src.date);
    await setOutcome(d, src.id, 'skipped', src.date);
    await replanFromToday(d, planId, src.date, 300);
    const r = await loadPlan(d, planId);
    expect(r.meals.filter((m) => m.leftoverOfMealId === src.id)).toEqual([]);
    expect(r.meals.find((m) => m.id === src.id)!.outcome).toBe('skipped');
  });
});

describe('changing a week that’s under way', () => {
  it('swap and shuffle never touch meals already made, or what they took from the pantry', async () => {
    const { d, planId } = await planned();
    await buyEverything(d, planId);
    const r0 = await loadPlan(d, planId);
    for (const m of r0.meals.filter((x) => x.date === day(0))) await setOutcome(d, m.id, 'made', day(0));
    const made = (await loadPlan(d, planId)).meals.filter((m) => m.date === day(0));
    expect(underWay(await loadPlan(d, planId), day(1))).toBe(true);
    const [pick] = await swapChoices(d, planId, '2:dinner', day(1));
    await swapMeal(d, planId, '2:dinner', pick!.option, day(1));
    await replanFromToday(d, planId, day(1), 200, 77);
    const r = await loadPlan(d, planId);
    expect(r.meals.find((m) => m.slotKey === '2:dinner')).toMatchObject({ recipeId: pick!.recipeId, locked: true });
    for (const m of made) expect(r.meals.find((x) => x.id === m.id)).toEqual(m);
  });
});

describe('daycare closed (one-off lunch change)', () => {
  it('re-plans only that day’s lunches and what came from them', async () => {
    const { d, planId } = await planned();
    const r0 = await loadPlan(d, planId);
    const monday = day(2);
    await changeLunches(d, planId, monday, [{ group: 'all', mode: 'home' }], week);
    const r = await loadPlan(d, planId);
    expect(r.plan.overrides[monday]).toEqual([{ group: 'all', mode: 'home' }]);
    const lunches = r.meals.filter((m) => m.date === monday && m.slot === 'lunch');
    expect(lunches.map((m) => [m.group, !!m.daycare])).toEqual([['all', false]]);
    const changed = new Set(r0.meals.filter((m) => m.date === monday && m.slot === 'lunch').map((m) => m.id));
    const follow = (m: PlannedMeal) => m.leftoverOfMealId && changed.has(m.leftoverOfMealId);
    for (const was of r0.meals.filter((m) => !changed.has(m.id) && !follow(m))) {
      expect(r.meals.find((x) => x.slotKey === was.slotKey)?.recipeId).toBe(was.recipeId);
    }
    // and back again
    await changeLunches(d, planId, monday, null, week);
    const r2 = await loadPlan(d, planId);
    expect(r2.meals.filter((m) => m.date === monday && m.slot === 'lunch').some((m) => m.daycare)).toBe(true);
  });
});

describe('changing the vegetable or fruit', () => {
  const flexible = async (d: MealPlannerDB, planId: Id) => (await loadPlan(d, planId)).meals.find((m) => m.kind === 'recipe' && m.swaps?.length && !isMadeOrPast(m))!;
  const isMadeOrPast = (m: PlannedMeal) => m.outcome !== 'planned' || m.date < day(1);

  it('a choice on a draft is kept through a shuffle, keeps the meal, and is on the shopping list', async () => {
    const d = await seededDb();
    await d.settings.put({ key: 'settings', value: { ...defaultSettings(), setupCompletedAt: '2026-12-01' } });
    await d.stores.put({ id: 'store', name: 'Aldi', sortOrder: 0 });
    const { records } = await generatePlan(d, { startDate: week, seed: 1, timeBudgetMs: 200 });
    const planId = records.plan.id;
    const m = await flexible(d, planId);
    const [line] = await lineSwapChoices(d, planId, m.id, week);
    const other = line!.options.find((o) => o.ingredientId !== line!.currentId)!;
    await chooseLineSwap(d, planId, m.id, line!.lineId, other.ingredientId, week);
    let now = (await loadPlan(d, planId)).meals.find((x) => x.slotKey === m.slotKey)!;
    expect(now.locked).toBe(true);
    expect(now.swaps).toEqual([expect.objectContaining({ lineId: line!.lineId, ingredientId: other.ingredientId, chosen: true })]);
    expect((await d.shoppingItems.where('planId').equals(planId).toArray()).some((i) => i.ingredientId === other.ingredientId)).toBe(true);

    const planId2 = (await shuffleRest(d, planId, week, 77)).plan.id;   // a draft is re-planned as a whole
    now = (await loadPlan(d, planId2)).meals.find((x) => x.slotKey === m.slotKey)!;
    expect(now.swaps![0]).toMatchObject({ ingredientId: other.ingredientId, chosen: true });

    // and handed back to the planner
    await chooseLineSwap(d, planId2, now.id, line!.lineId, null, week);
    now = (await loadPlan(d, planId2)).meals.find((x) => x.slotKey === m.slotKey)!;
    expect(now.swaps![0]!.chosen).toBeUndefined();
  });

  it('in a week under way, only the open meals change and the choice is cooked', async () => {
    const { d, planId } = await planned();
    const r0 = await loadPlan(d, planId);
    for (const x of r0.meals.filter((x) => x.date === day(0))) await setOutcome(d, x.id, 'made', day(0));
    const m = (await loadPlan(d, planId)).meals.find((x) => x.kind === 'recipe' && x.swaps?.length && x.date > day(0))!;
    const [line] = await lineSwapChoices(d, planId, m.id, day(1));
    const other = line!.options.find((o) => o.ingredientId !== line!.currentId)!;
    const made = (await loadPlan(d, planId)).meals.filter((x) => x.outcome === 'cooked').map((x) => x.id).sort();
    await chooseLineSwap(d, planId, m.id, line!.lineId, other.ingredientId, day(1));
    const r1 = await loadPlan(d, planId);
    expect(r1.meals.filter((x) => x.outcome === 'cooked').map((x) => x.id).sort()).toEqual(made);
    const now = r1.meals.find((x) => x.slotKey === m.slotKey)!;
    expect(now.swaps![0]).toMatchObject({ ingredientId: other.ingredientId, chosen: true });
    await buyEverything(d, planId);
    const before = (await stock(d)).get(other.ingredientId) ?? 0;
    await setOutcome(d, now.id, 'made', now.date);
    expect((await stock(d)).get(other.ingredientId) ?? 0).toBeLessThan(before);
  });
});
