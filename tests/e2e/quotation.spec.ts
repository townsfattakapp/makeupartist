import { expect, test } from '@playwright/test';
import { authFile } from '../support/auth';
import { addDays, todayISO } from '@/lib/format';

// A quotation through the real screens: make it from a booking, open the client's page without
// logging in, then record that it was sent.

test.use({ storageState: authFile('owner') });

test('make a quotation, the client opens it, the booking moves to "Quotation sent"', async ({ page, browser }) => {
  const date = addDays(todayISO(), 150);
  const phone = `96${String(Date.now()).slice(-8)}`;

  await page.goto('/admin/bookings/new');
  await page.getByText('+ New customer').click();
  await page.fill('input[name=nc-name]', 'E2E Quote Meera');
  await page.fill('input[name=nc-phone]', phone);
  await page.selectOption('select[name=serviceId]', { index: 1 });
  await page.selectOption('select[name=status]', 'INQUIRY');
  await page.fill('input[name=eventDate]', date);
  await page.fill('input[name=startTime]', '07:00');
  await page.fill('input[name=location]', 'Nagpur');
  await page.fill('input[name=quotedAmount]', '35000');
  await Promise.all([page.waitForURL(/\/admin\/bookings\/[0-9a-f-]{36}$/), page.getByRole('button', { name: 'Save booking' }).click()]);
  const bookingUrl = page.url();

  await page.getByRole('link', { name: 'Make quotation' }).click();
  await expect(page).toHaveURL(/\/quotation$/);
  // Before it is made: a draft, and nothing to send yet.
  await expect(page.getByText('No quotation yet')).toBeVisible();
  await expect(page.locator('article.quotation')).toContainText('₹35,000');

  await page.getByRole('button', { name: 'Make quotation' }).click();
  const dialog = page.getByRole('dialog', { name: 'Make quotation' });
  await dialog.locator('textarea[name=note]').fill('Includes hair styling and draping.');
  await dialog.getByRole('button', { name: 'Make quotation' }).click();
  await expect(dialog).toBeHidden();
  // Once made, its WhatsApp message opens, ready to send; this test sends it another way.
  const message = page.getByRole('dialog', { name: 'Send on WhatsApp' });
  await expect(message.locator('textarea')).toHaveValue(/\/quote\//);
  await message.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(message).toBeHidden();
  await expect(page.getByText(/-Q1$/).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send on WhatsApp' })).toBeVisible();

  const href = await page.getByRole('link', { name: 'Client page' }).first().getAttribute('href');
  expect(href).toMatch(/\/quote\/[A-Za-z0-9_-]{32,}$/);
  const clientPath = new URL(href!).pathname;

  // The client: no login, sees their quotation, can accept on WhatsApp or save a PDF.
  const client = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const view = await client.newPage();
  const res = await view.goto(clientPath);
  expect(res?.status()).toBe(200);
  await expect(view.getByRole('heading', { level: 1 })).toHaveText('Hello E2E');
  const doc = view.locator('article.quotation');
  await expect(doc).toContainText('E2E Quote Meera');
  await expect(doc).toContainText('₹35,000');
  await expect(doc).toContainText('Includes hair styling and draping.');
  await expect(doc).toContainText('not a confirmed booking');
  // Shown at the top and again under the quotation.
  await expect(view.getByRole('link', { name: 'Accept on WhatsApp' })).toHaveCount(2);
  await expect(view.getByRole('link', { name: 'Accept on WhatsApp' }).first()).toHaveAttribute('href', /^https:\/\/wa\.me\/\d+\?text=/);
  await expect(view.getByRole('button', { name: 'Print or save as PDF' }).first()).toBeVisible();
  expect(await view.locator('meta[name=robots]').getAttribute('content')).toContain('noindex');
  // A made-up link finds nothing.
  expect((await view.goto(`/quote/${'z'.repeat(40)}`))?.status()).toBe(404);
  await client.close();

  // Sent some other way: record it, and the booking moves on.
  await page.getByRole('button', { name: 'Mark as sent' }).click();
  await expect(page.getByText(/Marked as sent/).first()).toBeVisible();
  await page.goto(bookingUrl);
  await expect(page.getByText('Quotation sent').first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'Quotation', exact: true })).toBeVisible();
});
