import Dexie, { type EntityTable } from 'dexie';
import {
  DEXIE_SCHEMA_V1,
  type Ingredient, type InventoryLot, type MealPlan, type Meta, type PackageSize, type PlannedMeal,
  type Price, type Product, type Rating, type Recipe, type RecipeIngredient, type Settings,
  type ShoppingItem, type Store
} from './schema';

export const SCHEMA_VERSION = 1;
export const DB_NAME = 'meal-planner';

export interface SettingsRow { key: 'settings'; value: Settings }
export interface MetaRow extends Meta { key: 'meta' }

export class MealPlannerDB extends Dexie {
  ingredients!: EntityTable<Ingredient, 'id'>;
  packageSizes!: EntityTable<PackageSize, 'id'>;
  products!: EntityTable<Product, 'barcode'>;
  inventoryLots!: EntityTable<InventoryLot, 'id'>;
  stores!: EntityTable<Store, 'id'>;
  prices!: EntityTable<Price, 'id'>;
  recipes!: EntityTable<Recipe, 'id'>;
  recipeIngredients!: EntityTable<RecipeIngredient, 'id'>;
  ratings!: EntityTable<Rating, 'recipeId'>;
  mealPlans!: EntityTable<MealPlan, 'id'>;
  plannedMeals!: EntityTable<PlannedMeal, 'id'>;
  shoppingItems!: EntityTable<ShoppingItem, 'id'>;
  settings!: EntityTable<SettingsRow, 'key'>;
  meta!: EntityTable<MetaRow, 'key'>;

  constructor(name: string = DB_NAME) {
    super(name);
    this.version(SCHEMA_VERSION).stores(DEXIE_SCHEMA_V1);
  }
}

export const db = new MealPlannerDB();

/** Creates the meta record on first run; later versions use it to drive seed updates. */
export async function ensureMeta(database: MealPlannerDB): Promise<MetaRow> {
  const existing = await database.meta.get('meta');
  if (existing) return existing;
  const row: MetaRow = { key: 'meta', schemaVersion: SCHEMA_VERSION, catalogVersion: 0, starterLibraryVersion: 0 };
  await database.meta.put(row);
  return row;
}
