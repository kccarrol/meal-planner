// Meal Planner — data schema (design phase, v1).
// Source of truth for the data model (DESIGN.md §6).
// Conventions: money = integer cents; quantities = base units (g | ml | count);
// dates = ISO 'YYYY-MM-DD' strings (local, no time zone); ids = string UUIDs.

export type Cents = number;
export type ISODate = string;
export type Id = string;

export type BaseUnit = 'g' | 'ml' | 'count';
export type Location = 'pantry' | 'fridge' | 'freezer' | 'spice';
export type Allergen = 'peanut' | 'treeNut' | 'milk' | 'egg' | 'wheat' | 'soy' | 'fish' | 'shellfish' | 'sesame';
/** A recipe line that isn't tied to the dish: the planner picks the vegetable or fruit for the week. */
export type SwapGroup = 'veg' | 'fruit';
export type AisleCategory = 'produce' | 'dairy' | 'meat' | 'bakery' | 'pantry' | 'frozen' | 'spices' | 'other';

// ---------- Catalog ----------
export interface Nutrition {        // per 100 g / 100 ml / 1 count
  kcal: number; proteinG: number; carbG: number; fatG: number; fiberG: number;
  sodiumMg: number; addedSugarG: number;
}

export interface Ingredient {
  id: Id;
  name: string;
  aliases: string[];                 // grows from receipt / import corrections
  aisle: AisleCategory;
  baseUnit: BaseUnit;
  unitMap: Record<string, number>;   // display unit -> base units, e.g. { cup: 185, can: 425 }
  nutrition: Nutrition;
  nova: 1 | 2 | 3 | 4;
  allergens: Allergen[];
  youngChildHazard: 'none' | 'prepare' | 'avoid';
  hazardNote?: string;               // e.g. "quarter grapes lengthwise"
  avoidUnderAge?: number;            // e.g. honey: 1
  isProduce: boolean;                // counts toward fruit/veg servings
  isStarch?: boolean;                // potatoes etc. (not counted as veg)
  isJuice?: boolean;                 // juice counts as at most 1 produce serving a day
  gramsPerCount?: number;            // count-tracked items: edible grams in one (banana ≈ 118)
  /** In the pool the planner picks from for a recipe line marked "or any vegetable" / "or any fruit". */
  swapGroup?: SwapGroup;
  shelfLifeDays: Partial<Record<Location, number>>;
  trackMode: 'quantity' | 'status';
  catalogVersion: number;
  userEdited: boolean;               // catalog updates skip edited rows
}

export interface PackageSize { id: Id; ingredientId: Id; storeId?: Id; qtyBase: number; label: string; }

/** A scanned product the household confirmed (M8): next time its barcode is known at once, even offline. */
export interface Product {
  barcode: string;
  ingredientId: Id;
  name?: string;
  brand?: string;
  packageQtyBase: number;            // one package, in the ingredient's base unit
  size?: { qty: number; unit: string };  // one package as the person entered it ("1 gallon")
  allergens?: Allergen[];            // what the label says it contains
  allergenTraces: Allergen[];        // "may contain"
}

// ---------- Inventory ----------
export interface InventoryLot {
  id: Id;
  ingredientId: Id;
  qtyBase: number;                   // ignored when ingredient.trackMode === 'status'
  status?: 'have' | 'low' | 'out';
  location: Location;
  addedAt: ISODate;
  expiresAt: ISODate;
  expiryEstimated: boolean;
  leftoverOfMealId?: Id;             // set for cooked leftovers
  frozen: boolean;
  valueCents?: Cents;                // price paid (for drawdown / waste valuation)
  barcode?: string;                  // the product it came from, when scanned (its "may contain" warnings)
}

// ---------- Stores & prices ----------
export interface Store { id: Id; name: string; sortOrder: number; aisleOrder?: AisleCategory[]; }

export interface Price {
  id: Id; ingredientId: Id; storeId?: Id;
  priceCents: Cents; packageQtyBase: number;
  observedAt: ISODate;
  source: 'seed-estimate' | 'manual' | 'receipt' | 'checkoff';
}

// ---------- Recipes ----------
export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack';

export interface Recipe {
  id: Id;
  title: string;
  mealTypes: MealType[];
  servings: number;
  activeMin: number; totalMin: number;
  steps: string[];
  tags: string[];                    // 'spicy', 'mild', cuisine, protein, …
  cuisine?: 'american' | 'mexican' | 'asian' | 'italian-med' | 'other';
  packable: boolean;
  freezable: boolean;
  leftoverShelfLifeDays: number;     // default 4
  toddlerPrepNote?: string;
  source: 'starter' | 'user' | 'import';
  starterId?: string; starterVersion?: number;
  sourceUrl?: string;
  nutritionOverride?: Nutrition;     // per serving, if supplied
  deletedAt?: ISODate;               // a deleted starter recipe: kept so library updates don't bring it back, never planned, restorable
}

