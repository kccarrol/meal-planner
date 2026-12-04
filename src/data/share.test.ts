// Sharing with another phone: what goes out (a file and readable text) and what the other phone adds.
import { describe, expect, it } from 'vitest';
import type { MealPlannerDB } from './db';
import { saveRecipe, EMPTY_DRAFT } from './recipes';
import type { Id } from './schema';
import {
  importShare, ownRecipeIds, packRecipes, packWeek, parseShare, previewShare, recipeText, ShareError, shareMessage
} from './share';
import { toggleBought } from './shopping';
import { exportBackup } from './backup';
import { byId, library, seededDb } from './testDb';
import { defaultSettings } from '../planner/defaults';
import { acceptPlan } from '../planner/edits';
import { generatePlan, loadPlan } from '../planner/plans';
import { setOutcome } from '../planner/week';

const WEEK = '2026-12-05';

/** A phone after setup: its own people and store ids, as two real phones would have. */
async function phone(tag: string, storeName = 'Aldi'): Promise<MealPlannerDB> {
  const d = await seededDb();
  const s = defaultSettings();
  await d.settings.put({ key: 'settings', value: {
    ...s, setupCompletedAt: '2026-12-01',
    adults: s.adults.map((a, i) => ({ ...a, id: `${tag}-adult-${i}` })), kids: s.kids.map((k, i) => ({ ...k, id: `${tag}-kid-${i}` }))
  } });
  await d.stores.put({ id: `${tag}-store`, name: storeName, sortOrder: 0 });
  return d;
}

const roundTrip = async (_from: MealPlannerDB, p: Awaited<ReturnType<typeof packRecipes>>) => parseShare(JSON.stringify(p));

async function ownRecipe(d: MealPlannerDB): Promise<Id> {
  return saveRecipe(d, {
    ...EMPTY_DRAFT, title: 'Grandma’s chili', servings: 6, activeMin: 20, totalMin: 60, mealTypes: ['dinner'],
    lines: ['1 lb ground turkey', '1 can black beans', '1 yellow onion', '2 tbsp mystery spice blend'],
    steps: ['Brown the turkey.', 'Add everything else and simmer.']
  });
}

describe('sharing recipes', () => {
  it('adds a recipe on the other phone, with its lines matched to that phone’s food list', async () => {
    const a = await phone('a'), b = await phone('b');
    const id = await ownRecipe(a);
    const p = await roundTrip(a, await packRecipes(a, [id]));

    const preview = await previewShare(b, p);
    expect(preview.newRecipes).toEqual(['Grandma’s chili']);
    await importShare(b, p);

    expect((await b.recipes.get(id))!.title).toBe('Grandma’s chili');
    const lines = await b.recipeIngredients.where('recipeId').equals(id).toArray();
    expect(lines.map((l) => l.rawText).sort()).toEqual((await a.recipeIngredients.where('recipeId').equals(id).toArray()).map((l) => l.rawText).sort());
    expect(lines.find((l) => l.rawText.includes('turkey'))!.ingredientId).toBeTruthy();
  });

  it('sharing it again replaces the copy instead of adding a second one', async () => {
    const a = await phone('a'), b = await phone('b');
    const id = await ownRecipe(a);
    await importShare(b, await roundTrip(a, await packRecipes(a, [id])));
    await a.recipes.update(id, { title: 'Grandma’s best chili' });
    const p = await roundTrip(a, await packRecipes(a, [id]));
    expect((await previewShare(b, p)).updatedRecipes).toEqual(['Grandma’s best chili']);
    await importShare(b, p);
    expect((await b.recipes.where('title').startsWith('Grandma').toArray()).map((r) => r.title)).toEqual(['Grandma’s best chili']);
    expect(await b.recipeIngredients.where('recipeId').equals(id).count()).toBe(await a.recipeIngredients.where('recipeId').equals(id).count());
  });

  it('a food the other phone doesn’t know leaves the line unmatched, so allergy checks stay honest', async () => {
    const a = await phone('a'), b = await phone('b');
    const id = await ownRecipe(a);
    const p = await packRecipes(a, [id]);
    p.recipes[0]!.lines[0]!.ingredientId = 'not-in-this-catalog';
    await importShare(b, parseShare(JSON.stringify(p)));
    const line = (await b.recipeIngredients.get(p.recipes[0]!.lines[0]!.id))!;
    expect(line.ingredientId).toBeNull();
  });

  it('leaves the other phone’s own version of a starter recipe alone', async () => {
    const a = await phone('a'), b = await phone('b');
    const starter = library.recipes[0]!;
    await b.recipes.update(starter.id, { title: 'My take', source: 'user' });
    const p = await roundTrip(a, await packRecipes(a, [starter.id]));
    const preview = await previewShare(b, p);
    expect(preview.newRecipes).toEqual([]);
    expect(preview.updatedRecipes).toEqual([]);
    await importShare(b, p);
    expect((await b.recipes.get(starter.id))!.title).toBe('My take');
  });

  it('“my recipes” are the household’s own, not starters or deleted ones', async () => {
    const a = await phone('a');
    const id = await ownRecipe(a);
    expect(await ownRecipeIds(a)).toEqual([id]);
  });

  it('reads as a recipe card in a message', async () => {
    const a = await phone('a');
    const id = await ownRecipe(a);
    const p = await packRecipes(a, [id]);
    const text = recipeText(p.recipes[0]!.recipe, p.recipes[0]!.lines);
    expect(text).toMatch(/^Grandma’s chili\nServes 6 · 20 min hands-on · 1 h total/);
    expect(text).toContain('• 1 lb ground turkey');
    expect(text).toContain('1. Brown the turkey.');
    const msg = await shareMessage(a, p);
    expect(msg.fileName).toBe('meal-planner-grandma-s-chili.txt');
    expect(msg.text).toContain('Open a shared file');
  });
});

