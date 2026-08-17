import { test, expect } from '@playwright/test';

test('preview is locked until all validation issues are fixed', async ({ page }) => {
  await page.goto('/');
  await page.setInputFiles('.drop-zone input[type="file"]', {
    name: 'dup.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{"title": "Welcome", "title": "Hello", "subtitle": "Hi there"}'),
  });
  await page.getByRole('heading', { name: 'dup' }).waitFor({ timeout: 10000 });
  await page.getByPlaceholder('e.g. es, fr, de').fill('es');
  await page.getByRole('button', { name: '＋ Add' }).click();
  await expect(page.getByText('subtitle')).toBeVisible({ timeout: 5000 });

  // Unresolved duplicate key + missing translations lock the preview.
  const preview = page.getByRole('button', { name: 'Preview' });
  await expect(preview).toBeDisabled();

  // Fix the duplicate: keep "Welcome".
  await page.getByRole('button', { name: 'Validation' }).click();
  await page
    .locator('select[title*="Choose which value to keep"]')
    .first()
    .selectOption({ index: 0 });

  // Still locked while translations are missing.
  await expect(preview).toBeDisabled();

  // Translate the remaining strings so validation is clean.
  await page.getByPlaceholder('Welcome').fill('Bienvenido');
  await page.getByPlaceholder('Hi there').fill('Hola a todos');

  // Now the preview unlocks and shows the chosen duplicate value "Welcome".
  await expect(preview).toBeEnabled();
  await preview.click();
  await expect(page.locator('pre.preview-tree').first()).toContainText('title: "Welcome"', {
    timeout: 3000,
  });
  await page.getByText('Raw JSON (as downloaded)').click(); // open details
  await expect(page.locator('pre.preview-raw')).toContainText('"title": "Bienvenido"');
});
