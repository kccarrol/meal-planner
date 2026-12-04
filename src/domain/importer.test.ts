import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Catalog } from '../catalog/build';
import catalogJson from '../catalog/catalog.json';
import { checkLines, recipeFromDraft } from '../data/recipes';
import type { Ingredient } from '../data/schema';
import {
  cleanText, draftFromHtml, findRecipe, importFromUrl, ImportError, isoMinutes, jsonLdBlocks, normalizeUrl, parsePastedRecipe,
  textMinutes, yieldServings
} from './importer';
import { recipeFacts } from './nutrition';

const catalog = catalogJson as unknown as Catalog;
const byId = new Map<string, Ingredient>(catalog.ingredients.map((i) => [i.id, i]));
const fixture = (name: string) => readFileSync(new URL(`./import-fixtures/${name}`, import.meta.url), 'utf8');

describe('pieces', () => {
  it('reads durations, yields and text', () => {
    expect(isoMinutes('PT1H30M')).toBe(90);
    expect(isoMinutes('P0DT0H20M')).toBe(20);
    expect(isoMinutes('PT0.5H')).toBe(30);
    expect(isoMinutes('PT0M')).toBeUndefined();
    expect(isoMinutes('15 mins')).toBe(15);
    expect(textMinutes('1 hr 15 mins')).toBe(75);
    expect(textMinutes('1 hour')).toBe(60);
    expect(yieldServings(['4', '4 servings'])).toBe(4);
    expect(yieldServings('Makes 12 muffins')).toBe(12);
    expect(yieldServings(8)).toBe(8);
    expect(yieldServings('a few')).toBeUndefined();
    expect(cleanText('Mash &amp;frac12; <b>banana</b> &#8211; fine')).toBe('Mash ½ banana – fine');
  });

  it('finds a recipe however it is nested, and skips broken blocks', () => {
    expect(jsonLdBlocks('<script type="application/ld+json">{not json</script>')).toEqual([]);
    expect(findRecipe([{ '@type': 'Thing', x: { y: [{ '@type': ['Recipe'], name: 'Deep' }] } }])?.name).toBe('Deep');
    expect(draftFromHtml('<html><body>No data here</body></html>')).toBeUndefined();
  });

  it('checks addresses', () => {
    expect(normalizeUrl('example.com/recipe')).toBe('https://example.com/recipe');
    expect(normalizeUrl('javascript:alert(1)')).toBeUndefined();
    expect(normalizeUrl('  ')).toBeUndefined();
  });
});

// Ten pages shaped like the common recipe plugins and site builders publish them.
const CASES: { file: string; title: string; servings: number; active: number; total: number; lines: number; steps: number; meal?: string; cuisine?: string; spicy?: boolean }[] = [
  { file: '01-graph-sections.html', title: 'Sheet-Pan Chicken & Potatoes', servings: 4, active: 15, total: 50, lines: 5, steps: 3, meal: 'dinner', cuisine: 'american' },
  { file: '02-entities-steps.html', title: 'Easy Banana Bread', servings: 10, active: 10, total: 70, lines: 6, steps: 3, meal: 'breakfast' },
  { file: '03-type-array.html', title: 'Weeknight Turkey Chili', servings: 6, active: 20, total: 45, lines: 5, steps: 3, meal: 'dinner', cuisine: 'mexican' },
  { file: '04-top-level-array.html', title: 'Veggie Fried Rice', servings: 4, active: 10, total: 25, lines: 5, steps: 2, cuisine: 'asian' },
  { file: '05-string-instructions.html', title: 'Overnight Oats', servings: 2, active: 5, total: 485, lines: 4, steps: 3, meal: 'breakfast' },
  { file: '06-main-entity.html', title: 'Red Lentil Soup', servings: 6, active: 10, total: 40, lines: 4, steps: 2, meal: 'lunch', cuisine: 'italian-med' },
  { file: '07-two-blocks-total-only.html', title: 'Fluffy Pancakes', servings: 8, active: 20, total: 70, lines: 5, steps: 3, meal: 'breakfast', cuisine: 'american' },
  { file: '08-days-duration-spicy.html', title: 'Chicken Tacos', servings: 4, active: 15, total: 40, lines: 5, steps: 2, meal: 'dinner', cuisine: 'mexican', spicy: true },
  { file: '09-raw-newline.html', title: 'Apple Muffins', servings: 12, active: 15, total: 37, lines: 4, steps: 2, meal: 'snack' },
  { file: '10-legacy-cdata.html', title: 'Tomato Pasta', servings: 4, active: 5, total: 25, lines: 4, steps: 3, cuisine: 'italian-med' }
];

