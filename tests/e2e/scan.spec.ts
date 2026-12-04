import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { completeSetup } from './helpers';

// The offline service worker would answer the faked lookups before a route could (WebKit).
test.use({ serviceWorkers: 'block' });

const records = JSON.parse(readFileSync(new URL('../../src/domain/barcode-fixtures/off-products.json', import.meta.url), 'utf8')) as { code: string }[];
const sheet = (page: Page) => page.getByRole('dialog');
const SHOTS = process.env.SHOTS;   // a folder: save screenshots there for a look
const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };

/** Open Food Facts, faked from the fixtures. Returns the barcodes it was asked about. */
async function fakeOpenFoodFacts(page: Page): Promise<string[]> {
  const asked: string[] = [];
  await page.route('https://world.openfoodfacts.org/api/v2/product/**', (route) => {
    const code = new URL(route.request().url()).pathname.split('/').pop()!.replace('.json', '');
    asked.push(code);
    const product = records.find((r) => r.code === code);
    return route.fulfill({ status: product ? 200 : 404, contentType: 'application/json', body: JSON.stringify(product ? { status: 1, product } : { status: 0 }) });
  });
  return asked;
}

async function typeBarcode(page: Page, digits: string) {
  await page.getByRole('button', { name: '+ Add' }).click();
  await sheet(page).getByRole('button', { name: 'Scan a barcode' }).click();
  await shot(page, 'scan-panel');
  await sheet(page).getByLabel('Or type the barcode number').fill(digits);
  await sheet(page).getByRole('button', { name: 'Look up' }).click();
}

test('a scanned product fills in the food and package, warns about its label, and is remembered', async ({ page }) => {
  const asked = await fakeOpenFoodFacts(page);
  await completeSetup(page);

  await typeBarcode(page, '0 48000 00248 8');
  await expect(sheet(page).getByTestId('scanned-product')).toContainText('CHUNK LIGHT TUNA');
  await expect(sheet(page).getByTestId('scanned-product')).toContainText('Chicken of the Sea · 7oz · from Open Food Facts');
  await expect(sheet(page).getByText('canned tuna', { exact: true })).toBeVisible();
  await expect(sheet(page).getByText('Also contains soy')).toBeVisible();
  await expect(sheet(page).getByLabel('Each package')).toHaveValue('7');
  await expect(sheet(page).getByLabel('Unit')).toHaveValue('oz');
  await sheet(page).getByLabel('How many').fill('2');
  await shot(page, 'scan-found');
  await sheet(page).getByRole('button', { name: 'Add canned tuna' }).click();
  await expect(page.getByRole('button', { name: /canned tuna\s*14 oz/ })).toBeVisible();

  // The same product again: known at once, without asking Open Food Facts.
  await typeBarcode(page, '0048000002488');
  await expect(sheet(page).getByTestId('scanned-product')).toContainText('added before');
  await expect(sheet(page).getByLabel('Each package')).toHaveValue('7');
  expect(asked).toEqual(['0048000002488']);
});

test('a product nobody knows is picked once, then remembered', async ({ page }) => {
  await fakeOpenFoodFacts(page);
  await completeSetup(page);

  await typeBarcode(page, '0020000000008');
  await expect(sheet(page).getByText(/isn’t in Open Food Facts yet/)).toBeVisible();
  await shot(page, 'scan-unknown');
  await sheet(page).getByLabel('What is it?').fill('black beans');
  await sheet(page).getByRole('button', { name: 'canned black beans' }).click();
  await sheet(page).getByLabel('Each package').fill('15');
  await sheet(page).getByLabel('Unit').selectOption('oz');
  await sheet(page).getByRole('button', { name: 'Add canned black beans' }).click();

  await typeBarcode(page, '0020000000008');
  await expect(sheet(page).getByTestId('scanned-product')).toContainText('added before');
  await expect(sheet(page).getByText('canned black beans', { exact: true })).toBeVisible();
  await expect(sheet(page).getByLabel('Each package')).toHaveValue('15');
});

test('a mistyped barcode is caught before looking it up', async ({ page }) => {
  const asked = await fakeOpenFoodFacts(page);
  await completeSetup(page);
  await typeBarcode(page, '0048000002489');
  await expect(sheet(page).getByRole('alert').filter({ hasText: 'isn’t a barcode number' })).toBeVisible();
  expect(asked).toEqual([]);
});
