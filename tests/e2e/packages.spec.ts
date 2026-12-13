import { expect, test } from '@playwright/test';
import { authFile } from '../support/auth';

// Packages end to end through the real screens. They are the studio's own pricing tiers: made on
// a service, listed in the admin, kept off the website ("Packages on the website" is off by
// default), picked by the team when converting an enquiry, and carried into the booking (price
// and length) and its quotation.

test.use({ storageState: authFile('owner') });

test('packages are made in the admin, kept off the website, and carried into bookings and quotations', async ({ page, browser }) => {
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

  // The switch says packages are for the team only.
  await expect(page.getByRole('group', { name: /Packages/ })).toContainText('Team only');

  // 3. The website shows the service but none of its packages, not even in search-engine data.
  const visitor = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const site = await visitor.newPage();
  expect((await site.goto(`/services/${slug}`))?.status()).toBe(200);
  await expect(site.getByRole('heading', { level: 1 })).toContainText(title);
  await expect(site.locator('section[aria-labelledby=packages-heading]')).toHaveCount(0);
  expect(await site.content()).not.toMatch(/Classic|Signature|Saree draping|52,?000|30,?000/);

  // 4. A client asks for the service through the website's booking form: no package step.
  const name = `E2E Package Priya ${Date.now().toString(36)}`;
  const heading = site.locator('h2').first();
  const next = () => site.getByRole('button', { name: /^Continue/ }).click();
  await site.goto(`/book?service=${slug}`);
  await expect(heading).toHaveText('About the occasion');
  expect(await site.content()).not.toMatch(/Signature|Choose a package/);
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
  await site.waitForTimeout(4500); // the form rejects submissions faster than a person could fill it
  await site.getByRole('button', { name: 'Send request' }).click();
  await expect(site.locator('#sent-heading')).toBeVisible();
  const reference = (await site.locator('text=/KP-L\\d{2}-\\d{4}/').first().innerText()).match(/KP-L\d{2}-\d{4}/)![0];
  await visitor.close();

  // The studio sees the enquiry for the service, with no package chosen yet.
  await page.goto(`/admin/search?q=${encodeURIComponent(reference)}`);
  await page.getByRole('link', { name: new RegExp(name) }).click();
  await expect(page.getByText(title, { exact: true })).toBeVisible();

  // 5. Converting: the team picks the package, and its price is suggested.
  await page.getByRole('button', { name: 'Convert to booking' }).click();
  const convert = page.getByRole('dialog', { name: `Convert ${name}` });
  await convert.locator('select[name=packageId]').selectOption({ label: 'Signature · ₹52,000' });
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
