# Meal Planner: Project Plan

**Status:** v2.22 (Meals, not days; see §12 Changelog)
**Inputs:** [REQUIREMENTS.md](REQUIREMENTS.md) (v3.2) · Design: [DESIGN.md](DESIGN.md)
**Next:** M0, M1, the planner spike ([SPIKE.md](SPIKE.md)) M2a and M2b (catalog and 60-recipe starter library: [CATALOG.md](CATALOG.md)) M3 (setup wizard, pantry, backup), M4 (recipes), M5a (planner engine), M5b (plan screen), M6 (shop, cook, replan), M7 (recipe import) and M8 (barcode scanning) are done. A demo build deploys to GitHub Pages on every push. Next: the MVP checkpoint (a real week with the family), then M9 (receipt import)

---

## 1. Architecture Overview

```
┌──────────────────────────── Phone (installed PWA, works offline) ────────────────────────────┐
│                                                                                               │
│  UI (React screens)                                                                           │
│    Today · Plan · Shopping · Inventory · Recipes · Settings · Onboarding                      │
│        │                                                                                      │
│        ▼                                                                                      │
│  Feature services ── Inventory · Recipes · Planner · Shopping · Pricing · Import · Backup     │
│        │                         │                                                            │
│        │                         ▼                                                            │
│        │              Planner engine (Web Worker, pure TypeScript, no UI/DB dependencies)     │
│        ▼                                                                                      │
│  Core domain library (pure TS) ── units · money · nutrition · allergens · cost model ·        │
│                                   package rounding · shelf life · ingredient matching         │
│        │                                                                                      │
│        ▼                                                                                      │
│  On-device database (IndexedDB via Dexie) ── seeded catalog + 60 recipes + estimated prices   │
│                                                                                               │
│  Device capabilities: Camera (barcodes, receipt photos) · OCR (Tesseract.js, on-device)       │
└───────────────────────────────────────────────────────────────────────────────────────────────┘
         │ optional, only when online                    │ optional, only for URL import
         ▼                                               ▼
  Open Food Facts (barcode → product)           Recipe fetch helper (user's own free
  results cached on device                       Cloudflare Worker; returns recipe JSON-LD only)
```

**Principles**
- **Local-first:** every core feature works offline. Network calls are optional extras, and their results are cached.
- **Pure core:** the cost model, nutrition, units, allergens and the planner are plain TypeScript with no UI or database code, so they can be unit-tested directly.
- **Planner off the main thread:** it runs in a Web Worker so the UI stays responsive.
- **Safety over cleverness:** allergen rules are derived from data, never only from hand-set flags. When the app can't verify an ingredient, it treats it as unsafe.
- **Allergy scope (v1):** an allergy or diet entered in Settings applies to the **whole household**. Daycare/school lunches are additionally always nut-free. Per-person allergies are a v2 candidate.

## 2. Technology Choices

| Concern | Choice | Why |
|---|---|---|
| Language | TypeScript (strict) | Type safety for units, quantities and money |
| UI | React + Vite | Fast builds; large ecosystem |
| Styling | Tailwind CSS | Quick mobile-first layouts |
| Routing | React Router | Standard |
| PWA / offline | vite-plugin-pwa (Workbox) | Installs to the home screen, caches the app for offline use |
| Storage | Dexie (IndexedDB) | Reliable on-device storage, live queries, versioned schema migrations |
| Barcode | Native `BarcodeDetector` where available, `zxing-wasm` fallback (iOS) | Works on Android and iPhone |
| Receipt OCR | Tesseract.js (English data downloaded on first use, then cached) | Runs entirely on the phone |
| Ingredient line parsing | Small in-house parser (quantity, unit, size, name, prep note) | Handles "2 (15 oz) cans black beans, drained" |
| Recipe import helper | User's own Cloudflare Worker (free tier), can be turned off | Gets around the browser's cross-site block for URL import only |
| Nutrition source | Bundled subset of **USDA FoodData Central** (public domain), built by a script | Works offline; no API key at runtime |
| Money | Integer cents | Avoids floating-point rounding errors |
| Randomness | Seeded PRNG | Repeatable planner tests; "Shuffle the rest" just uses a new seed |
| Testing | Vitest, fast-check, Playwright (**Chromium + WebKit**, phone viewport) | WebKit stands in for iPhone Safari |

## 3. Data Model

### 3.1 Conventions
- **Base units:** every ingredient has one **base unit**: grams (solids), millilitres (liquids) or count (eggs, tortillas). All quantities are stored in base units. Display units (cups, oz, "1 can") are converted using that ingredient's unit map.
- **Inventory lots:** the same ingredient can have several lots with different expiry dates. They are used up **oldest-expiry-first**.
- **Allergens** live on ingredients. Recipe and meal allergen sets are always **derived** from them.

### 3.2 Tables

