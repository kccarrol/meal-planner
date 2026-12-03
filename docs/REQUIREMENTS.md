# Meal Planner: Requirements Definition

**Status:** Draft v2 (requirements phase, open questions answered)
**Next phases:** Planning → Design → Implementation → Testing

## 1. Goal

A web app that builds weekly meal plans for a family of 4 from food already in the pantry, fridge and spice rack. It favors the **lowest grocery spend** first and **healthy, balanced meals** second.

### Priority order (used when goals conflict)
1. **Hard constraints:** dietary restrictions, allergies, disliked or excluded ingredients.
2. **Cost:** keep new grocery spend as low as possible. Using food already on hand, especially food close to expiring, counts as savings.
3. **Health:** balanced macros, with limits on sodium, sugar and heavily processed food.
4. **Preference/variety:** favorites, repeat limits, rotation.

## 2. Users & Scope

| Item | Decision |
|---|---|
| Platform | Web app that works well on phones (used in the kitchen and at the store) |
| Users | One user account (no login sharing in v1) |
| Household | **2 adults + 2 kids** (kids get smaller portions; household can be changed in settings) |
| Plan horizon | **Weekly** |
| Meals covered | **Breakfast, lunch, dinner, snacks**, every day |
| Hosting | **Local-first:** installed on the phone as an app, data stored on the device, works offline (see §9) |
| Stores | **2–3 stores**, with prices tracked per store |

**Out of scope for v1:** multiple user accounts or shared households, cloud hosting/sync, live store price APIs, AI-generated recipes, per-person calorie targets.
The data model will be built so multi-user support can be added later.

## 3. Functional Requirements

### 3.1 Inventory (pantry / fridge / freezer / spices)
- **INV-1** Add, edit and remove items with name, quantity, unit, location (pantry, fridge, freezer, spice), purchase date and **expiration date**.
- **INV-2** Manual entry with ingredient autocomplete and unit conversion (for example cups ↔ grams ↔ oz).
- **INV-3** **Barcode scanning** with the phone camera fills in the product name and package size.
- **INV-4** **Receipt import:** upload or photograph a receipt; the app reads the line items on the device. A **required review screen** lets the user correct items before they are added to inventory. Prices are recorded in the price book (§3.4) for that store.
- **INV-5** **Auto-deduct:** marking a meal as cooked subtracts its ingredients, scaled to the servings made. Leftovers go into inventory as their own items.
- **INV-6** Spices and staples can be tracked as "have / low / out" instead of by exact quantity.
- **INV-7** Shows expiring-soon and low-stock items.

### 3.2 Recipes
- **REC-1** **Built-in starter library** of **about 60** budget-friendly family recipes (breakfast, lunch, dinner and snacks), covering American comfort food, Mexican/Tex-Mex, Asian-inspired and Italian/Mediterranean dishes.
- **REC-2** Users can add and edit their **own recipes**.
- **REC-3** **Import from a URL**, reading the schema.org Recipe data most recipe sites publish. The user reviews and fixes the result. This is the only feature that needs a network helper, because browsers can't read other sites directly; it is optional and can be turned off.
- **REC-7** Recipe flags: **packable** (can be eaten cold or at room temperature, no reheating) and **nut-free**.
- **REC-4** Each recipe has its ingredients (with quantities), servings, meal type(s), prep/cook time, tags and nutrition. Nutrition is calculated from the ingredients when it isn't supplied.
- **REC-5** Recipes can be scaled to the household size.
- **REC-6** Ratings (favorite, neutral, dislike).

