// Making and saving a plan through the database (M5a). Runs the planner in place: tests have no Web Worker.
import { describe, expect, it } from 'vitest';
import { freshDb, seededDb } from '../data/testDb';
import { defaultSettings } from './defaults';
import { fakeClock } from './fixtures';
import { acceptPlan, setKept, setTightWeek, shuffleRest, swapChoices, swapMeal } from './edits';
import { buildPlannerInput, generatePlan, lockedOptions, planForWeek } from './plans';

async function ready() {
  const d = await seededDb();
  await d.settings.put({ key: 'settings', value: { ...defaultSettings(), setupCompletedAt: '2026-12-01' } });
  return d;
}
const week = '2026-12-05';

describe('plans in the database', () => {
  it('refuses to plan before setup', async () => {
    const d = freshDb();
    await expect(buildPlannerInput(d, { startDate: week })).rejects.toThrow('Finish setup');
  });

  it('saves a draft plan with its meals, shopping list and totals, all linked', async () => {
    const d = await ready();
    const { records, result } = await generatePlan(d, { startDate: week, seed: 1, timeBudgetMs: 150 });
    expect(result.evaluation.violations).toEqual([]);
    const saved = (await planForWeek(d, week))!;
    expect(saved.plan).toMatchObject({ status: 'draft', seed: 1, startDate: week, blockingRules: [] });
    expect(saved.plan.totals!.cashCents).toBe(result.evaluation.cashCents);
    expect(saved.meals).toHaveLength(records.meals.length);
    expect(saved.meals.length).toBe(7 * 3 + 2 + 10);           // breakfast, dinner, snack + 2 weekend + 10 weekday lunches
    expect(saved.shopping.reduce((t, s) => t + s.estCents, 0)).toBe(result.evaluation.cashCents);
    const byId = new Map(saved.meals.map((m) => [m.id, m]));
    for (const m of saved.meals.filter((x) => x.kind === 'leftover')) {
      const src = byId.get(m.leftoverOfMealId!)!;
      expect(src.kind).toBe('recipe');
      expect(src.recipeId).toBe(m.recipeId);
      expect(src.date < m.date).toBe(true);
    }
    expect(saved.meals.filter((m) => m.daycare)).toHaveLength(5);
  });

  it('regenerating replaces the draft and keeps the kept meals', async () => {
    const d = await ready();
    const first = (await generatePlan(d, { startDate: week, seed: 1, timeBudgetMs: 150 })).records;
    const keep = first.meals.filter((m) => m.slot === 'dinner').slice(0, 3).map((m) => ({ ...m, locked: true }));
    expect(Object.keys(lockedOptions(keep))).toHaveLength(3);
    await generatePlan(d, { startDate: week, seed: 2, locked: keep, timeBudgetMs: 150 });
    expect(await d.mealPlans.count()).toBe(1);
    const saved = (await planForWeek(d, week))!;
    expect(saved.plan.seed).toBe(2);
    expect(await d.plannedMeals.count()).toBe(saved.meals.length);
    for (const k of keep) {
      const m = saved.meals.find((x) => x.slotKey === k.slotKey)!;
      expect(m.recipeId).toBe(k.recipeId);
      expect(m.locked).toBe(true);
    }
  });

  it('a daycare-closed day is saved with the plan and planned as a home lunch', async () => {
    const d = await ready();
    const { records } = await generatePlan(d, {
      startDate: week, seed: 1, timeBudgetMs: 150, lunchOverrides: { '2026-12-07': [{ group: 'all', mode: 'home' }] }
    });
    expect(records.plan.overrides).toEqual({ '2026-12-07': [{ group: 'all', mode: 'home' }] });
    expect(records.meals.filter((m) => m.date === '2026-12-07' && m.slot === 'lunch').map((m) => [m.group, !!m.daycare])).toEqual([['all', false]]);
  });

  it('reads last week’s dinners so this week can lean away from them', async () => {
    const d = await ready();
    await generatePlan(d, { startDate: '2026-11-28', seed: 1, timeBudgetMs: 100 });
    const input = await buildPlannerInput(d, { startDate: week, seed: 1 });
    expect(input.lastWeekDinners!.length).toBe(7);
    expect(typeof input.now).toBe('undefined');
    void fakeClock;
  });

  it('a kept leftover also keeps the meal it came from', async () => {
    const d = await ready();
    const { records } = await generatePlan(d, { startDate: week, seed: 1, timeBudgetMs: 150 });
    const left = records.meals.find((m) => m.kind === 'leftover')!;
    const kept = lockedOptions(records.meals.map((m) => (m.id === left.id ? { ...m, locked: true } : m)));
    const src = records.meals.find((m) => m.id === left.leftoverOfMealId)!;
    expect(Object.keys(kept).sort()).toEqual([left.slotKey, src.slotKey].sort());
  });
});

