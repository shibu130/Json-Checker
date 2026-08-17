import { defineConfig } from '@playwright/test';

/**
 * E2E tests run against the Angular dev server. The `channel: 'chrome'` option
 * reuses the locally installed Chrome instead of downloading Chromium.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 45_000,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:4209',
    channel: 'chrome',
    headless: true,
  },
  webServer: {
    command: 'npm start -- --port 4209',
    url: 'http://localhost:4209',
    reuseExistingServer: true,
    timeout: 180_000,
  },
});
