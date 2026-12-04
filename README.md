# Meal Planner

A budget-first meal planner for a family, installed on the phone as an app. It plans the week from what's already in the pantry, fridge and freezer, keeps toddler and allergy rules, and makes a shopping list. All data stays on the device; recipes, the week's plan and the shopping list can be shared with another phone through the share sheet.

- Requirements: [docs/REQUIREMENTS.md](docs/REQUIREMENTS.md)
- Plan and milestones: [docs/PLAN.md](docs/PLAN.md)
- Design: [docs/DESIGN.md](docs/DESIGN.md)

## Develop

```bash
npm install
npm run dev          # http://localhost:5173
npm run typecheck
npm test             # unit tests (Vitest)
npm run e2e          # browser tests (Playwright; builds and serves the app)
node docs/design/worked-examples.mjs   # cost/health model examples
```

To try it on a phone, run `npm run build && npm run preview -- --host`, open the shown address on the phone (same Wi-Fi), and choose **Add to Home Screen**. (Service workers need HTTPS or localhost, so offline mode only works once the app is hosted over HTTPS.)

## Status

M0 (project setup) is done. Next: M1 core library and the planner spike. See [docs/PLAN.md §7](docs/PLAN.md).
