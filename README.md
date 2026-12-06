# Meal Planner

A simple family meal planner that installs on your phone as an app. All data stays on the device.

## What it does

- **Plan:** one tap plans a week of meals: breakfast, lunch and dinner by default, snacks optional. It keeps the bill at the till low: each recipe is costed by what it adds to the shopping list, so it uses what's in your pantry first (above all what's about to go off) and shares ingredients and packs across the week. A dish appears at most 3 times a week. The top of the screen shows what's still to buy. Tap a meal to mark it **Cooked** (its ingredients come out of the pantry), swap it (alternatives are ranked, each with "Uses chicken thighs before they go off · about $4.20 more to buy"), keep it or skip it. **Shuffle the rest** re-plans everything you haven't kept or cooked.
- **Shop:** what the week still needs, scaled to your household, minus the pantry, bought in whole packs at the cheapest pack size, with an estimated total. Prices start as built-in estimates; tap one to put in what your store charges. Add your own items, tick things off, and put ticked items in the pantry (with amounts and estimated use-by dates). Share the list as text.
- **Pantry:** what you have, with optional amounts ("2 lb chicken") and use-by dates (estimated, editable). Food that goes off within 4 days is listed under **Use soon**. An item with no amount counts as "enough", and so do spices, oils and sauces.
- **Recipes:** 63 starter recipes, plus your own. Add, edit, delete, favorite (favorites are planned more often).
- **Settings:** how many people, which meals to plan, foods to avoid, and backup/restore to a file.

The first time it runs after the update from the earlier, larger version, the app copies that version's recipes, favorites, pantry (with amounts and use-by dates), prices you entered, and household size.

## Code

| File | What's in it |
|---|---|
| `src/planner.ts` | The planner: costing each choice, repeat limits, swaps |
| `src/kitchen.ts` | What the week needs, what the pantry covers, what's left to buy and its cost, cooking |
| `src/foods.ts`, `src/foods.json` | 295 built-in foods: pack sizes and estimated prices, how long they keep, unit conversions |
| `src/ingredients.ts` | Reading ingredient lines ("1 1/2 cups rolled oats") |
| `src/db.ts` | On-device storage (IndexedDB via Dexie), first-run setup, backup |
| `src/starter.ts` | The starter recipes |
| `src/screens/` | One file per screen |

## Develop

```bash
npm install
npm run dev          # http://localhost:5173
npm run typecheck
npm test             # unit tests (Vitest)
npm run e2e          # browser tests (Playwright; builds and serves the app)
```

To try it on a phone, run `npm run build && npm run preview -- --host`, open the shown address on the phone (same Wi-Fi), and choose **Add to Home Screen**.

## Later

Left out for now to keep things simple. The earlier version in git history has working code for most of these: barcode scanning, recipe import from a URL, receipt import, nutrition and health scores, the "true cost" model (counting the value of pantry food used and leftover packs), leftovers planning, daycare/toddler rules, multiple stores, and a weekly budget cap.
