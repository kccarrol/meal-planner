// Hand-written data for the planner spike (PLAN §9: ~20 recipes, 2 stores, a realistic pantry).
// Nutrition is approximate (USDA-style, per 100 g / 100 ml / 1 item). Prices are rough US estimates in cents.
// The real catalog and starter library arrive in M2a.
import type { Ingredient, InventoryLot, Nutrition, Price, Recipe, RecipeIngredient, Store } from '../data/schema';
import { buildIndex, resolveLine } from '../domain/match';

const n = (kcal: number, proteinG: number, carbG: number, fatG: number, sodiumMg = 0, addedSugarG = 0, fiberG = 0): Nutrition =>
  ({ kcal, proteinG, carbG, fatG, fiberG, sodiumMg, addedSugarG });

type I = Partial<Ingredient> & Pick<Ingredient, 'id' | 'name' | 'baseUnit' | 'nutrition'>;
const ing = (p: I): Ingredient => ({
  aliases: [], aisle: 'pantry', unitMap: {}, nova: 1, allergens: [], youngChildHazard: 'none',
  isProduce: false, shelfLifeDays: { pantry: 365 }, trackMode: 'quantity', catalogVersion: 0, userEdited: false, ...p
});
const spice = (id: string, name: string, tsp: number, extra: Partial<Ingredient> = {}) =>
  ing({ id, name, baseUnit: 'g', unitMap: { tsp, tbsp: tsp * 3 }, nutrition: n(300, 12, 50, 10, 100), trackMode: 'status', aisle: 'spices', shelfLifeDays: { spice: 730 }, ...extra });

