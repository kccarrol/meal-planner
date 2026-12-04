import { expect, test } from '@playwright/test';
import { completeSetup } from './helpers';

test('recipes: filter by meal and change which meals a recipe is for', async ({ page }) => {
  await completeSetup(page);
  await page.goto('/recipes');
  await expect(page.getByTestId('recipe-count')).toHaveText('60 recipes');
  await page.getByRole('radio', { name: 'Snack' }).click();
  const snacks = Number((await page.getByTestId('recipe-count').textContent())!.split(' ')[0]);
  expect(snacks).toBeGreaterThan(0);

  await page.getByRole('radio', { name: 'All' }).click();
  const first = page.getByRole('main').getByRole('listitem').first().getByRole('button');
  await first.click();
  const sheet = page.getByRole('dialog');
  for (const t of ['Breakfast', 'Lunch', 'Dinner', 'Snack']) {
    const box = sheet.getByRole('checkbox', { name: t });
    if (await box.isChecked()) await box.uncheck();
  }
  await expect(sheet.getByRole('button', { name: 'Save' })).toBeDisabled();
  await sheet.getByRole('checkbox', { name: 'Snack' }).check();
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(sheet).toBeHidden();

  await page.getByRole('radio', { name: 'Snack' }).click();
  await expect(page.getByTestId('recipe-count')).toHaveText(`${snacks + 1} recipes`);
});
