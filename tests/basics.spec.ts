import { expect, test } from '@playwright/test';

test('plan a week, swap a meal, shop, and stock the pantry', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Plan my week' }).click();
  await expect(page.getByRole('button', { name: /Dinner/ })).toHaveCount(7);

  // Swap the first dinner: the choice is kept.
  await page.getByRole('button', { name: /^Dinner/ }).first().click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('listitem').first().getByRole('button').click();
  await expect(sheet.getByRole('button', { name: '✓ Kept' })).toBeVisible();
  await sheet.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByText('Kept')).toHaveCount(1);

  // The shopping list: tick the first item and put it in the pantry.
  await page.getByRole('link', { name: 'Shop' }).click();
  const first = page.getByRole('checkbox').first();
  const item = (await first.locator('span.first-letter\\:uppercase').innerText()).split(' · ')[0]!;
  await first.click();
  await page.getByRole('button', { name: 'Put 1 ticked in the pantry' }).click();
  await expect(page.getByRole('checkbox', { name: new RegExp(`^${item}`, 'i') })).toHaveCount(0);

  await page.getByRole('link', { name: 'Pantry' }).click();
  await expect(page.getByRole('button', { name: `Remove ${item}` })).toBeVisible();
});

test('add a recipe and find it', async ({ page }) => {
  await page.goto('/recipes');
  await page.getByRole('link', { name: 'New' }).click();
  await page.getByLabel('Name').fill('Weeknight fried rice');
  await page.getByRole('button', { name: 'Lunch' }).click();
  await page.getByLabel('Ingredients').fill('3 cups cooked rice\n2 eggs\n1 cup frozen peas');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name: 'Weeknight fried rice' })).toBeVisible();
  await expect(page.getByText('Lunch, Dinner · serves 4')).toBeVisible();

  await page.getByRole('link', { name: 'Recipes' }).click();
  await page.getByLabel('Search recipes').fill('fried rice');
  await expect(page.getByRole('link', { name: /Weeknight fried rice/ })).toHaveCount(2); // under Lunch and Dinner
});

test('settings: plan only the meals chosen', async ({ page }) => {
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Breakfast' }).click();
  await page.getByRole('button', { name: 'Lunch' }).click();
  await page.getByRole('link', { name: 'Plan' }).click();
  await page.getByRole('button', { name: 'Plan my week' }).click();
  await expect(page.getByRole('button', { name: /^Dinner/ })).toHaveCount(7);
  await expect(page.getByRole('button', { name: /^Breakfast/ })).toHaveCount(0);
});
