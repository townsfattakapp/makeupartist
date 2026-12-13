import { expect, test } from '@playwright/test';
import { authFile } from '../support/auth';
import { addDays, todayISO } from '@/lib/format';

// Scenarios 6, 7, 9 and 10 through the real screens: create a booking for a new client, take the
// advance, confirm it, and see the date held on the calendar with the right balance.

test.use({ storageState: authFile('owner') });

test('booking → advance → confirm → calendar, with value and cash kept apart', async ({ page }) => {
  const date = addDays(todayISO(), 120);
  const phone = `97${String(Date.now()).slice(-8)}`;

  await page.goto('/admin/bookings/new');
  await page.getByText('+ New customer').click();
  await page.fill('input[name=nc-name]', 'E2E Client Kavya');
  await page.fill('input[name=nc-phone]', phone);
  await page.selectOption('select[name=serviceId]', { index: 1 });
  await page.fill('input[name=eventDate]', date);
  await page.fill('input[name=startTime]', '07:00');
  await page.fill('input[name=location]', 'Powai, Mumbai');
  await page.fill('input[name=quotedAmount]', '40000');
  await Promise.all([page.waitForURL(/\/admin\/bookings\/[0-9a-f-]{36}$/), page.getByRole('button', { name: 'Save booking' }).click()]);
  const bookingUrl = page.url();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bridal Makeup');
  await expect(page.getByText('E2E Client Kavya').first()).toBeVisible();

  // Advance: the dialog suggests the studio's advance percentage of the value.
  await page.getByRole('button', { name: 'Record payment' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.locator('input[name=amount]').fill('12000');
  await dialog.getByRole('button', { name: /record/i }).click();
  await expect(dialog).toBeHidden();
  const payments = page.locator('section', { has: page.getByRole('heading', { name: 'Payments' }) });
  await expect(payments).toContainText('₹40,000');
  await expect(payments).toContainText('₹12,000');
  await expect(payments).toContainText('₹28,000');

  // Not confirmed yet: the date is not held.
  await page.goto(`/admin/calendar?view=month&date=${date}`);
  await expect(page.getByRole('link', { name: /E2E Client Kavya|Bridal/ }).first()).toBeVisible();

  await page.goto(bookingUrl);
  await page.getByRole('button', { name: 'Confirm booking' }).click();
  await page.getByRole('button', { name: 'Confirm and hold date' }).click();
  await expect(page.getByText('Confirmed').first()).toBeVisible();

  await page.goto(`/admin/calendar?view=day&date=${date}`);
  await expect(page.getByText(/1 of 2 bookings held/)).toBeVisible();

  // Receivables show the balance, not the booking value.
  await page.goto('/admin/finance/receivables');
  const row = page.getByRole('row', { name: /E2E Client Kavya/ });
  await expect(row).toContainText('₹28,000');
});
