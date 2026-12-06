import { defineConfig } from '@playwright/test';

const baseURL = process.env.E2E_BASE_URL || 'http://localhost:3000';
const channel = process.env.PLAYWRIGHT_CHANNEL || 'msedge';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  timeout: 90_000,
  expect: {
    timeout: 15_000,
  },
  reporter: [['list']],
  use: {
    baseURL,
    channel,
    trace: 'on-first-retry',
    acceptDownloads: true,
  },
  ...(process.env.E2E_START_SERVER === '1'
    ? {
        webServer: {
          command: 'npm run dev -- --port 3000',
          url: baseURL,
          reuseExistingServer: true,
          timeout: 120_000,
        },
      }
    : {}),
});
