import { expect, test } from '@playwright/test';
import { authFile } from '../support/auth';

// Scenarios 1–2 through the real website: a client sends a booking request, gets a reference,
// and the studio sees a new lead with a notification. Nothing is booked or held by the request.

test('a client sends a booking request and the studio receives it as a lead', async ({ page, browser }) => {
  const name = `E2E Request ${Date.now().toString(36)}`;
  const phone = `+91 96${String(Date.now()).slice(-8)}`;
  const heading = page.locator('h2').first();
  const next = () => page.getByRole('button', { name: /^Continue/ }).click();

  await page.goto('/book');
  await page.evaluate(() => sessionStorage.clear());
  await page.reload();
  await expect(heading).toHaveText('Which service would you like?');

  // Continuing without an answer shows an error instead of moving on.
  await next();
  await expect(heading).toHaveText('Which service would you like?');
  await page.locator('label', { hasText: 'Bridal Makeup' }).first().click();
  await next();

  await expect(heading).toHaveText('About the occasion');
  await page.getByRole('button', { name: 'One more person' }).click();
  await next();

  await expect(heading).toHaveText('Choose your date');
  const firstOpen = page.locator('button[data-date]:not([disabled])').first();
  await expect(firstOpen).toBeVisible();
  const date = await firstOpen.getAttribute('data-date');
  await firstOpen.click();
  await next();

  await expect(heading).toHaveText('What time works?');
  await page.locator('#f-time').selectOption({ index: 1 });
  await next();

  await expect(heading).toHaveText('Where will we meet you?');
  await page.fill('#f-area', 'Andheri, Mumbai');
  await next();

  await expect(heading).toHaveText('How can we reach you?');
  await page.fill('#f-name', name);
  await page.fill('#f-phone', phone);
  await page.fill('#f-email', 'e2e-request@example.test');
  await page.getByRole('checkbox', { name: /I have read the booking & cancellation policy/ }).check();
  await next();

  await expect(heading).toHaveText('Review your request');
  await expect(page.getByText(/not reserved|isn.t reserved|until we confirm/i).first()).toBeVisible();
  await page.waitForTimeout(4500); // the form rejects submissions faster than a person could fill it
  await page.getByRole('button', { name: 'Send request' }).click();

  await expect(page.locator('#sent-heading')).toBeVisible();
  const reference = (await page.locator('text=/KP-L\\d{2}-\\d{4}/').first().innerText()).match(/KP-L\d{2}-\d{4}/)![0];

  // The studio side: a new lead from the website, with a notification, and no booking.
  const staff = await browser.newContext({ storageState: authFile('owner') });
  const admin = await staff.newPage();
  await admin.goto(`/admin/search?q=${encodeURIComponent(reference)}`);
  const leadLink = admin.getByRole('link', { name: new RegExp(name) });
  await expect(leadLink).toBeVisible();
  await expect(admin.getByRole('heading', { name: /Bookings/ })).toHaveCount(0);
  await leadLink.click();
  await expect(admin.getByText('New lead').first()).toBeVisible();
  await expect(admin.getByText(/Website/).first()).toBeVisible();

  await admin.goto(`/admin/calendar?view=day&date=${date}`);
  await expect(admin.getByText(name)).toHaveCount(0); // a request never appears as a booking

  await admin.goto('/admin');
  await admin.getByRole('button', { name: /notifications/i }).click();
  await expect(admin.getByText(`New booking request from ${name}`)).toBeVisible();
  await staff.close();
});

test('the availability API is public, live and says nothing about who booked', async ({ request }) => {
  const res = await request.get('/api/availability?from=2027-01-01&to=2027-01-31');
  expect(res.status()).toBe(200);
  expect(res.headers()['cache-control']).toContain('no-store');
  const body = await res.json();
  expect(body.ok).toBe(true);
  expect(Object.keys(body.data.days)).toHaveLength(31);
  expect(JSON.stringify(body)).not.toMatch(/KP-B|customer|name/i);
  expect((await request.get('/api/availability?from=2027-01-01&to=2027-12-31')).status()).toBe(400);
});
