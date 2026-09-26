import { defineConfig } from '@playwright/test';

const reuseExistingServer = process.env.CI !== 'true';

export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:4173',
    serviceWorkers: 'allow',
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: 'pnpm start:api',
      url: 'http://127.0.0.1:3001/companies',
      reuseExistingServer,
      timeout: 30_000,
    },
    {
      command: 'pnpm build && pnpm preview --host 127.0.0.1',
      url: 'http://127.0.0.1:4173',
      reuseExistingServer,
      timeout: 120_000,
    },
  ],
});
