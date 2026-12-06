// How many of each meal to plan (2 breakfasts, 3 lunches, 5 dinners…): the walkthrough's "This week" and the usual
// week in Settings. A meal at the most is planned every day; fewer, and the planner picks the days.
import { Button } from '../../components/ui';
import type { CountedMeal, MealCounts } from '../../data/schema';

export const COUNT_LABEL: Record<CountedMeal, [one: string, many: string]> = {
  breakfast: ['breakfast', 'breakfasts'], lunch: ['lunch', 'lunches'], dinner: ['dinner', 'dinners'],
  snack: ['snack', 'snacks'], smoothie: ['smoothie', 'smoothies']
};
const cap = (x: string) => x[0]!.toUpperCase() + x.slice(1);

/** "5 dinners", "1 lunch". */
export const countText = (m: CountedMeal, n: number) => `${n} ${COUNT_LABEL[m][n === 1 ? 0 : 1]}`;

/**
 * A meal's new count from the latest counts (not the ones on screen, so quick taps all count): 0 to `max`, and missing
 * when it's every day.
 */
export function stepCount(counts: MealCounts | undefined, m: CountedMeal, by: number, max: number): MealCounts {
  const { [m]: old, ...rest } = counts ?? {};
  const n = Math.min(max, Math.max(0, Math.min(max, old ?? max) + by));
  return n >= max ? rest : { ...rest, [m]: n };
}

/** A −/+ row per meal, 0 to `max`. `counts` leaves out meals planned every day. `onStep` gets −1 or +1. */
export function MealCountRows({ meals, counts, max, every, label = 'Meals to plan', onStep }: {
  meals: CountedMeal[]; counts: MealCounts | undefined; max: number; every: string; label?: string;
  onStep: (m: CountedMeal, by: number) => void;
}) {
  return (
    <div className="flex flex-col divide-y divide-line-soft rounded-card border border-line bg-surface px-3.5 py-0.5 shadow-card"
      role="group" aria-label={label}>
      {meals.map((m) => {
        const n = Math.min(max, counts?.[m] ?? max);
        const [one, many] = COUNT_LABEL[m];
        return (
          <div key={m} className="flex min-h-14 items-center justify-between gap-3 py-1.5">
            <span className="flex flex-col">
              <span className="text-[15px]">{cap(many)}</span>
              <span className="text-[13px] text-muted" data-testid={`count-hint-${m}`}>
                {n === 0 ? 'None planned' : n >= max ? every : `${n} of ${max} days`}
              </span>
            </span>
            <span className="flex items-center gap-2">
              <Button aria-label={`Fewer ${many}`} className="!h-11 !w-11 !px-0" disabled={n <= 0} onClick={() => onStep(m, -1)}>−</Button>
              <span className="w-6 text-center font-display text-lg font-semibold tabular-nums" data-testid={`count-${m}`}
                aria-label={`${n} ${n === 1 ? one : many}`}>{n}</span>
              <Button aria-label={`More ${many}`} className="!h-11 !w-11 !px-0" disabled={n >= max} onClick={() => onStep(m, 1)}>+</Button>
            </span>
          </div>
        );
      })}
    </div>
  );
}
