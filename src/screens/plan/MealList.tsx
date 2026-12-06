// The week's meals as a list (PLAN-25): each kind of meal with its dishes and how many times each is eaten. Meals
// aren't tied to days; a dish whose food goes off before the week ends says when to eat it ("Eat in the first 3 days").
// Tapping a dish opens the same sheet everywhere (Swap · Keep this · Recipe), for its first time still to eat.
import { useMemo } from 'react';
import { SectionTitle, Tag } from '../../components/ui';
import type { ISODate, PlannedMeal, Recipe } from '../../data/schema';
import { mealListGroups } from '../../planner/mealList';
import { eatSoonText } from '../mealText';

export function MealList({ meals, recipes, startDate, today, onOpen }: {
  meals: PlannedMeal[]; recipes: Map<string, Recipe>; startDate: ISODate; today: ISODate; onOpen: (mealId: string) => void;
}) {
  const titleOf = (id?: string) => (id ? recipes.get(id)?.title : undefined) ?? 'A meal';
  const groups = useMemo(() => mealListGroups(meals, titleOf), [meals, recipes]);
  const byId = useMemo(() => new Map(meals.map((m) => [m.id, m])), [meals]);
  return (
    <>
      {groups.map((g) => (
        <section key={g.category} aria-label={g.label}>
          <SectionTitle>{g.label} · {g.count}</SectionTitle>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {g.rows.map((row) => {
              const next = row.mealIds.find((id) => byId.get(id)?.outcome === 'planned') ?? row.mealIds[0]!;
              const left = row.count - row.settled;
              return (
                <li key={row.key}>
                  <button type="button" data-testid={`list-${row.key}`} onClick={() => onOpen(next)}
                    className={`flex min-h-14 w-full items-center justify-between gap-3 rounded-card border border-line bg-surface px-4 py-2.5 text-left text-ink shadow-card ${left === 0 ? 'opacity-60' : ''}`}>
                    <span className="flex min-w-0 flex-col">
                      <span className="text-[15px] font-semibold leading-snug">{titleOf(row.recipeId)}</span>
                      {row.leftovers && <span className="text-[13px] text-muted">Leftovers</span>}
                      {row.eatSoon && left > 0 && (
                        <span className="text-[13px] font-medium text-orange-ink" data-testid="eat-soon">{eatSoonText(row.eatSoon, startDate, today)}</span>
                      )}
                      {row.settled > 0 && <span className="text-[13px] text-muted">{left === 0 ? 'All done' : `${left} of ${row.count} left`}</span>}
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      {row.kept && <Tag tone="brand">Kept</Tag>}
                      {row.count > 1 && <span className="text-[15px] font-semibold tabular-nums text-muted" aria-label={`${row.count} times`}>×{row.count}</span>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </>
  );
}
