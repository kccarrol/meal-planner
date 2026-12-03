// Small hand-made catalog for unit tests (the real catalog arrives in M2a).
import type { Ingredient, Nutrition } from '../data/schema';

const n = (kcal: number, proteinG: number, carbG: number, fatG: number, sodiumMg = 0, addedSugarG = 0, fiberG = 0): Nutrition =>
  ({ kcal, proteinG, carbG, fatG, fiberG, sodiumMg, addedSugarG });

function ing(p: Partial<Ingredient> & Pick<Ingredient, 'id' | 'name' | 'baseUnit' | 'nutrition'>): Ingredient {
  return {
    aliases: [], aisle: 'pantry', unitMap: {}, nova: 1, allergens: [], youngChildHazard: 'none',
    isProduce: false, shelfLifeDays: {}, trackMode: 'quantity', catalogVersion: 1, userEdited: false, ...p
  };
}

export const CATALOG: Ingredient[] = [
  ing({ id: 'rice', name: 'long-grain rice', aliases: ['rice', 'white rice'], baseUnit: 'g', unitMap: { cup: 185 }, nutrition: n(365, 7.1, 80, 0.7, 5), shelfLifeDays: { pantry: 730 } }),
  ing({ id: 'beans', name: 'black beans', aliases: ['canned black beans'], baseUnit: 'g', unitMap: { can: 425, cup: 172 }, nutrition: n(91, 6, 16, 0.3, 240), nova: 3, shelfLifeDays: { pantry: 730 } }),
  ing({ id: 'garlic', name: 'garlic', baseUnit: 'count', unitMap: { clove: 1, head: 10 }, gramsPerCount: 3, nutrition: n(4.5, 0.2, 1, 0), isProduce: true, aisle: 'produce' }),
  ing({ id: 'salt', name: 'salt', aliases: ['kosher salt', 'sea salt'], baseUnit: 'g', unitMap: { tsp: 6 }, nutrition: n(0, 0, 0, 0, 38758), trackMode: 'status', aisle: 'spices' }),
  ing({ id: 'cumin', name: 'cumin', aliases: ['ground cumin'], baseUnit: 'g', unitMap: { tsp: 2.1 }, nutrition: n(375, 18, 44, 22), trackMode: 'status', aisle: 'spices' }),
  ing({ id: 'oil', name: 'olive oil', aliases: ['extra virgin olive oil'], baseUnit: 'ml', nutrition: n(810, 0, 0, 92), trackMode: 'status' }),
  ing({ id: 'chicken', name: 'chicken thighs', aliases: ['chicken thigh'], baseUnit: 'g', nutrition: n(177, 20, 0, 10, 90), aisle: 'meat', shelfLifeDays: { fridge: 2, freezer: 180 } }),
  ing({ id: 'egg', name: 'eggs', aliases: ['egg'], baseUnit: 'count', gramsPerCount: 50, nutrition: n(72, 6.3, 0.4, 4.8, 71), allergens: ['egg'], aisle: 'dairy', shelfLifeDays: { fridge: 35 } }),
  ing({ id: 'milk', name: 'whole milk', aliases: ['milk'], baseUnit: 'ml', nutrition: n(61, 3.2, 4.8, 3.3, 43), allergens: ['milk'], aisle: 'dairy', shelfLifeDays: { fridge: 7 } }),
  ing({ id: 'pb', name: 'peanut butter', baseUnit: 'g', unitMap: { tbsp: 16 }, nutrition: n(588, 25, 20, 50, 459, 9), allergens: ['peanut'], youngChildHazard: 'prepare', hazardNote: 'spread thinly', nova: 3 }),
  ing({ id: 'honey', name: 'honey', baseUnit: 'g', unitMap: { tbsp: 21 }, nutrition: n(304, 0.3, 82, 0, 4, 82), youngChildHazard: 'avoid', avoidUnderAge: 1 }),
  ing({ id: 'spinach', name: 'baby spinach', aliases: ['spinach'], baseUnit: 'g', unitMap: { cup: 30 }, nutrition: n(23, 2.9, 3.6, 0.4, 79), isProduce: true, aisle: 'produce', shelfLifeDays: { fridge: 5 } }),
  ing({ id: 'potato', name: 'potatoes', aliases: ['potato'], baseUnit: 'g', nutrition: n(77, 2, 17, 0.1, 6), isProduce: true, isStarch: true, aisle: 'produce' }),
  ing({ id: 'tortilla', name: 'flour tortillas', aliases: ['tortillas', 'tortilla'], baseUnit: 'count', gramsPerCount: 45, nutrition: n(140, 3.7, 23, 3.6, 330, 1), allergens: ['wheat'], nova: 4, aisle: 'bakery' }),
  ing({ id: 'peas', name: 'frozen peas', aliases: ['peas'], baseUnit: 'g', unitMap: { cup: 134 }, nutrition: n(77, 5.2, 13.6, 0.4, 108), isProduce: true, aisle: 'frozen', shelfLifeDays: { freezer: 240 } }),
  ing({ id: 'grapes', name: 'grapes', baseUnit: 'g', nutrition: n(69, 0.7, 18, 0.2, 2), isProduce: true, youngChildHazard: 'prepare', hazardNote: 'quarter lengthwise', aisle: 'produce' })
];

export const BY_ID = new Map(CATALOG.map((i) => [i.id, i]));
