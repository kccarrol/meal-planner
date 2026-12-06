// "Plan a week" walkthrough (PLAN-25): week answers, placing picked dishes, and the saved plan honoring them later.
import { describe, expect, it } from 'vitest';
import { seededDb } from '../data/testDb';
import { defaultSettings } from './defaults';
import { shuffleRest, swapChoices } from './edits';
import { plan, _prepareForTests as prepare } from './engine';
import { realInput } from './fixtures';
import { placePicks } from './picks';
import { nextPlanStart, planForWeek, plansAround } from './plans';
import { perPlan } from './context';
import type { MealPlan } from '../data/schema';
import { answersFromPlan, planFromAnswers, planTargets, tidyWeek, type WeekAnswers } from './walkthrough';
import { setOutcome } from './week';
import { isUsualWeek, mealCount, mealDays, planDays, planLastDay, scaleCounts, spreadDays, usualWeek, weekPeople, withMealCounts } from './weekPrefs';
import { weekToCheck } from './week';
import { acceptPlan } from './edits';

const week = '2026-12-05';  // a Saturday: day 2 is Monday
const recipe = (title: string) => realInput().recipes.find((r) => r.title === title)!;
const anyDinner = (n = 0) => realInput().recipes.filter((r) => r.mealTypes.includes('dinner') && r.activeMin <= 30)[n]!;

describe('week answers in the planner', () => {
  it('people away are left out, guests are added as adults', () => {
    const s = defaultSettings();
    expect(weekPeople(s).map((p) => p.id)).toEqual(['adult1', 'adult2', 'toddler']);
    expect(weekPeople(s, { away: ['adult2'], guests: 2 }).map((p) => p.id)).toEqual(['adult1', 'toddler', 'guest1', 'guest2']);
    expect(isUsualWeek({ away: [], guests: 0, mealsOff: [], noDinner: [] })).toBe(true);
    expect(isUsualWeek({ guests: 1 })).toBe(false);
  });

  it('meals off and nights out leave those slots out; those days skip the whole-day checks', () => {
    const ctx = prepare(realInput({ week: { mealsOff: ['breakfast'], noDinner: ['2026-12-08'] } }));
    expect(ctx.slots.some((s) => s.mealType === 'breakfast')).toBe(false);
    expect(ctx.slots.some((s) => s.key === '3:dinner')).toBe(false);
    expect(ctx.slots.filter((s) => s.mealType === 'dinner')).toHaveLength(6);
    expect(ctx.partialDays.size).toBe(7);
    const out = prepare(realInput({ week: { noDinner: ['2026-12-08'] } }));
    expect([...out.partialDays]).toEqual([3]);
  });

  it('a guest gets portions, and the toddler away means no daycare lunches', () => {
    const r = plan(realInput({ week: { away: ['toddler'], guests: 1 } }));
    expect(r.meals.some((m) => m.slot.daycare)).toBe(false);
    const dinner = r.meals.find((m) => m.slot.key === '0:dinner')!;
    expect(dinner.portions.map((p) => p.personId).sort()).toEqual(['adult1', 'adult2', 'guest1']);
    expect(r.evaluation.violations.filter((v) => v.rule === 'calories')).toEqual([]);
  });
});

describe('shorter plans', () => {
  it('a 5-day plan has meals only for those days, keeps the rules, and costs less than the whole week', () => {
    const full = plan(realInput());
    const short = plan(realInput({ week: { days: 5 } }));
    expect(Math.max(...short.meals.map((m) => m.slot.day))).toBe(4);
    expect(short.meals.filter((m) => m.slot.mealType === 'dinner')).toHaveLength(5);
    expect(short.evaluation.violations).toEqual([]);
    expect(short.evaluation.dayScores).toHaveLength(5);
    expect(short.evaluation.cashCents).toBeLessThan(full.evaluation.cashCents);
    expect(prepare(realInput({ week: { days: 5 } })).planEnd).toBe('2026-12-09');
  });

  it('plan length is clamped to 2–14 days and stored only when it isn’t a week', () => {
    expect(planDays()).toBe(7);
    expect(planDays({ days: 1 })).toBe(1);   // only a plan ended early by a redo; the walkthrough offers 2 at least
    expect(planDays({ days: 12 })).toBe(12);
    expect(planDays({ days: 30 })).toBe(14);
    expect(tidyWeek({ days: 10 })).toEqual({ days: 10 });
    expect(tidyWeek({ days: 7 })).toEqual({});
    expect(tidyWeek({ days: 4 })).toEqual({ days: 4 });
    expect(isUsualWeek({ days: 4 })).toBe(false);
    expect(planLastDay({ startDate: week, week: { days: 3 } })).toBe('2026-12-07');
  });
});