export const SPIKE_INGREDIENTS: Ingredient[] = [
  // grains & bakery
  ing({ id: 'rice', name: 'long-grain rice', aliases: ['rice', 'white rice'], baseUnit: 'g', unitMap: { cup: 185 }, nutrition: n(365, 7.1, 80, 0.7, 5), shelfLifeDays: { pantry: 730 } }),
  ing({ id: 'pasta', name: 'pasta', aliases: ['penne', 'spaghetti', 'penne pasta'], baseUnit: 'g', nutrition: n(371, 13, 75, 1.5, 6), allergens: ['wheat'], shelfLifeDays: { pantry: 730 } }),
  ing({ id: 'oats', name: 'rolled oats', aliases: ['oats', 'oatmeal'], baseUnit: 'g', unitMap: { cup: 80 }, nutrition: n(379, 13, 68, 6.5, 6, 0, 10), shelfLifeDays: { pantry: 365 } }),
  ing({ id: 'bread', name: 'sandwich bread', aliases: ['bread', 'toast'], baseUnit: 'g', unitMap: { slice: 28 }, nutrition: n(265, 9, 49, 3.2, 490, 5), allergens: ['wheat'], nova: 4, aisle: 'bakery', shelfLifeDays: { pantry: 7, freezer: 90 } }),
  ing({ id: 'flourTortilla', name: 'flour tortillas', aliases: ['tortillas'], baseUnit: 'count', gramsPerCount: 45, nutrition: n(140, 3.7, 23, 3.6, 330, 1), allergens: ['wheat'], nova: 4, aisle: 'bakery', shelfLifeDays: { pantry: 14, fridge: 30 } }),
  ing({ id: 'cornTortilla', name: 'corn tortillas', baseUnit: 'count', gramsPerCount: 26, nutrition: n(57, 1.5, 12, 0.7, 3), aisle: 'bakery', shelfLifeDays: { pantry: 10, fridge: 30 } }),
  ing({ id: 'granola', name: 'granola', baseUnit: 'g', unitMap: { cup: 110 }, nutrition: n(471, 10, 64, 20, 30, 20, 7), nova: 4, shelfLifeDays: { pantry: 180 } }),
  // canned & dry
  ing({ id: 'blackBeans', name: 'black beans', baseUnit: 'g', unitMap: { can: 425 }, nutrition: n(91, 6, 16, 0.3, 240, 0, 6), nova: 3, shelfLifeDays: { pantry: 730 } }),
  ing({ id: 'chickpeas', name: 'chickpeas', aliases: ['garbanzo beans'], baseUnit: 'g', unitMap: { can: 425 }, nutrition: n(139, 7, 23, 2.6, 300, 0, 6), nova: 3, shelfLifeDays: { pantry: 730 } }),
  ing({ id: 'lentils', name: 'brown lentils', aliases: ['lentils'], baseUnit: 'g', unitMap: { cup: 192 }, nutrition: n(352, 25, 63, 1, 6, 0, 11), shelfLifeDays: { pantry: 730 } }),
  ing({ id: 'tomatoes', name: 'crushed tomatoes', aliases: ['canned tomatoes'], baseUnit: 'g', unitMap: { can: 794 }, nutrition: n(32, 1.6, 7, 0.3, 130, 0, 2), isProduce: true, nova: 3, shelfLifeDays: { pantry: 730 } }),
  ing({ id: 'salsa', name: 'salsa', baseUnit: 'g', unitMap: { cup: 260 }, nutrition: n(36, 1.5, 7, 0.2, 700, 1), nova: 3, shelfLifeDays: { pantry: 365, fridge: 14 } }),
  ing({ id: 'hummus', name: 'hummus', baseUnit: 'g', unitMap: { cup: 246 }, nutrition: n(166, 8, 14, 10, 380), allergens: ['sesame'], nova: 3, aisle: 'dairy', shelfLifeDays: { fridge: 10 } }),
  ing({ id: 'pb', name: 'peanut butter', baseUnit: 'g', unitMap: { tbsp: 16 }, nutrition: n(588, 25, 20, 50, 459, 9), allergens: ['peanut'], youngChildHazard: 'prepare', hazardNote: 'spread thinly', nova: 3 }),
  ing({ id: 'honey', name: 'honey', baseUnit: 'g', unitMap: { tbsp: 21, tsp: 7 }, nutrition: n(304, 0.3, 82, 0, 4, 82), youngChildHazard: 'avoid', avoidUnderAge: 1, shelfLifeDays: { pantry: 730 } }),
  // meat
  ing({ id: 'chicken', name: 'chicken thighs', baseUnit: 'g', nutrition: n(177, 20, 0, 10, 90), aisle: 'meat', shelfLifeDays: { fridge: 2, freezer: 180 } }),
  ing({ id: 'turkey', name: 'ground turkey', baseUnit: 'g', nutrition: n(150, 19, 0, 8, 70), aisle: 'meat', shelfLifeDays: { fridge: 2, freezer: 120 } }),
  // dairy & eggs
  ing({ id: 'egg', name: 'eggs', aliases: ['egg'], baseUnit: 'count', gramsPerCount: 50, nutrition: n(72, 6.3, 0.4, 4.8, 71), allergens: ['egg'], aisle: 'dairy', shelfLifeDays: { fridge: 35 } }),
  ing({ id: 'milk', name: 'whole milk', aliases: ['milk'], baseUnit: 'ml', unitMap: { cup: 240 }, nutrition: n(61, 3.2, 4.8, 3.3, 43), allergens: ['milk'], aisle: 'dairy', shelfLifeDays: { fridge: 10 } }),
  ing({ id: 'yogurt', name: 'plain yogurt', aliases: ['yogurt'], baseUnit: 'g', unitMap: { cup: 245 }, nutrition: n(61, 3.5, 4.7, 3.3, 46), allergens: ['milk'], aisle: 'dairy', shelfLifeDays: { fridge: 14 } }),
  ing({ id: 'cheddar', name: 'cheddar cheese', aliases: ['cheddar'], baseUnit: 'g', unitMap: { cup: 113 }, nutrition: n(403, 25, 1.3, 33, 620), allergens: ['milk'], nova: 3, aisle: 'dairy', shelfLifeDays: { fridge: 28 } }),
  ing({ id: 'mozzarella', name: 'mozzarella', baseUnit: 'g', unitMap: { cup: 113 }, nutrition: n(300, 22, 2.2, 22, 630), allergens: ['milk'], nova: 3, aisle: 'dairy', shelfLifeDays: { fridge: 21 } }),
  ing({ id: 'ricotta', name: 'ricotta', baseUnit: 'g', nutrition: n(174, 11, 3, 13, 84), allergens: ['milk'], aisle: 'dairy', shelfLifeDays: { fridge: 7 } }),
  ing({ id: 'parmesan', name: 'parmesan', baseUnit: 'g', unitMap: { cup: 100 }, nutrition: n(431, 38, 4, 29, 1529), allergens: ['milk'], nova: 3, aisle: 'dairy', shelfLifeDays: { fridge: 60 } }),
  ing({ id: 'butter', name: 'butter', baseUnit: 'g', unitMap: { tbsp: 14 }, nutrition: n(717, 0.9, 0.1, 81, 11), allergens: ['milk'], aisle: 'dairy', shelfLifeDays: { fridge: 60 } }),
  // produce
  ing({ id: 'banana', name: 'bananas', aliases: ['banana'], baseUnit: 'count', gramsPerCount: 118, nutrition: n(105, 1.3, 27, 0.4, 1), isProduce: true, aisle: 'produce', shelfLifeDays: { pantry: 6 } }),
  ing({ id: 'apple', name: 'apples', aliases: ['apple'], baseUnit: 'count', gramsPerCount: 182, nutrition: n(95, 0.5, 25, 0.3, 2), isProduce: true, youngChildHazard: 'prepare', hazardNote: 'thin slices, not chunks', aisle: 'produce', shelfLifeDays: { fridge: 30 } }),
  ing({ id: 'carrots', name: 'baby carrots', aliases: ['carrots'], baseUnit: 'g', unitMap: { cup: 128 }, nutrition: n(35, 0.6, 8, 0.1, 78), isProduce: true, youngChildHazard: 'prepare', hazardNote: 'steam or cut into thin sticks', aisle: 'produce', shelfLifeDays: { fridge: 21 } }),
  ing({ id: 'cucumber', name: 'cucumber', baseUnit: 'count', gramsPerCount: 300, nutrition: n(45, 2, 11, 0.3, 6), isProduce: true, aisle: 'produce', shelfLifeDays: { fridge: 7 } }),
  ing({ id: 'onion', name: 'onion', aliases: ['yellow onion'], baseUnit: 'count', gramsPerCount: 110, nutrition: n(44, 1.2, 10, 0.1, 4), isProduce: true, aisle: 'produce', shelfLifeDays: { pantry: 30 } }),
  ing({ id: 'garlic', name: 'garlic', baseUnit: 'count', unitMap: { clove: 1, head: 10 }, gramsPerCount: 3, nutrition: n(4.5, 0.2, 1, 0), isProduce: true, aisle: 'produce', shelfLifeDays: { pantry: 30 } }),
  ing({ id: 'potato', name: 'potatoes', aliases: ['potato'], baseUnit: 'g', nutrition: n(77, 2, 17, 0.1, 6), isProduce: true, isStarch: true, aisle: 'produce', shelfLifeDays: { pantry: 30 } }),
  ing({ id: 'spinach', name: 'baby spinach', aliases: ['spinach'], baseUnit: 'g', unitMap: { cup: 30 }, nutrition: n(23, 2.9, 3.6, 0.4, 79), isProduce: true, aisle: 'produce', shelfLifeDays: { fridge: 5 } }),
  ing({ id: 'pepper', name: 'bell pepper', aliases: ['red bell pepper'], baseUnit: 'count', gramsPerCount: 120, nutrition: n(31, 1, 7, 0.3, 4), isProduce: true, aisle: 'produce', shelfLifeDays: { fridge: 10 } }),
  ing({ id: 'broccoli', name: 'broccoli', baseUnit: 'g', nutrition: n(34, 2.8, 7, 0.4, 33), isProduce: true, aisle: 'produce', shelfLifeDays: { fridge: 6 } }),
  ing({ id: 'lime', name: 'lime', aliases: ['limes'], baseUnit: 'count', gramsPerCount: 67, nutrition: n(20, 0.5, 7, 0.1, 1), isProduce: false, aisle: 'produce', shelfLifeDays: { fridge: 21 } }),
  ing({ id: 'mixedVeg', name: 'frozen mixed vegetables', aliases: ['mixed vegetables'], baseUnit: 'g', unitMap: { cup: 135 }, nutrition: n(65, 3, 13, 0.5, 47), isProduce: true, aisle: 'frozen', shelfLifeDays: { freezer: 240 } }),
  ing({ id: 'peas', name: 'frozen peas', aliases: ['peas'], baseUnit: 'g', unitMap: { cup: 134 }, nutrition: n(77, 5.2, 13.6, 0.4, 108), isProduce: true, aisle: 'frozen', shelfLifeDays: { freezer: 240 } }),
  ing({ id: 'berries', name: 'frozen mixed berries', aliases: ['frozen berries', 'berries'], baseUnit: 'g', unitMap: { cup: 140 }, nutrition: n(50, 0.7, 12, 0.3, 1), isProduce: true, aisle: 'frozen', shelfLifeDays: { freezer: 240 } }),
  // oils & spices (status-tracked)
  ing({ id: 'oliveOil', name: 'olive oil', baseUnit: 'ml', nutrition: n(810, 0, 0, 92), trackMode: 'status', shelfLifeDays: { pantry: 540 } }),
  ing({ id: 'vegOil', name: 'vegetable oil', aliases: ['canola oil'], baseUnit: 'ml', nutrition: n(810, 0, 0, 92), trackMode: 'status', shelfLifeDays: { pantry: 540 } }),
  ing({ id: 'soy', name: 'soy sauce', baseUnit: 'ml', nutrition: n(53, 8, 5, 0.1, 5500), allergens: ['soy', 'wheat'], nova: 3, trackMode: 'status', shelfLifeDays: { pantry: 730 } }),
  spice('salt', 'salt', 6, { nutrition: n(0, 0, 0, 0, 38758), aliases: ['kosher salt'] }),
  spice('cumin', 'cumin', 2.1, { aliases: ['ground cumin'] }),
  spice('chili', 'chili powder', 2.7),
  spice('italian', 'italian seasoning', 1),
  spice('curry', 'curry powder', 2)
];

