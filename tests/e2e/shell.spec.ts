import { expect, test } from '@playwright/test';
import { completeSetup } from './helpers';

test.beforeEach(async ({ page }) => { await completeSetup(page, []); });

test('bottom navigation reaches every main screen', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
  const nav = page.getByRole('navigation', { name: 'Main' });
  for (const [tab, heading] of [['Plan', 'Week plan'], ['Shop', 'Shopping'], ['Pantry', 'Pantry'], ['Recipes', 'Recipes'], ['Today', 'Today']] as const) {
    await nav.getByRole('link', { name: tab }).click();
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
    await expect(nav.getByRole('link', { name: tab })).toHaveAttribute('aria-current', 'page');
  }
});

test('settings shows the database version from on-device storage', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByTestId('schema-version')).toHaveText('1');
  await expect(page.getByTestId('persistence')).not.toHaveText('Checking…');
});

test('opens offline after the first visit', async ({ page, context, browserName }) => {
  await page.goto('/');
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  // reload once so the service worker controls the page
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  // The app shell must be in the offline cache, so any page can open without a network.
  await expect.poll(() => page.evaluate(async () => {
    const keys = (await Promise.all((await caches.keys()).map(async (k) => (await caches.open(k)).keys()))).flat();
    return keys.some((r) => new URL(r.url).pathname === '/index.html');
  })).toBe(true);
  // Playwright's WebKit fails any navigation while emulating offline ("WebKit encountered an internal error"),
  // before the service worker can answer, so the real offline load is checked in Chromium only.
  if (browserName === 'webkit') return;
  await context.setOffline(true);
  await page.goto('/pantry');
  await expect(page.getByRole('heading', { level: 1, name: 'Pantry' })).toBeVisible();
  await context.setOffline(false);
});

test('serves an installable manifest', async ({ request }) => {
  const res = await request.get('/manifest.webmanifest');
  expect(res.ok()).toBe(true);
  const manifest = await res.json();
  expect(manifest.display).toBe('standalone');
  expect(manifest.icons.map((i: { sizes: string }) => i.sizes)).toContain('512x512');
});