describe('longer plans', () => {
  it('a two-week plan keeps every rule, with weekly limits doubled and a top-up for fresh food that won’t last', () => {
    const r = plan(realInput({ week: { days: 14 }, timeBudgetMs: 1500 }));
    expect(r.evaluation.violations).toEqual([]);
    expect(Math.max(...r.meals.map((m) => m.slot.day))).toBe(13);
    expect(r.evaluation.dayScores).toHaveLength(14);
    const dinners = new Map<string, number>();
    for (const m of r.meals) if (m.slot.mealType === 'dinner' && m.option.type === 'recipe') dinners.set(m.recipeId, (dinners.get(m.recipeId) ?? 0) + 1);
    expect(Math.max(...dinners.values())).toBeLessThanOrEqual(4);
    expect(r.evaluation.warnings.some((w) => /^Top up .*whole milk.* by \w+day \d+\/\d+: /.test(w))).toBe(true);
  });

  it('weekly limits stay as they are up to a week and scale beyond it', () => {
    expect([2, 7, 10, 14].map((days) => perPlan({ days }, 2))).toEqual([2, 2, 3, 4]);
    expect(perPlan({ days: 14 }, 1)).toBe(2);
    expect(perPlan({ days: 10 }, 1)).toBe(1);
  });

  it('a week or less still treats fresh food that won’t keep as a broken rule', () => {
    const shortLived = realInput().ingredients.map((i) => (i.name === 'whole milk' ? { ...i, shelfLifeDays: { fridge: 3 } } : i));
    const r = plan(realInput({ ingredients: shortLived }));
    expect(r.evaluation.violations.some((v) => v.rule === 'keeps')).toBe(true);
  });
});

describe('where the next plan starts', () => {
  const p = (startDate: string, days?: number, status: MealPlan['status'] = 'active'): MealPlan =>
    ({ id: startDate, startDate, shoppingDate: startDate, status, seed: 1, overrides: {}, ...(days ? { week: { days } } : {}) });
  it('on shopping day, or the next one', () => {
    expect(nextPlanStart('2026-12-05', 'sat')).toBe('2026-12-05');
    expect(nextPlanStart('2026-12-08', 'sat')).toBe('2026-12-12');
    expect(nextPlanStart('2026-12-08', 'sat', p('2026-12-05'))).toBe('2026-12-12');
    expect(nextPlanStart('2026-12-08', 'sat', p('2026-12-05', 4))).toBe('2026-12-12');
  });
  it('after a plan that runs past the shopping day, the day after it ends', () => {
    expect(nextPlanStart('2026-12-08', 'sat', p('2026-12-05', 10))).toBe('2026-12-15');
    expect(nextPlanStart('2026-12-15', 'sat', p('2026-12-05', 10))).toBe('2026-12-15');
    expect(nextPlanStart('2026-12-18', 'sat', p('2026-12-05', 10))).toBe('2026-12-19');
  });
});