| Table | Key fields | Notes |
|---|---|---|
| `ingredients` | id, name, aliases[], aisleCategory, baseUnit, unitMap {cup, tbsp, can, each…→ base}, nutritionPer100 (kcal, protein, carb, fat, fiber, sodium, sugarsAdded), novaLevel, allergens[], youngChildHazard (`none`/`prepare`/`avoid`), perishability (`perishable`/`semi`/`shelfStable`), shelfLifeDays {pantry, fridge, freezer}, trackMode (`quantity`/`status`), isProduce, catalogVersion | ~300 seeded items |
| `products` | barcode, ingredientId, name, brand, packageQty (base), size as entered, allergens[], allergenTraces[] | Barcode → ingredient, saved when the person confirms a scan. Allergens and traces come from Open Food Facts |
| `packageSizes` | ingredientId, storeId?, qty (base) | Used to round purchases up to whole packages |
| `inventoryLots` | id, ingredientId, qty (base), location, addedAt, expiresAt, expiryEstimated (bool), status (`have`/`low`/`out` for status-tracked items), leftoverOfMealId?, frozen | Expiry is auto-filled from shelf life and can be edited |
| `stores` | id, name, sortOrder, aisleOrder[aisleCategory] | 2–3 stores |
| `prices` | ingredientId, storeId?, priceCents, packageQty (base), observedAt, source (`seed-estimate`/`manual`/`receipt`) | Latest price per store wins; seed estimates are flagged in the UI |
| `recipes` | id, title, mealTypes[], servings, prepMin, cookMin, activeMin, steps[], tags[] (incl. `spicy`), cuisine, packable, freezable, toddlerPrepNote?, leftoverShelfLifeDays (default 4), source (`starter`/`user`/`import`), starterId?, starterVersion?, sourceUrl?, nutritionOverride?, deletedAt? (deleted starter recipe, restorable) | `nutFree` and other allergen facts are **computed**, never stored |
| `recipeIngredients` | recipeId, ingredientId \| null, rawText, qty (base), optional, note | `ingredientId = null` means not yet matched to the catalog. While any line is unmatched the recipe is unverified for allergens |
| `ratings` | recipeId, rating (`fav`/`neutral`/`dislike`), cookedCount, lastCookedAt | |
| `mealPlans` | id, startDate, shoppingDate, status (`draft`/`active`/`done`), seed, overrides[date] → [{group, mode \| `none`}] (lunches), totals snapshot, warnings[], blockingRules[] | Overrides cover one-off changes such as daycare closed or a sick day |
| `plannedMeals` | id, planId, slotKey, date, slot (`breakfast`/`lunch`/`dinner`/`snack`), group (`all`/`adults`/`kids`), smoothie?, daycare?, packed?, kind (`recipe`/`leftover`/`stapleSnack`), recipeId?, leftoverOfMealId?, servings, portions[], side?, vegSideGrams?, prepNotes[]?, locked, outcome (`planned`/`cooked`/`skipped`/`ateOut`/`unknown`), outcomeAt?, explanation | A cooked meal's `servings` are those eaten at it; leftovers point at the meal that made them |
| `shoppingItems` | planId, ingredientId?, freeText?, storeId, qtyBase, packages, estCents, state (`open`/`bought`/`notBought`), boughtStoreId?, actualCents?, isExtra | `isExtra` = manual non-plan item (e.g. paper towels); not counted in the plan's cost |
| `settings` | household {adults: [{name?, kcalRef, breastfeeding}], kids: [{name?, ageYears, includeInPlans}]}, groupSchedule[day][slot] → {group, mode: `home`/`packed`/`daycare`}, shoppingDay (Sat), shoppingTime (`morning`/`afternoon`), allergies[], diets[], excludedIngredients[], variety rules, healthWeightPerDay (150¢), produceFloor, pantryCarryoverFactor (0.8), secondStoreMinSavingsCents (500), expiringSoonDays (3), snackRecipesPerWeek (2), weeknightMaxActiveMin (45), weekdayBreakfastMaxActiveMin (15), daycareLunchMaxActiveMin (15), variety {…see §4.9}, importHelperUrl?, lastBackupAt | One record |
| `meta` | schemaVersion, catalogVersion, starterLibraryVersion | Drives migrations and seed updates |

### 3.3 Migrations and seed updates
- Dexie version upgrades handle schema changes. Every upgrade has a migration test that uses a fixture database from the previous version.
- When the app ships a new catalog or starter-recipe version, it updates **only records the user hasn't edited**. Editing a starter recipe turns it into a user copy, so updates never overwrite the user's changes.

## 4. Planner Engine

### 4.1 Cost model: "true weekly cost", not just cash at the till
If owned food counts as free, a cost minimizer simply empties the pantry. This week looks cheap, and next week pays for it. Instead the planner minimizes the **real cost of eating this week**:

```
trueCost = cashSpent                                  (shopping list total, whole packages)
         + Σ pantryDrawdown                           (owned food used that would still have been usable
                                                       after the plan ends; latest price × pantryCarryoverFactor)
         − Σ carryoverCredit                          (purchased surplus still usable after the plan ends,
                                                       e.g. rest of a rice bag; × pantryCarryoverFactor)
```
Waste is handled separately (see DESIGN §5). Purchased surplus that spoils simply earns no carryover credit, so it is already priced. **Owned** food that spoils unused adds a *waste-aversion penalty* (0.5 × its value) to the planner's score. It is a nudge, not money, so it isn't counted in true cost.

What this produces:
- **Food about to spoil is effectively free to use.** It is worth nothing once it spoils, so using it adds no drawdown cost and avoids the waste-aversion penalty. Expiring food gets used first without a separate bonus.
- **Food that would keep past this week is "cheap but not free"** (80% of its price by default). Rice, canned beans, frozen vegetables and long-lasting produce like carrots all fall here. Using them saves money, but the pantry isn't drained without reason.
- One rule decides it: **is this food still usable after the plan ends?** If not, it's free to use and a waste penalty if left unused. If yes, it carries 80% of its value either way.
- **Package rounding is handled properly:** the rest of a rice bag carries over as credit, while the rest of a spinach bag that will spoil is counted as waste. That pushes the planner to use the whole bag of spinach across meals.
- **"Usable after the plan ends" needs real time left:** surplus earns carryover credit only if it has **≥ 4 days** of shelf life left after the plan's last day. Otherwise it is treated as likely waste (credit 0), so spinach that dies next Sunday doesn't count as savings.
- **Cheapest package mix:** when a store sells several sizes, the planner buys the cheapest combination that covers the need (e.g. two 1-lb bags vs one 3-lb bag), with carryover and waste included.
- **Status-tracked items (spices, oil, salt):** when "have", they cost nothing to use (amounts are tiny and the drawdown is negligible). When "low" or "out" and the plan uses them, the item is added to the shopping list at its package price.
- **Worked example (to be completed with exact numbers during design):** using 1 lb of owned dried beans ($1.50/lb, ≈ 4 cans' worth once cooked) costs $1.20 of drawdown, which beats buying canned beans ($0.90 × 4 cans = $3.60). Dried beans take hours, though, so they suit weekend batch cooking, not a weeknight dinner under the 45-minute cap. Using owned spinach that expires Tuesday costs $0.00.
- The plan screen still shows **cash at the till** as the headline number, with true cost beside it.

### 4.2 Health score and the $1.50/day rule
- Each day gets a **health score from 0 to 100 for each person**, made up of:

  | Component | Weight | Full marks when |
  |---|---|---|
  | Macro balance | 25 | Adults: carbs 45–65%, fat 20–35%, protein 10–35%. Ages 1–3: carbs 45–65%, fat 30–40%, protein 5–20% |
  | Produce | 25 | ≥ 5 fruit/veg servings per adult, age-scaled for kids |
  | Sodium | 20 | ≤ limit by age (adult 2,300 mg; 1–3 y 1,200; 4–8 y 1,500; 9–13 y 1,800; 14–18 y 2,300) |
  | Added sugar | 15 | ≤ 10% of calories |
  | Processing | 15 | ≤ 20% of calories from NOVA-4 (ultra-processed) ingredients |

- **Converted to dollars (household-level):** `dailyScore = calorie-weighted average of each planned person's score` and `healthPenalty(day) = healthWeightPerDay × (100 − dailyScore) / 100`. With the default $1.50/day, the planner accepts up to **$1.50/day extra for the whole household** to go from the worst to the best health score, and never more, whatever the household size. That is the "budget first, health second" setting as a single number.
- **Fruit/veg serving:** 80 g of fruit or vegetables (adult). For ages 1–3 a serving is 40 g. Juice counts at most once a day. Potatoes count as starch, not veg.
- **Safety floors (hard rules, not traded against cost):**
  - **Calorie adequacy:** each person's daily calories must fall within **85–115%** of their reference. Adults set it per person (presets ~1,800 / 2,000 / 2,400 / 2,800). A **breastfeeding** adult gets **+400 kcal/day** automatically. Ages 1–3 ≈ 1,000. All drinks and staples (e.g. the toddler's milk) count toward the total. This stops the cost minimizer from saving money by underfeeding. It is not a diet target; it just makes sure everyone gets fed.
  - **Young-child food safety (under 4):** ingredients marked `avoid` (whole nuts, popcorn, hard candy, high-mercury fish) are excluded from the child's portion. Ingredients marked `prepare` (grapes, cherry tomatoes, hot dogs, raw carrot, nut butters) get an automatic prep note ("quarter grapes lengthwise", "spread nut butter thinly"). Honey is `avoid` under age 1.
  - **Nut-free means no peanuts and no tree nuts** (including nut butters, nut oils and nut flours). Daycare lunches must be nut-free.
  - **Toddler milk:** about 2 cups/day of milk is planned as a daily staple for ages 1–3. It counts toward the toddler's calories and nutrition and is included in the budget.
  - **Spicy dishes:** recipes tagged `spicy` get a note to set aside the toddler's portion before adding heat.
  - **Produce floor:** at least **2 fruit/veg servings per person per day** (setting; cheap options like frozen vegetables and bananas always exist).
  - **Breastfeeding adult:** the same high-mercury fish `avoid` rule applies.
