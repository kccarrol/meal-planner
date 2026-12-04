import { expect, test } from '@playwright/test';
import { completeSetup } from './helpers';

test('browse and filter recipes, open one, and come back to the same filters', async ({ page }) => {
  await completeSetup(page, ['eggs']);
  await page.getByRole('link', { name: 'Recipes' }).click();
  await expect(page.getByTestId('recipe-count')).toHaveText('63 recipes');

  await page.getByRole('radiogroup', { name: 'Meal' }).getByRole('radio', { name: 'Lunch' }).click();
  await page.getByRole('group', { name: 'Filters' }).getByRole('button', { name: 'Packable' }).click();
  await page.getByRole('group', { name: 'Filters' }).getByRole('button', { name: 'Nut-free' }).click();
  const count = page.getByTestId('recipe-count');
  await expect(count).toContainText('of 63');
  await expect(page.getByTestId('active-filters')).toHaveText('Lunch · Packable · Nut-free');
  const filtered = await count.textContent();

  await expect(page.getByRole('link', { name: /Overnight oats/ })).toHaveCount(0);      // a breakfast
  const first = page.getByRole('main').getByRole('link').filter({ hasText: 'a serving' }).first();
  const title = await first.locator('span.font-semibold').first().textContent();
  await first.click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(title!);
  await expect(page.getByTestId('serving-cost')).toContainText('$');
  await expect(page.getByText('Nut-free', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: '‹ Recipes' }).click();
  await expect(count).toHaveText(filtered!);
  await expect(page.getByRole('group', { name: 'Filters' }).getByRole('button', { name: 'Nut-free' })).toHaveAttribute('aria-pressed', 'true');
});

test('a new recipe is saved with its calories, cost and allergens worked out', async ({ page }) => {
  await completeSetup(page, ['eggs']);
  await page.goto('/recipes');
  await page.getByRole('button', { name: '+ New' }).click();
  await page.getByLabel('Name').fill('Peanut butter banana toast');
  await page.getByRole('group', { name: 'Meals' }).getByRole('button', { name: 'Dinner' }).click();   // off
  await page.getByRole('group', { name: 'Meals' }).getByRole('button', { name: 'Breakfast' }).click();
  await page.getByLabel('Serves').fill('2');
  await page.getByLabel('Hands-on min').fill('5');
  await page.getByLabel('Total min').fill('5');
  await page.getByLabel('Ingredients').fill('2 slices whole wheat bread\n2 tbsp peanut butter\n1 banana\n1 tbsp zorblax');
  await expect(page.getByRole('region', { name: 'Ingredient check' })).toContainText('1 of 4 need a look');
  await expect(page.getByTestId('recipe-preview')).toContainText('a serving');
  await expect(page.getByText('Not checked for nuts until every ingredient is found.')).toBeVisible();
  await page.getByLabel('Ingredients').fill('2 slices whole wheat bread\n2 tbsp peanut butter\n1 banana');
  await expect(page.getByRole('region', { name: 'Ingredient check' })).toContainText('All 3 found');
  await expect(page.getByText(/Contains .*peanuts/)).toBeVisible();
  await page.getByLabel('Steps').fill('Toast the bread.\nSpread with peanut butter and top with banana.');
  await page.getByRole('button', { name: 'Save recipe' }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'Peanut butter banana toast' })).toBeVisible();
  await expect(page.getByText('Contains peanuts')).toBeVisible();
  await expect(page.getByText(/Serves 2 · 5 min hands-on · \d+ cal a serving/)).toBeVisible();
  await expect(page.getByText('Your recipe.')).toBeVisible();

  await page.getByRole('button', { name: 'Delete recipe' }).click();
  await page.getByRole('dialog', { name: 'Delete this recipe?' }).getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByTestId('recipe-count')).toHaveText('63 recipes');
});

test('editing a starter recipe saves your own copy, which can be restored', async ({ page }) => {
  await completeSetup(page, ['eggs']);
  await page.goto('/recipes');
  await page.getByLabel('Search recipes').fill('overnight oats');
  await page.getByRole('link', { name: /Overnight oats/ }).click();
  await expect(page.getByText('Starter recipe. Editing it saves your own copy.')).toBeVisible();
  await page.getByRole('radiogroup', { name: 'How do you like it?' }).getByRole('radio', { name: 'Favorite' }).click();
  await expect(page.getByText('The planner picks this a little more often.')).toBeVisible();

  await page.getByRole('button', { name: 'Edit recipe' }).click();
  await expect(page.getByText('This becomes your own copy')).toBeVisible();
  await page.getByLabel('Name').fill('Our overnight oats');
  await page.getByRole('button', { name: 'Save recipe' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Our overnight oats' })).toBeVisible();
  await expect(page.getByText('Your version of a starter recipe.')).toBeVisible();

  await page.getByRole('link', { name: '‹ Recipes' }).click();
  await page.getByLabel('Search recipes').fill('our overnight');
  const row = page.getByRole('link', { name: /Our overnight oats/ });
  await expect(row).toContainText('★ Favorite');
  await expect(row).toContainText('Your version');
  await row.click();

  await page.getByRole('button', { name: 'Restore the original' }).click();
  await page.getByRole('dialog', { name: 'Restore the original?' }).getByRole('button', { name: 'Restore' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^Overnight oats/ })).toBeVisible();
  await expect(page.getByRole('radiogroup', { name: 'How do you like it?' }).getByRole('radio', { name: 'Favorite' })).toHaveAttribute('aria-checked', 'true');
});

test('a starter recipe can be deleted, stays deleted after a reload, and can be restored', async ({ page }) => {
  await completeSetup(page, ['eggs']);
  await page.goto('/recipes');
  const count = page.getByTestId('recipe-count');
  await expect(count).toHaveText('63 recipes');
  await page.getByLabel('Search recipes').fill('overnight oats');
  await page.getByRole('link', { name: /Overnight oats/ }).click();

  await page.getByRole('button', { name: 'Delete recipe' }).click();
  const sheet = page.getByRole('dialog', { name: 'Delete this recipe?' });
  await expect(sheet).toContainText('You can restore it');
  await sheet.getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Recipes' })).toBeVisible();
  await expect(count).toHaveText('62 recipes');

  await page.reload();
  await expect(count).toHaveText('62 recipes');
  await page.getByRole('button', { name: 'Show' }).click();
  await page.getByRole('button', { name: /^Restore Overnight oats/ }).click();
  await expect(count).toHaveText('63 recipes');
  await expect(page.getByText(/^Deleted \(/)).toHaveCount(0);
});

test('ingredients you have are marked on the recipe', async ({ page }) => {
  await completeSetup(page, ['whole milk']);
  await page.goto('/recipes');
  await page.getByLabel('Search recipes').fill('overnight oats');
  await page.getByRole('link', { name: /Overnight oats/ }).click();
  const milk = page.getByRole('main').locator('div').filter({ hasText: /^2 cups whole milk/ }).last();
  await expect(milk).toContainText('In pantry');
});

test('a planned-for child gets the prep notes for their age', async ({ page }) => {
  await completeSetup(page, []);                 // the household has a 2-year-old who eats planned meals
  await page.goto('/recipes/chickpeaPitas');
  const note = page.getByRole('status').filter({ hasText: 'For the 2-year-old' });
  await expect(note).toContainText('Mash the chickpeas well; quarter the tomatoes.');
  await expect(note).toContainText('Cherry tomatoes: quarter lengthwise.');
  await page.goto('/recipes/berryParfait');       // honey matters only under age 1
  await expect(page.getByRole('status').filter({ hasText: 'For the 2-year-old' })).not.toContainText('Honey:');
});
