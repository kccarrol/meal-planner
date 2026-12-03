# Meal Planner: Project Plan

**Status:** Approved v1 (planning complete)
**Inputs:** [REQUIREMENTS.md](REQUIREMENTS.md) (approved v2)
**Next:** Design phase (screen mockups, detailed data schema, planner scoring examples)

---

## 1. Architecture Overview

```
┌──────────────────────────── Phone (installed PWA, works offline) ────────────────────────────┐
│                                                                                               │
│  UI (React screens)                                                                           │
│    Plan · Shopping · Inventory · Recipes · Cook · Settings                                    │
│        │                                                                                      │
│        ▼                                                                                      │
│  Feature services ── Inventory · Recipes · Planner · Shopping · Pricing · Import              │
│        │                         │                                                            │
│        │                         ▼                                                            │
│        │              Planner engine (Web Worker, pure TypeScript, no UI/DB dependencies)     │
│        ▼                                                                                      │
│  Core domain library (pure TS) ── units · nutrition · cost · package rounding · matching     │
│        │                                                                                      │
│        ▼                                                                                      │
│  On-device database (IndexedDB via Dexie) ── seeded with ingredient catalog + 60 recipes      │
│                                                                                               │
│  Device capabilities: Camera (barcodes, receipt photos) · OCR (Tesseract.js, on-device)       │
└───────────────────────────────────────────────────────────────────────────────────────────────┘
         │ optional, only when online                    │ optional, only for URL import
         ▼                                               ▼
  Open Food Facts (barcode → product)           Recipe fetch helper (tiny serverless function;
  results cached on device                       returns only the recipe's JSON-LD)
```

**Principles**
- **Local-first:** every core feature works offline. Network calls are optional extras, and their results are cached.
- **Pure core:** cost, nutrition, units and the planner are plain TypeScript with no UI or database code, so they can be unit-tested directly.
- **Planner off the main thread:** it runs in a Web Worker so the UI stays responsive.

## 2. Technology Choices

| Concern | Choice | Why |
|---|---|---|
| Language | TypeScript | Type safety for units, quantities and money |
| UI | React + Vite | Fast builds; large ecosystem |
| Styling | Tailwind CSS | Quick mobile-first layouts |
| Routing | React Router | Standard |
| PWA / offline | vite-plugin-pwa (Workbox) | Installs to the home screen, caches the app for offline use |
| Storage | Dexie (IndexedDB) | Reliable on-device storage, live queries that keep the UI updated |
| Barcode | Native `BarcodeDetector` where available, `zxing-wasm` fallback (iOS) | Works on Android and iPhone |
| Receipt OCR | Tesseract.js (English data cached offline) | Runs entirely on the phone |
| Recipe import helper | Cloudflare Worker (free tier), can be turned off | Gets around the browser's cross-site block for URL import only |
| Money | Integer cents | Avoids floating-point rounding errors |
| Testing | Vitest (unit), Playwright (end-to-end, mobile viewport) | Fast, standard |

## 3. Data Model (preliminary)

| Table | Key fields | Notes |
|---|---|---|
| `ingredients` | id, name, aliases[], category/aisle, defaultUnit, gramsPerUnit map, densityGPerMl, nutritionPer100g, novaLevel, isStaple, trackMode (`quantity`/`status`) | Seeded catalog (~300 common items). Aliases grow as receipt and barcode matches are corrected |
| `products` | barcode, ingredientId, brand, packageQty, packageUnit | Barcode → ingredient + package size |
| `packageSizes` | ingredientId, storeId?, qty, unit | Used to round shopping quantities up to whole packages |
| `inventory` | id, ingredientId, qty, unit, location, purchasedAt, expiresAt, status, sourceMealId? | `sourceMealId` marks a leftover |
| `stores` | id, name, sortOrder, aisleOrder? | 2–3 stores |
| `prices` | ingredientId, storeId, priceCents, packageQty, packageUnit, observedAt, source (`manual`/`receipt`) | Price history; the latest one per store is used |
| `recipes` | id, title, mealTypes[], servings, prepMin, cookMin, steps[], tags[], cuisine, packable, nutFree, source (`starter`/`user`/`import`), nutritionOverride? | |
| `recipeIngredients` | recipeId, ingredientId, qty, unit, optional, note | |
| `ratings` | recipeId, rating (`fav`/`neutral`/`dislike`), cookedCount, lastCookedAt | |
| `mealPlans` | id, weekStart, status (`draft`/`active`/`done`), totals snapshot | |
| `plannedMeals` | planId, day, slot (`breakfast`/`lunch`/`dinner`/`snack`), recipeId \| stapleSnack \| leftoverOf, servingsAdult, servingsKid, locked, cookedAt? | |
| `shoppingItems` | planId, ingredientId, storeId, qty, unit, packages, estCents, checked, actualCents? | |
| `settings` | household (adults, kids, kidPortion), lunchSchedule[day → home/packed/school], diet rules, excludedIngredients[], variety rules, healthWeight, expiringSoonDays, snackRecipesPerWeek, importHelperEnabled | One record |

