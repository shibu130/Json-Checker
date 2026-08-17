import { expect, test } from '@playwright/test';

test('importing a language reports missing source keys and opens validation', async ({
  page,
}) => {
  await page.goto('/');
  await page.setInputFiles(
    '.drop-zone input[type="file"]',
    path('{"welcome": "Welcome", "home": "Home", "about": "About us"}'),
  );
  await page.getByRole('heading', { name: 'probe' }).waitFor({ timeout: 10000 });
  await page.getByPlaceholder('e.g. es, fr, de').fill('es');
  await page.getByRole('button', { name: '＋ Add' }).click();
  await expect(page.getByRole('cell', { name: /welcome/ })).toBeVisible();

  // Import a partial Spanish file: two known keys, one unknown key, and the
  // source key "about" left out.
  await page.setInputFiles('input[accept*=".json"]', {
    name: 'es.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{"welcome": "Bienvenido", "home": "Casa", "extra": "X"}'),
  });

  // The notice summarizes what was imported and what is still missing.
  await expect(page.getByText(/Imported 2 strings into "es"/)).toBeVisible();
  await expect(page.getByText(/1 source key still missing: about/)).toBeVisible();
  await expect(page.getByText(/1 unknown key ignored/)).toBeVisible();

  // The Validation panel auto-opens with the missing key listed.
  await expect(page.getByText(/Missing translations: 1/)).toBeVisible();
  await expect(page.getByRole('cell', { name: /about/ })).toBeVisible();
});

function path(text: string): { name: string; mimeType: string; buffer: Buffer } {
  return { name: 'probe.json', mimeType: 'application/json', buffer: Buffer.from(text) };
}