export const SPIKE_STORES: Store[] = [
  { id: 'discount', name: 'Discount Grocer', sortOrder: 0 },
  { id: 'market', name: 'Main St Market', sortOrder: 1 }
];

const LB = 453.59237, OZ = 28.349523125;
// [ingredient, store, packageQtyBase, cents]
const PRICE_ROWS: [string, string, number, number][] = [
  ['rice', 'discount', 2 * LB, 199], ['rice', 'discount', 5 * LB, 450], ['rice', 'market', 2 * LB, 249],
  ['pasta', 'discount', LB, 115], ['pasta', 'market', LB, 139],
  ['oats', 'discount', 18 * OZ, 289], ['oats', 'market', 42 * OZ, 399],
  ['bread', 'discount', 20 * OZ, 199], ['bread', 'market', 20 * OZ, 249],
  ['flourTortilla', 'discount', 10, 249], ['cornTortilla', 'discount', 30, 279],
  ['granola', 'discount', 16 * OZ, 349],
  ['blackBeans', 'discount', 425, 79], ['blackBeans', 'market', 425, 99],
  ['chickpeas', 'discount', 425, 89], ['lentils', 'discount', LB, 129],
  ['tomatoes', 'discount', 794, 129], ['tomatoes', 'market', 794, 159],
  ['salsa', 'discount', 16 * OZ, 229], ['hummus', 'discount', 10 * OZ, 279],
  ['pb', 'discount', 16 * OZ, 229], ['honey', 'discount', 12 * OZ, 399],
  ['chicken', 'discount', LB, 249], ['chicken', 'market', 5 * LB, 745],
  ['turkey', 'discount', LB, 449], ['turkey', 'market', LB, 429],
  ['egg', 'discount', 12, 249], ['egg', 'discount', 18, 349],
  ['milk', 'discount', 3785, 329], ['milk', 'discount', 1893, 219],
  ['yogurt', 'discount', 32 * OZ, 279], ['cheddar', 'discount', 8 * OZ, 229], ['cheddar', 'discount', 16 * OZ, 399],
  ['mozzarella', 'discount', 8 * OZ, 229], ['ricotta', 'discount', 15 * OZ, 349], ['parmesan', 'discount', 8 * OZ, 379],
  ['butter', 'discount', LB, 449],
  ['banana', 'discount', 1, 25], ['banana', 'market', 1, 22], ['apple', 'discount', 6, 399], ['apple', 'discount', 1, 89],
  ['carrots', 'discount', 2 * LB, 179], ['carrots', 'discount', LB, 119], ['cucumber', 'discount', 1, 69],
  ['onion', 'discount', 7, 249], ['onion', 'discount', 1, 79], ['garlic', 'discount', 10, 59],
  ['potato', 'discount', 5 * LB, 349], ['spinach', 'discount', 10 * OZ, 180], ['pepper', 'discount', 1, 99],
  ['broccoli', 'discount', LB, 179], ['lime', 'discount', 1, 33],
  ['mixedVeg', 'discount', 2 * LB, 249], ['mixedVeg', 'discount', 12 * OZ, 129], ['peas', 'discount', LB, 129],
  ['berries', 'discount', 3 * LB, 799], ['berries', 'discount', 12 * OZ, 299],
  ['oliveOil', 'discount', 500, 599], ['vegOil', 'discount', 1420, 349], ['soy', 'discount', 296, 199],
  ['salt', 'discount', 737, 99], ['cumin', 'discount', 50, 129], ['chili', 'discount', 70, 129],
  ['italian', 'discount', 20, 129], ['curry', 'discount', 50, 199]
];

