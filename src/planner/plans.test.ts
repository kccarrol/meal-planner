// Making and saving a plan through the database (M5a). Runs the planner in place: tests have no Web Worker.
import { afterEach, describe, expect, it } from 'vitest';
import { MealPlannerDB } from '../data/db';
import { seedDatabase } from '../data/seed';
import { defaultSettings } from './defaults';
import { catalog, fakeClock, library } from './fixtures';
import { buildPlannerInput, generatePlan, lockedOptions, planForWeek } from './plans';

let n = 0;
const opened: MealPlannerDB[] = [];
afterEach(async () => { for (const d of opened.splice(0)) await d.delete(); });
async function ready() {
  const d = new MealPlannerDB(`plans-${Date.now()}-${n++}`);
  opened.push(d);
  await seedDatabase(d, async () => ({ catalog, library }), { catalog: 1, library: 1 });
  await d.settings.put({ key: 'settings', value: { ...defaultSettings(), setupCompletedAt: '2026-12-01' } });
  return d;
}
const week = '2026-12-05';

describe('plans in the database', () => {
  it('refuses to plan before setup', async () => {
    const d = new MealPlannerDB(`plans-empty-${n++}`);
    opened.push(d);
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
});