- These are general guidelines, not medical advice. The app says so and recommends checking with the family's pediatrician or doctor.

### 4.3 Portions and who is planned for
- **Current household:** 2 adults, a 2-year-old and a breastfed baby. The baby has `includeInPlans = false`: no meals, no costs. When the baby starts solids, the user turns it on and sets the age.
- Ages are entered by hand in Settings (no automatic aging).

Servings are scaled by **calorie need** instead of a fixed 0.6 for kids. A recipe "serving" is normalized to its calories, and each person's portion is `personDailyKcal × slotShare ÷ recipeKcalPerServing`. Slot shares default to breakfast 25%, lunch 30%, dinner 35%, snacks 10% for adults; for ages 1–3, breakfast 20%, lunch 25%, dinner 25%, snacks + milk 30%. Recipe quantities are scaled to the household total.
- **Portion cap (v2.14):** one recipe gives a person at most 1¾ servings at a meal (1¼ for under-4s). The rest of the meal's share comes from a **staple side** that suits everyone at it: fruit, yogurt or milk at breakfast; fruit or yogurt at lunch; bread, fruit or milk at dinner. The two best-value sides alternate across the week. Without the cap, light recipes came out as 3½ muffins or 5 slices of toast.
- **Closing calorie gaps:** leftovers come in fixed portions, so the remaining gap to each person's calorie band is closed by **sizing staple snacks** (and for the toddler, milk within 1½–2½ cups). This keeps the calorie floor achievable without forcing recipe changes.

### 4.4 Objective

```
score(plan) = trueCost
            + wasteAversion × owned food spoiled unused   (0.5; preference, not cash)
            + Σ_day healthPenalty(day)          (household-level, §4.2)
            + varietyPenalty            (repeats beyond the limits; soft, $-scaled)
            − preferenceBonus           (favorites; small, $-scaled)
   subject to hard rules: allergies/diets/exclusions, daycare = packable & verified nut-free,
   packed = packable, calorie band, produce floor, young-child food safety, active-time caps
   (weeknight dinner ≤ 45, weekday breakfast ≤ 15, daycare-lunch prep ≤ 15 unless leftovers),
   shelf life, locked meals, shopping timing
   (lower is better)
```
Every soft term is in dollars, so the trade-offs can be explained in plain language ("this swap is $0.40 cheaper but 12 points less healthy").

### 4.5 Shopping timing and shelf life
- The plan runs **Saturday → Friday**, starting on shopping day. With the default morning trip, Saturday breakfast uses only current inventory; everything after can use the purchases.
- Purchased items get `expiresAt = shoppingDate + shelfLife(location)`. Meals using perishables bought on the trip must fall before that date, so salad goes early in the week and frozen or pantry meals go late.
- Cooked leftovers last `leftoverShelfLifeDays` (default 4) in the fridge. If the recipe is `freezable`, the planner can choose to freeze a portion for a later week, and it appears in inventory as a frozen leftover.

### 4.6 Pipeline
1. **Filter:** drop recipes that break allergies, diets or exclusions, disliked recipes, and anything unverified (unmatched ingredient lines) for slots that need allergen certainty. Packed slots keep only `packable`; daycare slots keep only `packable` with verified nut-free and no young-child `avoid` ingredients. Recipes over a slot's active-time cap are dropped (weeknight dinner 45 min, weekday breakfast 15 min, daycare lunch 15 min unless the lunch is leftovers).
2. **Simulate inventory:** a working copy of the inventory lots, used up oldest-expiry-first day by day. Purchases arrive on shopping day; leftovers are added as they are produced.
3. **Greedy build:** dinners first (they drive leftovers), then lunches (leftovers first), breakfasts, snacks. Each slot takes the lowest *marginal* score.
4. **Leftovers:** for each dinner, try `scale` 1×, 1.5× and 2×, filling the adults' home lunches (and the toddler's daycare lunch when packable) within the leftover shelf life. Weekend batch-cooking is a natural way to keep weeknight dinners under 45 minutes.
5. **Local improvement:** replace, swap and rescale moves on unlocked meals, accepting improvements, with a small random-restart budget. The PRNG is seeded and runs to a time limit (~2 s) or until nothing improves.
6. **Snacks:** staples from inventory first, then the cheapest staple purchases, plus `snackRecipesPerWeek` snack recipes.
7. **Validate:** re-check every hard rule on the final plan. If none can be satisfied (for example, no affordable nut-free packable lunch), report *which* rule blocks it instead of quietly breaking it.
8. **Output:** the plan, the shopping list, and an explanation for each meal ("uses spinach expiring Tue · $1.20/serving · health 82").

