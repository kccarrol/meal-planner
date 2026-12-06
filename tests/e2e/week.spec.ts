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

  // Today: no shopping card now; the week's meals still to eat, in no order of days. Mark one made, skip one, replan
  await page.getByRole('link', { name: 'Today' }).click();
  await expect(page.getByRole('heading', { name: 'It’s shopping day' })).toBeHidden();
  const left = page.getByRole('region', { name: 'Still to eat this week' });
  await expect(left).toBeVisible();
  const count = async () => Number((await left.getByRole('heading', { level: 2 }).textContent())!.match(/\d+/)![0]);
  const before = await count();
  const tick = left.getByRole('checkbox').first();
  const made = (await tick.getAttribute('aria-label'))!.replace(/^Mark (.*) as made$/, '$1');
  await tick.click();
  const done = page.getByRole('region', { name: 'Done today' });
  await expect(done).toContainText(made);
  await expect(done).toContainText('Made');
  await expect.poll(count).toBe(before - 1);
  await left.getByRole('button', { name: /^More options/ }).last().click();
  await sheet(page).getByRole('button', { name: 'Didn’t make it' }).click();
  await expect(done).toContainText('Didn’t make it');
  await shot(page, 'today-skipped');
  await page.getByRole('button', { name: 'Replan' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Replanning' })).toBeHidden({ timeout: 30_000 });
  await expect(page.getByRole('button', { name: 'Replan' })).toBeHidden();

  // The plan shows what's been eaten as progress on each dish, not days
  await page.getByRole('link', { name: 'Plan' }).click();
  await expect(page.getByRole('main')).toContainText(/\d+ of \d+ left|All done/);
  await shot(page, 'plan-underway');

  // Next morning: meals aren't tied to days, so nothing not ticked is assumed made; it's all still to eat
  await at(page, '2026-12-06T08:00:00');
  await page.goto('/');
  await expect(left).toBeVisible();
  await expect(page.getByRole('region', { name: 'Done today' })).toHaveCount(0);
  await expect(page.getByText('How did last week go?')).toBeHidden();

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
