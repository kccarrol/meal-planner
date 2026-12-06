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

  // Today: no shopping card now; the plan's meals to make, in any order. Mark a breakfast made, skip a dinner, replan
  await page.getByRole('link', { name: 'Today' }).click();
  await expect(page.getByRole('heading', { name: 'It’s shopping day' })).toBeHidden();
  const toMake = page.getByRole('region', { name: 'Meals to make' });
  const left = async () => Number((await toMake.getByRole('heading').first().textContent())!.match(/(\d+) left/)![1]);
  const before = await left();
  const breakfast = page.locator('[data-testid^="tomake-breakfast:"]').first();
  const breakfastKey = (await breakfast.getAttribute('data-testid'))!;
  await breakfast.getByRole('button', { name: /^Mark .* as made$/ }).click();
  await expect.poll(left).toBe(before - 1);
  await expect(page.getByTestId(breakfastKey)).toContainText('1 done');
  const dinner = page.locator('[data-testid^="tomake-dinner:"]').first();
  await dinner.getByRole('button', { name: /^More options/ }).click();
  await sheet(page).getByRole('button', { name: 'Didn’t make it' }).click();
  await expect.poll(left).toBe(before - 2);
  await shot(page, 'today-skipped');
  await page.getByRole('button', { name: 'Replan' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Replanning' })).toBeHidden({ timeout: 30_000 });
  await expect(page.getByRole('button', { name: 'Replan' })).toBeHidden();

  // The plan shows what's done
  await page.getByRole('link', { name: 'Plan' }).click();
  await expect(page.getByRole('region', { name: 'Breakfasts' })).toContainText('1 of');
  await shot(page, 'plan-underway');

  // A week later: "How did it go?" — anything not ticked counts as made unless changed
  await at(page, '2026-12-12T09:00:00');
  await page.goto('/');
  await expect(page.getByText('How did it go?')).toBeVisible({ timeout: 10_000 });
  await page.getByRole('button', { name: 'Check' }).click();
  await shot(page, 'week-check');
  await sheet(page).getByRole('radio', { name: 'Ate out' }).first().click();
  await sheet(page).getByRole('button', { name: 'Looks right' }).click();
  await expect(page.getByRole('heading', { name: 'How did it go?' })).toBeHidden({ timeout: 15_000 });
  await expect(page.getByText('How did it go?')).toBeHidden();
});
