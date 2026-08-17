import { expect, test } from '@playwright/test';
import path from 'node:path';

const FIXTURE = path.join(__dirname, 'fixtures', 'en.json');
const JSON_UPLOAD = '.drop-zone input[type="file"]';

test('upload English JSON and start translating', async ({ page }) => {
  await page.goto('/');

  // Upload screen with the New Session action.
  await expect(page.getByRole('heading', { name: /Upload your English JSON/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /New Session/ })).toBeVisible();

  await page.setInputFiles(JSON_UPLOAD, FIXTURE);

  // Workspace appears with the project named after the file.
  await expect(page.getByRole('heading', { name: 'en' })).toBeVisible();

  // Add a target language and auto-fill from English.
  await page.getByPlaceholder('e.g. es, fr, de').fill('es');
  await page.getByRole('button', { name: '＋ Add' }).click();
  await expect(page.getByText('es · 0% translated')).toBeVisible();
  await expect(page.getByRole('cell', { name: /app\.title/ })).toBeVisible();
  await page.getByRole('button', { name: /Auto-fill/ }).click();
  await expect(page.getByText('es · 100% translated')).toBeVisible();

  // Validation finds no issues after auto-fill.
  await page.getByRole('button', { name: /Validation/ }).click();
  await expect(page.getByText('No issues found')).toBeVisible();
});

test('validation flags placeholder mismatches and review mode filters them', async ({ page }) => {
  await page.goto('/');
  await page.setInputFiles(JSON_UPLOAD, FIXTURE);
  await page.getByPlaceholder('e.g. es, fr, de').fill('es');
  await page.getByRole('button', { name: '＋ Add' }).click();

  // Translate app.title without the {name} placeholder, then fill the rest.
  await page.getByPlaceholder('Welcome {name}!').fill('Bienvenido');
  await page.getByRole('button', { name: /Auto-fill/ }).click();

  await page.getByRole('button', { name: /Validation/ }).click();
  await expect(page.getByText(/Placeholder mismatch in app\.title/)).toBeVisible();

  // Review mode shows only the flagged string.
  await page.getByRole('button', { name: /Review/ }).click();
  await expect(page.getByText('Reviewing es')).toBeVisible();
  await expect(page.getByRole('cell', { name: /app\.title/ }).first()).toBeVisible();
  await expect(page.getByRole('cell', { name: /menu\.home/ })).toHaveCount(0);
});

test('new session keeps foreign sessionStorage keys and resets the project', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => sessionStorage.setItem('other-app:keep', 'yes'));

  await page.setInputFiles(JSON_UPLOAD, FIXTURE);
  await expect(page.getByRole('heading', { name: 'en' })).toBeVisible();

  // Make a change so the unsaved-changes warning appears.
  await page.getByPlaceholder('e.g. es, fr, de').fill('es');
  await page.getByRole('button', { name: '＋ Add' }).click();
  await page.getByPlaceholder('Home').fill('Inicio');

  await page.getByRole('button', { name: /New Session/ }).click();
  await expect(page.getByText('⚠ Current project has changes')).toBeVisible();
  await page.getByRole('button', { name: 'Start New Session' }).click();

  // Back on the upload screen, project data cleared.
  await expect(page.getByRole('heading', { name: /Upload your English JSON/ })).toBeVisible();
  const english = await page.evaluate(() => sessionStorage.getItem('localization-app:english'));
  expect(english).toBe('{}');
  const foreign = await page.evaluate(() => sessionStorage.getItem('other-app:keep'));
  expect(foreign).toBe('yes');
});

test('dark mode toggle applies the Bootstrap color mode', async ({ page }) => {
  await page.goto('/');
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-bs-theme', /light|dark/);

  const initial = await html.getAttribute('data-bs-theme');
  await page.getByRole('button', { name: /🌙|☀️/ }).click();
  await expect(html).toHaveAttribute('data-bs-theme', initial === 'dark' ? 'light' : 'dark');
});