describe('placing picked dishes', () => {
  it('a pick with a day goes on that day', () => {
    const d = anyDinner();
    const p = placePicks(realInput(), [{ recipeId: d.id, mealType: 'dinner', date: '2026-12-09' }]);
    expect(p.locked).toEqual({ '4:dinner': { type: 'recipe', recipeId: d.id } });
    expect(p.notes).toEqual([]);
  });

  it('picks without a day are spread across the week', () => {
    const picks = [0, 1, 2].map((n) => ({ recipeId: anyDinner(n).id, mealType: 'dinner' as const }));
    const days = placePicks(realInput(), picks).placed.map((x) => Number(x.slotKey.split(':')[0])).sort();
    expect(days).toHaveLength(3);
    expect(days[1]! - days[0]!).toBeGreaterThanOrEqual(2);
    expect(days[2]! - days[1]!).toBeGreaterThanOrEqual(2);
  });

  it('a long dinner asked for on a weeknight moves to the weekend, and says why', () => {
    const base = realInput();
    const slow = { ...anyDinner(), activeMin: 70 };
    const input = realInput({ recipes: base.recipes.map((r) => (r.id === slow.id ? slow : r)) });
    const p = placePicks(input, [{ recipeId: slow.id, mealType: 'dinner', date: '2026-12-08' }]);
    expect(['0:dinner', '1:dinner']).toContain(p.placed[0]!.slotKey);
    expect(p.notes[0]).toMatch(/instead of Tuesday: it takes 70 minutes hands-on, and Tuesday allows 45/);
  });

  it('a dish with a household allergy is never placed', () => {
    const settings = { ...defaultSettings(), allergies: ['milk' as const] };
    const input = realInput({}, settings);
    const ctx = prepare(input);
    const dairy = input.recipes.find((r) => r.mealTypes.includes('dinner') && ctx.facts.get(r.id)!.allergens.includes('milk'))!;
    const p = placePicks(input, [{ recipeId: dairy.id, mealType: 'dinner' }]);
    expect(p.placed).toEqual([]);
    expect(p.notes[0]).toContain('allergies');
  });

  it('no dinner on a night out: a pick for that night moves', () => {
    const d = anyDinner();
    const p = placePicks(realInput({ week: { noDinner: ['2026-12-09'] } }), [{ recipeId: d.id, mealType: 'dinner', date: '2026-12-09' }]);
    expect(p.placed[0]!.slotKey).not.toBe('4:dinner');
    expect(p.notes[0]).toContain('there’s no dinner planned on Wednesday');
  });

  it('two picks for the same night: the second goes elsewhere', () => {
    const p = placePicks(realInput(), [
      { recipeId: anyDinner(0).id, mealType: 'dinner', date: '2026-12-09' },
      { recipeId: anyDinner(1).id, mealType: 'dinner', date: '2026-12-09' }
    ]);
    expect(p.placed).toHaveLength(2);
    expect(p.notes[0]).toContain('already taken');
  });

  it('a breakfast pick by title', () => {
    const b = realInput().recipes.find((r) => r.mealTypes.includes('breakfast') && r.activeMin <= 15)!;
    expect(recipe(b.title).id).toBe(b.id);
    const p = placePicks(realInput(), [{ recipeId: b.id, mealType: 'breakfast' }]);
    expect(p.placed[0]!.slotKey).toBe('0:breakfast');
  });
});

