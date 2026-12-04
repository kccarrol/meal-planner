import { expect, test } from '@playwright/test';
import { completeSetup } from './helpers';

test('delete a recipe, undo, delete again and restore it', async ({ page }) => {
  await completeSetup(page, []);
  await page.goto('/recipes');
  await expect(page.getByTestId('recipes-summary')).toHaveText('60 recipes');

  const row = page.getByRole('button', { name: /min · Starter/ }).first();
  const title = (await row.locator('span').first().textContent())!;
  await row.click();
  const sheet = page.getByRole('dialog', { name: title });
  await sheet.getByRole('button', { name: 'Delete…' }).click();
  await sheet.getByRole('button', { name: 'Delete recipe' }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByTestId('recipes-summary')).toHaveText('59 recipes');
  await expect(page.getByText(`Deleted “${title}”`)).toBeVisible();

  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByTestId('recipes-summary')).toHaveText('60 recipes');

  await page.getByRole('button', { name: title }).click();
  await sheet.getByRole('button', { name: 'Delete…' }).click();
  await sheet.getByRole('button', { name: 'Delete recipe' }).click();
  await expect(page.getByTestId('recipes-summary')).toHaveText('59 recipes');
  await page.reload();
  await expect(page.getByTestId('recipes-summary')).toHaveText('59 recipes');
  await page.getByRole('button', { name: 'Show' }).click();
  await page.getByRole('button', { name: `Restore ${title}` }).click();
  await expect(page.getByTestId('recipes-summary')).toHaveText('60 recipes');
  await expect(page.getByText('Deleted (')).toHaveCount(0);
});
