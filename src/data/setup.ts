// First-run setup (PLAN §5 "First run", DESIGN §1a rule 8): who's eating → allergies & foods to avoid →
// shopping → what you have. Saves settings, the first store and a starting pantry in one transaction.
import type { Allergen, Id, Ingredient, InventoryLot, ISODate, PackageSize, Settings, Weekday } from './schema';
import { defaultSettings } from '../planner/defaults';
import type { MealPlannerDB } from './db';
import { defaultLocation, makeLot } from './inventory';

export interface SetupAnswers {
  adults: { breastfeeding: boolean }[];
  kids: { ageYears: number; includeInPlans: boolean }[];
  daycareLunches: boolean;            // a child takes a packed lunch to daycare on weekdays
  allergies: Allergen[];
  avoidIngredientIds: Id[];
  storeName: string;
  shoppingDay: Weekday;
  shoppingTime: 'morning' | 'afternoon';
  have: Id[];                         // ingredients ticked on "What do you already have?"
}

export const ALLERGEN_LABEL: Record<Allergen, string> = {
  peanut: 'Peanuts', treeNut: 'Tree nuts', milk: 'Milk', egg: 'Eggs', wheat: 'Wheat / gluten',
  soy: 'Soy', fish: 'Fish', shellfish: 'Shellfish', sesame: 'Sesame'
};

/** Chips on the last setup step: common things most kitchens already hold. */
export const HAVE_GROUPS: { title: string; ids: Id[] }[] = [
  { title: 'Pantry staples', ids: ['rice', 'penne', 'spaghetti', 'oats', 'flour', 'sugar', 'brownSugar', 'oliveOil', 'vegOil', 'peanutButter', 'blackBeans', 'dicedTomatoes', 'chickenBroth', 'bread', 'honey', 'soySauce'] },
  { title: 'Spices', ids: ['salt', 'pepper', 'garlicPowder', 'onionPowder', 'cumin', 'chiliPowder', 'paprika', 'oregano', 'italianSeasoning', 'cinnamon', 'curryPowder', 'bakingPowder', 'bakingSoda', 'vanilla'] },
  { title: 'Fridge & freezer', ids: ['egg', 'wholeMilk', 'butter', 'cheddar', 'yogurt', 'mayo', 'ketchup', 'peas', 'frozenCorn', 'mixedVeg', 'frozenBerries', 'frozenBroccoli'] },
  { title: 'Fruit & vegetables', ids: ['onion', 'garlic', 'potato', 'carrot', 'banana', 'apple', 'lemon'] }
];

export const DEFAULT_ANSWERS: SetupAnswers = {
  adults: [{ breastfeeding: false }, { breastfeeding: false }],
  kids: [], daycareLunches: false, allergies: [], avoidIngredientIds: [],
  storeName: '', shoppingDay: 'sat', shoppingTime: 'morning', have: []
};

export function settingsFromAnswers(a: SetupAnswers): Settings {
  const s = defaultSettings();
  s.adults = a.adults.map((x, i) => ({ id: `adult${i + 1}`, name: `Adult ${i + 1}`, kcalRef: 2400, breastfeeding: x.breastfeeding }));
  s.kids = a.kids.map((k, i) => ({ id: `kid${i + 1}`, name: `Child ${i + 1}`, ageYears: k.ageYears, includeInPlans: k.includeInPlans }));
  const daycare = a.daycareLunches && a.kids.some((k) => k.includeInPlans);
  const home = [{ group: 'all' as const, mode: 'home' as const }];
  const weekday = daycare ? [{ group: 'adults' as const, mode: 'home' as const }, { group: 'kids' as const, mode: 'daycare' as const }] : home;
  s.lunchSchedule = { sat: home, sun: home, mon: weekday, tue: weekday, wed: weekday, thu: weekday, fri: weekday };
  s.allergies = [...a.allergies];
  s.excludedIngredientIds = [...a.avoidIngredientIds];
  s.shoppingDay = a.shoppingDay;
  s.shoppingTime = a.shoppingTime;
  return s;
}

/** Starting lots for ticked items: one typical package each (the smallest), expiry estimated from today. */
export function lotsFromHave(ids: Id[], byId: Map<Id, Ingredient>, packages: PackageSize[], today: ISODate): InventoryLot[] {
  return ids.flatMap((id) => {
    const ing = byId.get(id);
    if (!ing) return [];
    const sizes = packages.filter((p) => p.ingredientId === id).map((p) => p.qtyBase).sort((a, b) => a - b);
    return [makeLot({ ingredient: ing, qtyBase: sizes[0] ?? 0, location: defaultLocation(ing), addedAt: today })];
  });
}

export async function completeSetup(db: MealPlannerDB, a: SetupAnswers, today: ISODate): Promise<void> {
  const settings = { ...settingsFromAnswers(a), setupCompletedAt: today };
  await db.transaction('rw', [db.settings, db.stores, db.inventoryLots, db.ingredients, db.packageSizes], async () => {
    const ingredients = await db.ingredients.bulkGet(a.have);
    const byId = new Map(ingredients.filter((i): i is Ingredient => !!i).map((i) => [i.id, i]));
    const packages = await db.packageSizes.where('ingredientId').anyOf(a.have).toArray();
    await db.stores.put({ id: 'store1', name: a.storeName.trim() || 'My store', sortOrder: 0 });
    await db.inventoryLots.bulkAdd(lotsFromHave(a.have, byId, packages, today));
    await db.settings.put({ key: 'settings', value: settings });
  });
}