describe('planning from the walkthrough', () => {
  async function ready() {
    const d = await seededDb();
    await d.settings.put({ key: 'settings', value: { ...defaultSettings(), setupCompletedAt: '2026-12-01' } });
    return d;
  }
  const answers = (over: Partial<WeekAnswers> = {}): WeekAnswers => ({
    startDate: week, week: {}, picks: [], daycareClosed: [], tightWeek: false, ...over
  });

  it('saves a plan with the picks kept, the answers remembered and the nights out left out', async () => {
    const d = await ready();
    const pick = anyDinner(2);
    const { records, notes } = await planFromAnswers(d, answers({
      week: { guests: 1, noDinner: ['2026-12-11'] }, picks: [{ recipeId: pick.id, mealType: 'dinner', date: '2026-12-08' }],
      daycareClosed: ['2026-12-07']
    }), { seed: 1, timeBudgetMs: 150 });
    expect(notes).toEqual([]);
    expect(records.meals.find((m) => m.slotKey === '3:dinner')).toMatchObject({ recipeId: pick.id, locked: true });
    expect(records.meals.some((m) => m.slotKey === '6:dinner')).toBe(false);
    expect(records.meals.filter((m) => m.date === '2026-12-07' && m.slot === 'lunch').map((m) => m.group)).toEqual(['all']);
    const saved = (await planForWeek(d, week))!;
    expect(saved.plan.week).toEqual({ guests: 1, noDinner: ['2026-12-11'] });
    expect(saved.plan.overrides['2026-12-07']).toEqual([{ group: 'all', mode: 'home' }]);
  });

  it('shuffling and swapping later still honor the week’s answers', async () => {
    const d = await ready();
    const { records } = await planFromAnswers(d, answers({ week: { mealsOff: ['breakfast'], guests: 1 } }), { seed: 1, timeBudgetMs: 150 });
    const after = await shuffleRest(d, records.plan.id, week, 9);
    expect(after.plan.week).toEqual({ mealsOff: ['breakfast'], guests: 1 });
    expect(after.meals.some((m) => m.slot === 'breakfast')).toBe(false);
    expect(after.meals.find((m) => m.slotKey === '0:dinner')!.portions.some((p) => p.personId === 'guest1')).toBe(true);
    expect((await swapChoices(d, after.plan.id, '0:dinner', week)).length).toBeGreaterThan(0);
  });

  it('start over reads the answers back from the saved draft', async () => {
    const d = await ready();
    const pick = anyDinner(1);
    const a = answers({
      week: tidyWeek({ away: [], guests: 2, mealCounts: { snack: 0, dinner: 5, lunch: 6 }, days: 6 }), tightWeek: true,
      picks: [{ recipeId: pick.id, mealType: 'dinner' }], daycareClosed: ['2026-12-08']
    });
    expect(a.week).toEqual({ guests: 2, mealCounts: { dinner: 5, snack: 0 }, days: 6 });
    await planFromAnswers(d, a, { seed: 1, timeBudgetMs: 150 });
    expect(answersFromPlan((await planForWeek(d, week))!)).toEqual(a);
  });

  it('a short plan is saved with its length; its end-of-week check comes the day after it ends', async () => {
    const d = await ready();
    const { records } = await planFromAnswers(d, answers({ week: { days: 4 } }), { seed: 1, timeBudgetMs: 150 });
    expect(records.plan.week).toEqual({ days: 4 });
    expect(records.meals.every((m) => m.date <= '2026-12-08')).toBe(true);
    await acceptPlan(d, records.plan.id);
    expect(await weekToCheck(d, '2026-12-08')).toBeUndefined();
    expect((await weekToCheck(d, '2026-12-09'))?.plan.id).toBe(records.plan.id);
    const shuffled = await shuffleRest(d, records.plan.id, week, 3);
    expect(shuffled.meals.every((m) => m.date <= '2026-12-08')).toBe(true);
  });

  it('a 10-day plan is found as today’s plan in its second week, and checked the day after it ends', async () => {
    const d = await ready();
    const { records } = await planFromAnswers(d, answers({ week: { days: 10 } }), { seed: 1, timeBudgetMs: 300 });
    await acceptPlan(d, records.plan.id);
    expect(records.meals.some((m) => m.date === '2026-12-14')).toBe(true);
    expect((await plansAround(d, '2026-12-13')).now?.plan.id).toBe(records.plan.id);
    expect((await plansAround(d, '2026-12-15')).now).toBeUndefined();
    expect((await plansAround(d, '2026-12-15')).latest?.id).toBe(records.plan.id);
    expect(await weekToCheck(d, '2026-12-14')).toBeUndefined();
    expect((await weekToCheck(d, '2026-12-15'))?.plan.id).toBe(records.plan.id);
  });

  it('New plan offers a plan after the last one, and a redo of each plan there is', async () => {
    const d = await ready();
    expect(planTargets(week, 'sat', await plansAround(d, week))).toEqual([{ kind: 'next', startDate: week }]);
    const { records } = await planFromAnswers(d, answers(), { seed: 1, timeBudgetMs: 150 });
    const t = planTargets(week, 'sat', await plansAround(d, week));
    expect(t).toEqual([
      { kind: 'next', startDate: '2026-12-12' },
      { kind: 'redo', planId: records.plan.id, startDate: week, oldStart: week, end: '2026-12-11', status: 'draft', underWay: false }
    ]);
  });

  it('a redo of a plan under way keeps what was made and starts again today; the old plan ends yesterday', async () => {
    const d = await ready();
    const { records } = await planFromAnswers(d, answers({ week: { guests: 1 } }), { seed: 1, timeBudgetMs: 150 });
    await acceptPlan(d, records.plan.id);
    const made = records.meals.find((m) => m.slotKey === '0:dinner')!;
    await setOutcome(d, made.id, 'made', '2026-12-05');
    const today = '2026-12-08';
    const redo = planTargets(today, 'sat', await plansAround(d, today)).find((x) => x.kind === 'redo')!;
    expect(redo).toMatchObject({ startDate: today, underWay: true, end: '2026-12-11' });
    const fresh = await planFromAnswers(d, answers({ startDate: today, week: { days: 4 } }), { seed: 2, timeBudgetMs: 150, endBefore: records.plan.id });
    const old = (await planForWeek(d, week))!;
    expect(old.plan.week).toEqual({ guests: 1, days: 3 });
    expect(old.meals.every((m) => m.date < today)).toBe(true);
    expect(old.meals.find((m) => m.id === made.id)!.outcome).toBe('cooked');
    expect(old.shopping.filter((i) => i.state === 'open')).toEqual([]);
    const around = await plansAround(d, today);
    expect(around.now?.plan.id).toBe(fresh.records.plan.id);
    expect(planLastDay(around.now!.plan)).toBe('2026-12-11');
    expect((await weekToCheck(d, today))?.plan.id).toBe(records.plan.id);   // the cut plan's past days come up for checking
  });

  it('a redo on the day something was already made starts tomorrow', async () => {
    const d = await ready();
    const { records } = await planFromAnswers(d, answers(), { seed: 1, timeBudgetMs: 150 });
    await acceptPlan(d, records.plan.id);
    const breakfast = records.meals.find((m) => m.slotKey === '3:breakfast')!;
    await setOutcome(d, breakfast.id, 'made', '2026-12-08');
    const redo = planTargets('2026-12-08', 'sat', await plansAround(d, '2026-12-08')).find((x) => x.kind === 'redo')!;
    expect(redo.startDate).toBe('2026-12-09');
  });

  it('refuses a week with nobody eating', async () => {
    const d = await ready();
    await expect(planFromAnswers(d, answers({ week: { away: ['adult1', 'adult2', 'toddler'] } }))).rejects.toThrow('Nobody is eating');
  });
});

