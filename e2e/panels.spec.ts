import { expect, test } from '@playwright/test';

test('Stats, History and Preview all work after a submission', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(String(err)));

  await page.goto('/');
  await page.setInputFiles(
    '.drop-zone input[type="file"]',
    path('{"welcome": "Welcome", "menu": {"home": "Home", "exit": "Exit"}}'),
  );
  await page.getByRole('heading', { name: 'probe' }).waitFor({ timeout: 10000 });
  await page.getByPlaceholder('e.g. es, fr, de').fill('es');
  await page.getByRole('button', { name: '＋ Add' }).click();
  await page.getByPlaceholder('Welcome').fill('Bienvenido');
  await page.getByText('● Unsaved changes').waitFor({ timeout: 5000 });

  // Stats
  await page.getByRole('button', { name: 'Stats' }).click();
  await expect(page.getByText('3 keys')).toBeVisible({ timeout: 3000 });
  await expect(page.getByRole('cell', { name: 'es' })).toBeVisible(); // stats row
  await expect(page.getByRole('cell', { name: '1', exact: true })).toBeVisible(); // translated
  await page.getByRole('button', { name: 'Close' }).click();

  // History — should indicate the edit we just made
  await page.getByRole('button', { name: 'History' }).click();
  await expect(page.getByText(/welcome: "" → "Bienvenido"/)).toBeVisible({ timeout: 3000 });

  // Translate the remaining strings so validation is clean (preview is locked otherwise).
  await page.getByPlaceholder('Home').fill('Inicio');
  await page.getByPlaceholder('Exit').fill('Salir');

  // Preview — English tree on the left, translated tree on the right + raw JSON
  await page.getByRole('button', { name: 'Preview' }).click();
  await expect(page.locator('pre.preview-tree').first()).toContainText('welcome: "Welcome"', {
    timeout: 3000,
  });
  await expect(page.locator('pre.preview-tree').nth(1)).toContainText('welcome: "Bienvenido"');
  await page.getByText('Raw JSON (as downloaded)').click();
  await expect(page.locator('pre.preview-raw')).toContainText('"welcome": "Bienvenido"');
  await expect(page.getByRole('button', { name: 'Copy JSON' })).toBeVisible();

  expect(errors).toEqual([]);
});

test('Export dropdown groups by current tab and all languages', async ({ page }) => {
  await page.goto('/');
  await page.setInputFiles(
    '.drop-zone input[type="file"]',
    path('{"welcome": "Welcome", "home": "Home"}'),
  );
  await page.getByRole('heading', { name: 'probe' }).waitFor({ timeout: 10000 });
  await page.getByPlaceholder('e.g. es, fr, de').fill('es');
  await page.getByRole('button', { name: '＋ Add' }).click();

  // On a target tab the current-tab group is named after it.
  await page.getByRole('button', { name: 'Export' }).click();
  await expect(page.getByText('Export current tab (es)')).toBeVisible();
  await expect(page.getByRole('button', { name: /es · nested JSON/ })).toBeEnabled();
  await expect(page.getByRole('button', { name: /es · PO \(gettext\)/ })).toBeEnabled();
  await expect(page.getByText('Export all')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'All languages · combined JSON' }),
  ).toBeVisible();
  await page.keyboard.press('Escape');

  // On the source tab the current-tab group exports the source; language-only
  // formats (PO, platform) are disabled there.
  await page.getByRole('tab', { name: 'en (source)' }).click();
  await page.getByRole('button', { name: 'Export' }).click();
  await expect(page.getByText('Export current tab (en)')).toBeVisible();
  await expect(page.getByRole('button', { name: /en · nested JSON/ })).toBeEnabled();
  await expect(page.getByRole('button', { name: /en · PO \(gettext\)/ })).toBeDisabled();
  await expect(
    page.getByRole('button', { name: 'All languages · combined JSON' }),
  ).toBeVisible();
});

function path(text: string): { name: string; mimeType: string; buffer: Buffer } {
  return { name: 'probe.json', mimeType: 'application/json', buffer: Buffer.from(text) };
}