describe('changing a plan', () => {
  it('offers up to 4 swaps, each priced against the current plan, and none that breaks a rule', async () => {
    const d = await ready();
    const { records } = await generatePlan(d, { startDate: week, seed: 1, timeBudgetMs: 150 });
    const dinner = records.meals.find((m) => m.slotKey === '3:dinner')!;
    const choices = await swapChoices(d, records.plan.id, '3:dinner', week);
    expect(choices.length).toBe(4);
    expect(choices.every((c) => c.recipeId !== dinner.recipeId)).toBe(true);
    for (let i = 1; i < choices.length; i++) expect(choices[i]!.scoreDelta).toBeGreaterThanOrEqual(choices[i - 1]!.scoreDelta);
    expect(new Set(choices.map((c) => c.recipeId)).size).toBe(choices.length);
    for (const c of choices) expect(['Healthier', 'About the same', 'Less healthy']).toContain(c.health);
  });

  it('a swap puts the meal in, keeps it, re-prices the week and changes nothing else that was planned', async () => {
    const d = await ready();
    const { records } = await generatePlan(d, { startDate: week, seed: 1, timeBudgetMs: 150 });
    const [pick] = await swapChoices(d, records.plan.id, '3:dinner', week);
    const after = await swapMeal(d, records.plan.id, '3:dinner', pick!.option, week);
    expect(after.plan.id).toBe(records.plan.id);
    const m = after.meals.find((x) => x.slotKey === '3:dinner')!;
    expect(m.recipeId).toBe(pick!.recipeId);
    expect(m.locked).toBe(true);
    expect(after.plan.totals!.cashCents - records.plan.totals!.cashCents).toBe(pick!.cashDeltaCents);
    // every other cooked meal is the same; only leftovers of the swapped dinner follow it
    for (const was of records.meals.filter((x) => x.kind === 'recipe' && x.slotKey !== '3:dinner')) {
      expect(after.meals.find((x) => x.slotKey === was.slotKey)!.recipeId).toBe(was.recipeId);
    }
    expect((await planForWeek(d, week))!.meals.find((x) => x.slotKey === '3:dinner')!.recipeId).toBe(pick!.recipeId);
  });

  it('shuffle the rest keeps the kept meals; Keep this can be turned off again', async () => {
    const d = await ready();
    const { records } = await generatePlan(d, { startDate: week, seed: 1, timeBudgetMs: 150 });
    const b = records.meals.find((m) => m.slotKey === '1:breakfast')!;
    await setKept(d, b.id, true);
    const shuffled = await shuffleRest(d, records.plan.id, week, 5);
    expect(shuffled.plan.seed).toBe(5);
    expect(shuffled.meals.find((m) => m.slotKey === '1:breakfast')).toMatchObject({ recipeId: b.recipeId, locked: true });
    const kept = shuffled.meals.find((m) => m.slotKey === '1:breakfast')!;
    await setKept(d, kept.id, false);
    expect((await d.plannedMeals.get(kept.id))!.locked).toBe(false);
  });

  it('a tight week gives no credit for food that outlasts the week, and is remembered on the plan', async () => {
    const d = await ready();
    const { records } = await generatePlan(d, { startDate: week, seed: 1, timeBudgetMs: 150 });
    const tight = await setTightWeek(d, records.plan.id, true, week);
    expect(tight.plan.tightWeek).toBe(true);
    expect(tight.plan.totals!.creditCents).toBe(0);
    const back = await setTightWeek(d, tight.plan.id, false, week);
    expect(back.plan.tightWeek).toBeUndefined();
  });

  it('shuffling or a tight week before the week starts keeps an approved plan approved', async () => {
    const d = await ready();
    const { records } = await generatePlan(d, { startDate: week, seed: 1, timeBudgetMs: 150 });
    await acceptPlan(d, records.plan.id);
    const shuffled = await shuffleRest(d, records.plan.id, week, 2);
    expect(shuffled.plan.status).toBe('active');
    const tight = await setTightWeek(d, shuffled.plan.id, true, week);
    expect(tight.plan.status).toBe('active');
    expect((await planForWeek(d, week))!.plan.status).toBe('active');
  });

  it('looks good makes the plan active; a swap keeps it active', async () => {
    const d = await ready();
    const { records } = await generatePlan(d, { startDate: week, seed: 1, timeBudgetMs: 150 });
    await acceptPlan(d, records.plan.id);
    const [pick] = await swapChoices(d, records.plan.id, '0:breakfast', week);
    const after = await swapMeal(d, records.plan.id, '0:breakfast', pick!.option, week);
    expect(after.plan.status).toBe('active');
    expect((await planForWeek(d, week))!.plan.status).toBe('active');
  });
});