describe('how many of each meal', () => {
  it('spreads a count evenly over the plan, and lunches go after dinners first', () => {
    expect(spreadDays([0, 1, 2, 3, 4, 5, 6], 3)).toEqual([1, 3, 5]);
    expect(spreadDays([0, 1, 2, 3, 4, 5, 6], 5)).toEqual([0, 2, 3, 4, 6]);
    expect(spreadDays([0, 1, 2], 5)).toEqual([0, 1, 2]);
    const w = { mealCounts: { breakfast: 2, lunch: 3, dinner: 5 } };
    expect(mealDays(w, 'dinner')).toEqual(new Set([0, 2, 3, 4, 6]));
    expect(mealDays(w, 'breakfast')!.size).toBe(2);
    // days after a dinner: 1, 3, 4, 5 → three of them, spread
    const lunch = [...mealDays(w, 'lunch')!];
    expect(lunch).toHaveLength(3);
    expect(lunch.every((d) => mealDays(w, 'dinner')!.has(d - 1))).toBe(true);
    expect(mealDays(w, 'snack')).toBeUndefined();
    expect(mealCount({ mealCounts: { dinner: 20 } }, 'dinner')).toBe(7);
    expect(mealCount({ days: 4, mealCounts: { dinner: -1 } }, 'dinner')).toBe(0);
  });

  it('the planner makes only that many of each meal, and the days without one skip the whole-day checks', () => {
    const ctx = prepare(realInput({ week: { mealCounts: { breakfast: 2, lunch: 3, dinner: 5 } } }));
    const count = (m: string) => new Set(ctx.slots.filter((x) => x.mealType === m && !x.smoothie).map((x) => x.day)).size;
    expect([count('breakfast'), count('lunch'), count('dinner'), count('snack')]).toEqual([2, 3, 5, 7]);
    expect(ctx.partialDays.size).toBe(7);
    const r = plan(realInput({ week: { mealCounts: { breakfast: 2, lunch: 3, dinner: 5 } } }));
    expect(r.meals.filter((m) => m.slot.mealType === 'dinner')).toHaveLength(5);
    expect(new Set(r.meals.filter((m) => m.slot.mealType === 'lunch').map((m) => m.slot.day)).size).toBe(3);
  });

  it('smoothies can be counted too', () => {
    const input = realInput({ week: { mealCounts: { smoothie: 3 } } });
    input.settings.dailySmoothie = true;
    const ctx = prepare(input);
    expect(ctx.slots.filter((x) => x.smoothie)).toHaveLength(3);
    expect(ctx.partialDays.size).toBe(0);    // a day without a smoothie is still a whole day
  });

  it('the usual week comes from Settings, scaled to the plan’s length', () => {
    const s = { ...defaultSettings(), usualMealCounts: { breakfast: 2, dinner: 5, lunch: 7 } };
    expect(usualWeek(s)).toEqual({ mealCounts: { breakfast: 2, dinner: 5 } });
    expect(usualWeek(s, 14)).toEqual({ mealCounts: { breakfast: 4, dinner: 10 }, days: 14 });
    expect(usualWeek(defaultSettings())).toEqual({});
    expect(scaleCounts({ dinner: 1, snack: 0 }, 7, 3)).toEqual({ dinner: 1, snack: 0 });
    expect(isUsualWeek({ mealCounts: { dinner: 7 } })).toBe(true);
    expect(isUsualWeek({ mealCounts: { dinner: 5 } })).toBe(false);
  });

  it('an older plan’s meals off and nights out read back as counts', () => {
    expect(withMealCounts({ guests: 1, mealsOff: ['breakfast'], noDinner: ['2026-12-08', '2026-12-09'] }))
      .toEqual({ guests: 1, mealCounts: { breakfast: 0, dinner: 5 } });
  });
});
