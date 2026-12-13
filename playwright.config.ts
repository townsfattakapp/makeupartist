import { defineConfig, devices } from '@playwright/test';
import { testDatabaseUrl } from './tests/support/test-env';

// Three layers:
//   unit         pure functions (availability rules, calendar layout, money, permissions). No database.
//   integration  domain code against the throwaway test database (bookings, payments, leads, projects…).
//   e2e          a production build on :3100 against the same test database, driven in Chrome.
//
// TEST_SCOPE=unit skips the database and the server; TEST_SCOPE=integration skips the server.
const scope = process.env.TEST_SCOPE ?? 'all';
const needsDb = scope !== 'unit';
const needsServer = scope === 'all' || scope === 'e2e';
const PORT = Number(process.env.E2E_PORT || 3100);

if (needsDb) {
  // Domain modules read DATABASE_URL when they first query, in each worker process.
  process.env.DATABASE_URL = testDatabaseUrl();
  process.env.NEXT_PUBLIC_STUDIO_TIMEZONE ||= 'Asia/Kolkata';
}

export default defineConfig({
  tsconfig: './tests/tsconfig.json',
  // The database is rebuilt once per run: by the e2e server command (before it builds, since the
  // build reads the database), or by global setup when no server is needed.
  globalSetup: needsDb && !needsServer ? './tests/global-setup.ts' : undefined,
  // One shared database: run files one at a time so tests never see each other's half-finished data.
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: [['list']],
  timeout: 60_000,
  use: {
    // The installed Google Chrome; no separate browser download needed.
    channel: 'chrome',
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'unit', testDir: './tests/unit' },
    { name: 'integration', testDir: './tests/integration' },
    { name: 'e2e-setup', testDir: './tests/e2e', testMatch: /auth\.setup\.ts/ },
    {
      name: 'e2e',
      testDir: './tests/e2e',
      testIgnore: /auth\.setup\.ts/,
      dependencies: ['e2e-setup'],
      use: { ...devices['Desktop Chrome'], channel: 'chrome' },
    },
  ],
  webServer: needsServer
    ? {
        // `next build` can stop once to print a notice and asks to be re-run; a real failure fails twice.
        command: `node tests/support/reset-test-db.mjs && (npx next build || npx next build) && npx next start -p ${PORT}`,
        url: `http://localhost:${PORT}/admin/login`,
        timeout: 600_000,
        reuseExistingServer: false,
        stdout: 'ignore',
        stderr: 'pipe',
        env: {
          DATABASE_URL: process.env.DATABASE_URL ?? '',
          NEXT_DIST_DIR: '.next-test',
          NEXT_PUBLIC_SITE_URL: `http://localhost:${PORT}`,
          NEXT_TELEMETRY_DISABLED: '1',
        },
      }
    : undefined,
});
