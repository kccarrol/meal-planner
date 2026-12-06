# Meal Planner

A simple family meal planner that installs on your phone as an app. All data stays on the device.

## What it does

- **Plan:** one tap plans a week of meals: breakfast, lunch and dinner by default, snacks optional. It favors recipes that use what's in your pantry and share ingredients with the rest of the week, so the shopping list stays short. It keeps some variety: a dish appears at most 3 times a week. Tap a meal to swap it (alternatives are ranked, each with "uses 2 things you have · 3 to buy"), keep it, or skip it. **Shuffle the rest** re-plans everything you haven't kept.
- **Shop:** the week's ingredients, added up and scaled to your household, minus what's in the pantry. Add your own items, tick things off, put ticked items in the pantry, and share the list as text.
- **Pantry:** a plain list of what you have at home.
- **Recipes:** 63 starter recipes, plus your own. Add, edit, delete, favorite (favorites are planned more often).
- **Settings:** how many people, which meals to plan, foods to avoid, and backup/restore to a file.

The first time it runs after the update from the earlier, larger version, the app copies that version's recipes, favorites, pantry and household size across.

## Code

| File | What's in it |
|---|---|
| `src/planner.ts` | The planner: scoring, repeat limits, swaps |
| `src/ingredients.ts` | Reading ingredient lines, pantry matching, the shopping list |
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

Left out for now to keep things simple. The earlier version in git history has working code for most of these: barcode scanning, recipe import from a URL, prices and cost estimates, nutrition and health scores, expiry dates and quantities in the pantry, using up ingredients automatically as meals are cooked, leftovers planning, daycare/toddler rules, and multiple stores.
