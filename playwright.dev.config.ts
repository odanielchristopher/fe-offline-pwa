import { defineConfig } from '@playwright/test';

import base from './playwright.config';

export default defineConfig({
  ...base,
  testDir: './tests/development',
  use: {
    ...base.use,
    baseURL: 'http://127.0.0.1:4010',
    serviceWorkers: 'block',
  },
  webServer: [
    {
      command: 'pnpm start:api',
      url: 'http://127.0.0.1:3001/companies',
      reuseExistingServer: process.env.CI !== 'true',
    },
    {
      command: 'pnpm start:dev --host 127.0.0.1 --port 4010 --strictPort',
      url: 'http://127.0.0.1:4010',
      reuseExistingServer: process.env.CI !== 'true',
    },
  ],
});