describe('sharing the week', () => {
  async function plannedPhone() {
    const a = await phone('a');
    const id = await ownRecipe(a);
    const { records } = await generatePlan(a, { startDate: WEEK, seed: 1, timeBudgetMs: 200 });
    await acceptPlan(a, records.plan.id);
    return { a, planId: records.plan.id, ownId: id };
  }

  it('gives the other phone the same plan and list, with its own people and store', async () => {
    const { a, planId } = await plannedPhone();
    const b = await phone('b');
    const items = await a.shoppingItems.where('planId').equals(planId).toArray();
    await toggleBought(a, items[0]!.id, WEEK);

    const p = parseShare(JSON.stringify(await packWeek(a, planId, 'list')));
    const preview = await previewShare(b, p);
    expect(preview.week).toMatchObject({ startDate: WEEK, replacesPlan: false, differentStart: false, items: items.length });
    await importShare(b, p);

    const mine = await loadPlan(a, planId), theirs = await loadPlan(b, planId);
    expect(theirs.plan.status).toBe('active');
    expect(theirs.meals.map((m) => [m.slotKey, m.recipeId]).sort()).toEqual(mine.meals.map((m) => [m.slotKey, m.recipeId]).sort());
    expect(theirs.shopping.every((i) => i.storeId === 'b-store')).toBe(true);
    expect(theirs.shopping.find((i) => i.id === items[0]!.id)!.state).toBe('bought');
    expect(theirs.shopping.some((i) => i.lotId)).toBe(false);                     // the pantry is each phone's own
    expect(await b.inventoryLots.count()).toBe(0);
    const people = new Set(theirs.meals.flatMap((m) => m.portions.map((x) => x.personId)));
    expect([...people].every((x) => x.startsWith('b-'))).toBe(true);
  });

  it('brings along the household’s own recipes the plan uses', async () => {
    const { a, planId, ownId } = await plannedPhone();
    // make sure the plan uses the household's recipe
    const meal = (await loadPlan(a, planId)).meals.find((m) => m.slot === 'dinner' && m.kind === 'recipe')!;
    await a.plannedMeals.update(meal.id, { recipeId: ownId });
    const b = await phone('b');
    const p = parseShare(JSON.stringify(await packWeek(a, planId, 'plan')));
    expect(p.recipes.map((r) => r.recipe.id)).toEqual([ownId]);
    await importShare(b, p);
    expect((await b.recipes.get(ownId))!.title).toBe('Grandma’s chili');
  });

  it('replaces the other phone’s plan for that week, and doesn’t carry pantry deductions', async () => {
    const { a, planId } = await plannedPhone();
    const first = (await loadPlan(a, planId)).meals[0]!;
    await setOutcome(a, first.id, 'made', WEEK);
    const b = await phone('b');
    const { records } = await generatePlan(b, { startDate: WEEK, seed: 7, timeBudgetMs: 200 });

    const p = parseShare(JSON.stringify(await packWeek(a, planId, 'plan')));
    expect((await previewShare(b, p)).week!.replacesPlan).toBe(true);
    await importShare(b, p);
    expect(await b.mealPlans.get(records.plan.id)).toBeUndefined();
    expect(await b.plannedMeals.where('planId').equals(records.plan.id).count()).toBe(0);
    expect(await b.mealPlans.where('startDate').equals(WEEK).count()).toBe(1);
    const got = (await b.plannedMeals.get(first.id))!;
    expect(got.outcome).toBe('cooked');
    expect(got.deducted).toBeUndefined();

    // sharing again later just replaces it again
    await importShare(b, p);
    expect(await b.plannedMeals.where('planId').equals(planId).count()).toBe((await loadPlan(a, planId)).meals.length);
  });

  it('matches stores by name, and anything else goes to the first store', async () => {
    const { a, planId } = await plannedPhone();
    const b = await phone('b', 'Costco');
    await b.stores.put({ id: 'b-aldi', name: 'aldi ', sortOrder: 1 });
    await importShare(b, parseShare(JSON.stringify(await packWeek(a, planId, 'list'))));
    expect((await b.shoppingItems.where('planId').equals(planId).toArray()).every((i) => i.storeId === 'b-aldi')).toBe(true);
  });

  it('reads as a plan and a checklist in a message', async () => {
    const { a, planId } = await plannedPhone();
    const items = await a.shoppingItems.where('planId').equals(planId).toArray();
    await toggleBought(a, items[0]!.id, WEEK);
    const plan = await shareMessage(a, await packWeek(a, planId, 'plan'));
    expect(plan.title).toBe('Meal plan from Sat, Dec 5');
    expect(plan.text).toMatch(/^Meal plan · Sat, Dec 5 – Fri, Dec 11\n\nSaturday, Dec 5\n• Breakfast: /);
    expect(plan.text).toContain('• Dinner: ');

    const list = await shareMessage(a, await packWeek(a, planId, 'list'));
    expect(list.text).toMatch(/^Shopping list · Sat, Dec 5 – Fri, Dec 11\nAbout \$\d+\.\d\d\n\nProduce\n☐ /);
    const gotName = byId.get(items[0]!.ingredientId!)!.name;
    expect(list.text).toContain(`Already got: ${gotName}`);
    expect(list.text).not.toContain(`☐ ${gotName} —`);
    expect(list.fileName).toBe('meal-planner-list-2026-12-05.txt');
  });
});