### 4.7 Lunch groups (default schedule)
- **Mon–Fri:** the 2-year-old gets a **packed daycare lunch** (packable, verified nut-free, toddler-safe, no reheating); adults eat lunch **at home** (any lunch recipe; the main use for leftovers).
- **Sat–Sun:** one shared home lunch for the 2 adults and the toddler.
- Editable per day and per group in Settings.
- **One-off overrides per plan** (daycare closed, sick day, holiday): the toddler's lunch becomes a home lunch for that day, and the planner re-runs only the affected meals.

### 4.8 Changing the plan
- **Swap:** top 5 alternatives for a slot, each showing the change in cost, health and time.
- **Keep + shuffle the rest:** kept meals (shown to the user as "Keep this"; stored as `locked`) stay fixed; the rest are re-planned with a new seed. A meal chosen by swapping is kept automatically.
- **Replan from today:** after "ate out", "skipped" or an unplanned purchase, re-plan the remaining days using the current inventory, keeping meals already cooked.
- **Fallback:** if the solver can't meet every hard rule, it shows the closest plan with the broken rule clearly flagged, and never quietly drops an allergy rule. When something has to give, it's logistics (a fresh food that won't keep all week, a lunch that doesn't pack well), never safety: a leftover that would bring an allergen, nuts or an unchecked recipe to daycare, or a choking hazard to a child, costs ten times any other broken rule.

### 4.9 Variety and preference defaults (all adjustable)
| Rule | Default | Penalty |
|---|---|---|
| Same dinner recipe (excluding planned leftovers) | ≤ **2×/week** | $2 per extra |
| Same breakfast | ≤ **5×/week** | $0.25 per extra |
| Same daycare lunch | ≤ **3×/week** | $0.75 per extra |
| Same protein at dinner on consecutive nights (excluding leftovers) | allowed | $0.50 |
| Dinner cooked last week | allowed | $0.50 |
| Favorite recipe | boost | −$0.50 per use (at most 2 uses/week) |

**You chose "more repetition OK"**, so these limits are looser and cheaper. They sit on the same dollar scale as cost and health. For example, a favorite is picked over a slightly cheaper meal only when the cheaper one saves less than about 50¢.

## 5. Key Flows

