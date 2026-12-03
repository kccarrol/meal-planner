// Live data hooks for screens.
import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo } from 'react';
import { normalizeName } from '../domain/match';
import { toISODate } from '../domain/dates';
import { db } from './db';
import type { Id, Ingredient, Settings } from './schema';
import { withSettingsDefaults } from '../planner/defaults';

/** undefined while loading, null before first-run setup. */
export function useSettings(): Settings | null | undefined {
  return useLiveQuery(async () => {
    const v = (await db.settings.get('settings'))?.value;
    return v ? withSettingsDefaults(v) : null;
  });
}

export function useIngredients(): { list: Ingredient[]; byId: Map<Id, Ingredient> } | undefined {
  const list = useLiveQuery(() => db.ingredients.toArray());
  return useMemo(() => (list ? { list, byId: new Map(list.map((i) => [i.id, i])) } : undefined), [list]);
}

export const todayISO = () => toISODate(new Date());

/** Autocomplete: names and aliases that start with the words typed come first, then ones that contain them. */
export function searchIngredients(query: string, list: Ingredient[], limit = 6): Ingredient[] {
  const q = normalizeName(query);
  if (!q) return [];
  const scored: { ing: Ingredient; score: number }[] = [];
  for (const ing of list) {
    let best = Infinity;
    for (const [i, n] of [ing.name, ...ing.aliases].entries()) {
      const k = normalizeName(n);
      const s = k === q ? 0 : k.startsWith(q) ? 1 : k.split(' ').some((w) => w.startsWith(q)) ? 2 : k.includes(q) ? 3 : Infinity;
      best = Math.min(best, s + (i === 0 ? 0 : 0.5));
    }
    if (best < Infinity) scored.push({ ing, score: best });
  }
  return scored.sort((a, b) => a.score - b.score || a.ing.name.length - b.ing.name.length).slice(0, limit).map((x) => x.ing);
}