describe('opening a shared file', () => {
  it('refuses other files with a plain message', async () => {
    const a = await phone('a');
    expect(() => parseShare('hello')).toThrow(ShareError);
    expect(() => parseShare('{"app":"other"}')).toThrow(/isn’t from Meal Planner/);
    const backup = JSON.stringify(await exportBackup(a));
    expect(() => parseShare(backup)).toThrow(/full backup/);
    expect(() => parseShare(JSON.stringify({ app: 'meal-planner', kind: 'share', format: 1, schemaVersion: 99, what: 'recipes', recipes: [] }))).toThrow(/newer version/);
    expect(() => parseShare(JSON.stringify({ app: 'meal-planner', kind: 'share', format: 1, schemaVersion: 1, what: 'plan', recipes: [] }))).toThrow(/damaged/);
  });

  it('adds nothing when a part fails', async () => {
    const a = await phone('a'), b = await phone('b');
    const id = await ownRecipe(a);
    const p = await packRecipes(a, [id]);
    const bad = { ...p, week: { plan: { id: 'x', startDate: WEEK }, meals: [], shopping: [], stores: [], people: { adults: [], kids: [] } } } as never;
    await b.settings.delete('settings');
    await expect(importShare(b, bad)).rejects.toThrow(/Finish setup/);
    expect(await b.recipes.get(id)).toBeUndefined();
    expect(await b.recipeIngredients.where('recipeId').equals(id).count()).toBe(0);
  });
});
