import { expect, test as setup } from '@playwright/test';
import fs from 'node:fs';
import { AUTH_DIR, authFile } from '../support/auth';
import { TEST_ACCOUNTANT, TEST_ARTIST, TEST_OWNER } from '../support/test-env';

// Logs each role in once through the real login form and saves the session for the other tests,
// so the suite does not trip the login rate limit.

const accounts = [
  ['owner', TEST_OWNER],
  ['artist', TEST_ARTIST],
  ['accountant', TEST_ACCOUNTANT],
] as const;

for (const [role, account] of accounts) {
  setup(`log in as ${role}`, async ({ page }) => {
    fs.mkdirSync(AUTH_DIR, { recursive: true });
    await page.goto('/admin/login');
    await page.fill('input[name=email]', account.email);
    await page.fill('input[name=password]', account.password);
    await Promise.all([page.waitForURL((u) => !u.pathname.endsWith('/login')), page.click('button[type=submit]')]);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.context().storageState({ path: authFile(role) });
  });
}

setup('a wrong password is refused without revealing which part was wrong', async ({ page }) => {
  await page.goto('/admin/login');
  // An unknown address, so this check does not use up the owner's login attempts.
  await page.fill('input[name=email]', 'nobody@studio.test');
  await page.fill('input[name=password]', 'not-the-password');
  await page.click('button[type=submit]');
  await expect(page.getByText('That email and password do not match an active account.')).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/login/);
});
