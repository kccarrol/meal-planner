// Build the starter ingredient catalog (PLAN M2a).
//   npm run catalog:build                      merge src/catalog/curated.ts + usda-extract.json → catalog.json, then validate
//   npm run catalog:build -- --usda <dir>      first refresh usda-extract.json from an unzipped SR Legacy CSV download
//   npm run catalog:build -- --check           validate only; exit 1 if catalog.json is stale or invalid
// SR Legacy: https://fdc.nal.usda.gov/download-datasets (public domain). The app never calls USDA at run time.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildCatalog, type UsdaExtract, type UsdaFood } from '../src/catalog/build';
import { CURATED } from '../src/catalog/curated';
import { validateCatalog } from '../src/catalog/validate';
import { buildLibrary, validateLibrary } from '../src/catalog/library';
import { STARTER } from '../src/catalog/starter';

const ROOT = join(import.meta.dirname, '..');
const EXTRACT = join(ROOT, 'src/catalog/usda-extract.json');
const OUT = join(ROOT, 'src/catalog/catalog.json');
const LIB_OUT = join(ROOT, 'src/catalog/starter-library.json');
const args = process.argv.slice(2);
const usdaDir = args.includes('--usda') ? args[args.indexOf('--usda') + 1] : undefined;
const checkOnly = args.includes('--check');

/** Minimal CSV line parser (quoted fields, doubled quotes). */
function parseLine(line: string): string[] {
  const out: string[] = [];
  let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (q) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}
function* rows(file: string): Generator<Record<string, string>> {
  const lines = readFileSync(file, 'utf8').split(/\r?\n/);
  const head = parseLine(lines[0]!);
  for (let i = 1; i < lines.length; i++) {
    if (!lines[i]) continue;
    const f = parseLine(lines[i]!);
    yield Object.fromEntries(head.map((h, j) => [h, f[j] ?? '']));
  }
}

function extract(dir: string): UsdaExtract {
  const wanted = new Set(CURATED.map((c) => c.usda).filter((u): u is string => u !== null));
  const byDesc = new Map<string, number>();
  for (const r of rows(join(dir, 'food.csv'))) if (wanted.has(r['description']!)) byDesc.set(r['description']!, Number(r['fdc_id']));
  const missing = [...wanted].filter((d) => !byDesc.has(d));
  if (missing.length) {
    console.error(`Not found in SR Legacy (${missing.length}):\n  ${missing.join('\n  ')}`);
    process.exit(1);
  }
  const ids = new Set(byDesc.values());
  const NUT: Record<string, keyof UsdaFood['per100g']> = {
    '1008': 'kcal', '1003': 'proteinG', '1005': 'carbG', '1004': 'fatG', '1079': 'fiberG', '1093': 'sodiumMg', '2000': 'sugarsG', '1235': 'addedSugarG'
  };
  const per = new Map<number, Partial<UsdaFood['per100g']>>();
  for (const r of rows(join(dir, 'food_nutrient.csv'))) {
    const id = Number(r['fdc_id']);
    const key = NUT[r['nutrient_id']!];
    if (!key || !ids.has(id)) continue;
    per.set(id, { ...per.get(id), [key]: Number(r['amount']) });
  }
  const portions = new Map<number, UsdaFood['portions']>();
  for (const r of rows(join(dir, 'food_portion.csv'))) {
    const id = Number(r['fdc_id']);
    if (!ids.has(id)) continue;
    portions.set(id, [...(portions.get(id) ?? []), { amount: Number(r['amount']), modifier: r['modifier']!, grams: Number(r['gram_weight']) }]);
  }
  const foods: Record<string, UsdaFood> = {};
  for (const [desc, id] of [...byDesc].sort((a, b) => a[0].localeCompare(b[0]))) {
    const p = per.get(id) ?? {};
    foods[desc] = {
      fdcId: id,
      per100g: {
        kcal: p.kcal ?? NaN, proteinG: p.proteinG ?? 0, carbG: p.carbG ?? 0, fatG: p.fatG ?? 0,
        fiberG: p.fiberG ?? 0, sodiumMg: p.sodiumMg ?? 0, sugarsG: p.sugarsG ?? 0,
        ...(p.addedSugarG !== undefined ? { addedSugarG: p.addedSugarG } : {})
      },
      portions: portions.get(id) ?? []
    };
  }
  return { source: 'USDA FoodData Central, SR Legacy (April 2018 release), public domain', foods };
}

if (usdaDir) {
  const x = extract(usdaDir);
  writeFileSync(EXTRACT, JSON.stringify(x, null, 1) + '\n');
  console.log(`Extracted ${Object.keys(x.foods).length} USDA foods → ${EXTRACT}`);
}

const ex = JSON.parse(readFileSync(EXTRACT, 'utf8')) as UsdaExtract;
const { problems, ...catalog } = buildCatalog(CURATED, ex);
const { problems: libProblems, ...library } = buildLibrary(STARTER, catalog.ingredients);
const { errors: libErrors, stats } = validateLibrary(library, catalog.ingredients);
const errors = [...problems, ...validateCatalog(catalog, CURATED), ...libProblems, ...libErrors];
const json = JSON.stringify(catalog, null, 1) + '\n';
const libJson = JSON.stringify(library, null, 1) + '\n';
const read = (f: string) => { try { return readFileSync(f, 'utf8'); } catch { return ''; } };

if (checkOnly) {
  if (read(OUT) !== json) errors.push('catalog.json is out of date: run npm run catalog:build');
  if (read(LIB_OUT) !== libJson) errors.push('starter-library.json is out of date: run npm run catalog:build');
} else if (!errors.length) {
  writeFileSync(OUT, json);
  writeFileSync(LIB_OUT, libJson);
}

const n = catalog.ingredients.length;
const byAisle = Object.entries(catalog.ingredients.reduce<Record<string, number>>((a, i) => ({ ...a, [i.aisle]: (a[i.aisle] ?? 0) + 1 }), {}))
  .map(([k, v]) => `${k} ${v}`).join(', ');
console.log(`${n} ingredients (${byAisle}), ${catalog.packageSizes.length} package sizes, ${catalog.prices.length} prices`);
console.log(`${library.recipes.length} starter recipes: ${Object.entries(stats.byMeal).map(([k, v]) => `${v} ${k}`).join(', ')} · ` +
  `${stats.quickBreakfasts} quick breakfasts · ${stats.daycareLunches.length} daycare lunches · ${stats.leftoverDinners} leftover dinners · ` +
  `${stats.weeknightDinners} weeknight dinners · ${Object.entries(stats.byCuisine).map(([k, v]) => `${k} ${v}`).join(', ')}`);
if (errors.length) {
  console.error(`\n${errors.length} problem(s):\n  ${errors.join('\n  ')}`);
  process.exit(1);
}
console.log(checkOnly ? 'Catalog and starter library are valid and up to date.' : `Wrote ${OUT} and ${LIB_OUT}`);