export const SPIKE_PRICES: Price[] = PRICE_ROWS.map(([ingredientId, storeId, packageQtyBase, priceCents], i) => ({
  id: `p${i}`, ingredientId, storeId, packageQtyBase, priceCents, observedAt: '2026-11-28', source: 'seed-estimate'
}));

type R = Pick<Recipe, 'id' | 'title' | 'mealTypes' | 'servings' | 'activeMin' | 'totalMin'> & Partial<Recipe> & { lines: string[] };
const RECIPES: R[] = [
  // breakfast
  { id: 'yogurtBowl', title: 'Yogurt, banana & granola', mealTypes: ['breakfast'], servings: 2, activeMin: 5, totalMin: 5, lines: ['1 cup plain yogurt', '1 banana', '1/2 cup granola'] },
  { id: 'oatmeal', title: 'Oatmeal with berries', mealTypes: ['breakfast'], servings: 4, activeMin: 10, totalMin: 10, lines: ['2 cups rolled oats', '3 cups whole milk', '1 cup frozen berries', '1 tbsp honey'] },
  { id: 'eggsToast', title: 'Scrambled eggs, spinach & toast', mealTypes: ['breakfast'], servings: 2, activeMin: 10, totalMin: 10, lines: ['4 eggs', '4 slices bread', '1 tbsp butter', '1 cup baby spinach'] },
  { id: 'pbToast', title: 'Peanut butter banana toast', mealTypes: ['breakfast', 'snack'], servings: 2, activeMin: 5, totalMin: 5, lines: ['4 slices bread', '2 tbsp peanut butter', '1 banana'] },
  { id: 'burritoBfast', title: 'Egg & cheese breakfast burritos', mealTypes: ['breakfast'], servings: 4, activeMin: 15, totalMin: 15, freezable: true, lines: ['6 eggs', '4 flour tortillas', '1 cup shredded cheddar', '1/2 cup salsa'] },
  // lunch
  { id: 'pinwheels', title: 'Hummus pinwheels & cucumber', mealTypes: ['lunch'], servings: 2, activeMin: 10, totalMin: 10, packable: true, lines: ['2 flour tortillas', '1/2 cup hummus', '1 cup baby spinach', '1 cucumber'] },
  { id: 'quesadilla', title: 'Cheese quesadillas with peas', mealTypes: ['lunch'], servings: 2, activeMin: 10, totalMin: 10, packable: true, lines: ['2 flour tortillas', '1 cup shredded cheddar', '1 cup frozen peas'] },
  { id: 'pastaSalad', title: 'Pasta salad with peas & cheese', mealTypes: ['lunch'], servings: 4, activeMin: 15, totalMin: 20, packable: true, lines: ['8 oz pasta', '1 cup frozen peas', '1 cup cheddar, cubed', '1 bell pepper, diced', '2 tbsp olive oil'] },
  { id: 'beanBurrito', title: 'Bean & cheese burritos', mealTypes: ['lunch'], servings: 4, activeMin: 15, totalMin: 15, packable: true, freezable: true, lines: ['1 can black beans', '4 flour tortillas', '1 cup shredded cheddar', '1/2 cup salsa', '1 cup baby spinach'] },
  // dinner
  { id: 'sheetPan', title: 'Sheet-pan chicken, potatoes & carrots', mealTypes: ['dinner'], servings: 4, activeMin: 20, totalMin: 50, tags: ['protein:chicken'], lines: ['2 lb chicken thighs', '2 lb potatoes', '1 lb baby carrots', '2 tbsp olive oil', '1 tsp italian seasoning', '1 tsp salt'] },
  { id: 'chili', title: 'Big-pot black bean chili', mealTypes: ['dinner'], servings: 8, activeMin: 30, totalMin: 60, freezable: true, tags: ['protein:beans'], lines: ['1 lb ground turkey', '3 cans black beans', '1 can crushed tomatoes', '1 onion, diced', '3 cloves garlic', '2 tbsp chili powder', '1 tsp cumin', '1 cup frozen mixed vegetables'] },
  { id: 'friedRice', title: 'Veggie fried rice with egg', mealTypes: ['dinner'], servings: 4, activeMin: 20, totalMin: 25, tags: ['protein:egg'], lines: ['2 cups long-grain rice', '4 eggs', '3 cups frozen mixed vegetables', '3 tbsp soy sauce', '2 tbsp vegetable oil', '2 cloves garlic'] },
  { id: 'pastaBake', title: 'Spinach & ricotta pasta bake', mealTypes: ['dinner'], servings: 6, activeMin: 35, totalMin: 60, freezable: true, tags: ['protein:dairy'], lines: ['12 oz penne pasta', '10 oz baby spinach', '15 oz ricotta', '1 can crushed tomatoes', '1 1/2 cups mozzarella', '1/3 cup parmesan', '1 egg', '3 cloves garlic', '1 tbsp italian seasoning'] },
  { id: 'tacos', title: 'Black bean tacos', mealTypes: ['dinner'], servings: 4, activeMin: 25, totalMin: 25, tags: ['protein:beans'], lines: ['2 cans black beans', '8 corn tortillas', '1 cup salsa', '1 cup shredded cheddar', '1 lime', '1 tsp cumin', '2 cups baby spinach'] },
  { id: 'lentilSoup', title: 'Tomato lentil soup with toast', mealTypes: ['dinner', 'lunch'], servings: 6, activeMin: 25, totalMin: 50, freezable: true, tags: ['protein:lentils'], lines: ['1 1/2 cups brown lentils', '1 can crushed tomatoes', '1 onion', '2 cups baby carrots', '3 cloves garlic', '1 tsp cumin', '6 slices bread', '2 tbsp olive oil'] },
  { id: 'stirFry', title: 'Chicken & broccoli stir-fry with rice', mealTypes: ['dinner'], servings: 4, activeMin: 30, totalMin: 35, tags: ['protein:chicken'], lines: ['1.5 lb chicken thighs', '1 lb broccoli', '1 1/2 cups rice', '3 tbsp soy sauce', '1 tbsp vegetable oil', '2 cloves garlic'] },
  { id: 'spaghetti', title: 'Turkey spaghetti', mealTypes: ['dinner'], servings: 6, activeMin: 30, totalMin: 35, tags: ['protein:turkey'], lines: ['1 lb spaghetti', '1 lb ground turkey', '1 can crushed tomatoes', '1 onion', '2 cloves garlic', '1 tbsp italian seasoning', '1 bell pepper'] },
  { id: 'curry', title: 'Chickpea & potato curry with rice', mealTypes: ['dinner'], servings: 6, activeMin: 35, totalMin: 45, freezable: true, tags: ['protein:chickpeas'], lines: ['2 cans chickpeas', '1.5 lb potatoes', '1 can crushed tomatoes', '1 onion', '2 cups frozen peas', '1 tbsp curry powder', '2 tbsp vegetable oil', '2 cups rice'] },
  // snacks
  { id: 'appleCheese', title: 'Apple slices & cheese', mealTypes: ['snack'], servings: 2, activeMin: 5, totalMin: 5, packable: true, lines: ['1 apple', '2 oz cheddar'] },
  { id: 'carrotHummus', title: 'Carrots & hummus', mealTypes: ['snack'], servings: 2, activeMin: 5, totalMin: 5, packable: true, lines: ['1 cup baby carrots', '1/2 cup hummus'] },
  { id: 'bananaYogurt', title: 'Banana with yogurt dip', mealTypes: ['snack'], servings: 2, activeMin: 5, totalMin: 5, lines: ['1 banana', '1/2 cup plain yogurt'] }
];

