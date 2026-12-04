import { expect, test, type Page } from '@playwright/test';
import { completeSetup } from './helpers';

const SHOTS = process.env.SHOTS;   // a folder: save screenshots there for a look
const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };

type Sent = { title: string; text: string; name: string; body: string };

/** Stands in for the phone's share sheet: keeps what was shared so the test can hand it to the other phone. */
async function fakeShareSheet(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __sent: Sent[] };
    w.__sent = [];
    Object.defineProperty(navigator, 'canShare', { value: (d: ShareData) => !!d.files?.length, configurable: true });
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async (d: ShareData) => { const f = d.files![0]!; w.__sent.push({ title: d.title!, text: d.text!, name: f.name, body: await f.text() }); }
    });
  });
}
const lastSent = async (page: Page): Promise<Sent> => {
  await expect.poll(() => page.evaluate(() => (window as unknown as { __sent: Sent[] }).__sent.length)).toBeGreaterThan(0);
  return page.evaluate(() => { const s = (window as unknown as { __sent: Sent[] }).__sent; return s[s.length - 1]!; });
};

// Two phones, no sync: one shares the week's shopping list, the other opens the file and gets the same list.
test('share the shopping list and a recipe with the other phone', async ({ page, browser }, info) => {
  test.setTimeout(120_000);
  await page.clock.setFixedTime(new Date('2026-12-05T08:00:00'));
  await fakeShareSheet(page);
  await completeSetup(page);
  await page.goto('/plan');
  await page.getByRole('button', { name: /^Plan the week from/ }).click();
  await expect(page.getByTestId('plan-cash')).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Looks good · make my list' }).click();
  await expect(page).toHaveURL(/\/shop$/);
  const first = page.getByRole('checkbox', { name: /^Got / }).first();
  const got = (await first.getAttribute('aria-label'))!.replace('Got ', '');
  await first.click();
  const total = (await page.getByTestId('shop-summary').innerText()).split(' estimated')[0];

  await page.getByRole('button', { name: 'Share' }).click();
  const list = await lastSent(page);
  expect(list.name).toBe('meal-planner-list-2026-12-05.txt');
  expect(list.text).toMatch(/^Shopping list · Sat, Dec 5 – Fri, Dec 11/);
  expect(list.text).toContain(`Already got: ${got}`);

  // the other phone: its own setup, then Settings › Sharing › Open a shared file
  const other = await browser.newContext({ ...info.project.use, baseURL: 'http://localhost:4173' });
  const b = await other.newPage();
  await b.clock.setFixedTime(new Date('2026-12-05T09:00:00'));
  await completeSetup(b);
  await b.getByRole('link', { name: 'Today' }).click();
  await b.getByRole('link', { name: 'Settings' }).click();
  await b.getByRole('link', { name: 'Open a shared file' }).click();
  await b.getByLabel('Shared file').setInputFiles({ name: list.name, mimeType: 'text/plain', buffer: Buffer.from(list.body) });
  await expect(b.getByTestId('shared-what')).toHaveText('Shopping list for the week of Sat, Dec 5');
  await shot(b, 'shared-preview');
  await b.getByRole('button', { name: 'Add the list' }).click();
  await expect(b).toHaveURL(/\/shop$/);
  await expect(b.getByTestId('shop-summary')).toContainText(`${total} estimated`);
  await expect(b.getByRole('checkbox', { name: `Got ${got}` })).toHaveAttribute('aria-checked', 'true');
  await shot(b, 'shared-list');

  // a recipe: the sender's own version comes across and replaces the other phone's copy
  await page.goto('/recipes');
  await page.getByRole('link').filter({ hasText: /cal/ }).first().click();
  await page.getByRole('button', { name: 'Edit recipe' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Our weeknight oats');
  await page.getByRole('button', { name: 'Save recipe' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Our weeknight oats' })).toBeVisible();
  await page.getByRole('button', { name: 'Share recipe' }).click();
  const recipe = await lastSent(page);
  expect(recipe.text).toMatch(/^Our weeknight oats\nServes /);

  await b.goto('/shared');
  await b.getByLabel('Shared file').setInputFiles({ name: recipe.name, mimeType: 'text/plain', buffer: Buffer.from(recipe.body) });
  await expect(b.getByText('Replaces your copy of')).toBeVisible();
  await b.getByRole('button', { name: 'Add to my recipes' }).click();
  await expect(b.getByRole('heading', { level: 1, name: 'Our weeknight oats' })).toBeVisible();
  await other.close();
});

test('a file that isn’t a share is refused in plain words', async ({ page }) => {
  await completeSetup(page);
  await page.goto('/shared');
  await page.getByLabel('Shared file').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('milk, eggs') });
  await expect(page.getByText('This file isn’t from Meal Planner.', { exact: false })).toBeVisible();
});