### 3.3 Meal Plan Generation
- **PLAN-1** Builds a 7-day plan with breakfast, lunch, dinner and snacks for the household.
- **PLAN-2** **Cost-first scoring:** spends as little as possible on missing ingredients. Food already owned counts as "free" for planning, with a bonus for food close to expiring.
- **PLAN-3** **Expiration priority:** schedules soon-to-expire items earliest in the week.
- **PLAN-4** **Leftover planning:** batch-cooks and reuses food later in the week (for example a roast becomes tacos, or dinner leftovers become lunch).
- **PLAN-5** **Variety rules:** limits on repeats, for example the same dinner at most once a week and the same breakfast at most N times. These are settings.
- **PLAN-6** **Health scoring:** checks the daily macro balance and penalizes high sodium, high added sugar and heavily processed food. This counts for less than cost.
- **PLAN-7** **Swap / lock:** the user can replace any meal with a ranked list of alternatives, or lock meals and regenerate the rest.
- **PLAN-8** **Learns from preferences:** favorites are boosted, disliked recipes and avoided ingredients are excluded.
- **PLAN-9** Shows the plan's total estimated cost, cost per serving, value of inventory used, and a nutrition summary for each day and the week.
- **PLAN-10** Optional weekly budget cap that triggers a warning. The main target is still the lowest spend.
- **PLAN-11** **Lunches:** each day's lunch is set as *home*, *packed* or *school*. Packed lunches must be packable recipes; school lunches must also be nut-free. Dinner leftovers can fill lunches when they meet those rules.
- **PLAN-12** **Snacks:** mostly staple snacks taken from inventory (fruit, yogurt, crackers and so on), with an occasional prepared snack recipe (setting: how many per week).
- **PLAN-13** **Portions:** quantities are scaled per person, with kids at a smaller portion (default 0.6 of an adult's, adjustable).

### 3.4 Prices
- **PRICE-1** A **user-maintained price book**: price per package/unit for each ingredient **for each store** (2–3 stores).
- **PRICE-2** Updated automatically from imported receipts. The most recent price for each store is used for estimates.
- **PRICE-3** Ingredients without a price are marked "unknown cost" and filled with a placeholder estimate. The user is asked to add the real price.

### 3.5 Shopping List
- **SHOP-1** Generated from the plan, listing only what is missing after subtracting inventory.
- **SHOP-2** **Rounds up to real package sizes.** The extra is counted as expected future inventory.
- **SHOP-3** **Grouped by store section/aisle** (produce, dairy, meat, dry goods, frozen and so on).
- **SHOP-4** Works well on a phone for checking items off. Checked-off items **are added to inventory** with the price paid (editable).
- **SHOP-5** Shows the estimated total.
- **SHOP-6** **Store assignment:** each item is assigned to the store where it is cheapest, and the list is split by store (with an option to put everything at one store when the savings are small).

### 3.6 Preferences & Settings
- **PREF-1** Household size, plus optional portion adjustments (adults vs kids).
- **PREF-2** Dietary restrictions and allergies (hard exclusions).
- **PREF-3** Excluded or disliked ingredients.
- **PREF-4** Variety rules and how far ahead to treat items as "expiring soon".
- **PREF-5** Optional target for daily macro balance and limits for sodium and sugar.

## 4. Non-Functional Requirements
- **NFR-1** Mobile-first layout that is easy to use with one hand at the store.
- **NFR-2** Plan generation finishes in under about 5 seconds for a library of around 500 recipes.
- **NFR-3** **Local-first:** all data stays on the device (browser storage); no account or server needed. Works **offline**, including in the store.
- **NFR-4** Data can be exported and backed up (JSON/CSV).
- **NFR-5** Calculations that can be tested: cost, nutrition and unit-conversion code is covered by unit tests.

## 5. Key Data Entities (preliminary)
Ingredient (canonical name, category/aisle, unit-conversion data, nutrition per 100 g) · InventoryItem · Product (barcode → ingredient + package size) · Recipe / RecipeIngredient · PriceEntry · MealPlan / PlannedMeal (with lock and leftover links) · ShoppingList / ShoppingItem · Preferences · Rating.

## 6. Proposed External Services (to confirm in planning)
| Need | Proposal | Notes |
|---|---|---|
| Barcode lookup | **Open Food Facts** (free, open) | Also supplies nutrition and processing level (NOVA score) |
| Nutrition data | **USDA FoodData Central** (free; key needed for the API) or a bundled dataset | Used to calculate recipe nutrition |
| Receipt reading | On-device OCR (**Tesseract.js**) plus line-item matching and a user review step | Receipt OCR is imperfect; the review step is required |
| Recipe import | schema.org/JSON-LD parser through a small optional fetch helper | Browsers can't read other sites directly; the helper is the only part that uses the network |

## 7. Success Criteria
- A week's plan for 4 people can be generated from inventory in one click.
- The plan visibly uses up expiring items, and its new spend is lower than a plan that ignores inventory.
- The shopping list can be used in the store, and checking items off updates inventory.
- Cooking a meal updates inventory without re-entering anything.

## 8. Resolved Questions
| Question | Decision |
|---|---|
| Snacks | Mostly staple snacks, with an occasional snack recipe |
| Portions | 2 adults + 2 kids (kids at a smaller portion) |
| Lunches | All cases: at home, packed/no reheating, nut-free for school, leftovers allowed |
| Starter library | About 60 recipes: American comfort, Mexican/Tex-Mex, Asian-inspired, Italian/Mediterranean |
| Stores | 2–3 stores, prices tracked per store |
| Receipt review | A review screen is required before items are added |
| Hosting | Local only: on-device app (**to confirm:** phone vs home computer) |

## 9. Proposed Technical Direction (to be finalized in design)
- **App:** TypeScript + React (Vite), a **PWA installed on the phone**, with the camera used for barcodes. Works offline.
- **Storage:** on-device database (IndexedDB via Dexie, or SQLite-WASM), with JSON export/import for backups.
- **Backend:** none for the core app. One small optional helper for recipe URL import.
- **Planner engine:** a scoring and optimization module that can be tested separately (greedy search with local improvement to begin with, with the option of an integer-programming solver later).
- **Testing:** Vitest for unit tests (planner, cost, nutrition, units) and Playwright for end-to-end tests.
