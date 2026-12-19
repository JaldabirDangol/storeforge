import { defineConfig, devices } from '@playwright/test';
import { ADMIN, ADMIN_HOST, HTTP_PORT, HTTPS_PORT, STORE_HOST } from './env.mjs';

// The stack's hosts resolve to this machine inside the browser only, so URLs stay as in production.
const rules = [ADMIN_HOST, STORE_HOST]
  .flatMap((h) => [`MAP ${h}:443 127.0.0.1:${HTTPS_PORT}`, `MAP ${h}:80 127.0.0.1:${HTTP_PORT}`])
  .join(', ');

export default defineConfig({
  // The journeys share one store and build on each other, in file name order.
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  use: {
    ...devices['Desktop Chrome'],
    baseURL: ADMIN,
    ignoreHTTPSErrors: true,
    trace: 'retain-on-failure',
    launchOptions: { args: [`--host-resolver-rules=${rules}`] },
  },
  projects: [
    { name: 'setup', testDir: './journeys', testMatch: /setup\.ts/ },
    { name: 'journeys', testDir: './journeys', dependencies: ['setup'] },
    { name: 'a11y', testDir: './a11y', dependencies: ['journeys'] },
    { name: 'security', testDir: './security', dependencies: ['journeys'] },
  ],
});
