// The plan's meals as a list (PLAN-25): each kind of meal with its dishes and how many times each is eaten, without
// days. Tapping a dish opens its sheet (Swap · Keep this · Recipe) for the next one still to make.
import { useMemo } from 'react';
import { SectionTitle, Tag } from '../../components/ui';
import type { PlannedMeal, Recipe } from '../../data/schema';
import { mealListGroups } from '../../planner/mealList';

export function MealList({ meals, recipes, onOpen }: { meals: PlannedMeal[]; recipes: Map<string, Recipe>; onOpen: (mealId: string) => void }) {
  const titleOf = (id?: string) => (id ? recipes.get(id)?.title : undefined) ?? 'A meal';
  const groups = useMemo(() => mealListGroups(meals, titleOf), [meals, recipes]);
  return (
    <>
      {groups.map((g) => (
        <section key={g.category} aria-label={g.label}>
          <SectionTitle>{g.label} · {g.count}</SectionTitle>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {g.rows.map((row) => (
              <li key={row.key}>
                <button type="button" data-testid={`list-${row.key}`} onClick={() => onOpen(row.mealIds[0]!)}
                  className="flex min-h-14 w-full items-center justify-between gap-3 rounded-card border border-line bg-surface px-4 py-2.5 text-left text-ink shadow-card">
                  <span className="flex min-w-0 flex-col">
                    <span className="text-[15px] font-semibold leading-snug">{titleOf(row.recipeId)}</span>
                    {(row.leftovers || row.done > 0) && (
                      <span className="text-[13px] text-muted">
                        {[row.leftovers ? 'Leftovers' : '', row.done ? `${row.done} of ${row.count} done` : ''].filter(Boolean).join(' · ')}
                      </span>
                    )}
                  </span>
                  <span className="flex shrink-0 items-center gap-2">
                    {row.kept && <Tag tone="brand">Kept</Tag>}
                    {row.count > 1 && <span className="text-[15px] font-semibold tabular-nums text-muted" aria-label={`${row.count} times`}>×{row.count}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
