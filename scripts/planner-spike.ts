// Planner spike (PLAN §9): run the engine on hand-written data and print the week.
// Run: npm run spike  (options: --seed N  --tight  --budget MS  --seeds N  --json)
import { formatCents } from '../src/domain/money';
import { healthWord } from '../src/domain/health';
import { defaultSettings } from '../src/planner/defaults';
import { plan, type PlannerInput } from '../src/planner/engine';
import {
  SPIKE_INGREDIENTS, SPIKE_PRICES, SPIKE_RECIPE_INGREDIENTS, SPIKE_RECIPES, SPIKE_STORES, SPIKE_UNRESOLVED, spikeInventory
} from '../src/planner/spikeData';

const args = process.argv.slice(2);
const opt = (name: string, dflt: number) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? Number(args[i + 1]) : dflt;
};
const seed = opt('seed', 1), budget = opt('budget', 2000), seeds = opt('seeds', 1);
const tight = args.includes('--tight');

if (SPIKE_UNRESOLVED.length) {
  console.log('Unresolved recipe lines:');
  for (const u of SPIKE_UNRESOLVED) console.log(`  ${u.recipeId}: "${u.line}" (${u.issue})`);
}

const settings = defaultSettings();
if (tight) settings.pantryCarryoverFactor = 0;
const base: Omit<PlannerInput, 'seed'> = {
  startDate: '2026-12-05', settings, ingredients: SPIKE_INGREDIENTS, recipes: SPIKE_RECIPES,
  recipeIngredients: SPIKE_RECIPE_INGREDIENTS, inventory: spikeInventory(), prices: SPIKE_PRICES,
  stores: SPIKE_STORES, ratings: [{ recipeId: 'sheetPan', rating: 'fav', cookedCount: 3 }], timeBudgetMs: budget
};

const ingName = new Map(SPIKE_INGREDIENTS.map((i) => [i.id, i.name]));
const title = new Map(SPIKE_RECIPES.map((r) => [r.id, r.title]));
const storeName = new Map(SPIKE_STORES.map((s) => [s.id, s.name]));

if (seeds > 1) {
  console.log('seed  ok   cash      true cost  health  iterations  ms');
  for (let sd = seed; sd < seed + seeds; sd++) {
    const r = plan({ ...base, seed: sd });
    const e = r.evaluation;
    const h = e.dayScores.reduce((a, b) => a + b, 0) / e.dayScores.length;
    console.log(`${String(sd).padEnd(5)} ${r.ok ? 'yes' : 'NO '}  ${formatCents(e.cashCents).padEnd(9)} ${formatCents(Math.round(e.trueCostCents)).padEnd(10)} ${h.toFixed(1).padEnd(7)} ${String(r.iterations).padEnd(11)} ${Math.round(r.elapsedMs)}`);
  }
  process.exit(0);
}

const r = plan({ ...base, seed });
const e = r.evaluation;
if (args.includes('--json')) { console.log(JSON.stringify({ ...r, evaluation: { ...e, usedExpiring: [...e.usedExpiring] } }, null, 2)); process.exit(0); }

const avg = e.dayScores.reduce((a, b) => a + b, 0) / e.dayScores.length;
console.log(`\n${formatCents(e.cashCents)} groceries · used ${formatCents(Math.round(e.pantryValueUsedCents))} of food you had · Health: ${healthWord(avg)} (${avg.toFixed(1)})${tight ? ' · TIGHT WEEK' : ''}`);
console.log(`true cost ${formatCents(Math.round(e.trueCostCents))} · credit for extra that keeps ${formatCents(Math.round(e.creditCents))} · waste penalty ${formatCents(Math.round(e.wastePenaltyCents))} · health penalty ${formatCents(Math.round(e.healthPenaltyCents))} · variety ${formatCents(Math.round(e.varietyCents))}`);
if (e.warnings.length) console.log(`Heads-up: ${e.warnings.join('; ')}`);
console.log(`${r.ok ? 'All hard rules met' : 'BROKEN RULES: ' + e.violations.join('; ')} · ${r.iterations} evaluations in ${Math.round(r.elapsedMs)} ms\n`);

let day = -1;
for (const m of r.meals) {
  if (m.slot.day !== day) {
    day = m.slot.day;
    console.log(`${m.slot.date} (${['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'][day]}) · health ${e.dayScores[day]!.toFixed(0)}`);
  }
  const who = m.slot.group === 'all' ? '' : m.slot.group === 'kids' ? ' (daycare)' : ' (you two)';
  console.log(`  ${(m.slot.mealType + who).padEnd(20)} ${title.get(m.recipeId)!.padEnd(40)} ${m.explanation}`);
}

console.log('\nShopping list');
const byStore = new Map<string, typeof e.shopping>();
for (const l of e.shopping) byStore.set(l.storeId, [...(byStore.get(l.storeId) ?? []), l]);
for (const [store, lines] of byStore) {
  const total = lines.reduce((t, l) => t + l.cashCents, 0);
  console.log(`  ${storeName.get(store)} · ${formatCents(total)}`);
  for (const l of lines) {
    const pk = l.packages.map((p) => `${p.count} × ${Math.round(p.qtyBase)}`).join(' + ');
    console.log(`    ${ingName.get(l.ingredientId)!.padEnd(26)} ${pk.padEnd(16)} ${formatCents(l.cashCents)}`);
  }
}
