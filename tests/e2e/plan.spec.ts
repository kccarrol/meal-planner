import { expect, test, type Page } from '@playwright/test';
import { completeSetup } from './helpers';

const sheet = (page: Page) => page.getByRole('dialog');
const mealTitle = async (page: Page, key: string) =>
  (await page.getByTestId(`meal-${key}`).locator('span.font-semibold').first().textContent())!;

test('plan a week, keep and swap meals, shuffle the rest, and approve it', async ({ page }) => {
  test.setTimeout(90_000);
  await completeSetup(page);
  await page.getByRole('link', { name: 'Plan', exact: true }).click();
  await expect(page.getByText('No plan yet')).toBeVisible();
  await page.getByRole('button', { name: 'Skip the questions · plan my usual week' }).click();
  await expect(page.getByTestId('plan-cash')).toContainText(/\$\d+\.\d\d groceries/, { timeout: 30_000 });
  await expect(page.getByText(/Health: (Great|Good|Fair|Needs work)/)).toBeVisible();

  // 7 day cards; the first is open
  const days = page.getByRole('main').locator('button[aria-expanded]');
  await expect(days).toHaveCount(7);
  await expect(days.first()).toHaveAttribute('aria-expanded', 'true');

  // Keep the first dinner
  const dinner = await mealTitle(page, '0:dinner');
  await page.getByTestId('meal-0:dinner').click();
  await expect(sheet(page).getByRole('heading', { name: dinner })).toBeVisible();
  await expect(sheet(page)).toContainText('Who eats what');
  await sheet(page).getByRole('button', { name: 'Keep this' }).click();
  await expect(sheet(page).getByRole('button', { name: '✓ Kept' })).toBeVisible();
  await sheet(page).getByRole('button', { name: 'Close' }).click();
  await expect(page.getByTestId('meal-0:dinner')).toContainText('Kept');

  // Swap the first breakfast: alternatives are priced against the plan
  const before = await page.getByTestId('plan-cash').textContent();
  await page.getByTestId('meal-0:breakfast').click();
  await sheet(page).getByRole('button', { name: 'Swap' }).click();
  const choices = page.getByRole('radiogroup', { name: 'Other meals' }).getByRole('radio');
  await expect(choices.first()).toBeVisible({ timeout: 15_000 });
  await expect(choices.first()).toContainText(/Saves \$|Costs \$.* more|Same price/);
  const pick = (await choices.first().locator('span.font-semibold').first().textContent())!.replace(' (leftovers)', '');
  await choices.first().click();
  await page.getByRole('button', { name: 'Use this meal' }).click();
  await expect(page.getByTestId('meal-0:breakfast')).toContainText(pick);
  await expect(page.getByTestId('meal-0:breakfast')).toContainText('Kept');
  expect(before).toBeTruthy();

  // Shuffle the rest: kept meals stay
  await page.getByRole('button', { name: 'Shuffle the rest' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Shuffling' })).toBeHidden({ timeout: 30_000 });
  await expect(page.getByTestId('meal-0:dinner')).toContainText(dinner);
  await expect(page.getByTestId('meal-0:breakfast')).toContainText(pick);

  // Recipe opens and comes back to the plan
  await page.getByTestId('meal-0:dinner').click();
  await sheet(page).getByRole('link', { name: 'Recipe' }).click();
  await expect(page.getByRole('heading', { level: 1, name: dinner })).toBeVisible();
  await page.getByRole('link', { name: '‹ Plan' }).click();
  await expect(page.getByTestId('plan-cash')).toBeVisible();

  // Approve
  await page.getByRole('button', { name: 'Looks good · make my list' }).click();
  await expect(page).toHaveURL(/\/shop$/);
  await page.getByRole('link', { name: 'Plan', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Go to the shopping list' })).toBeVisible();
});

test('a tight week re-plans and is remembered', async ({ page }) => {
  test.setTimeout(90_000);
  await completeSetup(page);
  await page.goto('/plan');
  await page.getByRole('button', { name: 'Skip the questions · plan my usual week' }).click();
  await expect(page.getByTestId('plan-cash')).toBeVisible({ timeout: 30_000 });
  const tight = page.getByRole('switch', { name: 'Tight week' });
  await expect(tight).toHaveAttribute('aria-checked', 'false');
  await tight.click();
  await expect(tight).toHaveAttribute('aria-checked', 'true', { timeout: 30_000 });
  await page.reload();
  await expect(page.getByRole('switch', { name: 'Tight week' })).toHaveAttribute('aria-checked', 'true');
  await page.getByText('How is this worked out?').click();
  await expect(page.getByText(/is what the shopping list should cost at the till/)).toBeVisible();
});
