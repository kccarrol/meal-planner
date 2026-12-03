// Nutrition, allergens and safety facts derived from a recipe's lines (schema: RecipeFacts, never stored).
import type { Allergen, Ingredient, Nutrition, Recipe, RecipeFacts, RecipeIngredient } from '../data/schema';

export const ZERO_NUTRITION: Nutrition = { kcal: 0, proteinG: 0, carbG: 0, fatG: 0, fiberG: 0, sodiumMg: 0, addedSugarG: 0 };

export const PRODUCE_SERVING_G = { adult: 80, age1to3: 40 } as const;

export function addNutrition(a: Nutrition, b: Nutrition, k = 1): Nutrition {
  return {
    kcal: a.kcal + b.kcal * k, proteinG: a.proteinG + b.proteinG * k, carbG: a.carbG + b.carbG * k,
    fatG: a.fatG + b.fatG * k, fiberG: a.fiberG + b.fiberG * k, sodiumMg: a.sodiumMg + b.sodiumMg * k,
    addedSugarG: a.addedSugarG + b.addedSugarG * k
  };
}

export function scaleNutrition(n: Nutrition, k: number): Nutrition {
  return addNutrition(ZERO_NUTRITION, n, k);
}

/** Nutrition values are per 100 g / 100 ml, or per 1 item for count-tracked ingredients. */
export function nutritionFor(ing: Pick<Ingredient, 'baseUnit' | 'nutrition'>, qtyBase: number): Nutrition {
  return scaleNutrition(ing.nutrition, ing.baseUnit === 'count' ? qtyBase : qtyBase / 100);
}

/** Edible grams (ml are treated as grams for produce). */
export function gramsOf(ing: Pick<Ingredient, 'baseUnit' | 'gramsPerCount'>, qtyBase: number): number {
  if (ing.baseUnit === 'count') return qtyBase * (ing.gramsPerCount ?? 0);
  return qtyBase;
}

/** Adult-size fruit/veg servings (80 g). Potatoes and other starches don't count. */
export function produceServings(ing: Pick<Ingredient, 'baseUnit' | 'gramsPerCount' | 'isProduce' | 'isStarch'>, qtyBase: number): number {
  if (!ing.isProduce || ing.isStarch) return 0;
  return gramsOf(ing, qtyBase) / PRODUCE_SERVING_G.adult;
}

export const NUT_ALLERGENS: Allergen[] = ['peanut', 'treeNut'];

/**
 * Derive a recipe's facts. Allergens include optional lines (safer). A recipe is verified only when
 * every line matched an ingredient; nut-free requires verified + no peanut/tree nut (PLAN §4.2).
 */
export function recipeFacts(
  recipe: Pick<Recipe, 'servings' | 'nutritionOverride'>,
  lines: RecipeIngredient[],
  byId: Map<string, Ingredient>
): RecipeFacts {
  const allergens = new Set<Allergen>();
  const hazards: RecipeFacts['hazards'] = [];
  let verified = true;
  let total = ZERO_NUTRITION;
  let produce = 0;
  let nova4 = 0;

  for (const line of lines) {
    const ing = line.ingredientId ? byId.get(line.ingredientId) : undefined;
    if (!ing) { verified = false; continue; }
    ing.allergens.forEach((a) => allergens.add(a));
    if (ing.youngChildHazard !== 'none' && !hazards.some((h) => h.ingredientId === ing.id)) {
      hazards.push({ ingredientId: ing.id, level: ing.youngChildHazard, ...(ing.hazardNote ? { note: ing.hazardNote } : {}) });
    }
    if (line.optional) continue;
    const n = nutritionFor(ing, line.qtyBase);
    total = addNutrition(total, n);
    produce += produceServings(ing, line.qtyBase);
    if (ing.nova === 4) nova4 += n.kcal;
  }

  const servings = Math.max(1, recipe.servings);
  const sorted = [...allergens].sort();
  return {
    allergens: sorted,
    verified,
    nutFree: verified && !sorted.some((a) => NUT_ALLERGENS.includes(a)),
    hazards,
    perServing: recipe.nutritionOverride ?? scaleNutrition(total, 1 / servings),
    produceServingsPerServing: produce / servings,
    nova4KcalPerServing: nova4 / servings
  };
}

/** Hazards that apply to a child of this age ("avoid under age 1" for honey). */
export function hazardsForAge(
  facts: RecipeFacts,
  byId: Map<string, Ingredient>,
  ageYears: number
): RecipeFacts['hazards'] {
  return facts.hazards.filter((h) => {
    const ing = byId.get(h.ingredientId);
    if (ing?.avoidUnderAge !== undefined) return ageYears < ing.avoidUnderAge;
    return ageYears < 4;
  });
}
