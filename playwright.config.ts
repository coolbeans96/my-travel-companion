import { defineConfig, devices } from '@playwright/test';

/**
 * Tests that click through the built app in a real browser, at phone size.
 * Run with `npm run e2e` (builds first). Every test starts with an empty
 * browser, so no trips from your own phone are ever involved.
 */
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: 'http://localhost:4173/',
    ...devices['Pixel 7'],
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npx vite preview --port 4173 --strictPort',
    url: 'http://localhost:4173/',
    reuseExistingServer: !process.env.CI,
  },
});
