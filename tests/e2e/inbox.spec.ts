import { expect, test } from '@playwright/test';
import { authFile } from '../support/auth';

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
  await list.getByRole('button', { name: 'New message' }).click();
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
