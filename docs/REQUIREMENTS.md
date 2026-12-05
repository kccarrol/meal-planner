# Meal Planner: Requirements Definition

**Status:** v3.3 (end-of-week check, PLAN-23; aligned with PLAN v2.6)
**Next phases:** Planning → Design → Implementation → Testing

## 1. Goal

A web app that builds weekly meal plans for a family (2 adults, a toddler and a baby) from food already in the pantry, fridge and spice rack. It favors the **lowest grocery spend** first and **healthy, balanced meals** second.

### Priority order (used when goals conflict)
1. **Hard constraints:** dietary restrictions, allergies, disliked or excluded ingredients, and basic safety floors (everyone gets enough calories and a minimum amount of fruit/veg).
2. **Cost:** keep the *true* cost of the week as low as possible: cash spent, plus shelf-stable pantry food used up, minus purchased surplus that carries over, plus anything wasted. Food about to spoil is effectively free to use.
3. **Health:** balanced macros, with limits on sodium, sugar and heavily processed food.
4. **Preference/variety:** favorites, repeat limits, rotation.

## 2. Users & Scope

| Item | Decision |
|---|---|
| Platform | Web app that works well on phones (used in the kitchen and at the store) |
| Users | One user account (no login sharing in v1) |
| Household | **2 adults, a 2-year-old, and a breastfed baby (age 0)**. The baby isn't planned for until starting solids (a per-person toggle). Portions are scaled by age-based calorie needs; ages are entered manually |
| Plan horizon | **Weekly, Saturday → Friday** (shopping on Saturday morning) |
| Meals covered | **Breakfast, lunch, dinner, snacks**, every day |
| Hosting | **Local-first:** installed on the phone as an app, data stored on the device, works offline (see §9) |
| Stores | **2–3 stores**, with prices tracked per store |

**Out of scope for v1:** multiple user accounts or shared households, cloud hosting/sync, live store price APIs, AI-generated recipes, personal calorie/diet *goals* (calorie adequacy is still checked), mid-week top-up trips, ingredient substitution groups.
The data model will be built so multi-user support can be added later.

## 3. Functional Requirements

### 3.1 Inventory (pantry / fridge / freezer / spices)
- **INV-1** Add, edit and remove items with name, quantity, unit, location (pantry, fridge, freezer, spice), purchase date and **expiration date**.
- **INV-2** Manual entry with ingredient autocomplete and unit conversion (for example cups ↔ grams ↔ oz).
- **INV-3** **Barcode scanning** with the phone camera fills in the product name and package size.
- **INV-4** **Receipt import:** upload or photograph a receipt; the app reads the line items on the device. A **required review screen** lets the user correct items before they are added to inventory. Prices are recorded in the price book (§3.4) for that store.
- **INV-5** **Auto-deduct:** when a meal counts as made, its ingredients are subtracted (scaled to the servings made) and leftovers go into inventory as their own items. **Meals not marked otherwise are assumed made once their day has passed** (a provisional deduction, so the pantry stays roughly right during the week), and the **end-of-week check** (PLAN-23) confirms or corrects them.
- **INV-6** Spices and staples can be tracked as "have / low / out" instead of by exact quantity.
- **INV-7** Shows expiring-soon and low-stock items.
- **INV-8** **Expiry is auto-estimated** from each ingredient's shelf life and storage location; the user can edit it.
- **INV-9** The same ingredient can have several **lots** with different expiry dates; the oldest-expiring lot is used first.
- **INV-10** **Pantry check:** a quick weekly review of items likely to be low or expiring (keep / adjust / gone).
- **INV-11** Meals can be marked **Skipped** or **Ate out**, so nothing is deducted for them.

