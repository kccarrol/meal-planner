// Small pieces shared by the Plan, Today and Shop screens: slot names, outcome tags, dates, servings and sentences.
import { Tag } from '../components/ui';
import type { ISODate, PlannedMeal, WeekPrefs } from '../data/schema';
import { planDays, WEEK_DAYS } from '../planner/weekPrefs';

const dateFmt = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
/** "Sat, Dec 5" */
export const fmtDate = (d: ISODate) => dateFmt.format(new Date(`${d}T00:00:00Z`));

/** "A week of meals", "Two weeks of meals", "5 days of meals": how much a plan covers, without dates. */
export function planSpan(p: { week?: WeekPrefs }): string {
  const n = planDays(p.week);
  return `${n === WEEK_DAYS ? 'A week' : n === 2 * WEEK_DAYS ? 'Two weeks' : `${n} days`} of meals`;
}

/** Explanations are built from phrases ("makes 1 more lunch · 20 min"): start them with a capital. */
export const sentence = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** "1 serving", "1.5 servings". */
export const servingsText = (n: number) => `${Math.round(n * 10) / 10} ${Math.abs(n - 1) < 0.05 ? 'serving' : 'servings'}`;

export function slotLabel(m: PlannedMeal): string {
  if (m.smoothie) return 'Smoothie';
  if (m.slot === 'lunch') {
    if (m.daycare) return 'Daycare lunch';
    if (m.group === 'adults') return m.packed ? 'Packed lunch · adults' : 'Lunch · adults';
    if (m.group === 'kids') return m.packed ? 'Packed lunch · kids' : 'Lunch · kids';
    return m.packed ? 'Packed lunch' : 'Lunch';
  }
  return m.slot[0]!.toUpperCase() + m.slot.slice(1);
}

const RANK = { breakfast: 0, lunch: 2, dinner: 3, snack: 4 } as const;
/** Order of meals within a day: the daily smoothie (a snack-type slot) comes right after breakfast, as the planner has it. */
export const mealOrder = (m: PlannedMeal) => (m.smoothie ? 1 : RANK[m.slot]) + (m.group === 'kids' ? 0.5 : 0);

/** What happened to a meal, as a tag. Assumed meals (their day passed) get a plain, not a brand-colored, tag until the weekly check. */
export function OutcomeTag({ meal }: { meal: PlannedMeal }) {
  switch (meal.outcome) {
    case 'cooked': return <Tag tone="brand">{meal.madeFraction === 0.5 ? 'Made half' : 'Made'}</Tag>;
    case 'unknown': return <Tag>{meal.madeFraction === 0.5 ? 'Made half' : 'Made'}</Tag>;
    case 'skipped': return <Tag tone="orange">Didn’t make it</Tag>;
    case 'ateOut': return <Tag tone="orange">Ate out</Tag>;
    default: return null;
  }
}
