import { expect, test } from '@playwright/test';
import { authFile } from '../support/auth';
import { addDays, todayISO } from '@/lib/format';

// The inbox end to end, without the WhatsApp Business API (as the live studio runs today): start a
// conversation with a number, write a message, open it in WhatsApp, and find it kept here.

test.use({ storageState: authFile('owner') });

test('start a conversation, open the message in WhatsApp, and find it kept in the inbox', async ({ page }) => {
  // Record what would open in WhatsApp instead of leaving the site.
  await page.addInitScript(() => {
    (window as unknown as { opened: string[] }).opened = [];
    window.open = ((url?: string | URL) => {
      (window as unknown as { opened: string[] }).opened.push(String(url));
      return null;
    }) as typeof window.open;
  });
  const local = `97${String(Date.now()).slice(-8)}`;
  const shown = `+91 ${local.slice(0, 5)} ${local.slice(5)}`;

  await page.goto('/admin/messages?tab=inbox');
  await expect(page.getByText('Client replies arrive in WhatsApp on your phone')).toBeVisible();

  const list = page.getByRole('complementary', { name: 'Conversations' });
  // The list's own button (an empty list also offers one).
  await list.getByRole('button', { name: 'New message' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'New message' });
  await dialog.getByRole('textbox').fill(local);
  await dialog.getByRole('button', { name: new RegExp(`Message \\${shown}`) }).click();
  await expect(page).toHaveURL(new RegExp(`phone=91${local}`));

  const convo = page.getByRole('region', { name: `Conversation with ${shown}` });
  await expect(convo.getByRole('heading', { level: 2 })).toHaveText(shown);
  await expect(convo.getByText('Not saved in your records')).toBeVisible();
  await expect(convo.getByText('No messages with this number yet')).toBeVisible();

  const box = convo.getByRole('textbox', { name: 'Message' });
  await box.fill('Hello from the inbox test');
  await convo.getByRole('button', { name: 'Open in WhatsApp' }).click();

  // Kept in the conversation, marked as opened in WhatsApp, and the box is ready for the next one.
  await expect(convo.getByRole('list', { name: 'Messages' }).getByText('Hello from the inbox test')).toBeVisible();
  await expect(convo.getByText('Opened in WhatsApp')).toBeVisible();
  await expect(convo.getByText('Today', { exact: true })).toBeVisible();
  await expect(box).toHaveValue('');
  const opened = await page.evaluate(() => (window as unknown as { opened: string[] }).opened);
  expect(opened).toEqual([`https://wa.me/91${local}?text=${encodeURIComponent('Hello from the inbox test')}`]);

  // The conversation is in the list, newest first, with what was said last.
  const first = list.getByRole('listitem').first();
  await expect(first).toContainText(shown);
  await expect(first).toContainText('You: Hello from the inbox test');

  // Unread shows only conversations with client messages not yet seen; this one has none.
  await page.getByRole('link', { name: /^Unread/ }).click();
  await expect(page).toHaveURL(/show=unread/);
  await expect(list).not.toContainText('You: Hello from the inbox test');
});

