// Small pieces shared by the Plan, Today and Shop screens: slot names, outcome tags, dates, servings and sentences.
import { Tag } from '../components/ui';
import type { ISODate, PlannedMeal } from '../data/schema';
import { daysBetween } from '../domain/dates';

const dateFmt = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
/** "Sat, Dec 5" */
export const fmtDate = (d: ISODate) => dateFmt.format(new Date(`${d}T00:00:00Z`));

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
/** Order of meals within a day. */
export const mealOrder = (m: PlannedMeal) => RANK[m.slot] + (m.smoothie ? 1 : 0) + (m.group === 'kids' ? 0.5 : 0);

/** What happened to a meal, as a tag. Assumed meals (their day passed) read "Made?" until the weekly check. */
export function OutcomeTag({ meal }: { meal: PlannedMeal }) {
  switch (meal.outcome) {
    case 'cooked': return <Tag tone="brand">{meal.madeFraction === 0.5 ? 'Made half' : 'Made'}</Tag>;
    case 'unknown': return <Tag>{meal.madeFraction === 0.5 ? 'Made half' : 'Made'}</Tag>;
    case 'skipped': return <Tag tone="orange">Didn’t make it</Tag>;
    case 'ateOut': return <Tag tone="orange">Ate out</Tag>;
    default: return null;
  }
}

/** "salmon", "salmon and spinach", "salmon, spinach and berries". */
export const andList = (xs: string[]) => (xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/**
 * When to eat a dish whose food goes off before the week ends, with no day names: "Eat in the first 3 days" before
 * the week starts, "Eat in the next 2 days" once it's under way.
 */
export function eatSoonText(soon: { by: ISODate; names: string[] }, startDate: ISODate, today: ISODate): string {
  const started = today > startDate;
  const n = daysBetween(started ? today : startDate, soon.by) + 1;
  const when = !started ? (n <= 1 ? 'Eat on shopping day' : `Eat in the first ${n} days`)
    : n <= 0 ? 'Eat first (may be past its best)' : n === 1 ? 'Eat today' : `Eat in the next ${n} days`;
  return `${when}: ${andList(soon.names)}`;
}
