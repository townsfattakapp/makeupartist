import { expect, test, devices } from '@playwright/test';
import { authFile } from '../support/auth';

// Scenario 19: the main screens fit a phone without sideways scrolling, and navigation works.

test.use({ ...devices['Pixel 7'], channel: 'chrome' });

async function noSidewaysScroll(page: import('@playwright/test').Page, url: string) {
  await page.goto(url);
  await expect(page.locator('h1').first(), url).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `${url} is ${overflow}px wider than the screen`).toBeLessThanOrEqual(1);
}

test.describe('admin on a phone', () => {
  test.use({ storageState: authFile('owner') });

  test('core screens fit and the bottom navigation works', async ({ page }) => {
    for (const url of ['/admin', '/admin/calendar', '/admin/calendar?view=week', '/admin/leads', '/admin/bookings', '/admin/customers', '/admin/finance', '/admin/projects', '/admin/bookings/new']) {
      await noSidewaysScroll(page, url);
    }
    const nav = page.getByRole('navigation', { name: 'Primary' });
    await nav.getByRole('link', { name: 'Leads' }).click();
    await expect(page).toHaveURL(/\/admin\/leads/);
  });
});

test.describe('public site on a phone', () => {
  test('pages fit the screen', async ({ page }) => {
    for (const url of ['/', '/services', '/portfolio', '/about', '/contact', '/book', '/privacy', '/terms']) {
      await noSidewaysScroll(page, url);
    }
  });
});
