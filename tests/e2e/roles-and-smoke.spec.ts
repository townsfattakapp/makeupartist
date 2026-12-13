import { expect, test, type Page } from '@playwright/test';
import { authFile } from '../support/auth';

// Scenario 18 (role permissions through the real app) and 20 (everything still opens).

const ADMIN_PAGES = [
  '/admin',
  '/admin/calendar',
  '/admin/calendar?view=week',
  '/admin/calendar?view=day',
  '/admin/calendar?view=agenda',
  '/admin/leads',
  '/admin/leads?view=list',
  '/admin/leads/new',
  '/admin/bookings',
  '/admin/bookings/new',
  '/admin/projects',
  '/admin/projects/new',
  '/admin/customers',
  '/admin/finance',
  '/admin/finance/payments',
  '/admin/finance/expenses',
  '/admin/finance/recurring',
  '/admin/finance/receivables',
  '/admin/reports',
  '/admin/team',
  '/admin/inventory',
  '/admin/messages',
  '/admin/website',
  '/admin/website/services',
  '/admin/website/portfolio',
  '/admin/website/media',
  '/admin/settings',
  '/admin/settings/users',
  '/admin/settings/audit',
  '/admin/search?q=test',
  '/admin/account',
];

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  return errors;
}

test.describe('owner', () => {
  test.use({ storageState: authFile('owner') });

  test('20. every admin page opens without errors', async ({ page }) => {
    const errors = watchErrors(page);
    for (const url of ADMIN_PAGES) {
      const res = await page.goto(url);
      expect(res?.status(), url).toBe(200);
      await expect(page.getByRole('heading', { level: 1 }), url).toBeVisible();
      await expect(page.getByText('You don’t have access'), url).toHaveCount(0);
    }
    expect(errors).toEqual([]);
  });
});

test.describe('makeup artist', () => {
  test.use({ storageState: authFile('artist') });

  test('18. sees the calendar but no money, leads or settings', async ({ page }) => {
    await page.goto('/admin');
    const nav = page.getByRole('navigation').first();
    await expect(nav.getByRole('link', { name: 'Calendar' })).toBeVisible();
    for (const hidden of ['Finance', 'Leads', 'Reports', 'Settings']) await expect(nav.getByRole('link', { name: hidden })).toHaveCount(0);

    for (const url of ['/admin/finance', '/admin/finance/payments', '/admin/leads', '/admin/reports', '/admin/settings/users']) {
      await page.goto(url);
      await expect(page.getByText('You don’t have access'), url).toBeVisible();
    }
    const csv = await page.request.get('/admin/reports/export?report=revenue');
    expect([401, 403]).toContain(csv.status());
  });
});

test.describe('accountant', () => {
  test.use({ storageState: authFile('accountant') });

  test('18. handles money but not the sales pipeline or settings', async ({ page }) => {
    await page.goto('/admin/finance');
    await expect(page.getByRole('heading', { level: 1, name: 'Finance' })).toBeVisible();
    for (const url of ['/admin/leads', '/admin/settings', '/admin/website']) {
      await page.goto(url);
      await expect(page.getByText('You don’t have access'), url).toBeVisible();
    }
  });
});

test.describe('signed out', () => {
  test('admin pages send you to the login page and come back afterwards', async ({ page }) => {
    await page.goto('/admin/bookings?view=all');
    await expect(page).toHaveURL(/\/admin\/login\?next=%2Fadmin%2Fbookings/);
    const files = await page.request.get('/api/files/00000000-0000-0000-0000-000000000000');
    expect(files.status()).toBe(401);
  });

  test('cross-site posts to the API are refused', async ({ request }) => {
    const res = await request.post('/api/availability', { headers: { Origin: 'https://attacker.example' } });
    expect(res.status()).toBe(403);
  });
});
