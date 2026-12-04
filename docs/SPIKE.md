# Planner spike: results

**Date:** 2026-12-03 · **Code:** `src/planner/engine.ts` (engine), `src/planner/spikeData.ts` (data), `scripts/planner-spike.ts` (runner)
**Run it:** `npm run spike` · options `--seed N`, `--seeds N` (compare several), `--tight` (cash-tight week), `--budget MS`, `--json`

## What was tested
The PLAN §4 planner on hand-written data: 47 ingredients, 21 recipes (5 breakfasts, 4 lunches, 9 dinners, 3 snacks), two stores, and a Saturday pantry with spinach (use by Tue) and ricotta (use by Wed) to use up. Household: two adults (one breastfeeding), a 2-year-old with packed nut-free daycare lunches Mon–Fri, and a baby who isn't planned for. Every recipe line is written in plain text and read by the M1 parser; all 106 lines resolved.

## Verdict: the model works; go ahead with M5a
| Question | Answer |
|---|---|
| Does the cost model give sensible plans? | **Yes.** Food that's about to go off is used first (spinach and ricotta on Saturday). Dinners are sized to make leftover lunches. Cheap staples win. Bigger packs are bought when the extra keeps (about $19 of credit a week). |
| Are hard rules met? | **Yes**, on every seed tried: nut-free packable daycare lunches, the 45/15/15-minute caps, the 85–115% calorie band, the fruit/veg floor, leftovers within 4 days, and nothing bought that spoils before it's used. |
| Under 5 seconds? | **Yes.** A full plan takes the 2-second budget (12–20k evaluations). A usable plan exists after the first restart (~0.3 s). |
| Cash-tight week | Works: cash at the till fell from $83.72 to $74.94 on seed 1, with no carryover credit. |
| Typical week | $80–$88 at the till, $71–$77 true cost, health "Great" (93–95). |

Sample week (seed 2): [spike-sample-week.txt](design/spike-sample-week.txt).

## What the spike found and fixed
1. **Saturday breakfast could never be met.** "Use only what's in the pantry before the morning trip" failed whenever the pantry had no complete breakfast. It's now a soft $3 cost plus a heads-up ("Saturday breakfast needs eggs before the shopping trip"), instead of a broken rule.
2. **Too much repetition.** The first run had peanut-butter toast 13 times and fried rice 6 times in 4 days. Added three settings: same dish twice in a day ($1.00), the same dinner on back-to-back nights ($1.00), and a snack limit (4 a week, $0.25 per extra). *Schema: `Settings.variety` gained 4 fields.*
3. **"Used $X of food you had" was wrong.** It counted only long-keeping food. A separate `pantryValueUsedCents` now holds the full value.
4. **Leftovers showed a cooking time.** They now say "reheat".
5. **Speed.** Date arithmetic and package choices are now precomputed or cached, which doubled throughput.
6. **Plan quality varied by seed** (up to $6 true cost). The search now restarts until the budget runs out, with random picks among the top 3 options on later restarts, and ends each restart with a full improvement sweep. The remaining spread is about $1–3 a week.

## Status after M5a (PLAN v2.14)
- **Portions:** fixed with a per-recipe cap and staple sides (PLAN §4.3).
- **Samey plans:** a dish's appearances are now counted across every meal, leftovers included. On the real library from an empty pantry, a week went from 8 different recipes to 10, and the scenario suite requires at least 9. Fried rice still covers a dinner plus several lunches, because leftovers are the cheapest food there is; the free allowance (4) and the cost per extra time (50¢, rising) are settings.
- **Batch packed lunches:** done: a packed lunch can be leftovers of an earlier lunch.
- **One-off overrides:** done (daycare closed).
- **Search speed:** still a full re-simulation. A first plan from 500 recipes takes about 0.35 s on CI, well inside the target, so incremental evaluation waits.
- **Still open:** status items running "low", freezing part of a dinner for a later week, and replan from today (M6).

## Open issues for M5a (the real planner), as found by the spike
- **Portions by calories alone feel odd for light recipes.** Peanut-butter toast at 25% of 2,800 kcal is about 5 slices, which is how the spike ends up buying 6 loaves. Fix: a per-recipe maximum serving per person, with staples (fruit, milk, yogurt) closing the gap, as PLAN §4.3 already intends for snacks.
- **Snacks are too samey** with only 3 snack recipes. The starter library (M2a) needs about 8, plus staple snacks (fruit, cheese, yogurt) chosen per day.
- **Packed lunches are cooked fresh each day.** Pasta salad on Tue, Thu and Fri should be one batch. Add a "batch for the week" option for packable lunches.
- **Search speed:** evaluation is still a full re-simulation (~0.1 ms). Incremental evaluation (re-cost only the changed day and ingredients) would allow more restarts and close the remaining $1–3 gap.
- **Found on the real catalog and library (M2b):**
  - The weekly dinner limit was a soft $2 penalty, cheaper than a second dinner's groceries, so an empty pantry gave mac & cheese 4 nights plus 3 leftover lunches. **Fixed:** the limit is now a hard rule.
  - Still too samey: banana muffins for 6 breakfasts and several snacks (a recipe used as both breakfast and snack is counted separately for each), and the same dinner can still land on back-to-back nights (a $1 penalty). M5a should count a recipe's uses across all meal types, leftovers included, and weigh repeats against the grocery cost of variety.
  - A first week from an empty pantry is about $155–160 at the till ($98 true cost), because staples (spices, oil, flour, rice) are bought in full packages. Onboarding should collect what's already in the kitchen (M3).
- **Not covered by the spike:** status items running "low" (bought, but not checked against use), freezing part of a dinner for a later week, receipt prices, and one-off overrides (daycare closed).
