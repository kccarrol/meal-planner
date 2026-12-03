// Saving settings changes made in the Settings screen.
import { withSettingsDefaults } from '../planner/defaults';
import type { MealPlannerDB } from './db';
import type { HouseRules, Settings } from './schema';

/** Applies a change to the saved settings in one transaction. Does nothing before first-run setup. */
export async function updateSettings(db: MealPlannerDB, change: (s: Settings) => Settings): Promise<void> {
  await db.transaction('rw', db.settings, async () => {
    const row = await db.settings.get('settings');
    if (!row) return;
    await db.settings.put({ key: 'settings', value: change(withSettingsDefaults(row.value)) });
  });
}

export const updateHouseRules = (db: MealPlannerDB, change: Partial<HouseRules>) =>
  updateSettings(db, (s) => ({ ...s, houseRules: { ...s.houseRules, ...change } }));

/** Turns a weekly cap on one ingredient on (at `max` meals) or off. */
export function withIngredientCap(rules: HouseRules, ingredientId: string, max: number | null): HouseRules {
  const rest = rules.ingredientWeeklyCaps.filter((c) => c.ingredientId !== ingredientId);
  return { ...rules, ingredientWeeklyCaps: max === null ? rest : [...rest, { ingredientId, maxMealsPerWeek: max }] };
}
