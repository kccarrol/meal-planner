// Default settings for this household (REQUIREMENTS, PLAN §4). Used by onboarding and the planner spike.
import type { HouseRules, Settings } from '../data/schema';

/** House rules from the household's meal-prep habits: tuna once a week, varied proteins, a vegetable every dinner, one easy night. */
export function defaultHouseRules(): HouseRules {
  return {
    ingredientWeeklyCaps: [{ ingredientId: 'tuna', maxMealsPerWeek: 1 }],
    proteinMaxDishesPerWeek: 2,
    vegWithEveryDinner: true,
    easyNightPerWeek: true
  };
}

/** Fills in settings added after a household's setup, so older saved settings keep working. */
export function withSettingsDefaults(s: Settings): Settings {
  const d = defaultSettings();
  return {
    ...s,
    houseRules: { ...d.houseRules, ...(s.houseRules ?? {}) },
    freezeCookedMeals: s.freezeCookedMeals ?? d.freezeCookedMeals,
    dailySmoothie: s.dailySmoothie ?? d.dailySmoothie,
    variety: { ...d.variety, ...(s.variety ?? {}) }
  };
}

export function defaultVariety(): Settings['variety'] {
  return {
    dinnerMaxPerWeek: 2, breakfastMaxPerWeek: 5, daycareLunchMaxPerWeek: 3,
    extraRepeatPenaltyCents: { dinner: 200, breakfast: 25, daycareLunch: 75 },
    consecutiveProteinPenaltyCents: 50, lastWeekDinnerPenaltyCents: 50,
    favoriteBonusCents: 50, favoriteMaxUsesPerWeek: 2,
    snackMaxPerWeek: 4, snackRepeatPenaltyCents: 25,
    sameDayRepeatPenaltyCents: 100, backToBackDinnerPenaltyCents: 100,
    recipeAppearancesFree: 4, recipeAppearancePenaltyCents: 50
  };
}

export function defaultSettings(): Settings {
  const weekday = [{ group: 'adults' as const, mode: 'home' as const }, { group: 'kids' as const, mode: 'daycare' as const }];
  const weekend = [{ group: 'all' as const, mode: 'home' as const }];
  return {
    adults: [
      { id: 'adult1', name: 'Adult 1', kcalRef: 2400, breastfeeding: true },
      { id: 'adult2', name: 'Adult 2', kcalRef: 2400, breastfeeding: false }
    ],
    kids: [
      { id: 'toddler', name: 'Toddler', ageYears: 2, includeInPlans: true },
      { id: 'baby', name: 'Baby', ageYears: 0, includeInPlans: false }
    ],
    lunchSchedule: { sat: weekend, sun: weekend, mon: weekday, tue: weekday, wed: weekday, thu: weekday, fri: weekday },
    shoppingDay: 'sat', shoppingTime: 'morning',
    allergies: [], diets: [], excludedIngredientIds: [],
    healthWeightCentsPerDay: 150,
    pantryCarryoverFactor: 0.8,
    keepsDaysThreshold: 4,
    wasteAversion: 0.5,
    calorieBand: [0.85, 1.15],
    produceFloorPerPerson: 2,
    secondStoreMinSavingsCents: 500,
    caps: { weeknightDinnerMin: 45, weekdayBreakfastMin: 15, daycareLunchMin: 15 },
    variety: defaultVariety(),
    expiringSoonDays: 3,
    snackRecipesPerWeek: 2,
    houseRules: defaultHouseRules(),
    freezeCookedMeals: false,
    dailySmoothie: false
  };
}