### 3.2 Recipes
- **REC-1** **Built-in starter library** of **about 60** (currently 63, including 3 daily smoothies) budget-friendly family recipes (breakfast, lunch, dinner and snacks), covering American comfort food, Mexican/Tex-Mex, Asian-inspired and Italian/Mediterranean dishes.
- **REC-2** Users can add and edit their **own recipes**.
- **REC-3** **Import from a URL**, reading the schema.org Recipe data most recipe sites publish. The user reviews and fixes the result. This is the only feature that needs a network helper, because browsers can't read other sites directly; it is optional and can be turned off. **Paste-text import** works offline with no helper.
- **REC-4** Each recipe has its ingredients (with quantities), servings, meal type(s), prep/cook time, tags and nutrition. Nutrition is calculated from the ingredients when it isn't supplied.
- **REC-5** Recipes can be scaled to the household size.
- **REC-6** Ratings (favorite, neutral, dislike).
- **REC-7** Recipe flags: **packable** (can be eaten cold or at room temperature, no reheating) and **freezable**. **Allergen facts (e.g. nut-free) are calculated from the ingredients**, never set by hand. A recipe with any ingredient line not matched to the catalog counts as **unverified** and can't be used where allergen certainty is needed (daycare lunches).
- **REC-8** Leftover shelf life for each recipe (default 4 days in the fridge).
- **REC-9** **Swappable vegetables and fruit:** a vegetable or fruit that goes with a dish rather than defining it is written as "…, or any vegetable" / "…, or any fruit" ("12 oz frozen broccoli, or any vegetable" in mac & cheese, "4 clementines, or any fruit" with eggs and toast). The named one is only the default: for each meal the planner picks from the household's vegetable or fruit pool, by the same weight, preferring food already owned (soonest use-by first), then the rest of a package bought earlier in the plan, then the cheapest few, taken in turns so the week isn't all one vegetable. The pick shows in the meal's explanation ("with carrots as the vegetable") and drives the shopping list, the pantry deductions and the toddler prep notes. Excluding the default doesn't rule the dish out. On the meal sheet a **Vegetable** (or **Fruit**) row shows the pick with **Change**: a list of every vegetable or fruit the meal could use, each priced against the week ("Costs $2.18 more", "Same price") with **You have it** on what's in the pantry, plus **Let the planner pick**. A choice is saved with the meal ("with peas as the vegetable (your choice)"), keeps the meal like a swap does, and holds through shuffles, re-pricing and replans while that dish stays in that slot; in a week under way only open meals change. Starter dishes like these are titled generically ("Mac & cheese with veggies"). Calories and produce servings are counted from the default (vegetables for vegetables, fruit for fruit, so close enough).