// The Quotation button in a conversation: from a number not yet saved, to a booking with the
// price, to the quotation made and its WhatsApp message open, then back to the conversation.
test('quote from a conversation: new booking, make the quotation, send it on WhatsApp', async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { opened: string[] }).opened = [];
    window.open = ((url?: string | URL) => {
      (window as unknown as { opened: string[] }).opened.push(String(url));
      return null;
    }) as typeof window.open;
  });
  const local = `95${String(Date.now()).slice(-8)}`;
  const shown = `+91 ${local.slice(0, 5)} ${local.slice(5)}`;
  const date = addDays(todayISO(), 170);

  await page.goto(`/admin/messages?tab=inbox&phone=91${local}`);
  let convo = page.getByRole('region', { name: `Conversation with ${shown}` });
  await convo.getByRole('button', { name: 'Quotation' }).click();
  const choose = page.getByRole('dialog', { name: 'Send a quotation' });
  await expect(choose.getByText('Wedding or several events')).toBeVisible();
  await choose.getByRole('link', { name: /One event/ }).click();

  // The booking form: the number filled in, back to the chat, "Contacted" until the quotation goes.
  await expect(page).toHaveURL(/\/admin\/bookings\/new\?/);
  await expect(page.getByRole('heading', { name: 'New booking to quote' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Conversation' })).toHaveAttribute('href', `/admin/messages?tab=inbox&phone=91${local}`);
  await expect(page.locator('input[name=nc-phone]')).toHaveValue(shown);
  await expect(page.locator('select[name=status]')).toHaveValue('CONTACTED');
  await page.fill('input[name=nc-name]', 'E2E Inbox Quote Asha');
  await page.selectOption('select[name=serviceId]', { index: 1 });
  await page.fill('input[name=eventDate]', date);
  await page.fill('input[name=startTime]', '08:00');
  // The price is needed: the quotation is made from it.
  await page.fill('input[name=quotedAmount]', '');
  await page.getByRole('button', { name: 'Save and make quotation' }).click();
  await expect(page.getByText('Enter the price you are quoting.')).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/bookings\/new\?/);
  await page.fill('input[name=quotedAmount]', '28000');
  await page.getByRole('button', { name: 'Save and make quotation' }).click();

  // The quotation page opens on "Make quotation", then on its WhatsApp message.
  await expect(page).toHaveURL(new RegExp(`/admin/bookings/[0-9a-f-]{36}/quotation\\?send=1&chat=91${local}$`));
  const make = page.getByRole('dialog', { name: 'Make quotation' });
  await expect(make).toContainText('₹28,000');
  await make.getByRole('button', { name: 'Make quotation' }).click();
  const send = page.getByRole('dialog', { name: 'Send on WhatsApp' });
  await expect(send.locator('textarea')).toHaveValue(/\/quote\/[A-Za-z0-9_-]{32,}/);
  await expect(send.locator('input[name=wa-to]')).not.toHaveValue('');
  await send.getByRole('button', { name: 'Open in WhatsApp' }).click();
  await expect(send).toBeHidden();
  const opened = await page.evaluate(() => (window as unknown as { opened: string[] }).opened);
  expect(opened).toHaveLength(1);
  expect(opened[0]).toMatch(new RegExp(`^https://wa\\.me/91${local}\\?text=.*quote`));
  await expect(page.getByText(/Opened in WhatsApp to send/).first()).toBeVisible();

  // Back in the conversation: the person is now a client, the quotation message is kept, and
  // the Quotation button lists the booking as sent.
  await page.getByRole('link', { name: 'Conversation' }).click();
  convo = page.getByRole('region', { name: 'Conversation with E2E Inbox Quote Asha' });
  await expect(convo.getByRole('heading', { level: 2 })).toHaveText('E2E Inbox Quote Asha');
  await expect(convo.getByRole('link', { name: 'Client record' })).toBeVisible();
  await expect(convo.getByRole('list', { name: 'Messages' })).toContainText('/quote/');
  await convo.getByRole('button', { name: 'Quotation' }).click();
  const again = page.getByRole('dialog', { name: 'Send a quotation' });
  const row = again.getByRole('region', { name: 'Their bookings' }).getByRole('link');
  await expect(row).toHaveCount(1);
  await expect(row).toContainText('Quotation sent');
  await expect(row).toContainText(/-Q1: Sent/);
  await expect(again.getByRole('link', { name: /One event/ })).toBeVisible();
});

// An open enquiry: the button converts it, then the quotation is made straight away.
test('quote from a conversation with an enquiry: convert it, then make the quotation', async ({ page }) => {
  const local = `94${String(Date.now()).slice(-8)}`;
  await page.goto('/admin/leads/new');
  await page.fill('input[name=name]', 'E2E Inbox Lead Ritu');
  await page.fill('input[name=phone]', local);
  await page.fill('input[name=eventDate]', addDays(todayISO(), 175));
  await Promise.all([page.waitForURL(/\/admin\/leads\/[0-9a-f-]{36}$/), page.getByRole('button', { name: 'Save lead' }).click()]);

  await page.goto(`/admin/messages?tab=inbox&phone=91${local}`);
  const convo = page.getByRole('region', { name: 'Conversation with E2E Inbox Lead Ritu' });
  await expect(convo.getByText('Enquiry').first()).toBeVisible();
  await convo.getByRole('link', { name: 'Quotation' }).click();

  const convert = page.getByRole('dialog', { name: 'Convert E2E Inbox Lead Ritu' });
  await expect(convert).toBeVisible();
  await convert.locator('input[name=amount]').fill('');
  await convert.getByRole('button', { name: 'Create and make quotation' }).click();
  await expect(convert.getByText('Enter the price you are quoting.')).toBeVisible();
  await convert.locator('input[name=amount]').fill('19000');
  await convert.getByRole('button', { name: 'Create and make quotation' }).click();

  await expect(page).toHaveURL(new RegExp(`/admin/bookings/[0-9a-f-]{36}/quotation\\?send=1&chat=91${local}$`));
  await expect(page.getByRole('dialog', { name: 'Make quotation' })).toContainText('₹19,000');
  await expect(page.getByRole('link', { name: 'Conversation' })).toBeVisible();
});
