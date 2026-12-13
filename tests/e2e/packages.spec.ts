import { expect, test } from '@playwright/test';
import { authFile } from '../support/auth';
import { addDays, todayISO } from '@/lib/format';

// Packages end to end through the real screens: made on a service, listed in the admin and on
// the website, chosen on an enquiry, carried into the booking (price and length) and its quotation.

test.use({ storageState: authFile('owner') });

test('a package made on a service is offered on the website, enquiries, bookings and quotations', async ({ page, browser }) => {
  const title = `E2E Packages ${String(Date.now()).slice(-6)}`;

  // 1. The service, with two packages.
  await page.goto('/admin/website/services/new');
  await page.fill('input[name=title]', title);
  await page.selectOption('select[name=category]', { index: 1 });
  await page.fill('input[name=durationMinutes]', '120');
  await page.fill('textarea[name=shortDescription]', 'A service with packages, made by the end-to-end test.');
  await page.fill('textarea[name=fullDescription]', 'A service with packages, made by the end-to-end test.');
  const packages = page.locator('#packages li');
  await page.getByRole('button', { name: 'Add package' }).click();
  await packages.nth(0).getByLabel('Name').fill('Classic');
  await packages.nth(0).getByLabel('Price').fill('30000');
  await packages.nth(0).getByLabel('Minutes').fill('120');
  await page.getByRole('button', { name: 'Add package' }).click();
  await packages.nth(1).getByLabel('Name').fill('Signature');
  await packages.nth(1).getByLabel('Price').fill('52000');
  await packages.nth(1).getByLabel('Minutes').fill('180');
  await packages.nth(1).getByLabel("What's included").fill('Hair styling\nSaree draping');
  await Promise.all([page.waitForURL(/\/admin\/website\/services\/[0-9a-f-]{36}$/), page.getByRole('button', { name: 'Save service' }).click()]);
  // Saved: the packages come back from the database.
  await page.reload();
  await expect(packages).toHaveCount(2);
  await expect(packages.nth(1).getByLabel('Name')).toHaveValue('Signature');

  // 2. The services list names them.
  await page.goto('/admin/website/services');
  const row = page.getByRole('row').filter({ hasText: title });
  await expect(row).toContainText('Classic, Signature');
  const slug = (await row.textContent())!.match(/\/services\/([a-z0-9-]+)/)![1];

  // 3. The website shows both packages and what the second includes.
  const visitor = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const site = await visitor.newPage();
  expect((await site.goto(`/services/${slug}`))?.status()).toBe(200);
  const offered = site.locator('section[aria-labelledby=packages-heading]');
  await expect(offered).toContainText('Classic');
  await expect(offered).toContainText('Signature');
  await expect(offered).toContainText('Saree draping');

  // 4. A client asks for the Signature package through the website's booking form.
  const name = `E2E Package Priya ${Date.now().toString(36)}`;
  const heading = site.locator('h2').first();
  const next = () => site.getByRole('button', { name: /^Continue/ }).click();
  await site.goto(`/book?service=${slug}`);
  await expect(heading).toHaveText('Choose a package');
  await site.locator('label', { hasText: 'Signature' }).first().click();
  await next();
  await expect(heading).toHaveText('About the occasion');
  await next();
  await expect(heading).toHaveText('Choose your date');
  await site.locator('button[data-date]:not([disabled])').first().click();
  await next();
  await expect(heading).toHaveText('What time works?');
  await site.locator('#f-time').selectOption({ index: 1 });
  await next();
  await expect(heading).toHaveText('Where will we meet you?');
  await site.fill('#f-area', 'Nagpur');
  await next();
  await expect(heading).toHaveText('How can we reach you?');
  await site.fill('#f-name', name);
  await site.fill('#f-phone', `+91 93${String(Date.now()).slice(-8)}`);
  await site.fill('#f-email', 'e2e-package@example.test');
  await site.getByRole('checkbox', { name: /I have read the booking & cancellation policy/ }).check();
  await next();
  await expect(heading).toHaveText('Review your request');
  await expect(site.getByText('Signature').first()).toBeVisible();
  await site.waitForTimeout(4500); // the form rejects submissions faster than a person could fill it
  await site.getByRole('button', { name: 'Send request' }).click();
  await expect(site.locator('#sent-heading')).toBeVisible();
  const reference = (await site.locator('text=/KP-L\\d{2}-\\d{4}/').first().innerText()).match(/KP-L\d{2}-\d{4}/)![0];
  await visitor.close();

  // The studio sees the enquiry with the package.
  await page.goto(`/admin/search?q=${encodeURIComponent(reference)}`);
  await page.getByRole('link', { name: new RegExp(name) }).click();
  await expect(page.getByText(`${title} · Signature`)).toBeVisible();

  // 5. Converting keeps the package and suggests its price.
  await page.getByRole('button', { name: 'Convert to booking' }).click();
  const convert = page.getByRole('dialog', { name: `Convert ${name}` });
  await expect(convert.locator('select[name=packageId] option:checked')).toHaveText(/Signature/);
  await expect(convert.locator('input[name=amount]')).toHaveValue('52000');
  await Promise.all([page.waitForURL(/\/admin\/bookings\/[0-9a-f-]{36}$/), convert.getByRole('button', { name: 'Create booking' }).click()]);
  await expect(page.getByText(`${title} · Signature`).first()).toBeVisible();
  await expect(page.getByText('₹52,000').first()).toBeVisible();

  // 6. The quotation names the package.
  await page.getByRole('link', { name: 'Make quotation' }).click();
  const doc = page.locator('article.quotation');
  await expect(doc).toContainText(`${title} · Signature`);
  await expect(doc).toContainText('₹52,000');

  // 7. On a new booking, a package sets the price and how long it takes.
  await page.goto('/admin/bookings/new');
  await page.selectOption('select[name=serviceId]', { label: title });
  await page.getByRole('radio', { name: 'Signature' }).check();
  await expect(page.locator('input[name=quotedAmount]')).toHaveValue('52000');
  await page.fill('input[name=startTime]', '08:00');
  await expect(page.locator('input[name=endTime]')).toHaveValue('11:00');
  await page.getByRole('radio', { name: 'Classic' }).check();
  await expect(page.locator('input[name=quotedAmount]')).toHaveValue('30000');
  await expect(page.locator('input[name=endTime]')).toHaveValue('10:00');

  // 8. An enquiry typed in by the studio offers the same packages.
  await page.goto('/admin/leads/new');
  await page.selectOption('select[name=serviceId]', { label: title });
  await expect(page.locator('select[name=packageId] option')).toContainText(['Not decided yet', 'Classic', 'Signature']);

  // 9. A service with no packages says where to add them.
  await page.goto('/admin/bookings/new');
  await page.selectOption('select[name=serviceId]', { index: 1 });
  const chosen = (await page.locator('select[name=serviceId] option:checked').textContent())!;
  if (chosen !== title) {
    await expect(page.getByText(`${chosen} has no packages yet.`)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Add packages to this service' })).toHaveAttribute('href', /\/admin\/website\/services\/[0-9a-f-]{36}#packages$/);
  }
});
