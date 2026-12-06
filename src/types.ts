export type Meal = 'breakfast' | 'lunch' | 'dinner' | 'snack';
export const MEALS: Meal[] = ['breakfast', 'lunch', 'dinner', 'snack'];
export const MEAL_LABEL: Record<Meal, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snack' };

export interface Recipe {
  id: string;
  title: string;
  meals: Meal[];
  servings: number;
  minutes?: number;
  /** Ingredient lines as written: "1 1/2 cups rolled oats". */
  ingredients: string[];
  steps: string[];
  favorite?: boolean;
}
export type NewRecipe = Omit<Recipe, 'id'>;

export interface PantryItem { id: string; name: string; }

export interface PlanSlot {
  day: number;              // 0 = the plan's first day
  meal: Meal;
  recipeId: string | null;  // null: nothing fits (or the slot was cleared)
  kept: boolean;            // shuffles leave it alone
}

export interface Plan { id: 'current'; start: string; days: number; slots: PlanSlot[]; }

/** Something added to the shopping list by hand. */
export interface ShopExtra { id: string; name: string; }

export interface Settings {
  people: number;
  meals: Meal[];
  /** Words to keep out of the plan, e.g. "peanut", "mushroom". */
  avoid: string[];
}

export const DEFAULT_SETTINGS: Settings = { people: 4, meals: ['breakfast', 'lunch', 'dinner'], avoid: [] };
