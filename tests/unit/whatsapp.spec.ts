import { createHmac } from 'node:crypto';
import { expect, test } from '@playwright/test';
import {
  consentKeyword,
  insideServiceWindow,
  missingVariables,
  serviceWindowEnds,
  statusMayAdvance,
  templateVariablesInOrder,
  toMetaTemplate,
} from '@/lib/whatsapp';
import { safeEqual, verifyWebhookSignature } from '@/lib/server/whatsapp/signature';
import { describeMetaError } from '@/lib/server/whatsapp/cloud';

// WhatsApp rules that need no database: webhook signatures, Meta's {{1}} template format,
// STOP/START keywords, delivery-status ordering and the 24-hour service window.

const SECRET = 'unit-test-app-secret';
const sign = (body: string, secret = SECRET) => `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;

test.describe('webhook signature', () => {
  const body = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ id: '1' }] });

  test('accepts Meta’s signature over the exact raw body', () => {
    expect(verifyWebhookSignature(body, sign(body), SECRET)).toBe(true);
    expect(verifyWebhookSignature(Buffer.from(body), sign(body).toUpperCase().replace('SHA256=', 'sha256='), SECRET)).toBe(true);
  });

  test('rejects a changed body, another secret, or a malformed header', () => {
    expect(verifyWebhookSignature(body + ' ', sign(body), SECRET)).toBe(false);
    // Re-serialising the JSON changes the bytes, so the signature no longer matches.
    expect(verifyWebhookSignature(JSON.stringify(JSON.parse(body), null, 2), sign(body), SECRET)).toBe(false);
    expect(verifyWebhookSignature(body, sign(body, 'other-secret'), SECRET)).toBe(false);
    expect(verifyWebhookSignature(body, sign(body).replace('sha256=', 'sha1='), SECRET)).toBe(false);
    expect(verifyWebhookSignature(body, 'sha256=abc', SECRET)).toBe(false);
    expect(verifyWebhookSignature(body, null, SECRET)).toBe(false);
    expect(verifyWebhookSignature(body, sign(body), '')).toBe(false);
  });

  test('shared secrets compare only when both are present and equal', () => {
    expect(safeEqual('abc123', 'abc123')).toBe(true);
    expect(safeEqual('abc123', 'abc124')).toBe(false);
    expect(safeEqual('abc', 'abc123')).toBe(false);
    expect(safeEqual('', '')).toBe(false);
    expect(safeEqual(null, 'x')).toBe(false);
  });
});

test.describe('templates in Meta’s format', () => {
  const body = 'Hi {{customer_name}}, your booking {{reference}} for {{ event_date }} is confirmed. See you, {{customer_name}}!';

  test('numbers each variable by first appearance and reuses the number for repeats', () => {
    expect(templateVariablesInOrder(body)).toEqual(['customer_name', 'reference', 'event_date']);
    const meta = toMetaTemplate(body);
    expect(meta.text).toBe('Hi {{1}}, your booking {{2}} for {{3}} is confirmed. See you, {{1}}!');
    expect(meta.order).toEqual(['customer_name', 'reference', 'event_date']);
  });

  test('a body without variables is unchanged', () => {
    expect(toMetaTemplate('Thank you!')).toEqual({ text: 'Thank you!', order: [] });
  });

  test('reports details with no value, so nothing goes out with a gap', () => {
    expect(missingVariables(body, { customer_name: 'Priya', reference: 'KP-B27-0001', event_date: '' })).toEqual(['event_date']);
    expect(missingVariables(body, { customer_name: 'Priya', reference: '  ' })).toEqual(['reference', 'event_date']);
    expect(missingVariables(body, { customer_name: 'Priya', reference: 'R', event_date: 'Sunday' })).toEqual([]);
  });
});

test.describe('opt-out and opt-in keywords', () => {
  test('STOP and its variants, alone in the message', () => {
    for (const t of ['STOP', 'stop', ' Stop! ', 'STOP ALL', 'unsubscribe', 'Opt out', 'opt-out.', '*STOP*']) expect(consentKeyword(t), t).toBe('STOP');
  });

  test('START and its variants', () => {
    for (const t of ['START', 'start', 'Unstop', 'subscribe', 'opt in', 'OPT-IN']) expect(consentKeyword(t), t).toBe('START');
  });

  test('ordinary messages are never treated as keywords', () => {
    for (const t of ['Please stop by at 5', 'cancel', 'Cancel my booking', 'STOP the music', 'Can we start early?', '', null, undefined]) {
      expect(consentKeyword(t), String(t)).toBeNull();
    }
  });
});

test.describe('delivery status', () => {
  test('moves forward only', () => {
    expect(statusMayAdvance('SENT', 'DELIVERED')).toBe(true);
    expect(statusMayAdvance('DELIVERED', 'READ')).toBe(true);
    expect(statusMayAdvance('SENT', 'READ')).toBe(true);
    expect(statusMayAdvance('PREPARED', 'SENT')).toBe(true);
    // Meta can deliver webhooks out of order: a late "delivered" never undoes "read".
    expect(statusMayAdvance('READ', 'DELIVERED')).toBe(false);
    expect(statusMayAdvance('DELIVERED', 'SENT')).toBe(false);
    expect(statusMayAdvance('READ', 'READ')).toBe(false);
  });

  test('failed replaces only a message not yet delivered, and is final', () => {
    expect(statusMayAdvance('SENT', 'FAILED')).toBe(true);
    expect(statusMayAdvance('DELIVERED', 'FAILED')).toBe(false);
    expect(statusMayAdvance('READ', 'FAILED')).toBe(false);
    expect(statusMayAdvance('FAILED', 'DELIVERED')).toBe(false);
    expect(statusMayAdvance('RECEIVED', 'READ')).toBe(false);
  });
});

test.describe('24-hour service window', () => {
  const now = new Date('2027-02-10T12:00:00Z');

  test('is open for 24 hours after the client’s last message', () => {
    expect(insideServiceWindow(new Date('2027-02-09T12:00:01Z'), now)).toBe(true);
    expect(insideServiceWindow('2027-02-10T11:00:00Z', now)).toBe(true);
    expect(insideServiceWindow(new Date('2027-02-09T12:00:00Z'), now)).toBe(false);
    expect(insideServiceWindow(new Date('2027-02-08T12:00:00Z'), now)).toBe(false);
  });

  test('is closed when the client has never written', () => {
    expect(insideServiceWindow(null, now)).toBe(false);
    expect(serviceWindowEnds(null)).toBeNull();
    expect(serviceWindowEnds('2027-02-10T11:00:00Z')?.toISOString()).toBe('2027-02-11T11:00:00.000Z');
  });
});

test.describe('Meta error codes', () => {
  test('known codes read in plain English; unknown ones keep Meta’s text', () => {
    expect(describeMetaError(131047)).toMatch(/24 hours/);
    expect(describeMetaError('190')).toMatch(/access token/);
    expect(describeMetaError(999999, 'Something odd')).toBe('Something odd');
    expect(describeMetaError(null)).toBeTruthy();
  });
});
