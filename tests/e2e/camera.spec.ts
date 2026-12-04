// Runs in the chromium-camera project, whose fake camera shows the Great Value whole milk barcode (playwright.config).
// Headless Chromium on Linux has no BarcodeDetector, so this reads it with the same decoder an iPhone uses.
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { completeSetup } from './helpers';

test.use({ serviceWorkers: 'block' });

const records = JSON.parse(readFileSync(new URL('../../src/domain/barcode-fixtures/off-products.json', import.meta.url), 'utf8')) as { code: string }[];

test('the camera reads a barcode and fills in the product', async ({ page }) => {
  await page.route('https://world.openfoodfacts.org/api/v2/product/**', (route) => {
    const code = new URL(route.request().url()).pathname.split('/').pop()!.replace('.json', '');
    const product = records.find((r) => r.code === code);
    return route.fulfill({ status: product ? 200 : 404, contentType: 'application/json', body: JSON.stringify(product ? { status: 1, product } : { status: 0 }) });
  });
  await completeSetup(page);
  await page.getByRole('button', { name: '+ Add' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: 'Scan a barcode' }).click();

  await expect(sheet.getByTestId('scanned-product')).toContainText('Whole Milk', { timeout: 15_000 });
  await expect(sheet.getByText('whole milk', { exact: true })).toBeVisible();
  await expect(sheet.getByLabel('Each package')).toHaveValue('1');
  await expect(sheet.getByLabel('Unit')).toHaveValue('gallon');
  await sheet.getByRole('button', { name: 'Add whole milk' }).click();
  await expect(page.getByRole('button', { name: /whole milk\s*1 gal/ })).toBeVisible();
});
