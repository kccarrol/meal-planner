import { afterEach, describe, expect, it } from 'vitest';
import { defaultSettings } from '../planner/defaults';
import { MealPlannerDB } from './db';
import type { Settings } from './schema';
import { updateHouseRules, updateSettings, withIngredientCap } from './settings';

let n = 0;
const opened: MealPlannerDB[] = [];
const fresh = () => { const d = new MealPlannerDB(`settings-${Date.now()}-${n++}`); opened.push(d); return d; };
afterEach(async () => { for (const d of opened.splice(0)) await d.delete(); });

describe('settings updates', () => {
  it('does nothing before setup', async () => {
    const d = fresh();
    await updateSettings(d, (s) => ({ ...s, freezeCookedMeals: true }));
    expect(await d.settings.get('settings')).toBeUndefined();
  });

  it('fills in missing house rules, then applies the change', async () => {
    const d = fresh();
    const old = defaultSettings() as Partial<Settings>;
    delete old.houseRules;
    delete old.freezeCookedMeals;
    await d.settings.put({ key: 'settings', value: old as Settings });
    await updateHouseRules(d, { vegWithEveryDinner: false });
    const s = (await d.settings.get('settings'))!.value;
    expect(s.houseRules.vegWithEveryDinner).toBe(false);
    expect(s.houseRules.ingredientWeeklyCaps).toEqual([{ ingredientId: 'tuna', maxMealsPerWeek: 1 }]);
    expect(s.freezeCookedMeals).toBe(false);
  });

  it('turns an ingredient cap on and off without touching others', () => {
    const r = { ...defaultSettings().houseRules, ingredientWeeklyCaps: [{ ingredientId: 'tuna', maxMealsPerWeek: 1 }, { ingredientId: 'hotDogs', maxMealsPerWeek: 2 }] };
    expect(withIngredientCap(r, 'tuna', null).ingredientWeeklyCaps).toEqual([{ ingredientId: 'hotDogs', maxMealsPerWeek: 2 }]);
    expect(withIngredientCap(withIngredientCap(r, 'tuna', null), 'tuna', 1).ingredientWeeklyCaps).toHaveLength(2);
  });
});
