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
  const meals = page.getByRole('group', { name: 'Meals to plan' });
  for (let i = 0; i < 7; i++) await meals.getByRole('button', { name: 'Fewer snacks' }).click();
  await expect(meals.getByRole('button', { name: 'Fewer snacks' })).toBeDisabled();
  await meals.getByRole('button', { name: 'Fewer dinners' }).click();
  await expect(page.getByTestId('count-hint-dinner')).toHaveText('6 of 7 days');
  await expect(page.getByTestId('week-summary')).toHaveText('7 days · 4 people · 7 breakfasts, 7 lunches, 6 dinners');
  // nobody eating blocks the next step
  for (const chip of await page.getByRole('group', { name: 'Who’s eating' }).getByRole('button').all()) await chip.click();
  await page.getByRole('button', { name: 'Fewer guests' }).click();
  await expect(page.getByRole('button', { name: 'Next' })).toBeDisabled();
  for (const chip of await page.getByRole('group', { name: 'Who’s eating' }).getByRole('button').all()) await chip.click();
  await page.getByRole('button', { name: 'More guests' }).click();
  // a 6-day plan: the counts keep their share of the days (6 of 7 dinners → 5 of 6)
  await page.getByRole('combobox', { name: 'Plan through' }).selectOption('6');
  await expect(page.getByTestId('week-summary')).toHaveText('6 days · 4 people · 6 breakfasts, 6 lunches, 5 dinners');
  await page.getByRole('button', { name: 'Next' }).click();

  // 2. Dishes you want
  await expect(page.getByRole('heading', { level: 1, name: 'Dishes you want' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Skip · make my plan' })).toBeVisible();
  const first = page.getByRole('list', { name: 'Recipes to add' }).getByRole('button').first();
  const title = (await first.getAttribute('aria-label'))!.replace(/^Add /, '');
  await first.click();
  await expect(page.getByRole('list', { name: 'Your picks' })).toContainText(title);
  await expect(page.getByRole('combobox')).toHaveCount(0);          // no day to choose: it just joins the week
  await page.getByRole('button', { name: 'Make my plan' }).click();

  // 3. Your plan: a list of the week's meals, no days; the pick is one of the dinners, kept
  await expect(page.getByTestId('plan-cash')).toContainText(/\$\d+\.\d\d groceries/, { timeout: 30_000 });
  await expect(page.getByRole('heading', { level: 1, name: 'Your plan' })).toBeVisible();
  await expect(page.getByRole('main').locator('button[aria-expanded]')).toHaveCount(0);
  const dinners = page.getByRole('region', { name: 'Dinners' });
  await expect(dinners.getByRole('heading')).toHaveText('Dinners · 5');   // 6 days, one night off
  await expect(page.getByRole('region', { name: 'Breakfasts' }).getByRole('heading')).toHaveText('Breakfasts · 6');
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
  await page.getByRole('link', { name: /^Plan the week from/ }).click();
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

test('a two-week plan: 14 dinners on the list, a top-up note, the list for the fortnight, then 14 days on the Plan tab', async ({ page }) => {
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
  await expect(page.getByRole('region', { name: 'Dinners' }).getByRole('heading')).toHaveText('Dinners · 14');
  await expect(page.getByText(/^Top up .* by \w+day \d+\/\d+/)).toBeVisible();
  await page.getByRole('button', { name: 'Looks good' }).click();
  await expect(page.getByTestId('list-total')).toBeVisible();
  await page.getByRole('button', { name: 'Start shopping' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Shopping' })).toBeVisible();
  // the Plan tab still lays the plan out by day, with a suggested day for each meal
  await page.getByRole('link', { name: 'Plan', exact: true }).click();
  await expect(page.getByRole('main').locator('button[aria-expanded]')).toHaveCount(14);
});

test('the usual meals each week in Settings are where the walkthrough starts, and the plan has that many', async ({ page }) => {
  test.setTimeout(90_000);
  await completeSetup(page);
  await page.goto('/settings');
  const usual = page.getByRole('group', { name: 'Usual meals each week' });
  for (let i = 0; i < 5; i++) await usual.getByRole('button', { name: 'Fewer breakfasts' }).click();
  for (let i = 0; i < 4; i++) await usual.getByRole('button', { name: 'Fewer lunches' }).click();
  for (let i = 0; i < 2; i++) await usual.getByRole('button', { name: 'Fewer dinners' }).click();
  await expect(usual.getByTestId('count-dinner')).toHaveText('5');
  await expect(usual.getByTestId('count-hint-breakfast')).toHaveText('2 of 7 days');
  await page.reload();
  await expect(page.getByRole('group', { name: 'Usual meals each week' }).getByTestId('count-dinner')).toHaveText('5');

  await page.getByRole('link', { name: 'Plan' }).click();
  await page.getByRole('link', { name: /^Plan the week from/ }).click();
  await expect(page.getByTestId('week-summary')).toHaveText('7 days · 3 people · 2 breakfasts, 3 lunches, 5 dinners, 7 snacks');
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Skip · make my plan' }).click();
  await expect(page.getByTestId('plan-cash')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('region', { name: 'Dinners' }).getByRole('heading')).toHaveText('Dinners · 5');
  await expect(page.getByRole('region', { name: 'Breakfasts' }).getByRole('heading')).toHaveText('Breakfasts · 2');
});
