import { expect, test } from '@playwright/test';
import { conversationBack, quotationQuery, quoteHref } from '@/app/admin/(app)/quotations/links';

// Quoting from a WhatsApp conversation: the pages pass the conversation's number along so the
// back link returns to it. Only a real phone number is kept, so the link cannot point elsewhere.

const ID = '0b6a3c1e-2f4d-4c5b-8a9e-1f2d3c4b5a69';

test('the quotation link opens the next step and remembers the conversation', () => {
  expect(quoteHref({ kind: 'BOOKING', id: ID }, '919829228473')).toBe(`/admin/bookings/${ID}/quotation?send=1&chat=919829228473`);
  expect(quoteHref({ kind: 'PROJECT', id: ID }, null)).toBe(`/admin/projects/${ID}/quotation?send=1`);
  // A project session's quotation redirects to the project, keeping the same query.
  expect(quotationQuery({ send: '1', chat: '9829228473' })).toBe('?send=1&chat=919829228473');
  expect(quotationQuery({})).toBe('');
});

test('the back link goes to the conversation only for a valid number', () => {
  expect(conversationBack({ chat: '919829228473' })).toEqual({ href: '/admin/messages?tab=inbox&phone=919829228473', label: 'Conversation' });
  expect(conversationBack({ chat: '+91 98292 28473' })?.href).toBe('/admin/messages?tab=inbox&phone=919829228473');
  expect(conversationBack({ chat: 'https://evil.example' })).toBeNull();
  expect(conversationBack({ chat: '123' })).toBeNull();
  expect(conversationBack({})).toBeNull();
});
