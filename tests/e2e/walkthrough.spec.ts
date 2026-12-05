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
  await expect(page.getByTestId('week-summary')).toHaveText('7 days · 4 people · breakfast, lunch, dinner · 6 dinners to cook');
  // nobody eating blocks the next step
  for (const chip of await page.getByRole('group', { name: 'Who’s eating' }).getByRole('button').all()) await chip.click();
  await page.getByRole('button', { name: 'Fewer guests' }).click();
  await expect(page.getByRole('button', { name: 'Next' })).toBeDisabled();
  for (const chip of await page.getByRole('group', { name: 'Who’s eating' }).getByRole('button').all()) await chip.click();
  await page.getByRole('button', { name: 'More guests' }).click();
  // a 6-day plan: the night off was its last day, so it drops out
  await page.getByRole('combobox', { name: 'Plan through' }).selectOption('6');
  await expect(page.getByTestId('week-summary')).toHaveText('6 days · 4 people · breakfast, lunch, dinner · 6 dinners to cook');
  await nights.last().click();
  await expect(page.getByTestId('week-summary')).toHaveText('6 days · 4 people · breakfast, lunch, dinner · 5 dinners to cook');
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
  const dayCards = page.getByRole('main').locator('button[aria-expanded]');
  await expect(dayCards).toHaveCount(6);                            // a 6-day plan
  await dayCards.nth(5).click();
  await expect(page.getByTestId('meal-5:dinner')).toHaveCount(0);   // the night off
  await expect(page.getByTestId('meal-5:breakfast')).toHaveCount(1);
  await expect(page.getByTestId('meal-5:snack')).toHaveCount(0);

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

test('a two-week plan: 14 day cards, a top-up note, and the list for the whole fortnight', async ({ page }) => {
  test.setTimeout(90_000);
  await completeSetup(page);
  await page.getByRole('link', { name: 'Plan' }).click();
  await page.getByRole('link', { name: /^Plan the week from/ }).click();
  await page.getByRole('combobox', { name: 'Plan through' }).selectOption('14');
  await expect(page.getByTestId('week-summary')).toContainText('14 days');
  await expect(page.getByText(/· 14 days$/)).toBeVisible();
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Skip · make my plan' }).click();
  await expect(page.getByTestId('plan-cash')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('main').locator('button[aria-expanded]')).toHaveCount(14);
  await expect(page.getByText(/^Top up .* by \w+day \d+\/\d+/)).toBeVisible();
  await page.getByRole('button', { name: 'Looks good' }).click();
  await expect(page.getByTestId('list-total')).toBeVisible();
  await page.getByRole('button', { name: 'Start shopping' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Shopping' })).toBeVisible();
});
