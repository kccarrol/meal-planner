# Starter catalog and recipe library (M2a, M2b)

**Files:** `src/catalog/curated.ts` (hand-curated fields) · `src/catalog/usda-extract.json` (the USDA rows used) · `src/catalog/catalog.json` (built output the app seeds from) · `src/catalog/build.ts`, `validate.ts`
**Library files:** `src/catalog/starter.ts` (the 63 recipes, as plain-text lines) · `src/catalog/starter-library.json` (built: recipes plus matched lines) · `src/catalog/library.ts` (build and checks)
**Commands:** `npm run catalog:build` (rebuild and validate both) · `npm run catalog:check` (validate; fails if catalog.json is stale) · `npm run catalog:build -- --usda <dir>` (refresh the extract from an unzipped SR Legacy CSV download)

## What's in it
295 ingredients: produce 64, pantry 121, dairy & chilled 27, frozen 19, meat & fish 21, bakery 9, spices 34. 342 package sizes, each with a seed price.

| Field | Where it comes from |
|---|---|
| Calories, protein, carbs, fat, fiber, sodium | USDA FoodData Central **SR Legacy** (April 2018 release, public domain), matched by exact food description. Scaled to the base unit: per 100 g, per 100 ml (by density), or per item (by edible grams per item). |
| Added sugar | SR Legacy rarely has it. Curated: `'all'` for sugar, honey, syrups and jam; a number for sweetened products (ketchup, flavored yogurt, cereal); otherwise 0. |
| Cup / tbsp / tsp weights | USDA household portions, then curated values on top. Count items also get g / oz / lb so "1 lb apples" converts. |
| Aisle, allergens, NOVA group, shelf life, young-child hazards, packages, prices | Curated. |

## Decisions
- **Allergens are conservative.** Granola and granola bars are tagged tree nut (and peanut for bars), chocolate chips milk and soy, plain bagels sesame, condensed tomato soup wheat, barley wheat: these are usually made with or alongside them. A false "contains" only removes a choice; a false "nut-free" is a safety failure.
- **Allergen check.** Validation reads the name, aliases and USDA description for allergen words (cheese, flour, sesame, almond…) and fails unless the allergen is tagged or the row explains the false hit (`notAllergens`: peanut *butter* is not milk).
- **Young children.** 51 items carry a hazard: whole nuts, seeds and popcorn are "avoid under 4", honey "avoid under 1", and grapes, hot dogs, raw carrots, blueberries and others say how to prepare them.
- **Approximations** are recorded in each row's `note` (garam masala uses curry powder; frozen mixed berries use raspberries; jasmine rice uses long-grain white). Calories that don't follow protein/carb/fat (vinegar, vanilla, cocoa, baking powder) carry a `kcalNote`.
- **Prices are rough US supermarket estimates** (late 2026), stored as `seed-estimate`. The first receipts and check-off prices replace them.
- **Ids are stable** (`peanutButter`, `chickenThighs`); package ids are `<ingredient>#<n>`. `catalogVersion` is 1; later catalog updates skip rows the user has edited.
- The app never calls USDA at run time: the extract is committed and the build runs offline.

## Checks (`catalog:check` and `src/catalog/catalog.test.ts`)
Unique ids, names and aliases (so recipe matching is unambiguous); finite, non-negative nutrition; calories within 25% of 4/4/9 (fiber 2); added sugar ≤ carbs; count items have a weight; a shelf life, a package and a positive whole-cent price for every ingredient, within a plausible price per 100 g; allergen words tagged; hazard notes present. The test also confirms all 106 spike recipe lines resolve against the real catalog.

## Starter library (M2b)
63 original recipes, all tagged mild: 12 breakfasts, 12 lunches, 26 dinners, 10 snacks and 3 daily smoothies (nut-free; added in library version 2). Smoothie is its own meal, not a kind of snack (library version 4; earlier it was a snack tagged `smoothie`, and the user's own copies of those are converted on update). By cuisine: American 29, Mexican 10, Asian-inspired 10, Italian & Mediterranean 14. Lines are written as plain text and read by the same parser as user recipes, so the library also tests the parser and matcher.

| Target (PLAN M2b) | Result |
|---|---|
| ≥ 8 breakfasts at ≤ 15 min | 11 |
| ≥ 10 packable, nut-free, toddler-safe daycare lunches | 11 |
| ≥ 15 dinners that make good leftovers (tag `leftovers`, keeps ≥ 3 days, ≥ 6 servings) | 21 |
| ≥ 20 weeknight dinners at ≤ 45 active min | 23 |
| Every line matched to the catalog | yes: allergen facts are verified for every recipe |

**Checks** (`library.ts`, run by `catalog:build`): unique ids and titles; every line matched with a usable amount; calories per nominal serving in range (breakfast 200–800, lunch 250–900, dinner 350–1100, snack 60–450); dinners ≥ 15 g protein; ≤ 1,500 mg sodium per serving; spicy ingredients (jalapeño, cayenne, chili flakes, hot sauce, sriracha) only as optional lines; packable recipes hold nothing a 2-year-old must avoid (honey is allowed: its limit is age 1).

**Notes**
- Allergens are never written on a recipe; they come from the ingredients. Peanut-butter toast is a home breakfast only; daycare gets sunflower-seed-butter sandwiches.
- Soups are served with toast so a serving is a real dinner; the sausage soup is half sausage, half turkey to keep sodium under the limit.
- `toddlerPrepNote` says how to adapt a dish for the 2-year-old (quarter grapes and tomatoes, mash beans, flake fish).
- `weekend` marks long cooks (pot roast, lasagna, pizza dough, meatloaf); `batch` marks lunches made once for the week (pasta salad, bean burritos).