## 4. Planner Engine

### 4.1 What it optimizes
The total cost of a week of meals cannot be found by adding up per-meal costs: two meals that share a bag of spinach cost less than the two priced separately. So the planner scores the **whole week**:

```
score(plan) =  purchaseCost(plan)                 ← dominant; dollars of new shopping after inventory and package rounding
             − expiringValueUsed(plan)            ← credit for using food before it spoils
             + healthWeight × healthPenalty(plan) ← converted to dollar-equivalents
             + varietyPenalty(plan)
             − preferenceBonus(plan)
   (lower is better; hard constraints filter candidates first)
```

**Making "budget over health" a tunable number:** the health penalty is expressed in dollars. The default `healthWeight` means "I'll pay up to about **$1.50 per day** for a noticeably healthier plan, but no more." It is a single setting the user can adjust.

### 4.2 Pipeline
1. **Filter:** remove recipes that break allergies, dietary rules or excluded ingredients, or that are disliked. For packed slots keep only `packable`; for school slots keep only `packable && nutFree`.
2. **Simulate inventory:** a working copy of the inventory that is used up day by day as meals are assigned; leftovers are added to it as they are produced.
3. **Greedy build:** fill slots in date order (dinners first, since they drive leftovers), choosing the lowest *marginal* score given what has already been bought or planned. Meals using food close to expiring land earliest.
4. **Leftovers:** when a dinner is chosen, consider cooking it at 1.5× or 2× and filling a later lunch (or dinner) with the leftovers, if that lowers the total and fits the lunch rules.
5. **Local improvement:** repeatedly try replacing or swapping meals (skipping locked ones) and keep any change that lowers the total score. This catches shared-ingredient savings. Stops after a time limit (~2 s) or when nothing improves.
6. **Snacks:** fill from staples in inventory first, then the cheapest staple purchases, plus N snack recipes per week.
7. **Output:** the plan, the shopping list (assigned to stores and rounded to packages) and an explanation for each meal ("uses expiring spinach, $1.20/serving").

### 4.3 Health scoring (per day, whole household)
- Macro balance compared with standard ranges (carbs 45–65%, fat 20–35%, protein 10–35% of calories).
- Sodium above ~2,300 mg per adult (scaled for kids).
- Added sugar above 10% of calories.
- Share of ultra-processed ingredients (NOVA level 4).
- Vegetable/fruit servings below target.

### 4.4 Lunch groups
On weekdays the household splits at lunch, so the planner fills **two lunch slots**:
- **Kids (2 servings, Mon–Fri):** packed school lunch: `packable && nutFree`, no reheating.
- **Adults (2 servings, Mon–Fri):** at home: any lunch recipe. This is the **main use for dinner leftovers** (cheapest option).
- **Weekends:** one shared home lunch for all 4.

The schedule is set per person group and per day in Settings; the above is the default.

### 4.5 Swap and regenerate
- **Swap:** lists the top 5 alternatives for a slot, each showing how much it changes the week's cost and health.
- **Lock + regenerate:** locked meals are fixed; the planner re-runs everything else.

## 5. Key Flows

| Flow | Steps |
|---|---|
| Weekly planning | Open Plan → "Generate week" → review → swap/lock → "Approve" → shopping list created |
| Shopping | Open list (split by store, then aisle) → check items off → enter actual price (optional) → item goes into inventory |
| Cooking | Today view → "Cooked" → confirm servings → ingredients deducted → leftovers added with an expiry date |
| Receipt | Photo → OCR → match items (aliases + fuzzy matching) → **review screen** → inventory + prices updated |
| Barcode | Scan → local product cache → Open Food Facts (if online) → confirm ingredient + package size → add |
| URL import | Paste URL → helper fetches JSON-LD → ingredient lines parsed and matched → review → save |