export interface RecipeIngredient {
  id: Id; recipeId: Id;
  ingredientId: Id | null;           // null = unmatched → recipe is allergen-UNVERIFIED
  rawText: string;
  qtyBase: number;
  optional: boolean;
  note?: string;
  /** "12 oz frozen broccoli, or any vegetable": the ingredient is the default; the planner may use another from the pool. */
  swap?: SwapGroup;
}

export interface Rating { recipeId: Id; rating: 'fav' | 'neutral' | 'dislike'; cookedCount: number; lastCookedAt?: ISODate; }

// Derived, never stored (computed from RecipeIngredient + Ingredient):
export interface RecipeFacts {
  allergens: Allergen[];
  verified: boolean;                 // every line matched
  nutFree: boolean;                  // verified && no peanut/treeNut
  hazards: { ingredientId: Id; level: 'prepare' | 'avoid'; note?: string }[];
  perServing: Nutrition;
  produceServingsPerServing: number;
  nova4KcalPerServing: number;       // kcal from ultra-processed (NOVA 4) ingredients
}

// ---------- Household & settings ----------
export interface Adult { id: Id; name?: string; kcalRef: number; breastfeeding: boolean; }
export interface Child { id: Id; name?: string; ageYears: number; includeInPlans: boolean; }
export type Group = 'all' | 'adults' | 'kids';
export type LunchMode = 'home' | 'packed' | 'daycare';
export type Weekday = 'sat' | 'sun' | 'mon' | 'tue' | 'wed' | 'thu' | 'fri';

/** The household's own planning rules (Settings › House rules). */
export interface HouseRules {
  /** At most this many cooked meals a week use the ingredient (e.g. canned tuna: 1). Leftover reheats don't count. */
  ingredientWeeklyCaps: { ingredientId: Id; maxMealsPerWeek: number }[];
  /** At most this many different lunch and dinner recipes a week share one protein tag; 0 turns it off. Kept meals don't count. */
  proteinMaxDishesPerWeek: number;
  /** Dinners without much vegetable get a frozen-vegetable side, added to the shopping list. */
  vegWithEveryDinner: boolean;
  /** Prefer one quick weeknight dinner (≤ easyNightMaxMin active minutes) each week. */
  easyNightPerWeek: boolean;
}

export interface Settings {
  adults: Adult[];
  kids: Child[];
  lunchSchedule: Record<Weekday, { group: Group; mode: LunchMode }[]>;
  shoppingDay: Weekday; shoppingTime: 'morning' | 'afternoon';
  allergies: Allergen[]; diets: string[]; excludedIngredientIds: Id[];
  healthWeightCentsPerDay: Cents;          // 150
  pantryCarryoverFactor: number;           // 0.8 (0 = cash-tight week)
  keepsDaysThreshold: number;              // 4
  wasteAversion: number;                   // 0.5
  calorieBand: [number, number];           // [0.85, 1.15]
  produceFloorPerPerson: number;           // 2
  secondStoreMinSavingsCents: Cents;       // 500
  caps: { weeknightDinnerMin: number; weekdayBreakfastMin: number; daycareLunchMin: number }; // 45 / 15 / 15
  variety: {
    dinnerMaxPerWeek: number; breakfastMaxPerWeek: number; daycareLunchMaxPerWeek: number;  // 2 / 5 / 3
    extraRepeatPenaltyCents: { dinner: Cents; breakfast: Cents; daycareLunch: Cents };     // 200 / 25 / 75
    consecutiveProteinPenaltyCents: Cents; lastWeekDinnerPenaltyCents: Cents;              // 50 / 50
    favoriteBonusCents: Cents; favoriteMaxUsesPerWeek: number;                              // 50 / 2
    snackMaxPerWeek: number; snackRepeatPenaltyCents: Cents;                                 // 4 / 25
    sameDayRepeatPenaltyCents: Cents; backToBackDinnerPenaltyCents: Cents;                   // 100 / 100
    /** A dish may appear this many times a week (any meal, leftovers included) before each extra time costs more. */
    recipeAppearancesFree: number; recipeAppearancePenaltyCents: Cents;                      // 4 / 50
  };
  expiringSoonDays: number;                // 3
  snackRecipesPerWeek: number;             // 2
  houseRules: HouseRules;
  /** Off: cooked food stays in the fridge and is eaten that week; only raw food is frozen. */
  freezeCookedMeals: boolean;              // false
  /** A smoothie every morning from recipes tagged 'smoothie' (freezer packs made on prep day). */
  dailySmoothie: boolean;                  // false
  importHelperUrl?: string;
  lastBackupAt?: ISODate;
  setupCompletedAt?: ISODate;              // first-run setup finished (the first backup reminder counts from here)
}

// ---------- Plans ----------
/**
 * This week's answers from the "Plan a week" walkthrough (PLAN-25). Kept with the plan, so swapping, shuffling and
 * re-planning later in the week keep honoring them. Missing = the household's usual week.
 */
