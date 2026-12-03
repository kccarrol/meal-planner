// Worked examples for the planner's cost and health model (DESIGN.md §5).
// Run: node docs/design/worked-examples.mjs
// Every number quoted in DESIGN.md comes from here. These cases become unit-test fixtures in M1.

import assert from 'node:assert/strict';

const CARRYOVER = 0.8;        // pantryCarryoverFactor
const KEEPS_DAYS = 4;         // surplus must have >= 4 days of life left after the plan ends
const WASTE_AVERSION = 0.5;   // penalty (not cash) per $ of OWNED food that spoils unused
const HEALTH_WEIGHT = 1.5;    // $ per day, whole household

const r2 = (x) => Math.round(x * 100) / 100;
const keeps = (daysLeftAfterPlan) => daysLeftAfterPlan >= KEEPS_DAYS;

// value of owned stock used: free if it would not keep past the plan, else carryover-factor × value
const drawdown = (value, daysLeftAfterPlan) => (keeps(daysLeftAfterPlan) ? value * CARRYOVER : 0);
// credit for purchased surplus that keeps
const carryoverCredit = (value, daysLeftAfterPlan) => (keeps(daysLeftAfterPlan) ? value * CARRYOVER : 0);

const examples = {};

// E1 — use owned dried beans vs buy canned
{
  const ownedBeans = drawdown(1.5, 365);    // 1 lb dried, keeps for a year
  const buyCanned = 4 * 0.9;                // ~4 cans replace 1 lb dried
  examples.E1 = { ownedBeans: r2(ownedBeans), buyCanned: r2(buyCanned) };
  assert.equal(r2(ownedBeans), 1.2);
  assert.equal(r2(buyCanned), 3.6);
}

// E2 — spinach (owned, $1.80, use by Wed; plan ends Fri) used vs left to spoil
{
  const useIt = { trueCost: drawdown(1.8, -2), wastePenalty: 0 };
  const skipIt = { trueCost: 0, wastePenalty: 1.8 * WASTE_AVERSION };
  examples.E2 = { useIt, skipIt };
  assert.equal(useIt.trueCost, 0);
  assert.equal(r2(skipIt.wastePenalty), 0.9);
}

// E3 — buy a 10 oz spinach bag ($1.80) but recipe needs 7 oz; 3 oz spoils during the plan
{
  const cash = 1.8;
  const credit = carryoverCredit((3 / 10) * 1.8, -1); // spoils before plan end -> no credit
  const trueCost = cash - credit;
  examples.E3 = { cash, credit, trueCost: r2(trueCost) };
  // No separate waste term for PURCHASED surplus: the lost credit already prices it (no double count).
  assert.equal(r2(trueCost), 1.8);
}

// E4 — buy a 5 lb rice bag ($4.50), need 2 lb; 3 lb keeps
{
  const cash = 4.5;
  const credit = carryoverCredit((3 / 5) * 4.5, 300);
  examples.E4 = { cash, credit: r2(credit), trueCost: r2(cash - credit) };
  assert.equal(r2(credit), 2.16);
  assert.equal(r2(cash - credit), 2.34);
}

// E5 — package mix: need 3 lb chicken. 1 lb packs $2.29 vs 5 lb family pack $7.45 (surplus frozen, keeps)
{
  const small = { cash: 3 * 2.29, credit: 0 };
  const family = { cash: 7.45, credit: carryoverCredit(2 * 1.49, 90) };
  small.trueCost = r2(small.cash - small.credit);
  family.trueCost = r2(family.cash - family.credit);
  examples.E5 = { small, family };
  assert.equal(r2(small.cash), 6.87);
  assert.equal(family.trueCost, 5.07);
  // The family pack wins on true cost but costs $0.58 more at the till.
  // Setting the carryover factor to 0 ("cash-tight week") makes the planner pick the small packs.
  const familyCashTight = r2(7.45 - 0 * 2 * 1.49);
  assert.ok(familyCashTight > r2(small.cash));
}

// E6 — household health penalty (calorie-weighted), one day
{
  const people = [
    { name: 'Adult 1 (breastfeeding)', kcal: 2800, score: 80 },
    { name: 'Adult 2', kcal: 2400, score: 76 },
    { name: 'Toddler', kcal: 1000, score: 70 }
  ];
  const kcalSum = people.reduce((s, p) => s + p.kcal, 0);
  const dayScore = people.reduce((s, p) => s + p.kcal * p.score, 0) / kcalSum;
  const penalty = HEALTH_WEIGHT * (100 - dayScore) / 100;
  examples.E6 = { dayScore: r2(dayScore), penalty: r2(penalty) };
  assert.equal(r2(dayScore), 76.84);
  assert.equal(r2(penalty), 0.35);
}

// E7 — is a healthier swap worth it? stir-fry: +$3.20 cash, day score +6
{
  const healthGain = HEALTH_WEIGHT * 6 / 100;   // $ value of +6 points
  const net = 3.2 - healthGain;
  examples.E7 = { healthGain: r2(healthGain), netCostOfSwap: r2(net) };
  assert.equal(r2(healthGain), 0.09);
  assert.ok(net > 0); // not chosen automatically
}

// E8 — dinner portions by calorie need (pasta bake 420 kcal/serving, recipe makes 6)
{
  const shares = [ 2800 * 0.35, 2400 * 0.35, 1000 * 0.25 ];
  const dinnerKcal = shares.reduce((a, b) => a + b, 0);
  const servings = dinnerKcal / 420;
  const scale = servings / 6;
  examples.E8 = { perPerson: shares, dinnerKcal, servings: r2(servings), scaleVsRecipe: r2(scale) };
  assert.equal(dinnerKcal, 2070);
  assert.equal(r2(servings), 4.93);
}

console.log(JSON.stringify(examples, null, 2));
console.log('All worked examples hold.');
