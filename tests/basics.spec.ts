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
  await expect(page.getByRole('button', { name: new RegExp(`^${item}`, 'i') })).toBeVisible();
});

test('the shopping list has prices you can correct', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Plan my week' }).click();
  await expect(page.getByText('Still to buy')).toBeVisible();
  await page.getByRole('link', { name: 'Shop' }).click();
  const total = page.getByText('Estimated total').locator('..').locator('p');
  const before = await total.innerText();
  expect(before).toMatch(/^\$\d+\.\d\d$/);

  // Make the first item's packs cost nothing: the total drops.
  await page.getByRole('button', { name: /^\$\d/ }).first().click();
  const sheet = page.getByRole('dialog');
  for (const field of await sheet.getByRole('textbox').all()) await field.fill('0');
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(total).not.toHaveText(before);
});

test('the pantry keeps amounts and use-by dates, and cooking uses them up', async ({ page }) => {
  await page.goto('/pantry');
  await page.getByLabel('Add to pantry').fill('12 eggs, rice');
  await page.getByRole('button', { name: 'Add' }).click();
  const eggs = page.getByRole('button', { name: /^eggs · 12/i });
  await expect(eggs).toBeVisible();
  await expect(eggs).toContainText('Use by');   // estimated: eggs keep about 5 weeks

  // Change the use-by date to today: it moves to "Use soon".
  await eggs.click();
  const today = await page.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
  await page.getByLabel('Use by').fill(today);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name: /Use soon/ })).toBeVisible();
  await expect(page.getByText('Use today')).toBeVisible();

  // Plan with a recipe that uses eggs, cook it, and the eggs go down.
  await page.getByRole('link', { name: 'Recipes' }).click();
  await page.getByRole('link', { name: 'New' }).click();
  await page.getByLabel('Name').fill('Egg fried rice');
  await page.getByRole('button', { name: 'Dinner' }).click(); // off
  await page.getByRole('button', { name: 'Breakfast' }).click();
  await page.getByLabel('Serves').fill('4');
  await page.getByLabel('Ingredients').fill('4 eggs\n2 cups rice');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name: 'Egg fried rice' })).toBeVisible();
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Lunch' }).click();
  await page.getByRole('button', { name: 'Dinner' }).click();
  await page.getByRole('link', { name: 'Plan' }).click();
  await page.getByRole('button', { name: 'Plan my week' }).click();
  await page.getByRole('button', { name: /^Breakfast/ }).first().click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByRole('heading', { name: /^Breakfast/ })).toBeVisible();
  const swap = sheet.getByRole('button', { name: /Egg fried rice/ });
  if (await swap.count()) await swap.click(); // swap to it unless it's already planned
  await expect(sheet.getByText('Egg fried rice', { exact: true })).toBeVisible();
  await sheet.getByRole('button', { name: 'Cooked it' }).click();
  await expect(sheet.getByText('✓ Cooked')).toBeVisible();
  await page.goto('/pantry');
  await expect(page.getByRole('button', { name: /^eggs · 8/i })).toBeVisible();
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
