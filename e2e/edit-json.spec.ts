import { expect, test } from '@playwright/test';

test('editing the English source JSON live-updates the workspace', async ({ page }) => {
  await page.goto('/');
  await page.setInputFiles(
    '.drop-zone input[type="file"]',
    path('{"welcome": "Welcome", "home": "Home"}'),
  );
  await page.getByRole('heading', { name: 'probe' }).waitFor({ timeout: 10000 });
  await page.getByPlaceholder('e.g. es, fr, de').fill('es');
  await page.getByRole('button', { name: '＋ Add' }).click();
  await expect(page.getByRole('cell', { name: /welcome/ })).toBeVisible();

  // Switch to the English tab so the editor targets the source, then edit it.
  await page.getByRole('tab', { name: 'en (source)' }).click();
  await page.getByRole('button', { name: 'Edit JSON' }).click();
  const editor = page.locator('textarea.font-monospace');
  await expect(editor).toBeVisible();
  await editor.fill(
    '{\n  "welcome": "Welcome!",\n  "home": "Home",\n  "about": "About us"\n}',
  );
  await page.getByRole('button', { name: 'Apply changes' }).click();

  // The table reflects the new English value and the new key immediately.
  await expect(page.getByRole('cell', { name: /about/ })).toBeVisible({ timeout: 5000 });
  await expect(
    page.getByRole('row').filter({ hasText: 'welcome' }).locator('input').first(),
  ).toHaveValue('Welcome!');
  await expect(page.getByText('● Unsaved changes')).toBeVisible();

  // Invalid JSON is rejected with an error and nothing is applied.
  await page.getByRole('button', { name: 'Edit JSON' }).click();
  await editor.fill('{ invalid');
  await page.getByRole('button', { name: 'Apply changes' }).click();
  await expect(page.getByRole('alert')).toContainText('Expected property name');
  await expect(page.getByRole('cell', { name: /about/ })).toBeVisible(); // unchanged
});

test('target language JSON editing live-updates translations and validation', async ({
  page,
}) => {
  await page.goto('/');
  await page.setInputFiles(
    '.drop-zone input[type="file"]',
    path('{"welcome": "Welcome", "home": "Home"}'),
  );
  await page.getByRole('heading', { name: 'probe' }).waitFor({ timeout: 10000 });
  await page.getByPlaceholder('e.g. es, fr, de').fill('es');
  await page.getByRole('button', { name: '＋ Add' }).click();
  await expect(page.getByRole('cell', { name: /welcome/ })).toBeVisible();

  // The es tab is active, so Edit JSON opens that language's draft (blanks).
  await page.getByRole('button', { name: 'Edit JSON' }).click();
  const editor = page.locator('textarea.font-monospace');
  await expect(editor).toHaveValue(/"welcome": ""/);
  await editor.fill('{\n  "welcome": "Bienvenido",\n  "home": "Casa"\n}');
  await page.getByRole('button', { name: 'Apply changes' }).click();

  // The table and progress reflect the new translations.
  await expect(page.getByPlaceholder('Welcome')).toHaveValue('Bienvenido', { timeout: 5000 });
  await expect(page.getByPlaceholder('Home')).toHaveValue('Casa');
  await expect(page.getByText('es · 100% translated')).toBeVisible();

  // Validation is clean, so preview unlocks.
  await page.getByRole('button', { name: /Validation/ }).click();
  await expect(page.getByText('No issues found')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Preview' })).toBeEnabled();
});

function path(text: string): { name: string; mimeType: string; buffer: Buffer } {
  return { name: 'probe.json', mimeType: 'application/json', buffer: Buffer.from(text) };
}
