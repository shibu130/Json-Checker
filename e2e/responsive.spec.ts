import { expect, test } from '@playwright/test';
import path from 'node:path';

test('page stays responsive after uploading a file', async ({ page }) => {
  await page.goto('/');
  await page.setInputFiles('.drop-zone input[type="file"]', path.join(__dirname, 'fixtures', 'en.json'));

  // Workspace must appear promptly (was hanging in an effect loop).
  await expect(page.getByRole('heading', { name: 'en' })).toBeVisible({ timeout: 10_000 });

  // The main thread must still respond: open the New Session dialog.
  await page.getByRole('button', { name: /New Session/ }).click();
  await expect(page.getByText('Start a New Session?')).toBeVisible({ timeout: 5_000 });

  // Close via backdrop, then verify typing in a translation cell works (dirty state).
  await page.keyboard.press('Escape');
  await page.getByPlaceholder('e.g. es, fr, de').fill('es');
  await page.getByRole('button', { name: '＋ Add' }).click();
  await page.getByPlaceholder('Home').fill('Inicio');
  await expect(page.getByText('● Unsaved changes')).toBeVisible({ timeout: 5_000 });
});
