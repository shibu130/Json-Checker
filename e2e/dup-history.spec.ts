import { test, expect } from '@playwright/test';

test('duplicate fix: indicated, in history, changeable again', async ({ page }) => {
  await page.goto('/');

  // Raw text on purpose: JS object literals collapse duplicate keys before
  // serialization, but real files contain them.
  await page.setInputFiles('.drop-zone input[type="file"]', {
    name: 'dup.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{"title": "Welcome", "title": "Hello", "subtitle": "Hi there"}'),
  });
  await page.getByRole('heading', { name: 'dup' }).waitFor({ timeout: 10000 });
  await page.getByPlaceholder('e.g. es, fr, de').fill('es');
  await page.getByRole('button', { name: '＋ Add' }).click();
  await expect(page.getByText('subtitle')).toBeVisible({ timeout: 5000 });

  // Duplicate is flagged: banner + pick-value badge in Validation.
  await expect(page.getByText(/Duplicate JSON keys in source/)).toBeVisible();
  await page.getByRole('button', { name: 'Validation' }).click();
  await expect(page.getByText('pick value')).toBeVisible();

  // Fix it via the row pencil: pick "Welcome".
  await page.getByRole('button', { name: 'Close' }).click();
  const pencil = page.locator('button[title*="revisit which value to keep"]').first();
  await pencil.click();
  const picker = page.locator('select[title*="Pick the kept value"]').first();
  await picker.selectOption({ index: 0 });
  await expect(picker).not.toBeVisible();

  // Indication: Validation shows ✓ fixed and all resolved.
  await page.getByRole('button', { name: 'Validation' }).click();
  await expect(page.getByText('✓ fixed')).toBeVisible({ timeout: 3000 });
  await expect(page.getByText('all resolved ✓')).toBeVisible();
  await expect(page.getByText('kept: Welcome')).toBeVisible();

  // History records the fix, newest first.
  await page.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'History' }).click();
  await expect(page.getByText(/title: "Hello" → "Welcome"/)).toBeVisible({ timeout: 3000 });

  // Change it again later — Validation dropdown picks "Hello" back.
  await page.getByRole('button', { name: 'History' }).click();
  await page.getByRole('button', { name: 'Validation' }).click();
  const select = page.locator('select[title*="change it again anytime"]').first();
  await select.selectOption({ index: 1 });
  await expect(page.getByText('kept: Hello')).toBeVisible();
  await page.getByRole('button', { name: 'History' }).click();
  await expect(page.getByText(/title: "Welcome" → "Hello"/)).toBeVisible({ timeout: 3000 });
});