export const SPIKE_RECIPES: Recipe[] = RECIPES.map(({ lines, ...r }) => ({
  steps: [], tags: [], packable: false, freezable: false, leftoverShelfLifeDays: 4, source: 'starter', ...r
}));

const index = buildIndex(SPIKE_INGREDIENTS);
export const SPIKE_UNRESOLVED: { recipeId: string; line: string; issue: string }[] = [];
export const SPIKE_RECIPE_INGREDIENTS: RecipeIngredient[] = RECIPES.flatMap((r) =>
  r.lines.map((raw, i) => {
    const res = resolveLine(raw, index);
    if (res.issue) SPIKE_UNRESOLVED.push({ recipeId: r.id, line: raw, issue: res.issue });
    return {
      id: `${r.id}-${i}`, recipeId: r.id, ingredientId: res.ingredient && res.issue !== 'unmatched' ? res.ingredient.id : null,
      rawText: raw, qtyBase: res.qtyBase, optional: res.parsed.optional
    };
  })
);

/** Pantry on Saturday Dec 5 2026: staples, plus spinach (use by Tue) and ricotta (use by Wed) to use up. */
export function spikeInventory(): InventoryLot[] {
  const lot = (ingredientId: string, qtyBase: number, expiresAt: string, extra: Partial<InventoryLot> = {}): InventoryLot => ({
    id: `lot-${ingredientId}`, ingredientId, qtyBase, location: 'pantry', addedAt: '2026-11-28', expiresAt,
    expiryEstimated: true, frozen: false, ...extra
  });
  return [
    lot('rice', 1500, '2027-09-01'), lot('pasta', 454, '2027-09-01'), lot('oats', 400, '2027-05-01'),
    lot('tomatoes', 794, '2028-01-01'), lot('peas', 300, '2027-05-01', { location: 'freezer' }),
    lot('egg', 6, '2026-12-28', { location: 'fridge' }), lot('butter', 200, '2027-01-20', { location: 'fridge' }),
    lot('cheddar', 200, '2027-01-02', { location: 'fridge' }), lot('garlic', 6, '2026-12-25'),
    lot('spinach', 200, '2026-12-08', { location: 'fridge', valueCents: 130 }),
    lot('ricotta', 425, '2026-12-09', { location: 'fridge', valueCents: 349 }),
    lot('milk', 1000, '2026-12-09', { location: 'fridge' }),
    ...['oliveOil', 'vegOil', 'salt', 'cumin', 'italian', 'soy'].map((id) => lot(id, 0, '2028-01-01', { status: 'have' as const })),
    lot('chili', 0, '2028-01-01', { status: 'low' })
  ];
}