export interface WeekPrefs {
  /** Household members away this week: no planned meals for them. */
  away?: Id[];
  /** Extra adults eating every planned meal (visiting family). */
  guests?: number;
  /** Meals not planned at all this week (e.g. breakfast is on your own). */
  mealsOff?: MealType[];
  /** Eating out or not cooking: no dinner planned on these dates. */
  noDinner?: ISODate[];
  /** How many days the plan covers, from shopping day (2–14). Missing = a week. */
  days?: number;
}

export interface MealPlan {
  id: Id;
  startDate: ISODate; shoppingDate: ISODate;
  status: 'draft' | 'active' | 'done';
  seed: number;
  /** One-off lunch changes for this week (PLAN-22), e.g. daycare closed on a date. */
  overrides: Record<ISODate, { group: Group; mode: LunchMode | 'none' }[]>;
  totals?: PlanTotals;
  /** "Tight week" (PLAN-24): lowest cash at the till, ignoring long-term savings from bigger packs. */
  tightWeek?: boolean;
  /** This week's answers from the walkthrough (who's eating, meals off, nights out). */
  week?: WeekPrefs;
  warnings?: string[];
  /** Rules the plan breaks, in plain words (PLAN-16). Empty when every hard rule holds. */
  blockingRules?: string[];
  createdAt?: string;                      // ISO date-time
  doneShoppingAt?: ISODate;
  replannedAt?: ISODate;
}

/** One flexible recipe line, filled for this meal: the ingredient and how much of it (base units, the whole batch). */
export interface LineSwap {
  lineId: Id; ingredientId: Id; qtyBase: number;
  /** Picked by the household on the meal sheet (kept through re-planning), not by the planner. */
  chosen?: boolean;
}

export interface PlanTotals {
  cashCents: Cents; trueCostCents: Cents;
  pantryUsedCents: Cents;                  // full value of owned food used (shown to the user)
  creditCents: Cents; wastePenaltyCents: Cents; healthPenaltyCents: Cents;
  healthAvg: number; score: number;
}

export interface PlannedMeal {
  id: Id; planId: Id;
  slotKey: string;                         // the planner's slot, e.g. "3:dinner", "4:lunch:kids", "2:smoothie"
  date: ISODate; slot: MealType; group: Group;
  smoothie?: boolean; daycare?: boolean; packed?: boolean;
  kind: 'recipe' | 'leftover' | 'stapleSnack';
  recipeId?: Id; leftoverOfMealId?: Id; stapleIngredientId?: Id;
  servings: number;                        // servings eaten at this meal (all portions)
  portions: { personId: Id; servings: number }[];
  side?: { ingredientId: Id; qtyBase: number };
  vegSideGrams?: number;                   // frozen-veg side (house rule: a vegetable with every dinner)
  /** The vegetable or fruit picked for each "or any vegetable/fruit" line of the recipe (the meal it's cooked at). */
  swaps?: LineSwap[];
  prepNotes?: string[];                    // for young children
  locked: boolean;
  /** planned → cooked (ticked or confirmed), skipped ("Didn't make it"), ateOut, or unknown (its day passed: assumed made). */
  outcome: 'planned' | 'cooked' | 'skipped' | 'ateOut' | 'unknown';
  outcomeAt?: ISODate;
  madeFraction?: number;                   // "Made half": 0.5 (cooked or unknown only)
  /** What making it took from the pantry, so a changed outcome can put it back. */
  deducted?: { lotId: Id; qtyBase: number }[];
  explanation: string;                     // "uses spinach expiring Tue · 20 min · with bananas on the side"
}

export interface ShoppingItem {
  id: Id; planId: Id;
  ingredientId?: Id; freeText?: string;
  storeId: Id;
  qtyBase: number;                         // what the plan needs
  packages: { priceId: Id; qtyBase: number; count: number; priceCents: Cents }[];
  estCents: Cents;
  state: 'open' | 'bought' | 'notBought';
  boughtStoreId?: Id; actualCents?: Cents;
  isExtra: boolean;
  lotId?: Id;                              // the pantry item a check-off added, so unchecking takes it out again
}

export interface Meta { schemaVersion: number; catalogVersion: number; starterLibraryVersion: number; }

// ---------- Dexie store definitions (indexes) ----------
export const DEXIE_SCHEMA_V1 = {
  ingredients: 'id, name, *aliases, aisle',
  packageSizes: 'id, ingredientId, storeId',
  products: 'barcode, ingredientId',
  inventoryLots: 'id, ingredientId, location, expiresAt, leftoverOfMealId',
  stores: 'id, sortOrder',
  prices: 'id, [ingredientId+storeId], observedAt',
  recipes: 'id, title, *mealTypes, source, starterId',
  recipeIngredients: 'id, recipeId, ingredientId',
  ratings: 'recipeId',
  mealPlans: 'id, startDate, status',
  plannedMeals: 'id, planId, [planId+date], recipeId',
  shoppingItems: 'id, planId, storeId',
  settings: 'key',
  meta: 'key'
} as const;
