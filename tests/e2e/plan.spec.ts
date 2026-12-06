import { expect, test, type Page } from '@playwright/test';
import { completeSetup } from './helpers';

const sheet = (page: Page) => page.getByRole('dialog');
/** A kind of meal on the plan (meals aren't tied to days): "Dinners", "Breakfasts", … */
const group = (page: Page, label: string) => page.getByRole('main').getByRole('region', { name: label });
const rowTitle = async (row: ReturnType<Page['locator']>) => (await row.locator('span.font-semibold').first().textContent())!;
const rowFor = (page: Page, label: string, title: string) => group(page, label).getByRole('button').filter({ hasText: title }).first();

test('plan a week, keep and swap meals, shuffle the rest, and approve it', async ({ page }) => {
  test.setTimeout(90_000);
  await completeSetup(page);
  await page.getByRole('link', { name: 'Plan' }).click();
  await expect(page.getByText('No plan yet')).toBeVisible();
  await page.getByRole('button', { name: 'Skip the questions · plan my usual week' }).click();
  await expect(page.getByTestId('plan-cash')).toContainText(/\$\d+\.\d\d groceries/, { timeout: 30_000 });
  await expect(page.getByText(/Health:/)).toHaveCount(0);

  // the week's meals as a list by kind, with no days
  for (const label of ['Dinners', 'Breakfasts', 'Daycare lunches']) await expect(group(page, label)).toBeVisible();
  await expect(page.getByRole('main').locator('button[aria-expanded]')).toHaveCount(0);
  for (const label of ['Dinners', 'Breakfasts', 'Daycare lunches']) await expect(group(page, label)).not.toContainText(/\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun)(day)?\b/);

  // Keep the first dinner
  const firstDinner = group(page, 'Dinners').getByRole('button').first();
  const dinner = await rowTitle(firstDinner);
  await firstDinner.click();
  await expect(sheet(page).getByRole('heading', { name: dinner })).toBeVisible();
  await expect(sheet(page)).toContainText('Who eats what');
  await sheet(page).getByRole('button', { name: 'Keep this' }).click();
  await expect(sheet(page).getByRole('button', { name: '✓ Kept' })).toBeVisible();
  await sheet(page).getByRole('button', { name: 'Close' }).click();
  await expect(rowFor(page, 'Dinners', dinner)).toContainText('Kept');

  // Swap a breakfast: alternatives are priced against the plan
  await group(page, 'Breakfasts').getByRole('button').first().click();
  await sheet(page).getByRole('button', { name: 'Swap' }).click();
  const choices = page.getByRole('radiogroup', { name: 'Other meals' }).getByRole('radio');
  await expect(choices.first()).toBeVisible({ timeout: 15_000 });
  await expect(choices.first()).toContainText(/Saves \$|Costs \$.* more|Same price/);
  const pick = (await choices.first().locator('span.font-semibold').first().textContent())!.replace(' (leftovers)', '');
  await choices.first().click();
  await page.getByRole('button', { name: 'Use this meal' }).click();
  await expect(rowFor(page, 'Breakfasts', pick)).toContainText('Kept');

  // Shuffle the rest: kept meals stay
  await page.getByRole('button', { name: 'Shuffle the rest' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Shuffling' })).toBeHidden({ timeout: 30_000 });
  await expect(rowFor(page, 'Dinners', dinner)).toContainText('Kept');
  await expect(rowFor(page, 'Breakfasts', pick)).toContainText('Kept');

  // Recipe opens and comes back to the plan
  await rowFor(page, 'Dinners', dinner).click();
  await sheet(page).getByRole('link', { name: 'Recipe' }).click();
  await expect(page.getByRole('heading', { level: 1, name: dinner })).toBeVisible();
  await page.getByRole('link', { name: '‹ Plan' }).click();
  await expect(page.getByTestId('plan-cash')).toBeVisible();

  // Approve
  await page.getByRole('button', { name: 'Looks good · make my list' }).click();
  await expect(page).toHaveURL(/\/shop$/);
  await page.getByRole('link', { name: 'Plan' }).click();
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
