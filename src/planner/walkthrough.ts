// "Plan a week" walkthrough (PLAN-25): the week's answers and picked dishes become a saved draft plan.
import type { MealPlannerDB } from '../data/db';
import type { ISODate, WeekPrefs } from '../data/schema';
import { newId } from '../data/ids';
import type { LunchOverride } from './engine';
import { placePicks, type Pick } from './picks';
import { planDays, WEEK_DAYS, weekPeople } from './weekPrefs';
import { buildPlannerInput, runPlanner, savePlan, toRecords, type PlanRecords } from './plans';

export interface WeekAnswers {
  startDate: ISODate;
  week: WeekPrefs;
  picks: Pick[];
  /** Weekdays daycare is closed: the kids eat lunch at home with everyone. */
  daycareClosed: ISODate[];
  tightWeek: boolean;
}

/** Daycare closed: that day's lunches are one lunch at home for everyone (as on the Plan screen's day card). */
export const CLOSED_LUNCH: LunchOverride = [{ group: 'all', mode: 'home' }];

export async function planFromAnswers(
  db: MealPlannerDB, a: WeekAnswers, o: { seed?: number; timeBudgetMs?: number } = {}
): Promise<{ records: PlanRecords; notes: string[] }> {
  const input = await buildPlannerInput(db, {
    startDate: a.startDate, seed: o.seed, tightWeek: a.tightWeek, week: a.week, timeBudgetMs: o.timeBudgetMs,
    lunchOverrides: Object.fromEntries(a.daycareClosed.map((d) => [d, CLOSED_LUNCH]))
  });
  if (!weekPeople(input.settings, input.week).length) throw new Error('Nobody is eating this week. Add someone on the first step.');
  const placement = placePicks(input, a.picks);
  input.locked = { ...input.locked, ...placement.locked };
  const result = await runPlanner(input);
  const records = toRecords(input, result, newId(), a.tightWeek ? { tightWeek: true } : {});
  await savePlan(db, records);
  return { records, notes: placement.notes };
}

/** The answers a saved draft was made from, so "Start over" opens the walkthrough where the household left it. */
export function answersFromPlan(r: PlanRecords): WeekAnswers {
  const closed = (l: LunchOverride) => l.length === 1 && l[0]!.group === 'all' && l[0]!.mode === 'home';
  return {
    startDate: r.plan.startDate,
    week: r.plan.week ?? {},
    picks: r.meals
      .filter((m) => m.locked && m.kind === 'recipe' && m.recipeId && m.slot !== 'snack' && !m.smoothie)
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((m) => ({ recipeId: m.recipeId!, mealType: m.slot as Pick['mealType'], date: m.date })),
    daycareClosed: Object.entries(r.plan.overrides).filter(([, l]) => closed(l)).map(([d]) => d).sort(),
    tightWeek: !!r.plan.tightWeek
  };
}

/** Week answers without empty parts, so a usual week stores nothing. */
export function tidyWeek(w: WeekPrefs): WeekPrefs {
  return {
    ...(w.away?.length ? { away: w.away } : {}),
    ...(w.guests ? { guests: w.guests } : {}),
    ...(w.mealsOff?.length ? { mealsOff: w.mealsOff } : {}),
    ...(w.noDinner?.length ? { noDinner: [...w.noDinner].sort() } : {}),
    ...(planDays(w) !== WEEK_DAYS ? { days: planDays(w) } : {})
  };
}
