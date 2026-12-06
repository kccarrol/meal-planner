// Pantry groupings: the list is split by where food is kept (fridge, freezer, cupboard, spices),
// then by kind of food inside each place (vegetables, dairy, rice & pasta, oils, ...).
// Catalog foods are placed by id; foods the household adds themselves fall back on their aisle.
import type { Ingredient, Location } from '../data/schema';

export type FoodGroup =
  | 'veg' | 'fruit' | 'meat' | 'dairy' | 'bread' | 'drinks' | 'ready'
  | 'grains' | 'beans' | 'canned' | 'snacks' | 'nuts' | 'baking' | 'oils' | 'sauces' | 'spices' | 'other';

/** Display order inside a storage place. */
export const FOOD_GROUPS: FoodGroup[] = [
  'veg', 'fruit', 'meat', 'dairy', 'bread', 'drinks', 'ready',
  'grains', 'beans', 'canned', 'snacks', 'nuts', 'baking', 'oils', 'sauces', 'spices', 'other'
];

export const FOOD_GROUP_LABEL: Record<FoodGroup, string> = {
  veg: 'Vegetables & herbs', fruit: 'Fruit', meat: 'Meat & fish', dairy: 'Dairy, eggs & tofu', bread: 'Bread & tortillas',
  drinks: 'Juice', ready: 'Ready-made & treats', grains: 'Rice, pasta & grains', beans: 'Beans & lentils',
  canned: 'Cans, jars & broth', snacks: 'Cereal & snacks', nuts: 'Nuts, seeds & dried fruit', baking: 'Baking & sweeteners',
  oils: 'Oils & vinegars', sauces: 'Sauces & condiments', spices: 'Spices & seasonings', other: 'Other'
};

const BY_ID: Record<string, FoodGroup> = {};
const put = (group: FoodGroup, ids: string) => { for (const id of ids.split(/\s+/).filter(Boolean)) BY_ID[id] = group; };

put('fruit', `lemon lime banana apple orange clementine grapes strawberries blueberries raspberries pear peach mango
  pineapple watermelon cantaloupe kiwi frozenStrawberries frozenBlueberries frozenBerries frozenMango`);
put('veg', `peas frozenCorn mixedVeg stirFryVeg frozenBroccoli frozenSpinach frozenGreenBeans frozenCauliRice edamame`);
put('meat', 'tilapia shrimp');
put('ready', 'hashBrowns fishSticks frozenWaffles iceCream');
put('drinks', 'orangeJuice appleJuice');
put('bread', 'tacoShells');
put('grains', `rice jasmineRice brownRice penne spaghetti macaroni lasagnaNoodles wwPasta eggNoodles riceNoodles oats
  breadcrumbs quinoa couscous barley`);
put('beans', `blackBeans pintoBeans kidneyBeans chickpeas whiteBeans refriedBeans bakedBeans driedBlackBeans driedPinto
  lentils redLentils splitPeas`);
put('canned', `applesauce cannedPeaches cannedPineapple cannedMandarins tuna cannedSalmon dicedTomatoes crushedTomatoes
  tomatoSauce tomatoPaste marinara salsa cannedCorn cannedGreenBeans pumpkin coconutMilk chickenBroth vegBroth beefBroth
  tomatoSoup pickles olives`);
put('snacks', `oatCereal cornFlakes bran granola crackers wheatCrackers grahamCrackers animalCrackers popcorn tortillaChips
  pretzels riceCakes granolaBar applesaucePouch`);
put('nuts', `raisins driedCranberries dates peanutButter peanuts almonds walnuts cashews almondButter sunButter
  sunflowerSeeds pumpkinSeeds chia flax sesameSeeds tahini`);
put('baking', `flour wwFlour cornmeal sugar brownSugar powderedSugar honey maple vanilla bakingPowder bakingSoda yeast
  cornstarch cocoa chocolateChips`);
put('oils', 'oliveOil vegOil sesameOil coconutOil riceVinegar whiteVinegar ciderVinegar balsamic redWineVinegar');
put('sauces', `lemonJuice limeJuice mayo ketchup mustard dijon soySauce hotSauce sriracha worcestershire fishSauce hoisin
  bbqSauce ranch italianDressing jam`);

/** The kind of food an ingredient is, for grouping the pantry list. */
export function foodGroup(ing: Pick<Ingredient, 'id' | 'aisle' | 'trackMode' | 'isProduce'>): FoodGroup {
  const known = BY_ID[ing.id];
  if (known) return known;
  switch (ing.aisle) {
    case 'produce': return 'veg';
    case 'meat': return 'meat';
    case 'dairy': return 'dairy';
    case 'bakery': return 'bread';
    case 'spices': return 'spices';
    case 'frozen': return ing.isProduce ? 'veg' : 'ready';
    case 'pantry': return ing.trackMode === 'status' ? 'sauces' : 'other';
    default: return 'other';
  }
}

export interface PantryGroup<R> { group: FoodGroup; label: string; rows: R[]; }
export interface PantrySection<R> { location: Location; rows: R[]; groups: PantryGroup<R>[]; }

/**
 * Split rows into storage places (in `locations` order), each split into food groups (in FOOD_GROUPS order).
 * Row order inside a group is kept as given, so a list sorted soonest-to-expire stays that way.
 * Empty places and groups are left out.
 */
export function groupPantry<R extends { lot: { location: Location }; ingredient: Pick<Ingredient, 'id' | 'aisle' | 'trackMode' | 'isProduce'> }>(
  rows: R[], locations: Location[]
): PantrySection<R>[] {
  return locations.map((location) => {
    const here = rows.filter((r) => r.lot.location === location);
    const groups = FOOD_GROUPS
      .map((group) => ({ group, label: FOOD_GROUP_LABEL[group], rows: here.filter((r) => foodGroup(r.ingredient) === group) }))
      .filter((g) => g.rows.length > 0);
    return { location, rows: here, groups };
  }).filter((s) => s.rows.length > 0);
}
