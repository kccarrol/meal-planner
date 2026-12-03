import { expect, type Page } from '@playwright/test';

/** Click through first-run setup with this household's answers. */
export async function completeSetup(page: Page, have: string[] = ['long-grain white rice', 'eggs', 'salt']) {
  await page.goto('/');
  await expect(page).toHaveURL(/\/setup$/);
  // 1. Who's eating
  await page.getByRole('switch', { name: 'Breastfeeding' }).first().click();
  await page.getByRole('button', { name: '+ Add a child' }).click();
  await page.getByRole('button', { name: '+ Add a child' }).click();
  await page.getByLabel('Child 2 age').selectOption('0');
  await page.getByRole('switch', { name: 'Packed daycare lunch on weekdays' }).click();
  await page.getByRole('button', { name: 'Next' }).click();
  // 2. Allergies
  await expect(page.getByRole('heading', { level: 1, name: 'Allergies & foods to avoid' })).toBeVisible();
  await page.getByRole('button', { name: 'Next' }).click();
  // 3. Shopping
  await page.getByLabel('Where do you usually shop?').fill('Aldi');
  await page.getByRole('button', { name: 'Next' }).click();
  // 4. What you have
  await expect(page.getByRole('heading', { level: 1, name: 'What do you already have?' })).toBeVisible();
  for (const name of have) {
    const chip = page.getByRole('button', { name, exact: true });
    await chip.click();
    await expect(chip).toHaveAttribute('aria-pressed', 'true');
  }
  await page.getByRole('button', { name: 'Finish setup' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Pantry' })).toBeVisible();
}