describe('importing from web pages (JSON-LD)', () => {
  for (const c of CASES) {
    it(c.file, () => {
      const d = draftFromHtml(fixture(c.file), 'https://example.com/r')!;
      expect(d).toBeDefined();
      expect(d.title).toBe(c.title);
      expect(d.servings).toBe(c.servings);
      expect(d.activeMin).toBe(c.active);
      expect(d.totalMin).toBe(c.total);
      expect(d.lines).toHaveLength(c.lines);
      expect(d.steps).toHaveLength(c.steps);
      if (c.meal) expect(d.mealTypes).toContain(c.meal);
      if (c.cuisine) expect(d.cuisine).toBe(c.cuisine);
      expect(d.spicy).toBe(!!c.spicy);
      expect(d.source).toBe('import');
      expect(d.sourceUrl).toBe('https://example.com/r');
      for (const l of [...d.lines, ...d.steps]) expect(l).not.toMatch(/&[a-z#0-9]+;|<\/?[a-z]/i);
    });
  }

  it('matches most imported lines to the food list', () => {
    let found = 0, all = 0;
    for (const c of CASES) {
      const checks = checkLines(draftFromHtml(fixture(c.file))!.lines, catalog.ingredients);
      all += checks.length;
      found += checks.filter((x) => x.ingredient && x.issue !== 'unmatched').length;
    }
    expect(found / all).toBeGreaterThanOrEqual(0.85);
  });

  it('an unmatched line keeps a recipe off daycare lunches until an ingredient is picked for it', () => {
    const d = draftFromHtml(fixture('10-legacy-cdata.html'))!;
    const odd = '1 cup dragon fruit nectar';
    expect(checkLines(d.lines, catalog.ingredients).find((x) => x.raw === odd)?.issue).toBe('unmatched');
    const before = recipeFromDraft(d, 'r', catalog.ingredients);
    expect(before.recipe.source).toBe('import');
    expect(recipeFacts(before.recipe, before.lines, byId)).toMatchObject({ verified: false, nutFree: false });

    const juice = catalog.ingredients.find((i) => /juice/.test(i.name) && i.baseUnit === 'ml') ?? catalog.ingredients.find((i) => i.baseUnit === 'ml')!;
    const after = recipeFromDraft({ ...d, picked: { [odd]: juice.id } }, 'r', catalog.ingredients);
    const line = after.lines.find((l) => l.rawText === odd)!;
    expect(line.ingredientId).toBe(juice.id);
    expect(line.qtyBase).toBeGreaterThan(200);
    expect(recipeFacts(after.recipe, after.lines, byId).verified).toBe(true);
  });
});

describe('importing pasted text', () => {
  it('uses headings, meta lines and subheadings', () => {
    const d = parsePastedRecipe(`Cheesy Bean Quesadillas

A quick one the kids love.
Prep time: 10 mins
Cook time: 15 minutes
Serves 4

Ingredients
• 8 flour tortillas
For the filling:
• 1 (15 oz) can black beans, drained
• 1 1/2 cups shredded cheddar

Instructions
1. Mash the beans.
2. Fill the tortillas with beans and cheese.
3. Cook in a dry pan until golden, 3 minutes a side.

Notes
Keeps 3 days in the fridge.`);
    expect(d).toMatchObject({ title: 'Cheesy Bean Quesadillas', servings: 4, activeMin: 10, totalMin: 25, cuisine: 'mexican', source: 'import' });
    expect(d.lines).toEqual(['8 flour tortillas', '1 (15 oz) can black beans, drained', '1 1/2 cups shredded cheddar']);
    expect(d.steps).toEqual(['Mash the beans.', 'Fill the tortillas with beans and cheese.', 'Cook in a dry pan until golden, 3 minutes a side.']);
  });

  it('works without headings', () => {
    const d = parsePastedRecipe(`Egg muffins
6 eggs
1 cup baby spinach, chopped
1/2 cup shredded cheddar
salt and pepper
Whisk the eggs and stir in the spinach and cheese.
Bake in a muffin tin at 350°F for 20 minutes.`);
    expect(d.title).toBe('Egg muffins');
    expect(d.lines).toEqual(['6 eggs', '1 cup baby spinach, chopped', '1/2 cup shredded cheddar', 'salt and pepper']);
    expect(d.steps).toHaveLength(2);
    expect(d.mealTypes).toContain('breakfast');
  });

  it('never throws on odd input', () => {
    for (const t of ['', '   ', 'Ingredients', '1.\n2.\n3.', '<script>x</script>']) expect(() => parsePastedRecipe(t)).not.toThrow();
    expect(parsePastedRecipe('').title).toBe('Pasted recipe');
  });
});

describe('the helper call', () => {
  const page = fixture('03-type-array.html');
  const reply = (body: unknown, status = 200) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

  it('asks the helper for the page and reads its JSON-LD', async () => {
    let asked = '';
    const f = (async (u: string) => { asked = u; return new Response(JSON.stringify({ jsonld: jsonLdBlocks(page) })); }) as unknown as typeof fetch;
    const d = await importFromUrl('https://helper.example.workers.dev', 'site.example/chili', f);
    expect(asked).toBe('https://helper.example.workers.dev/?url=https%3A%2F%2Fsite.example%2Fchili');
    expect(d.title).toBe('Weeknight Turkey Chili');
    expect(d.sourceUrl).toBe('https://site.example/chili');
  });

  it('explains failures in plain words', async () => {
    await expect(importFromUrl('https://h.example', 'not a url at all', reply({}))).rejects.toThrow(ImportError);
    await expect(importFromUrl('https://h.example', 'https://a.example', reply({ jsonld: [] }))).rejects.toThrow(/No recipe found/);
    await expect(importFromUrl('https://h.example', 'https://a.example', reply({ error: 'page too big' }, 502))).rejects.toThrow(/page too big/);
    const down = (async () => { throw new TypeError('offline'); }) as unknown as typeof fetch;
    await expect(importFromUrl('https://h.example', 'https://a.example', down)).rejects.toThrow(/Couldn’t reach the import helper/);
  });
});
