import { expect, test } from '@playwright/test';
import { completeSetup } from './helpers';

test('plan a week with the walkthrough: answers, a picked dish, the plan, then the list', async ({ page }) => {
  test.setTimeout(90_000);
  await completeSetup(page);
  await page.getByRole('link', { name: 'Plan' }).click();
  await page.getByRole('link', { name: /^Plan the week from/ }).click();

  // 1. This week
  await expect(page.getByRole('heading', { level: 1, name: 'This week' })).toBeVisible();
  await page.getByRole('button', { name: 'More guests' }).click();
  await expect(page.getByTestId('guests')).toHaveText('1');
  await page.getByRole('group', { name: 'Meals to plan' }).getByRole('button', { name: 'Snacks' }).click();
  const nights = page.getByRole('group', { name: 'Nights off from cooking' }).getByRole('button');
  await nights.last().click();
  await expect(page.getByTestId('week-summary')).toHaveText('4 people · breakfast, lunch, dinner · 6 dinners to cook');
  // nobody eating blocks the next step
  for (const chip of await page.getByRole('group', { name: 'Who’s eating' }).getByRole('button').all()) await chip.click();
  await page.getByRole('button', { name: 'Fewer guests' }).click();
  await expect(page.getByRole('button', { name: 'Next' })).toBeDisabled();
  for (const chip of await page.getByRole('group', { name: 'Who’s eating' }).getByRole('button').all()) await chip.click();
  await page.getByRole('button', { name: 'More guests' }).click();
  await page.getByRole('button', { name: 'Next' }).click();

  // 2. Dishes you want
  await expect(page.getByRole('heading', { level: 1, name: 'Dishes you want' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Skip · make my plan' })).toBeVisible();
  const first = page.getByRole('list', { name: 'Recipes to add' }).getByRole('button').first();
  const title = (await first.getAttribute('aria-label'))!.replace(/^Add /, '');
  await first.click();
  await expect(page.getByRole('list', { name: 'Your picks' })).toContainText(title);
  const day = page.getByRole('combobox', { name: `Day for ${title}` });
  await day.selectOption({ index: 2 });       // the plan's second day
  await page.getByRole('button', { name: 'Make my plan' }).click();

  // 3. Your plan: the pick is that day's dinner, kept
  await expect(page.getByTestId('plan-cash')).toContainText(/\$\d+\.\d\d groceries/, { timeout: 30_000 });
  await expect(page.getByRole('heading', { level: 1, name: 'Your plan' })).toBeVisible();
  await expect(page.getByTestId('meal-1:dinner')).toHaveCount(0);   // collapsed day
  await page.getByRole('main').locator('button[aria-expanded]').nth(1).click();
  await expect(page.getByTestId('meal-1:dinner')).toContainText(title);
  await expect(page.getByTestId('meal-1:dinner')).toContainText('Kept');
  await expect(page.getByTestId('meal-6:dinner')).toHaveCount(0);
  await page.getByRole('main').locator('button[aria-expanded]').nth(6).click();
  await expect(page.getByTestId('meal-6:dinner')).toHaveCount(0);   // the night off
  await expect(page.getByTestId('meal-6:snack')).toHaveCount(0);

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

test('start over from a draft opens the walkthrough with its answers', async ({ page }) => {
  test.setTimeout(90_000);
  await completeSetup(page);
  await page.getByRole('link', { name: 'Plan' }).click();
  await page.getByRole('link', { name: /^Plan the week from/ }).click();
  await page.getByRole('button', { name: 'More guests' }).click();
  await page.getByRole('button', { name: 'More guests' }).click();
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Skip · make my plan' }).click();
  await expect(page.getByTestId('plan-cash')).toBeVisible({ timeout: 30_000 });
  await page.getByRole('link', { name: 'Cancel' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Week plan' })).toBeVisible();
  await page.getByRole('link', { name: 'Start over' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'This week' })).toBeVisible();
  await expect(page.getByTestId('guests')).toHaveText('2');
});
