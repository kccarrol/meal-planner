import { expect, test, type Page } from '@playwright/test';
import { completeSetup } from './helpers';

const sheet = (page: Page) => page.getByRole('dialog');
const SHOTS = process.env.SHOTS;   // a folder: save screenshots there for a look
const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };
const at = (page: Page, when: string) => page.clock.setFixedTime(new Date(when));

// The whole loop (M6): plan → shop → cook → replan → the pantry follows along → last week's check.
test('plan, shop, cook, replan and check the week', async ({ page }) => {
  test.setTimeout(150_000);
  await at(page, '2026-12-05T08:00:00');          // a Saturday: shopping day
  await completeSetup(page);

  // Today: it's shopping day, step 1 is to check the plan
  await page.getByRole('link', { name: 'Today' }).click();
  await expect(page.getByRole('heading', { name: 'It’s shopping day' })).toBeVisible();
  await shot(page, 'today-shopday');
  await page.getByRole('link', { name: 'Check the plan' }).click();
  await page.getByRole('button', { name: 'Skip the questions · plan my usual week' }).click();
  await expect(page.getByTestId('plan-cash')).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Looks good · make my list' }).click();
  await expect(page).toHaveURL(/\/shop$/);

  // Shop: check off the first thing; it goes in the pantry
  await expect(page.getByTestId('shop-summary')).toContainText('$0.00 in the cart');
  const first = page.getByRole('checkbox', { name: /^Got / }).first();
  const name = (await first.getAttribute('aria-label'))!.replace('Got ', '');
  await first.click();
  await expect(first).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('shop-summary')).not.toContainText('$0.00 in the cart');
  await shot(page, 'shop');
  await page.getByRole('button', { name: 'Done shopping' }).click();
  await expect(page.getByText(/^Shopping done/)).toBeVisible();
  await expect(page.getByText(/not bought$/)).toBeVisible();

  // Pantry has what was bought
  await shot(page, 'shop-done');
  await page.getByRole('link', { name: 'Pantry' }).click();
  await expect(page.getByRole('main')).toContainText(name);

  // Today: no shopping card now; mark breakfast made, skip dinner, replan
  await page.getByRole('link', { name: 'Today' }).click();
  await expect(page.getByRole('heading', { name: 'It’s shopping day' })).toBeHidden();
  const breakfast = page.getByTestId('today-0:breakfast').getByRole('checkbox');
  await breakfast.click();
  await expect(breakfast).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('today-0:breakfast')).toContainText('Made');
  await page.getByTestId('today-0:dinner').getByRole('button', { name: /^More options/ }).click();
  await sheet(page).getByRole('button', { name: 'Didn’t make it' }).click();
  await expect(page.getByTestId('today-0:dinner')).toContainText('Didn’t make it');
  await shot(page, 'today-skipped');
  await page.getByRole('button', { name: 'Replan' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Replanning' })).toBeHidden({ timeout: 30_000 });
  await expect(page.getByRole('button', { name: 'Replan' })).toBeHidden();

  // The plan shows what happened, and settled meals can't be swapped
  await page.getByRole('link', { name: 'Plan', exact: true }).click();
  await expect(page.getByTestId('meal-0:breakfast')).toContainText('Made');
  await shot(page, 'plan-underway');
  await page.getByTestId('meal-0:dinner').click();
  await expect(sheet(page).getByRole('button', { name: 'Swap' })).toBeDisabled();
  await sheet(page).getByRole('button', { name: 'Close' }).click();

  // Next morning: yesterday's open meals count as made by themselves
  await at(page, '2026-12-06T08:00:00');
  await page.reload();
  await page.getByRole('button', { name: /^Saturday · Dec 5 · done/ }).click();
  await expect(page.getByTestId('meal-0:snack')).toContainText('Made', { timeout: 10_000 });
  await expect(page.getByTestId('meal-0:dinner')).toContainText('Didn’t make it');

  // A week later: "How did last week go?"
  await at(page, '2026-12-12T09:00:00');
  await page.goto('/');
  await page.goto('/');                              // autoComplete runs on load; the check appears once it has
  await expect(page.getByText('How did last week go?')).toBeVisible({ timeout: 10_000 });
  await page.getByRole('button', { name: 'Check' }).click();
  await shot(page, 'week-check');
  await sheet(page).getByRole('radio', { name: 'Ate out' }).first().click();
  await sheet(page).getByRole('button', { name: 'Looks right' }).click();
  await expect(page.getByRole('heading', { name: 'How did last week go?' })).toBeHidden({ timeout: 15_000 });
  await expect(page.getByText('How did last week go?')).toBeHidden();
});
