import { expect, test, type Page } from '@playwright/test';
import { completeSetup } from './helpers';

// The offline service worker would answer the faked helper's requests before a route could (WebKit).
test.use({ serviceWorkers: 'block' });

const sheet = (page: Page) => page.getByRole('dialog');
const SHOTS = process.env.SHOTS;   // a folder: save screenshots there for a look
const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };

test('paste a recipe, pick an ingredient for a line it doesn’t know, and save it', async ({ page }) => {
  await completeSetup(page);
  await page.getByRole('link', { name: 'Recipes' }).click();
  await page.getByRole('button', { name: 'Import' }).click();
  await page.getByLabel('Recipe text').fill(`Sunny Rice Bowls
Serves 4
Prep time: 10 mins
Cook time: 20 mins

Ingredients
2 cups long-grain white rice
4 eggs
1 cup zorblax sprinkles

Instructions
1. Cook the rice.
2. Fry the eggs and serve on the rice.`);
  await shot(page, 'import-paste');
  await page.getByRole('button', { name: 'Read recipe' }).click();

  await expect(page.getByText('Check the import')).toBeVisible();
  await expect(page.getByLabel('Name')).toHaveValue('Sunny Rice Bowls');
  await expect(page.getByLabel('Serves')).toHaveValue('4');
  await expect(page.getByLabel('Total min')).toHaveValue('30');
  await expect(page.getByText('1 of 3 need a look')).toBeVisible();
  await expect(page.getByTestId('recipe-preview')).toBeVisible();
  await expect(page.getByText('Not checked for nuts until every ingredient is found.')).toBeVisible();

  await shot(page, 'import-review');
  await page.getByRole('button', { name: 'Pick the ingredient for 1 cup zorblax sprinkles' }).click();
  await sheet(page).getByLabel('Search the food list').fill('raisin');
  await shot(page, 'import-pick');
  await sheet(page).getByRole('list', { name: 'Matches' }).getByRole('button').first().click();
  await expect(page.getByText('All 3 found')).toBeVisible();
  await expect(page.getByText(/Nut-free\./)).toBeVisible();

  await page.getByRole('button', { name: 'Save recipe' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Sunny Rice Bowls' })).toBeVisible();
  await expect(page.getByText(/Imported, for your own use/)).toBeVisible();

  // the picked ingredient is remembered when editing
  await page.getByRole('button', { name: 'Edit recipe' }).click();
  await expect(page.getByText('All 3 found')).toBeVisible();
});

test('import from a website through the helper', async ({ page }) => {
  await completeSetup(page);
  // The helper is faked on the app's own address: WebKit looks a host up before a route can answer for it.
  await page.goto('/');
  const helper = `${new URL(page.url()).origin}/test-helper`;
  await page.route('**/test-helper?**', (route) => route.fulfill({
    contentType: 'application/json',
    headers: { 'access-control-allow-origin': '*' },
    body: JSON.stringify({ jsonld: [{ '@context': 'https://schema.org', '@graph': [{ '@type': 'WebPage' }, {
      '@type': 'Recipe', name: 'Black Bean Tacos', recipeYield: ['4', '4 servings'], prepTime: 'PT10M', cookTime: 'PT10M', recipeCuisine: 'Mexican',
      recipeIngredient: ['1 (15 oz) can black beans, drained', '8 corn tortillas'], recipeInstructions: [{ '@type': 'HowToStep', text: 'Warm everything.' }]
    }] }] })
  }));

  await page.goto('/recipes/import');
  await page.getByRole('radio', { name: 'From a website' }).click();
  await page.getByRole('link', { name: 'Set up' }).click();
  await expect(page.getByRole('heading', { name: 'Recipe import' })).toBeVisible();
  await expect(page.getByLabel('Helper address')).toBeInViewport();
  await shot(page, 'import-settings');
  await page.getByLabel('Helper address').fill(helper);

  await page.getByRole('link', { name: 'Recipes' }).click();
  await page.getByRole('button', { name: 'Import' }).click();
  await page.getByRole('radio', { name: 'From a website' }).click();
  await page.getByLabel('Recipe’s web address').fill('tacos.example/black-bean');
  await page.getByRole('button', { name: 'Get recipe' }).click();
  const name = page.getByLabel('Name');
  const failed = page.getByText(/Couldn’t import it/);
  await expect(name.or(failed)).toBeVisible();
  if (await failed.isVisible()) throw new Error(`Import failed: ${await failed.locator('..').textContent()}`);
  await expect(name).toHaveValue('Black Bean Tacos');
  await expect(page.getByText('All 2 found')).toBeVisible();
  await page.getByRole('button', { name: 'Save recipe' }).click();
  await expect(page.getByRole('link', { name: 'tacos.example' })).toBeVisible();
});
