// The planner's inputs and outputs (PLAN §4).
import type {
  Cents, Group, ISODate, Ingredient, InventoryLot, LunchMode, MealType, Price, Rating, Recipe, RecipeIngredient, Settings, Store, WeekPrefs
} from '../data/schema';
import type { Person } from '../domain/portions';

/** One-off change to a day's lunches (PLAN §4.7), e.g. daycare closed: the toddler eats lunch at home. */
export type LunchOverride = { group: Group; mode: LunchMode | 'none' }[];

export interface PlannerInput {
  startDate: ISODate;                 // shopping day; the plan runs 7 days from here (fewer when week.days says so)
  seed: number;
  settings: Settings;
  ingredients: Ingredient[];
  recipes: Recipe[];
  recipeIngredients: RecipeIngredient[];
  inventory: InventoryLot[];
  prices: Price[];
  stores: Store[];
  ratings: Rating[];
  locked?: Record<string, Option>;    // slot key → kept meal ("Keep this")
  /** Vegetables and fruit the household chose for "or any …" lines: slot key → line id → ingredient id. */
  chosenSwaps?: Record<string, Record<string, string>>;
  lunchOverrides?: Record<ISODate, LunchOverride>;
  /** This week's answers (PLAN-25): who's away, guests, meals off, nights out. */
  week?: WeekPrefs;
  lastWeekDinners?: string[];         // recipe ids
  /** Replan from this date (PLAN-15): earlier days are already eaten and aren't planned again. */
  fromDate?: ISODate;
  /** Slots already eaten or decided on the replan day, left out of the new plan. */
  skipSlots?: string[];
  timeBudgetMs?: number;              // default 2000
  now?: () => number;                 // injectable clock for tests
}

export type Option =
  | { type: 'recipe'; recipeId: string }
  | { type: 'leftover'; fromSlot: string }
  /** Food already cooked before a replan (PLAN-15): eaten from the fridge, nothing to buy. */
  | { type: 'cooked'; recipeId: string; madeOn: ISODate; mealId?: string };

export interface SlotDef {
  key: string;            // e.g. "3:dinner", "4:lunch:kids"
  day: number;            // 0 = shopping day
  date: ISODate;
  mealType: MealType;
  group: Group;
  people: Person[];
  daycare: boolean;       // packed, nut-free, toddler-safe, no reheating
  packed?: boolean;       // packed lunch (packable recipes only)
  smoothie?: boolean;     // the daily smoothie (a snack-type slot after breakfast, fixed portion)
  capMin?: number;        // active-time cap
  order: number;          // chronological order within the week
}

export interface Side { ingredientId: string; name: string; qtyBase: number }

/** An "or any vegetable/fruit" line filled for a cooked meal: amount for the recipe as written (its full servings). */
export interface LineSwap { lineId: string; ingredientId: string; name: string; qtyBase: number; chosen?: boolean }

export interface PlannedSlot {
  slot: SlotDef;
  option: Option;
  recipeId: string;
  servings: number;                    // servings eaten at this meal (a cooked dinner's leftovers are counted where they're eaten)
  portions: { personId: string; servings: number }[];
  side?: Side;                         // staple side that tops the meal up (fruit, yogurt, milk, bread)
  swaps?: LineSwap[];                  // the vegetable or fruit picked for the recipe's flexible lines (meals cooked here)
  prepNotes: string[];                 // for young children: "Grapes: quarter lengthwise", spicy food set aside
  explanation: string;
}

export interface ShoppingLine {
  ingredientId: string;
  storeId: string;
  qtyBase: number;
  packages: { priceId: string; qtyBase: number; count: number; priceCents: Cents }[];
  cashCents: Cents;
}

/** A hard rule the plan breaks, in plain words. `rule` groups them for the UI. */
export interface Violation {
  rule: 'noOption' | 'calories' | 'produce' | 'dinnerRepeat' | 'houseRule' | 'leftover' | 'keeps' | 'noPrice';
  message: string;
  slotKey?: string;
}

export interface PersonDay {
  day: number; personId: string;
  kcal: number; kcalRef: number; sodiumMg: number; produceServings: number; score: number;
}

export interface Evaluation {
  score: number;
  cashCents: number;
  trueCostCents: number;
  pantryUsedCents: number;          // drawdown cost (part of true cost)
  pantryValueUsedCents: number;     // full value of owned food used ("used $X of food you had")
  creditCents: number;
  wastePenaltyCents: number;
  healthPenaltyCents: number;
  varietyCents: number;
  dayScores: number[];
  personDays: PersonDay[];
  violations: Violation[];
  warnings: string[];               // soft issues shown to the user, e.g. a pre-shopping top-up
  shopping: ShoppingLine[];
  usedExpiring: Map<string, string[]>; // slot key → owned ingredient names expiring during the plan
  vegSides: Map<string, number>;       // dinner slot key → grams of frozen-veg side added (house rule)
  sides: Map<string, Side>;            // slot key → staple side
  swaps: Map<string, LineSwap[]>;      // cook slot key → vegetable or fruit picked for each flexible line
  portions: Map<string, Map<string, number>>; // slot key → person → servings eaten (snacks sized to close the day)
}

export interface PlanResult {
  ok: boolean;
  meals: PlannedSlot[];
  evaluation: Evaluation;
  iterations: number;
  elapsedMs: number;
  firstPlanMs: number;                // time to the first complete plan (the part a slow phone can't skip)
}