| Flow | Steps |
|---|---|
| **First run (onboarding, 4 steps)** | Who's eating (adults, "anyone breastfeeding?", kids' ages, whether each eats planned meals) → allergies & foods to avoid → shopping (one store to start + day; more stores later in Settings) → **quick pantry checklist** (tap common staples you have) → optional fridge/freezer items → generate first plan. Prices start as seed estimates and are refined over time |
| Weekly planning | Plan → **"Plan a week" walkthrough** (PLAN-25): this week (how long, who's eating, guests, meals, nights off, daycare closed, tight week) → dishes you want → review (cash, health; swap / keep / shuffle) → **Looks good** → shopping list. "Skip the questions" plans the usual week in one tap |
| Shopping | List split by store, then aisle → check off → enter actual price (optional) → lot added to inventory with estimated expiry. Extra non-plan items can be added. "Refresh list" re-checks it against the current inventory. **Done shopping** → items left unchecked are marked *not bought* → offer to replan the affected meals |
| Cooking | Nothing to do: meals are assumed made once their day passes (provisional deduction, oldest-expiry-first; leftovers added). Optional: tick a meal now, or ⋯ → Didn't make it / We ate out |
| End-of-week check | Saturday morning, before planning: "How did last week go?" lists unticked meals pre-set to Made; fix the misses, tap "Looks right"; pantry corrected, then the new plan is made (PLAN-23) |
| Pantry check | Weekly prompt (or on demand): swipe through items expected to be low or expiring → keep / adjust / gone. Keeps the inventory accurate |
| URL import | Paste URL → helper returns JSON-LD → lines parsed and matched → **review** (map unmatched lines) → save |
| **Paste-text import** | Paste a recipe's text → same parser and review. Works offline, with no helper |
| Barcode (M8) | Scan (or type the number) → saved products → Open Food Facts (online) → confirm ingredient + package × how many → add lot, remember the product |
| Receipt (post-MVP) | Photo → OCR → match lines (store aliases + fuzzy) → **review** → lots + prices updated |
| Backup | Settings → Export (share sheet / download JSON). Reminded if more than 7 days since the last backup. Import restores after a confirm step |

## 6. Screens (to be designed next)
1. **Onboarding wizard**
2. **Today:** today's meals with Cooked / Skipped / Ate out; expiring-soon; leftovers to use
3. **Week Plan:** 7-day grid Sat→Fri (B / L-adults / L-daycare / D / S), cash + true cost + health, lock and swap
4. **Swap sheet:** alternatives showing changes in cost, health and time
5. **Shopping List:** store tabs → aisle groups → checkboxes; running total; extras
6. **Inventory:** by location; expiry badges; quick add; pantry check mode
7. **Recipes:** search/filter (meal type, cuisine, packable, nut-free, favorites, time); detail; edit; import (URL / paste)
8. **Import review**
9. **Settings:** household (per-adult calories, breastfeeding, kids' ages), schedule, stores, shopping day, diet/allergies/exclusions, variety, health weight, carryover factor, time caps, import helper, backup

## 7. Milestones

| # | Milestone | Delivers | Done when | Size |
|---|---|---|---|---|
| **M0** | Project setup | Vite + React + TS + Tailwind + PWA shell, Dexie (schema v1 + `meta`), `navigator.storage.persist()`, Vitest/fast-check/Playwright (Chromium + WebKit), lint, CI | Installs on a phone, opens offline, CI green | S |
| **M1** | Core domain library | Units/base-unit conversion, money, ingredient-line parser, nutrition, allergen derivation, shelf-life estimates, package rounding, true-cost model, health score | Unit + property tests pass; cost-model worked examples (§4.1) pass | M |
| **M2a** | Catalog data pipeline | Script builds ~300 ingredients from a USDA subset + curated fields (aisle, allergens, NOVA, shelf life, unit maps, package sizes, **estimated prices**) | Every ingredient has nutrition, allergens, shelf life, ≥1 package size and a price; validation script passes | L |
| **M2b** | Starter library | **60 original, toddler-friendly (mild-by-default) recipes** across 4 cuisines. Target mix: ~12 breakfasts (≥ 8 at ≤ 15 min), ~12 lunches, ~26 dinners, ~10 snacks; packable / freezable flags | All lines match the catalog; ≥ 10 packable, nut-free, toddler-friendly daycare lunches; ≥ 15 dinners that make good leftovers; ≥ 20 dinners at ≤ 45 active min; nutrition per serving in plausible ranges | L |
| **M3** | Inventory + onboarding + backup | Onboarding wizard, lots with auto expiry, manual add with autocomplete, status items, pantry check, **export/import backup** | New user reaches a usable inventory in under 5 min; backup round-trips | M |
| **M4** | Recipes | Browse/filter/detail/edit/ratings; starter → user copy on edit | User recipe saved with computed nutrition and allergens | M |
| **M5a** | Planner engine | §4 in full, in a Web Worker, seeded | Scenario suite (§8) passes; under 5 s for 500 recipes on a mid-range phone profile | XL |
| **M5b** | Plan UI | Week grid, explanations, swap, lock, regenerate, **Sunday prep** view (DESIGN §4a) | Plan → swap → regenerate works end to end | M |
| **M6** | Shopping + cooking | List (missing only, packages, store split with threshold, aisles, extras, refresh, done-shopping / not-bought); check-off → lots; Cooked / Skipped / Ate out → deduct + leftovers; **replan from today**; next-morning auto-complete of meals; one-off schedule overrides | Full loop: plan → shop → cook → replan → inventory correct | L |
| **M7** | Recipe import | Paste-text import (offline) + URL import via helper (with deploy guide) + review screen | Imports from 10 sample sites' JSON-LD fixtures; unmatched lines block nut-free until mapped | M |
| — | **MVP checkpoint** | M0–M7 | Used for one real week with the family | |
| **M8** | Barcode scanning | Camera scan, product cache, Open Food Facts lookup, trace allergens | Common products scan to the correct ingredient and package size | M |
| **M9** | Receipt import | OCR, line matching with store aliases, review, price updates | ≥ 80% of lines auto-matched on sample receipts; corrections teach aliases | L |
| **M10** | Polish | Preference learning, accessibility, performance tuning, empty and error states | End-to-end suite green on Chromium + WebKit | M |

**Sizes:** S ≈ 1–2 days, M ≈ 3–5 days, L ≈ 1–2 weeks, XL ≈ 2–3 weeks of focused work. The highest-risk items are **M2a/M2b (content)** and **M5a (planner)**; they get prototypes early (see below).

**Build order notes**
- Start M2a's data pipeline in parallel with M1. The planner can't be tuned without realistic data.
- Build a **planner spike** right after M1 (command line, ~20 hand-written recipes) to validate the cost model and the 5-second budget before investing in the UI.
- **MVP cut line (if time runs short):** these move to v1.1 without breaking the core loop: freezing leftovers for a later week, the 1.5× rescale move (keep 1× / 2×), consecutive-protein and last-week variety rules, aisle ordering per store (keep category grouping).

### 7.1 Requirements traceability
| Requirements | Milestone | Verified by |
|---|---|---|
| INV-1…2, 6…11 | M3, M6 | Unit (lots, FIFO, shelf life), e2e inventory flows |
| INV-3 / INV-4 | M8 / M9 | Fixtures + manual device checklist |
| INV-5 | M6 | Scenario: cook → deduct → leftovers lot |
| REC-1, REC-7…8 | M2b | Library validation script |
| REC-2, 4…6 | M4 | Unit (nutrition/allergen derivation), e2e edit |
| REC-3 | M7 | JSON-LD + paste fixtures |
| PLAN-1…23 | M5a, M5b, M6 | Planner scenario + property suites (§8) |
| PRICE-1…3 | M1, M2a, M6 | Unit (package mix), e2e check-off price capture |
| SHOP-1…8 | M6 | Scenario + e2e shopping flow |
| PREF-1…6 | M3, M5b | e2e onboarding + settings |
| NFR-1…7 | M0, M3, M10 | Benchmark, offline e2e, WebKit e2e, migration tests, manual device checklist |

## 8. Testing Strategy
- **Unit (Vitest):** units, money, parser, nutrition, allergen derivation, shelf life, package rounding, cost model, health score.
- **Cost-model worked examples:** hand-calculated cases for drawdown, carryover, waste and package rounding (written during design).
- **Planner scenario suite** (fixed seed and fixtures):
  - Spinach expiring Tuesday is used by Tuesday.
  - Daycare lunches are always packable and **verified** nut-free, including after swaps and regenerations.
  - A recipe containing peanut butter never appears in a daycare lunch.
  - An imported recipe with an unmatched line never appears in a daycare lunch.
  - No `avoid` ingredient (e.g. whole nuts, popcorn) ends up in the 2-year-old's portion; `prepare` ingredients always carry their prep note.
  - No slot exceeds its active-time cap (dinner 45 / breakfast 15 / daycare lunch 15 unless leftovers).
  - The toddler's milk is counted in the toddler's calories; the breastfeeding adult's reference includes +400 kcal.
  - A daycare-closed override turns that day's toddler lunch into a home lunch and changes nothing else that is locked or already cooked.
  - Variety defaults hold unless breaking them saves more than their penalty.
  - The health penalty never exceeds $1.50/day for the household, whatever the household size.
  - Surplus with < 4 days of life left after the plan earns no carryover credit.
  - The cheapest package mix is chosen when several sizes exist.
  - A person with `includeInPlans = false` (the baby) adds no meals and no cost.
  - The toddler's sodium stays ≤ 1,200 mg/day, or the health score reflects it.
  - Calorie band and produce floor hold every day for every person.
  - Locked meals never change.
  - Its true cost is ≤ a baseline that ignores inventory; its cash is ≤ that baseline's cash.
  - A full pantry doesn't get drained: shelf-stable drawdown stays reasonable.
  - Same seed → same plan; new seed → a different plan when alternatives exist.
  - If no plan can meet the rules, the blocking rule is reported.
- **Property tests (fast-check):** no hard rule is ever broken; inventory + purchases ≥ planned need; no meal uses an ingredient after its expiry.
- **Performance:** benchmark test (500 recipes, ~30 slots) with a CI budget.
- **Migration tests:** previous-version fixture database → upgrade → data intact.
- **End-to-end (Playwright, Chromium + WebKit, phone viewport):** onboarding → plan → shop → cook; offline mode; backup/restore; paste import.
- **Manual device checklist:** install to the home screen (iOS + Android), offline use in airplane mode, camera permissions (post-MVP), storage persistence.

## 9. Risks & Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| iOS may clear website storage | Data loss | Install to the home screen, `storage.persist()`, backup in the **MVP** with reminders |
| Allergen data wrong or incomplete | Safety | Derived (not hand-set) flags; unmatched = unverified; Open Food Facts trace warnings; in-app note that labels should still be checked |
| Optimizer finds silly-but-cheap plans | Bad plans | Calorie band, produce floor, variety rules, true-cost model; scenario tests for each |
| Seed prices differ from local prices | Wrong choices early on | Prices clearly marked as estimates; the first shopping trip asks for real prices (and receipts refine them later) |
| Inventory drifts from reality | Plans call for food you don't have | Skipped/ate-out tracking, pantry check, refresh list, replan from today |
| Catalog + 60-recipe content is a large effort | M2 delay | Script-built catalog from USDA; validation scripts; recipes written in a structured format and checked automatically |
| Receipt OCR is messy | Bad matches | Required review; store-specific alias learning |
| Imported ingredient lines vary | Bad cost/nutrition | Parser + review screen; unmatched lines flagged; "to taste" lines treated as status-tracked staples |
| Nutrition/safety rules read as medical advice | Trust/safety | General-guidance disclaimer; rules cite standard guidance (Dietary Guidelines, AAP); the user can adjust them |
| Recipe-site content rights | Legal | Imports are personal use only; starter recipes are original |
| Helper misuse | Cost/abuse | Runs in the user's own account; GET only; returns only the extracted JSON-LD; size and time limits |

## 10. Decisions

| Decision | Answer | Status |
|---|---|---|
| Health weight | $1.50/day | Confirmed |
| MVP scope | M0–M7 (manual entry + recipe import) | Confirmed |
| Lunch schedule | Mon–Fri toddler packed daycare lunch / adults home; weekends shared | Confirmed |
| Pantry carryover factor | **0.8**: using food that keeps past the week counts as 80% of its price | Confirmed |
| Calorie band / produce floor | 85–115% of age reference; ≥ 2 fruit/veg servings per person per day | Confirmed |
| Second store trip | Only if it saves ≥ **$5** | Confirmed |
| Weeknight cooking time | **≤ 45 active minutes**, Mon–Fri dinners (hard rule) | Confirmed |
| Household | 2 adults · toddler (2, packed daycare lunch on weekdays) · baby (0, breastfed, **not planned**) | Confirmed |
| Ages | Entered manually (no automatic aging) | Confirmed |
| Shopping day | **Saturday** (morning); plan week runs Sat→Fri | Confirmed |
| Quick-slot caps | Weekday breakfast ≤ **15** active min; daycare lunch prep ≤ **15** min (unless leftovers) | Confirmed |
| Adult calorie references | Both adults **~2,400 kcal**; one adult breastfeeding → **2,800** until turned off | Confirmed |
| Variety defaults | **More repetition OK** (§4.9: dinner ≤ 2×/week, breakfast ≤ 5×, daycare lunch ≤ 3×) | Confirmed |

## 11. Out of Scope (v1)
Multiple accounts/sync, per-person allergies, live store prices, AI-generated recipes, personal calorie or diet goals, mid-week top-up shopping trips, ingredient substitution groups ("any frozen veg"), a **monthly bulk (warehouse-club) trip** planned across 4 weeks (designed on the canvas; DESIGN §4a). Substitution groups are the top candidate for v2, since they would make more use of the pantry. **Baby-food mode** (purées and mashes taken from family meals, honey and salt rules for under 1) is the next candidate, for when the baby starts solids.

## 12. Changelog
- **v2.22 (Meals, not days):** The household plans meals and a grocery list, not days. The walkthrough's first step asks how long the plan lasts (**Plan for**: 2 days to two weeks) and **how many of each meal** (breakfasts, lunches, dinners, snacks, smoothies; 0 up to one a day, one a day by default, smoothies only with Settings › Daily smoothie), stored as `MealPlan.week.counts`; they replace "which meals" and the nights-off and daycare-closed date chips (older plans' `mealsOff` and `noDinner` still work). The planner still places meals on days behind the scenes, spreading each count over the plan and leaning early (`spreadDay`), so shelf life, leftovers and weekday time limits keep working; days with fewer meals skip the whole-day calorie and produce checks. Nothing on screen names a day: the **Plan** tab is the list of meals by kind (each dish with its count and how many are done) plus **Prep ahead**; **Today** lists the meals still to make, in any order, with a tick that marks the next one of that dish made; explanations, rule messages and top-up notes ("about 8 days in") have no day names, and repeated rule messages show once. Meals are no longer assumed made when their hidden day passes: once the plan ends, **How did it go?** lists what wasn't ticked (counted as made unless changed), by kind of meal. Shuffle and Tight week keep an approved plan approved. *Dishes you want* can pick snacks and smoothies too (a smoothie goes in a daily-smoothie slot), for any meal with a count above 0.
- **v2.21 (New plan, any time):** **+ New plan** sits in the Plan screen's header whatever the state (it replaces "Start over"). When plans exist, the walkthrough's first step asks **Which plan** (`planTargets`): *A new plan* after every plan there is, or *Redo* each current or upcoming plan. A draft not yet under way is chosen by default and reopens with its answers; otherwise a new plan is. Redoing a plan not yet started replaces it (and its list) when the new plan is made. Redoing a plan under way keeps what's been made and bought: the old plan ends the day before (`endPlanBefore`: open meals and the open list go, `week.days` shortened, so its past days still come up in the end-of-week check), and the new plan starts today, or tomorrow if something was already made today, with the old plan's answers for the days left.
- **v2.20 ("Plan a week" walkthrough, PLAN-25):** **Plan → Plan the week** opens four steps. *This week* asks how long to plan (**Plan through**, 2 to 14 days from shopping day; `MealPlan.week.days`, so the planner, the list, the screens' date ranges, Sunday prep (one per Sunday) and the end-of-week check all follow the plan's length. Screens find plans by the dates they cover (`plansAround`), not by week. Over a week, weekly limits scale (`perPlan`: dinner twice a week → 4 times in 14 days, tuna 1 → 2), fresh food that won't last from one trip becomes a "Top up … by …" note with a small cost instead of a broken rule, and the next plan starts the day after a long plan ends (`nextPlanStart`). A two-week plan from the 60-recipe library breaks no rules), who's eating (anyone can be marked away, guests added and planned as adults at 2,200 kcal), which meals to plan, nights off from cooking, daycare-closed days and Tight week, with a one-line summary ("4 people · breakfast, lunch, dinner · 6 dinners to cook"). *Dishes you want* searches recipes by meal (favorites and most-made first); picks just join the week, with no day to choose. The planner (`planner/picks.ts`) puts each pick where it's allowed and keeps it: a day-less pick goes on the allowed day furthest from the other picks of that meal, and a pick that can't go on its day (a 70-minute dinner on a weeknight, a night off, a taken slot, an allergy) moves with a note in plain words. *Your plan* shows the week as a **list of meals** (`planner/mealList.ts`: by kind of meal, each dish once with its count, leftovers apart, no days) in the Plan screen's editor (swap, keep, shuffle, tight week), while the Plan and Today tabs keep the days; going back and forward without changing an answer keeps any swaps. *Shopping list* shows the total and the list by aisle, with share/copy as text, then **Start shopping**. The answers are stored on the plan (`MealPlan.week`) and passed to every re-plan, so swapping, shuffling, replanning from today and the toddler's milk all respect them; **Start over** on a draft reopens the walkthrough with them. Days with a meal off or a night out are planned as partial days (no whole-day calorie or produce check). **Skip the questions · plan my usual week** keeps the one-tap plan.
- **v2.19 (M8 barcode scanning):** **Pantry → + Add → Scan a barcode** reads EAN-13, EAN-8, UPC-A and UPC-E with the camera: the browser's own BarcodeDetector where there is one (Android), otherwise the bundled ZXing WebAssembly reader (iPhone), which is precached so scanning works offline. The numbers can be typed instead, and a mistyped check digit is caught. A barcode is looked up in the products this household has confirmed, then on Open Food Facts (only the barcode number is sent). The product's name and category pick the ingredient and its printed size fills in the package ("1 gallon", "15 oz", "12"), with a How many field, so the remembered package size stays one package. The sheet warns when the label contains or may contain a household allergy, when it contains or may contain nuts and there's a daycare lunch, and when it contains an allergen the catalog ingredient doesn't. Scanned pantry items keep their barcode, so their label warnings show on the item later. Unknown products are picked once by name and remembered. 16 real Open Food Facts records (milk, eggs, beans, peanut butter, tuna, bread, rice, yogurt, pasta, frozen vegetables) all map to the right ingredient and package size; an end-to-end test reads a barcode from Chromium's fake camera with the iPhone decoder.
- **v2.18 (deleting starter recipes):** Starter recipes, and the user's versions of them, can now be deleted too. They are marked deleted (`deletedAt`) rather than removed, so starter-library updates don't bring them back, plans that name them still read, and a locked meal can keep one; the planner never picks them otherwise. They sit under **Deleted** at the bottom of the recipe list, each with **Restore**, and keep their rating. The user's own recipes are still deleted for good.
- **v2.17 (M7 recipe import):** **Recipes → Import** reads a recipe two ways and opens it in the editor to check before saving. **Paste text** works offline: headings (Ingredients / Instructions / Notes), "Serves 4" and "Prep time: 10 mins" lines are used when present; otherwise lines starting with an amount are ingredients and sentences are steps. **From a website** asks the household's own helper (a Cloudflare Worker, `helper/recipe-helper.js`, set up from Settings → Recipe import; guide in `docs/IMPORT_HELPER.md`), which fetches the page (GET only, 3 MB and 10 s limits, optional `ALLOWED_ORIGIN`) and returns only its JSON-LD; the app finds the schema.org Recipe (top level, arrays, `@graph`, `mainEntity`) and reads name, yield, ISO times, ingredients, steps (strings, HowToStep, HowToSection), category and cuisine, with guesses for meal type, cuisine and heat. On the review screen a line not in the food list gets **Pick**: search the list and say what it is; the choice is saved with the line. Until every line is found the recipe isn't checked for nuts and is never planned for a daycare lunch. Ten site-shaped JSON-LD fixtures, paste cases and the helper are tested; about 90% of the fixtures' lines match the food list on their own. Imported recipes show where they came from.
- **v2.16 (M6 shop, cook, replan):** **Shop** shows the approved plan's list (only what's missing, in real packages) by store tab and aisle, with one money line ("$x estimated · $y in the cart · n left"). One tap checks an item off and puts it in the pantry at its estimated price, in the freezer when the plan needs it after its fridge life ("Freeze some"); tapping a price corrects it and remembers it for that store. Extras ("Also get") aren't counted. **Refresh** re-checks the pantry; **Done shopping** marks the rest "Not bought" and offers a replan around them. **Today** lists today's meals with a round **Mark as made** tick; ⋯ gives Made half / Didn't make it / We ate out / undo. Making a meal takes its ingredients from the pantry, soonest use-by first, for everyone eating it now or as leftovers later (plus staple sides and the toddler's milk); changing the answer puts them back. Skipping a meal offers **Replan the rest of the week**: settled meals and kept meals stay, leftovers already cooked come from the fridge. Meals from days gone by count as made the next morning, and once the week ends **How did last week go?** lists them, pre-set to Made, to correct. Today also shows the shopping-day card (1. Check the plan 2. Shop) and what to use soon. On the Plan, a week under way shows Made / Didn't make it tags, settled meals can't be swapped, swap/shuffle/tight week only change what's still to come, and a weekday can be marked **Daycare closed** (only that day's lunches are re-planned).
- **v2.15 (M5b plan screen):** The Plan tab makes the week's plan ("Plan the week from Sat, Dec 5": today if it's shopping day, otherwise the next one) and shows one money number, the health word, a single "Before you shop" note for anything Saturday breakfast needs before the trip, "How is this worked out?" and a **Tight week** switch, which re-plans with no credit for bigger packs. Seven day cards show the dinner and a one-line summary, and open to every meal with its explanation and Kept / Leftovers tags. Tapping a meal gives **Swap · Keep this · Recipe** and who eats how much. Swap lists the 4 best replacements, each re-priced against the whole week ("Saves $x" / "Costs $x more", healthier or not), leaving out any that would break a rule. A swapped-in meal is kept automatically and nothing else changes. **Shuffle the rest** re-plans around kept meals (a kept leftover also keeps the meal it came from); **Looks good · make my list** makes the plan the week's plan and opens Shop. **Sunday prep** lists make-ahead food, packed lunches and smoothie freezer packs for Mon–Fri that keep from Sunday to the day they're eaten. One plan per week for now; M6 keeps cooked meals when re-planning.
- **v2.14 (M5a planner engine):** The planner runs in a Web Worker and saves its plan to the database as a draft (meals, shopping list, totals), replacing any earlier draft for the week; kept meals carry over. Broken rules come back in plain words ("Nothing fits Monday’s daycare lunch. It needs a recipe that is packable, nut-free…"), so the plan screen can say what blocks a plan (PLAN-16). New: the portion cap with staple sides (§4.3); a dish's appearances are counted across every meal, leftovers included, with each one past 4 a week costing more than the last; packed lunches can be one batch eaten over several days; one-off lunch overrides (daycare closed); a person whose day is already full skips the snack; the easy night is now a hard house rule like the others, checked only when some weeknight dinner could be easy. The scenario suite (§8) and property tests run on the real catalog and library. A first plan from 500 recipes takes about 0.35 s on CI (about 1.4 s on a phone 4× slower).
- **v2.13 (daily smoothie):** Optional daily smoothie (PREF-10, off by default): a slot after breakfast that takes only the 3 new nut-free smoothie recipes (starter library version 2, 63 recipes), with a fixed portion (adults 10% of the day, toddler 6%). The demo site now deploys from `main`.
- **v2.12 (design review: meal-prep additions):** House rules (ingredient caps, protein variety, a vegetable with every dinner, an easy night), a Never-plan view of disliked recipes and a Freeze-cooked-meals setting (off), all in Settings and enforced by the planner (PREF-8, PREF-9; DESIGN §4a). The Sunday prep screen moves into M5b/M6, the daily smoothie is next, and the monthly bulk trip is a v2 candidate.
- **v2.11 (M4 recipes):** Recipe list with search, meal type, and quick filters (favorites, 15/45 minutes, packable, nut-free, cuisine) kept in the address so Back returns to the same view; each row shows the food cost per serving. Recipe page: cost, allergen tags (household allergies in orange), "Not checked for nuts" when a line isn't in the food list, prep notes for each planned-for child's age, ingredients marked In pantry / Use soon / Running low, steps, per-serving nutrition, and a Favorite / It's fine / Don't plan this rating. Editor: ingredients typed one per line and checked against the food list as you type, with live calories, cost and allergens. Editing a starter recipe keeps its id (so ratings stay) and makes it the user's copy, which library updates skip; "Restore the original" undoes it. Only the user's own recipes can be deleted. Cost per serving leaves out have/low/out staples, which cost nothing per use (§4). "Mark as made" moves to M6, where it belongs to a planned meal.
- **v2.10 (M3 inventory, onboarding, backup):** A 4-step setup (who's eating, allergies and foods to avoid, shopping, what you have) gets a new user to a usable pantry in about a minute. Pantry: food items with estimated use-by dates, manual add with autocomplete and unit conversion, edit and remove, have/low/out for staples and spices, and a weekly "still there?" check. Backup: save to a JSON file, restore with a confirmation that shows what's in it, refuse files that aren't backups, and a reminder after 7 days. The seed catalog and starter library load on first run and refresh on version bumps without touching the user's edits. Selected segmented-control options get an outline so they stand out in dark mode.
- **v2.9 (M2b starter library):** 60 original mild recipes (12 breakfasts, 12 lunches, 26 dinners, 10 snacks), built and validated with the catalog. Running the spike planner on the real data showed the soft dinner-repeat penalty losing to grocery cost (the same two dinners all week from an empty pantry), so the weekly dinner limit is now a hard rule. New M5a issues in SPIKE.md.
- **v2.8 (M2a catalog):** 295 ingredients built from USDA SR Legacy plus a curated list (`npm run catalog:build`, `catalog:check`); see CATALOG.md. Conservative allergen tags (granola, granola bars, chocolate chips, bagels, condensed tomato soup) and a name-based allergen check in validation.
- **v2.7 (planner spike):** Saturday-breakfast-before-shopping became a soft cost with a heads-up; new variety settings (same dish twice in a day, back-to-back dinners, snack limit); `pantryValueUsedCents` for "used $X of food you had". Open issues for M5a in SPIKE.md.
- **v2.6:** the owner chose an **end-of-week check** over silent next-morning confirmation: meals are still deducted provisionally when their day passes, and a ~30-second Saturday check corrects them before the new plan (PLAN-23, INV-5).
- **v2.5 (ease-of-use review):** meals count as made by default (no reconciliation step); Keep / Shuffle replace Lock / Regenerate; 4-step onboarding; no price prompts while shopping; plain-language UI rules (DESIGN §1a).
- **v2.4 (design phase):** fixed a double count. Waste is no longer part of true cost: purchased spoilage = no credit; owned spoilage = 0.5× waste-aversion penalty in the score only. Carryover factor 0 = "cash-tight week". See DESIGN.md §5 and worked examples.
- **v2.3 (third deep review):** fixed health-penalty aggregation (household-level, capped at $1.50/day for any household size); per-person health score with calorie weighting; defined a fruit/veg serving; age-specific slot shares and calorie-gap closing via snacks and milk; carryover only with ≥ 4 days of life left; cheapest package mix; status-item costing; cost worked-example stub; milestone sizes, build-order notes, planner spike, MVP cut line; requirements traceability table.
- **v2.2.1:** confirmed 15-min quick caps, adults 2,400 kcal each (+400 breastfeeding), looser variety defaults.
- **v2.2 (second deep review):** per-adult calorie reference + breastfeeding +400 kcal; toddler milk counted in nutrition; nut-free defined (peanuts + tree nuts); more toddler hazards (nut butters, high-mercury fish); quick caps for weekday breakfast and daycare-lunch prep; one-off schedule overrides (daycare closed); done-shopping / not-bought handling; end-of-week reconciliation; variety and preference defaults with dollar penalties; starter-library mix; medical disclaimer; baby-food mode as the next candidate.
- **v2.1:** household is 2 adults + a 2-year-old (daycare lunch) + a breastfed baby (not planned); toddler rules (food safety, sodium 1,200 mg, milk staple, spicy note); Saturday shopping with a Sat→Fri week; 45-min weeknight cap made a hard rule; proposed defaults confirmed.
- **v2 (deep review):** true-cost model replaces "inventory is free" and the expiry bonus; defined 0–100 health score that maps to $/day; calorie and produce safety floors; calorie-based portions by age; allergens derived from ingredients, with unmatched = unverified; shopping-day and shelf-life timing; leftover shelf life and freezing; person-group lunches in the data model; inventory lots with FIFO; onboarding with seed price estimates; pantry check, skipped/ate-out and replan from today; backup moved into the MVP; paste-text import as an offline fallback; seeded planner; migrations and seed versioning; WebKit testing, benchmark and migration tests; M2 and M5 split; new open questions.
- **v1:** initial plan.
