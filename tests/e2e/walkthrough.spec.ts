import { expect, test } from '@playwright/test';
import { completeSetup } from './helpers';

test('plan a week with the walkthrough: answers, a picked dish, the plan, then the list', async ({ page }) => {
  test.setTimeout(90_000);
  await completeSetup(page);
  await page.getByRole('link', { name: 'Plan' }).click();
  await page.getByRole('link', { name: 'Plan my meals' }).click();

  // 1. This week
  await expect(page.getByRole('heading', { level: 1, name: 'This week' })).toBeVisible();
  await page.getByRole('button', { name: 'More guests' }).click();
  await expect(page.getByTestId('guests')).toHaveText('1');
  const meals = page.getByRole('group', { name: 'Meals to plan' });
  await expect(page.getByTestId('count-dinner')).toHaveText('7');
  await expect(page.getByTestId('count-smoothie')).toHaveText('0');      // the daily smoothie is off in Settings
  for (let i = 0; i < 7; i++) await meals.getByRole('button', { name: 'Fewer snacks' }).click();
  await expect(meals.getByRole('button', { name: 'Fewer snacks' })).toBeDisabled();
  await meals.getByRole('button', { name: 'Fewer dinners' }).click();
  await meals.getByRole('button', { name: 'More smoothies' }).click();
  await meals.getByRole('button', { name: 'More smoothies' }).click();
  await expect(page.getByTestId('week-summary')).toHaveText('4 people · 22 meals: 7 breakfasts, 7 lunches, 6 dinners, 2 smoothies');
  // nobody eating blocks the next step
  for (const chip of await page.getByRole('group', { name: 'Who’s eating' }).getByRole('button').all()) await chip.click();
  await page.getByRole('button', { name: 'Fewer guests' }).click();
  await expect(page.getByRole('button', { name: 'Next' })).toBeDisabled();
  for (const chip of await page.getByRole('group', { name: 'Who’s eating' }).getByRole('button').all()) await chip.click();
  await page.getByRole('button', { name: 'More guests' }).click();
  // a 6-day plan: a count can't be more than one a day
  await page.getByRole('combobox', { name: 'Plan for' }).selectOption('6');
  await expect(page.getByTestId('count-breakfast')).toHaveText('6');
  await expect(page.getByTestId('count-dinner')).toHaveText('6');
  await meals.getByRole('button', { name: 'Fewer dinners' }).click();
  await expect(page.getByTestId('week-summary')).toHaveText('4 people · 19 meals: 6 breakfasts, 6 lunches, 5 dinners, 2 smoothies');
  await page.getByRole('button', { name: 'Next' }).click();

  // 2. Dishes you want
  await expect(page.getByRole('heading', { level: 1, name: 'Dishes you want' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Skip · make my plan' })).toBeVisible();
  const first = page.getByRole('list', { name: 'Recipes to add' }).getByRole('button').first();
  const title = (await first.getAttribute('aria-label'))!.replace(/^Add /, '');
  await first.click();
  await expect(page.getByRole('list', { name: 'Your picks' })).toContainText(title);
  await expect(page.getByRole('combobox')).toHaveCount(0);          // no day to choose: it just joins the week
  // smoothies can be picked too (snacks are off this week, so there's no Snack choice)
  const meal = page.getByRole('radiogroup', { name: 'Meal' });
  await expect(meal.getByRole('radio', { name: 'Snack' })).toHaveCount(0);
  await meal.getByRole('radio', { name: 'Smoothie' }).click();
  const firstSmoothie = page.getByRole('list', { name: 'Recipes to add' }).getByRole('button').first();
  const smoothie = (await firstSmoothie.getAttribute('aria-label'))!.replace(/^Add /, '');
  await firstSmoothie.click();
  await expect(page.getByRole('list', { name: 'Your picks' })).toContainText(`Smoothie`);
  await page.getByRole('button', { name: 'Make my plan' }).click();

  // 3. Your plan: a list of the meals, no days; the pick is one of the dinners, kept
  await expect(page.getByTestId('plan-cash')).toContainText(/\$\d+\.\d\d groceries/, { timeout: 30_000 });
  await expect(page.getByRole('heading', { level: 1, name: 'Your plan' })).toBeVisible();
  await expect(page.getByRole('main').locator('button[aria-expanded]')).toHaveCount(0);
  const dinners = page.getByRole('region', { name: 'Dinners' });
  await expect(dinners.getByRole('heading')).toHaveText('Dinners · 5');
  await expect(page.getByRole('region', { name: 'Breakfasts' }).getByRole('heading')).toHaveText('Breakfasts · 6');
  await expect(page.getByRole('region', { name: 'Smoothies' }).getByRole('heading')).toHaveText('Smoothies · 2');
  await expect(page.getByRole('region', { name: 'Smoothies' }).getByRole('button').filter({ hasText: smoothie })).toContainText('Kept');
  await expect(page.getByRole('region', { name: 'Snacks' })).toHaveCount(0);
  const pick = dinners.getByRole('button').filter({ hasText: title });
  await expect(pick).toContainText('Kept');
  await pick.click();
  await expect(page.getByRole('dialog').getByRole('heading', { name: title })).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();

  // Back and forward with the same answers keeps the plan (no re-making)
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('button', { name: 'Make my plan' }).click();
  await expect(page.getByTestId('plan-cash')).toBeVisible();

  // 4. Shopping list
  await page.getByRole('button', { name: 'Looks good' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Shopping list' })).toBeVisible();
  await expect(page.getByTestId('list-total')).toContainText(/\$\d+\.\d\d groceries/);
  await expect(page.getByText(/\d+ things to buy at Aldi/)).toBeVisible();
  await page.getByRole('button', { name: 'Start shopping' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Shopping' })).toBeVisible();
  await expect(page.getByTestId('shop-summary')).toBeVisible();
});

test('New plan on a draft opens the walkthrough with its answers; on an approved plan it offers a new plan or a redo', async ({ page }) => {
  test.setTimeout(90_000);
  await completeSetup(page);
  await page.getByRole('link', { name: 'Plan' }).click();
  await page.getByRole('link', { name: 'Plan my meals' }).click();
  await page.getByRole('button', { name: 'More guests' }).click();
  await page.getByRole('button', { name: 'More guests' }).click();
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Skip · make my plan' }).click();
  await expect(page.getByTestId('plan-cash')).toBeVisible({ timeout: 30_000 });
  await page.getByRole('link', { name: 'Cancel' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Week plan' })).toBeVisible();
  await page.getByRole('link', { name: '+ New plan' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'This week' })).toBeVisible();
  const which = page.getByRole('radiogroup', { name: 'Which plan' });
  await expect(which.getByRole('radio', { name: /^Redo / })).toHaveAttribute('aria-checked', 'true');
  await expect(which.getByRole('radio', { name: /^Redo / })).toContainText('Replaces this draft');
  await expect(page.getByTestId('guests')).toHaveText('2');

  // approve it; New plan is still there, and now starts a new plan after it by default
  await page.getByRole('link', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Looks good · make my list' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Shopping' })).toBeVisible();
  await page.getByRole('link', { name: 'Plan', exact: true }).click();
  await page.getByRole('link', { name: '+ New plan' }).click();
  await expect(which.getByRole('radio', { name: 'A new plan' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('guests')).toHaveText('0');
  await which.getByRole('radio', { name: /^Redo / }).click();
  await expect(which.getByRole('radio', { name: /^Redo / })).toContainText(/Replaces it and its shopping list|Keeps what’s been made/);
  await expect(page.getByTestId('guests')).toHaveText('2');          // a redo starts from that plan's answers
});

test('a two-week plan: 14 dinners on the list, a top-up note, the list for the fortnight, then the same list on the Plan tab', async ({ page }) => {
  test.setTimeout(90_000);
  await completeSetup(page);
  await page.getByRole('link', { name: 'Plan' }).click();
  await page.getByRole('link', { name: 'Plan my meals' }).click();
  await page.getByRole('combobox', { name: 'Plan for' }).selectOption('14');
  await expect(page.getByTestId('count-dinner')).toHaveText('14');
  await expect(page.getByText('Two weeks of meals')).toBeVisible();
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Skip · make my plan' }).click();
  await expect(page.getByTestId('plan-cash')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('region', { name: 'Dinners' }).getByRole('heading')).toHaveText('Dinners · 14');
  await expect(page.getByText(/^Top up .* about \d+ days in/)).toBeVisible();
  await page.getByRole('button', { name: 'Looks good' }).click();
  await expect(page.getByTestId('list-total')).toBeVisible();
  await page.getByRole('button', { name: 'Start shopping' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Shopping' })).toBeVisible();
  // the Plan tab shows the same list of meals, no days
  await page.getByRole('link', { name: 'Plan', exact: true }).click();
  await expect(page.getByText('Two weeks of meals')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Dinners' }).getByRole('heading')).toHaveText('Dinners · 14');
  await expect(page.getByRole('main').locator('button[aria-expanded]')).toHaveCount(0);
});
