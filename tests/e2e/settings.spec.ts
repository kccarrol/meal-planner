import { expect, test } from '@playwright/test';
import { completeSetup } from './helpers';

test('house rules start on and stay changed after a reload', async ({ page }) => {
  await completeSetup(page, ['eggs']);
  await page.goto('/settings');
  const veg = page.getByRole('switch', { name: 'A vegetable with every dinner' });
  for (const name of ['Tuna once a week at most', 'Same protein in 2 dishes a week at most', 'One easy night a week']) {
    await expect(page.getByRole('switch', { name })).toHaveAttribute('aria-checked', 'true');
  }
  await expect(veg).toHaveAttribute('aria-checked', 'true');
  await veg.click();
  await expect(veg).toHaveAttribute('aria-checked', 'false');
  const smoothie = page.getByRole('switch', { name: 'Daily smoothie' });
  await expect(smoothie).toHaveAttribute('aria-checked', 'false');
  await smoothie.click();
  await expect(smoothie).toHaveAttribute('aria-checked', 'true');
  const freeze = page.getByRole('switch', { name: 'Freeze cooked meals' });
  await expect(freeze).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByText('Cooked food stays in the fridge and is eaten that week.')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('switch', { name: 'A vegetable with every dinner' })).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByRole('switch', { name: 'Tuna once a week at most' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('switch', { name: 'Daily smoothie' })).toHaveAttribute('aria-checked', 'true');
});

test('a recipe rated “Don’t plan this” shows under Never plan and can be allowed again', async ({ page }) => {
  await completeSetup(page, ['eggs']);
  await page.goto('/settings');
  await expect(page.getByText('Nothing yet. Open a recipe')).toBeVisible();
  await page.goto('/recipes/eggSalad');
  await page.getByRole('radio', { name: 'Don’t plan this' }).click();
  await expect(page.getByText('The planner won’t pick this.')).toBeVisible();
  await page.goto('/settings');
  await expect(page.getByRole('link', { name: 'Egg salad sandwiches with carrot sticks' })).toBeVisible();
  await page.getByRole('button', { name: 'Allow Egg salad sandwiches with carrot sticks again' }).click();
  await expect(page.getByText('Nothing yet. Open a recipe')).toBeVisible();
});
