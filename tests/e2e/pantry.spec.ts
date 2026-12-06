import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { completeSetup } from './helpers';

test('first run: setup leads to a usable pantry', async ({ page }) => {
  const started = Date.now();
  await completeSetup(page);
  await expect(page.getByTestId('pantry-summary')).toContainText('2 items');      // rice and eggs; salt is a staple
  await expect(page.getByRole('button', { name: /long-grain white rice/ })).toBeVisible();
  await expect(page.getByRole('radiogroup', { name: 'salt: have, low or out' })).toBeVisible();
  expect(Date.now() - started).toBeLessThan(60_000);
  // Setup is done: reloading goes to the app, not setup.
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
});

test('the list is grouped by place, then by kind of food, and places stay folded', async ({ page }) => {
  await completeSetup(page, ['carrots', 'eggs', 'long-grain white rice', 'olive oil', 'salt']);
  const fridge = page.getByTestId('pantry-fridge');
  const cupboard = page.getByTestId('pantry-pantry');
  await expect(fridge.getByRole('heading', { level: 2, name: /Fridge/ })).toBeVisible();
  await expect(fridge.getByRole('heading', { name: 'Vegetables & herbs' })).toBeVisible();
  await expect(fridge.getByRole('heading', { name: 'Dairy, eggs & tofu' })).toBeVisible();
  await expect(cupboard.getByRole('heading', { name: 'Rice, pasta & grains' })).toBeVisible();
  // A staple sits in its own group, with have / low / out right there.
  await expect(cupboard.getByRole('heading', { name: 'Oils & vinegars' })).toBeVisible();
  await expect(cupboard.getByRole('radiogroup', { name: 'olive oil: have, low or out' })).toBeVisible();
  await expect(page.getByTestId('pantry-spice').getByRole('radiogroup', { name: 'salt: have, low or out' })).toBeVisible();

  // Fold the fridge; it stays folded after a reload.
  const toggle = fridge.getByRole('button', { name: /Fridge/ });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(fridge.getByRole('button', { name: /carrots/ })).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId('pantry-fridge').getByRole('button', { name: /Fridge/ })).toHaveAttribute('aria-expanded', 'false');
  // Searching opens what matches.
  await page.getByLabel('Search your pantry').fill('carr');
  await expect(page.getByTestId('pantry-fridge').getByRole('button', { name: /carrots/ })).toBeVisible();
});

test('add an item with autocomplete, unit conversion and an estimated date, then edit it', async ({ page }) => {
  await completeSetup(page, []);
  await page.getByRole('button', { name: '+ Add' }).click();
  const sheet = page.getByRole('dialog', { name: 'Add to pantry' });
  await sheet.getByLabel('What is it?').fill('spina');
  await sheet.getByRole('list', { name: 'Matches' }).getByRole('button', { name: 'baby spinach' }).click();
  await sheet.getByLabel('Amount').fill('5');
  await sheet.getByLabel('Unit').selectOption('oz');
  await expect(sheet.getByText('Estimated from how long it usually keeps there')).toBeVisible();
  await sheet.getByRole('button', { name: 'Add baby spinach' }).click();
  await expect(sheet).toBeHidden();

  const row = page.getByTestId('pantry-fridge').getByRole('button', { name: /baby spinach/ });
  await expect(row).toContainText('5 oz');
  await row.click();
  const edit = page.getByRole('dialog', { name: 'baby spinach' });
  await edit.getByLabel('Amount left').fill('2');
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('button', { name: /baby spinach/ })).toContainText('2 oz');
});

test('staples use have / low / out, and low ones come up in the pantry check', async ({ page }) => {
  await completeSetup(page, ['salt', 'ground cumin']);
  await page.getByRole('radiogroup', { name: 'salt: have, low or out' }).getByRole('radio', { name: 'Low' }).click();
  await page.getByRole('button', { name: 'Check now' }).click();
  await expect(page.getByText('1 of 1')).toBeVisible();
  await expect(page.getByText('Still low, or did you restock?')).toBeVisible();
  await page.getByRole('radio', { name: 'Have' }).click();
  await page.getByRole('button', { name: 'Keep' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Pantry' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Check now' })).toHaveCount(0);
});

test('backup round-trips: save, change, restore', async ({ page }) => {
  await completeSetup(page, ['long-grain white rice', 'eggs']);
  await page.goto('/settings');
  await expect(page.getByTestId('last-backup')).toHaveText('No backup yet.');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save a backup' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^meal-planner-backup-\d{4}-\d{2}-\d{2}\.json$/);
  const text = await readFile((await file.path())!, 'utf8');
  expect(JSON.parse(text).counts.inventoryLots).toBe(2);
  await expect(page.getByTestId('last-backup')).toHaveText('Last backup: today.');

  // Change something, then restore.
  await page.goto('/pantry');
  await page.getByRole('button', { name: /eggs/ }).click();
  await page.getByRole('dialog', { name: 'eggs' }).getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByTestId('pantry-summary')).toContainText('1 item');

  await page.goto('/settings');
  await page.getByLabel('Backup file').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(text) });
  const confirm = page.getByRole('dialog', { name: 'Restore this backup?' });
  await expect(confirm).toContainText('2 pantry items, 63 recipes');
  await confirm.getByRole('button', { name: 'Replace everything' }).click();
  await expect(page.getByText('Restored. Everything now matches the backup.')).toBeVisible();
  await page.goto('/pantry');
  await expect(page.getByTestId('pantry-summary')).toContainText('2 items');
});

test('a file that is not a backup is refused without changing anything', async ({ page }) => {
  await completeSetup(page, ['eggs']);
  await page.goto('/settings');
  await page.getByLabel('Backup file').setInputFiles({ name: 'notes.json', mimeType: 'application/json', buffer: Buffer.from('{"hello":1}') });
  await expect(page.getByText('This file isn’t a Meal Planner backup.')).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Restore this backup?' })).toHaveCount(0);
});