### 3.3 Meal Plan Generation
- **PLAN-1** Builds a 7-day plan with breakfast, lunch, dinner and snacks for the household.
- **PLAN-2** **Cost-first scoring** using the **true-cost model** (see Priority order and PLAN §4.1). The plan shows both the **cash at the till** and the true cost.
- **PLAN-3** **Expiration priority:** schedules soon-to-expire items earliest in the week.
- **PLAN-4** **Leftover planning:** batch-cooks and reuses food later in the week (for example a roast becomes tacos, or dinner leftovers become lunch).
- **PLAN-5** **Variety rules:** soft limits on repeats, leaning toward repetition to save money: the same dinner up to 2×/week, breakfast up to 5×, daycare lunch up to 3×. These are settings.
- **PLAN-6** **Health scoring:** a 0–100 daily score (macros, fruit/veg, sodium, added sugar, processing) for each person. It converts to dollars so the planner pays at most **$1.50/day** (adjustable) for better health.
- **PLAN-6a** **Safety floors:** daily calories within 85–115% of an age-based reference for each person, and at least 2 fruit/veg servings per person per day.
- **PLAN-7** **Swap / keep:** the user can replace any meal with a ranked list of alternatives, or **keep** meals and **shuffle the rest**. A meal chosen by swapping is kept automatically.
- **PLAN-8** **Learns from preferences:** favorites are boosted, disliked recipes and avoided ingredients are excluded.
- **PLAN-9** Shows the plan's total estimated cost, cost per serving, value of inventory used, and a nutrition summary for each day and the week.
- **PLAN-10** Optional weekly budget cap that triggers a warning. The main target is still the lowest spend.
- **PLAN-11** **Lunches by person group:** each day's lunch is set per group (adults/kids/all) as *home*, *packed* or *daycare*. Packed lunches must be packable; daycare lunches must also be **verified** nut-free and toddler-safe. Dinner leftovers can fill lunches when they meet those rules. Default: Mon–Fri the toddler takes a packed daycare lunch and the adults eat at home; weekends shared at home.
- **PLAN-12** **Snacks:** mostly staple snacks taken from inventory (fruit, yogurt, crackers and so on), with an occasional prepared snack recipe (setting: how many per week).
- **PLAN-13** **Portions:** quantities are scaled by each person's age-based calorie needs (kids' ages set in settings).
- **PLAN-14** **Shopping timing:** the plan starts on shopping day; perishables bought on the trip are scheduled before they spoil, and meals before the trip use only current inventory.
- **PLAN-15** **Replan from today** after skipped meals, eating out or unplanned purchases, keeping meals already cooked.
- **PLAN-16** If no plan meets every hard rule, the app says **which rule** blocks it, and never quietly breaks an allergy rule.
- **PLAN-17** Each meal shows a short explanation (what it uses, cost per serving, health score).
- **PLAN-18** **Weeknight dinners (Mon–Fri) take ≤ 45 minutes of hands-on time.** Weekend batch cooking is encouraged.
- **PLAN-19** **Young-child rules (under 4):** choking-hazard foods are excluded or come with prep notes (e.g. quarter grapes); sodium limit 1,200 mg/day for ages 1–3; about 2 cups of milk a day planned for the toddler and counted in their nutrition; spicy dishes note setting aside the toddler's portion before adding heat. "Nut-free" means no peanuts and no tree nuts.
- **PLAN-20** **Per-adult calorie reference**, with +400 kcal/day for a breastfeeding adult. Current: both adults ~2,400; one breastfeeding (→ 2,800).
- **PLAN-21** **Quick-slot caps:** weekday breakfast ≤ 15 active minutes; daycare-lunch prep ≤ 15 minutes unless it's leftovers.
- **PLAN-22** **One-off schedule overrides** for a given week (daycare closed, sick day); only the affected meals are re-planned.
- **PLAN-23** **End-of-week check:** on shopping day (Saturday morning), before the new week is planned, one screen lists last week's meals that weren't ticked, all pre-set to "Made". The user changes only the ones that didn't happen (Didn't make it / Ate out / Made half) and taps "Looks right"; the pantry is corrected and the new plan uses the corrected pantry. About 30 seconds. Ticking a meal during the week confirms it early so it doesn't appear in the check. If the check is skipped, the assumed outcomes stand.
- **PLAN-24** **Cash-tight week:** a per-plan switch that minimizes cash at the till only (ignores long-term savings from bigger packs or pantry value). Off by default.
- **PLAN-25** **"Plan a week" walkthrough:** planning a week is four short steps. (1) **This week:** how long (2 to 14 days from shopping day; the plan, list, Sunday prep and end-of-week check cover exactly those days. Over a week, weekly limits scale with the length, e.g. tuna once a week is twice in 14 days, and fresh food that can't last from one trip, like the toddler's milk, becomes a "Top up … by …" note instead of a broken rule. After a plan longer than a week, the next plan starts the day after it ends), who's eating (household members can be marked away; guests added as adults), which meals to plan (breakfast, lunch, dinner, snacks), nights off from cooking (no dinner planned), daycare-closed days, and Tight week. (2) **Dishes you want:** pick recipes by meal; each joins the week's meals (no day to choose) and is kept in the plan, spread across the week where it's allowed; a pick that can't be planned at all (an allergy, daycare rules) says why in plain words. (3) **Your plan:** a **list of the week's meals**, grouped as Dinners, Lunches, Daycare lunches, Breakfasts, Smoothies and Snacks, each dish once with how many times it's eaten ("×2") and leftovers listed apart, in no order of days; tapping a dish gives Swap · Keep this · Recipe; shuffle and tight week as on the Plan screen. The Plan and Today tabs keep the day-by-day view, with the planner's suggested day for each meal (it needs one for freshness, leftovers and daycare lunches). (4) **Shopping list:** total, items by aisle, and share/copy as text. The answers are saved with the plan, so later swaps, shuffles and replans keep honoring them; **+ New plan** is always on the Plan screen. When a plan already exists, step 1 first asks **Which plan**: a new plan after every plan there is (the default), or a redo of an existing one. A redo of a draft or of an approved plan not yet started replaces it and starts from its answers. A redo of a plan under way keeps what's been made and bought, ends the old plan the day before, and plans again from today (tomorrow if something was already made today); a draft not yet under way is picked up where it was left. The usual week in Settings is never changed. Days with a meal off or a night out skip the whole-day calorie and produce checks. "Skip the questions" still plans the usual week in one tap.