## 6. Screens (to be designed next)
1. **Today / Home:** today's meals, expiring-soon items, quick "Cooked" buttons
2. **Week Plan:** 7-day grid (B/L/D/S) with costs, lock icons and tap-to-swap
3. **Shopping List:** grouped by store, then aisle; checkboxes; running total
4. **Inventory:** filter by location; expiry badges; add (manual / scan / receipt)
5. **Recipes:** search and filter (meal type, cuisine, packable, favorites); detail and edit; import
6. **Review screens:** receipt and URL import
7. **Settings:** household, lunch schedule, stores, diet and exclusions, variety, health weight, backup/export

## 7. Milestones

| # | Milestone | Delivers | Done when |
|---|---|---|---|
| **M0** | Project setup | Vite + React + TS + Tailwind + PWA shell, Dexie, Vitest, Playwright, lint, CI | App installs on a phone and opens offline; test suite runs |
| **M1** | Core domain library | Units/conversions, money, nutrition calc, package rounding, ingredient matching | Unit tests pass for conversions, cost and nutrition |
| **M2** | Data + seed | Ingredient catalog (~300), **60 starter recipes**, stores, price book | Seed loads; every recipe's ingredients resolve to the catalog with nutrition |
| **M3** | Inventory | Manual add/edit with autocomplete, locations, expiry, staple status | CRUD works offline; expiring list correct |
| **M4** | Recipes | Browse, filter, detail, create/edit, ratings | User recipe saved and its nutrition calculated |
| **M5** | Planner v1 | Engine (filter, greedy, leftovers, local improvement), plan screen, swap/lock | Generates a week in under 5 s; its cost is lower than an inventory-ignoring baseline in tests |
| **M6** | Shopping + cooking | Shopping list (missing only, packages, store split, aisle groups); check-off → inventory; cooked → deduct + leftovers | Full loop works: plan → shop → cook → inventory updated |
| **M7** | Recipe URL import | Fetch helper + JSON-LD parser + ingredient-line parsing/matching + review screen | Imports from major recipe sites; unmatched ingredients can be mapped on the review screen |
| — | **MVP checkpoint** | M0–M7 | Usable for a real week, with web recipes |
| **M8** | Barcode scanning | Camera scan, product cache, Open Food Facts lookup | Scanning a common product adds the correct item |
| **M9** | Receipt import | OCR, line matching, review screen, price updates | A sample receipt is ≥80% matched; corrections teach aliases |
| **M10** | Polish | Preference learning, backup/restore, storage-persistence prompts, accessibility | End-to-end suite green on mobile viewport |

## 8. Testing Strategy
- **Unit (Vitest):** units, money, nutrition, package rounding, matching, each planner scoring term.
- **Planner scenario tests:** fixed inventories and price books with expected properties, for example "spinach expiring Tuesday gets used by Tuesday", "school lunches are always nut-free", "the plan never costs more than the no-inventory baseline", "locked meals are never changed".
- **Property tests (fast-check):** the plan never breaks a hard constraint; shopping quantity + inventory ≥ planned need.
- **End-to-end (Playwright, phone viewport):** generate → shop → cook loop; offline mode; backup/restore.
- **Fixtures:** sample receipts (images + expected lines), sample recipe JSON-LD pages.

## 9. Risks & Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| iOS may clear website storage | Data loss | Install to the home screen (exempt), request `navigator.storage.persist()`, weekly backup reminders, one-tap export to file |
| Receipt OCR is messy (abbreviations like "GV SHRD CHDR") | Bad matches | Required review step; alias learning from corrections; store-specific alias lists |
| Starter recipe nutrition takes a lot of effort to author | Delays M2 | Calculate nutrition from the ingredient catalog (USDA-based values) instead of entering it per recipe |
| Total cost is not a simple sum | Weaker savings | Whole-week scoring with a local-improvement pass (§4) |
| Ingredient quantity units vary ("1 can", "a pinch") | Bad cost/nutrition | Per-ingredient unit maps; "to taste" items treated as staples |
| Barcode lookup needs the network | Scanning fails offline | Local product cache; manual fallback; lookups queued until back online |
| Tesseract language data is large (~10 MB) | Slow first use | Download on first receipt import, then cache |

## 10. Decisions (resolved)
| Decision | Answer |
|---|---|
| Health weight default | **$1.50/day** extra allowed for a healthier plan (adjustable) |
| MVP scope | M0–M7: manual entry **plus recipe URL import**. Barcode (M8) and receipt import (M9) come after the MVP |
| Default lunch schedule | Mon–Fri: kids = packed school lunch (nut-free, no reheat), adults = at home. Weekends: everyone at home |
