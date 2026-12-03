# Starter ingredient catalog (M2a)

**Files:** `src/catalog/curated.ts` (hand-curated fields) · `src/catalog/usda-extract.json` (the USDA rows used) · `src/catalog/catalog.json` (built output the app seeds from) · `src/catalog/build.ts`, `validate.ts`
**Commands:** `npm run catalog:build` (rebuild and validate) · `npm run catalog:check` (validate; fails if catalog.json is stale) · `npm run catalog:build -- --usda <dir>` (refresh the extract from an unzipped SR Legacy CSV download)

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