### 3.4 Prices
- **PRICE-1** A **user-maintained price book**: price per package/unit for each ingredient **for each store** (2–3 stores).
- **PRICE-2** Updated automatically from imported receipts. The most recent price for each store is used for estimates.
- **PRICE-3** The catalog ships with **estimated prices**, clearly marked as estimates, so the first plan works right away. Real prices from shopping check-off and receipts replace them over time.

### 3.5 Shopping List
- **SHOP-1** Generated from the plan, listing only what is missing after subtracting inventory.
- **SHOP-2** **Rounds up to real package sizes.** The extra is counted as expected future inventory.
- **SHOP-3** **Grouped by store section/aisle** (produce, dairy, meat, dry goods, frozen and so on).
- **SHOP-4** Works well on a phone for checking items off. Checked-off items **are added to inventory** at the estimated price, **without interrupting**; any price can be corrected by tapping it.
- **SHOP-5** Shows the estimated total.
- **SHOP-6** **Store assignment:** each item goes to the store where it is cheapest, and the list is split by store. A second store is used only when it saves at least $5 in total (setting).
- **SHOP-7** Extra non-plan items can be added (not counted in the plan's cost). "Refresh" re-checks the list against the current inventory.
- **SHOP-8** **Done shopping:** items left unchecked are marked *not bought*, and the app offers to replan the meals that needed them.

### 3.6 Preferences & Settings
- **PREF-1** Household: each adult's calorie preset and breastfeeding status; each kid's age and whether they eat planned meals; shopping day; lunch schedule per group.
- **PREF-2** Dietary restrictions and allergies (hard exclusions; household-wide in v1).
- **PREF-3** Excluded or disliked ingredients.
- **PREF-4** Variety rules and how far ahead to treat items as "expiring soon".
- **PREF-5** Health weight ($/day), safety floors, pantry carryover factor (default 0.8), and active-time caps (weeknight dinner 45, weekday breakfast 15, daycare lunch 15).
- **PREF-6** **Onboarding in 4 steps:** who's eating (incl. "anyone breastfeeding?"), allergies & foods to avoid, shopping (one store to start + day), and a tap-to-select pantry checklist; a new user gets to a first plan in about 3 minutes.
- **PREF-8** **House rules:** weekly caps on single ingredients (default: canned tuna in at most 1 meal), at most 2 different lunch/dinner recipes per protein, a vegetable with every dinner (a frozen-veg side is added when a dinner is light on vegetables), and one easy weeknight dinner. Each can be turned off. Meals the user keeps don't count against them. "Never plan" lists the recipes rated "Don't plan this".
- **PREF-9** **Freezing cooked meals** is off by default: cooked food stays in the fridge and is eaten that week. Raw food can still be frozen.
- **PREF-10** **Daily smoothie** (optional, off by default): one smoothie each morning after breakfast for everyone planned, from nut-free smoothie recipes whose fruit is bagged into freezer packs on prep day.
- **PREF-7** **Plain language:** the UI shows one money figure per screen, health as a word, and everyday terms (see DESIGN §1a).

## 4. Non-Functional Requirements
- **NFR-1** Mobile-first layout that is easy to use with one hand at the store.
- **NFR-2** Plan generation finishes in under about 5 seconds for a library of around 500 recipes.
- **NFR-3** **Local-first:** all data stays on the device (browser storage); no account or server needed. Works **offline**, including in the store.
- **NFR-4** Data can be exported and backed up (JSON), with a reminder after 7 days without a backup. **This is part of the MVP.**
- **NFR-6** Allergen safety: allergen rules are derived from data and enforced as hard rules; the app reminds users to still check product labels. Nutrition and child-safety rules are general guidance, not medical advice, and the app says so.
- **NFR-7** Works on iPhone Safari and Android Chrome when installed to the home screen.
- **NFR-5** Calculations that can be tested: cost, nutrition and unit-conversion code is covered by unit tests.

## 5. Key Data Entities
See PLAN.md §3 for the full model. Summary: Ingredient (base unit, unit map, nutrition, allergens, shelf life, NOVA) · InventoryLot · Product (barcode → ingredient + package size) · Recipe / RecipeIngredient · PriceEntry · MealPlan / PlannedMeal (with lock and leftover links) · ShoppingList / ShoppingItem · Preferences · Rating.

## 6. External Services (decided)
| Need | Proposal | Notes |
|---|---|---|
| Barcode lookup | **Open Food Facts** (free, open) | Also supplies nutrition and processing level (NOVA score) |
| Nutrition data | Bundled subset of **USDA FoodData Central** (public domain), built by a script | Works offline; no API key at runtime |
| Receipt reading | On-device OCR (**Tesseract.js**) plus line-item matching and a user review step | Receipt OCR is imperfect; the review step is required |
| Recipe import | schema.org/JSON-LD parser through a small optional fetch helper | Browsers can't read other sites directly; the helper is the only part that uses the network |

## 7. Success Criteria
- A week's plan for the household can be generated from inventory in one click.
- The plan visibly uses up expiring items; its cash and true cost are both ≤ a plan that ignores inventory, and it doesn't drain the pantry.
- No plan ever puts an allergen into a meal for someone it's restricted for (verified by automated tests).
- A new user reaches a first plan in about 5 minutes.
- The shopping list can be used in the store, and checking items off updates inventory.
- Cooking a meal updates inventory without re-entering anything.

## 8. Resolved Questions
| Question | Decision |
|---|---|
| Snacks | Mostly staple snacks, with an occasional snack recipe |
| Portions | 2 adults + toddler (2) by calorie need; baby (0) breastfed, not planned |
| Lunches | Weekdays: toddler packed daycare lunch (nut-free, no reheat), adults at home (leftovers); weekends shared |
| Starter library | About 60 recipes: American comfort, Mexican/Tex-Mex, Asian-inspired, Italian/Mediterranean |
| Stores | 2–3 stores, prices tracked per store |
| Receipt review | A review screen is required before items are added |
| Hosting | Local only: installed on the phone as an app, data stays on the phone (confirmed) |
| Shopping day | Saturday morning; plan week Sat→Fri |
| Weeknight cooking | ≤ 45 hands-on minutes |
| Health weight | $1.50/day |
| Cost defaults | Pantry carryover 80%; second store only if it saves ≥ $5; calories 85–115% of age reference |

## 9. Technical Direction (see PLAN.md for details)
- **App:** TypeScript + React (Vite), a **PWA installed on the phone**, with the camera used for barcodes. Works offline.
- **Storage:** on-device database (IndexedDB via Dexie), with JSON export/import for backups.
- **Backend:** none for the core app. One small optional helper for recipe URL import.
- **Planner engine:** a seeded greedy build with local improvement, running in a Web Worker and tested separately (an integer-programming solver remains an option later).
- **Testing:** Vitest + fast-check for unit/property tests; Playwright on Chromium + WebKit for end-to-end tests.
