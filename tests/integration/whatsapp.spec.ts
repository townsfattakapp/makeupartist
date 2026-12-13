import { createHmac } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test } from '@playwright/test';
import { exec, many, one } from '@/lib/server/db';
import type { SessionUser } from '@/lib/server/auth/session';
import { createBooking, setBookingStatus } from '@/lib/server/domain/bookings';
import { recordWhatsappConsent } from '@/lib/server/domain/consent';
import { recordPayment } from '@/lib/server/domain/finance';
import { enqueueClientMessage } from '@/lib/server/domain/outbox';
import { addDays, normalizePhone, todayISO } from '@/lib/format';
import { saveAutomation, listAutomations } from '@/lib/server/whatsapp/automations';
import { dispatchOutbox } from '@/lib/server/whatsapp/dispatch';
import { listConversations, listReady, markConversationSeen, markReadyOpened, messageCounts, skipReady } from '@/lib/server/whatsapp/inbox';
import { scheduleTimedMessages } from '@/lib/server/whatsapp/scheduler';
import { sendManual } from '@/lib/server/whatsapp/send';
import { handleVerification, handleWebhookPost } from '@/lib/server/whatsapp/webhook';
import { GET as cronGET } from '@/app/api/cron/messages/route';
import { academyApplicationSchema, recordAcademyApplication } from '@/app/(site)/academy/request';
import { NOT_SURE } from '@/components/site/academy/shared';
import { dayFor, newCustomer, owner, uniquePhone } from '../support/fixtures';

// WhatsApp end to end against a stand-in for Meta's Graph API on a local port: automatic booking
// messages (consent, 24-hour window, approved templates, retries), the webhook (signatures,
// enquiries from new numbers, STOP/START, delivery ticks), the Ready-to-send queue and the scheduler.

test.describe.configure({ mode: 'serial' });

const PHONE_ID = '1098765432100';
const APP_SECRET = 'integration-app-secret';
const VERIFY = 'integration-verify-token';

// ---- Mock Graph API ------------------------------------------------------------------------

interface GraphCall {
  path: string;
  auth: string | undefined;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any;
}
type Reply = { status: number; json: unknown };
const calls: GraphCall[] = [];
const scripted: Reply[] = [];
let wamidSeq = 0;
let server: http.Server;

const ok = (): Reply => ({ status: 200, json: { messaging_product: 'whatsapp', contacts: [], messages: [{ id: `wamid.TEST${++wamidSeq}` }] } });
const metaError = (status: number, code: number, message = 'Error'): Reply => ({ status, json: { error: { message, type: 'OAuthException', code, fbtrace_id: 'x' } } });
const callsTo = (phone: string) => calls.filter((c) => c.body?.to === phone);

// ---- Helpers -------------------------------------------------------------------------------

const sign = (raw: string) => `sha256=${createHmac('sha256', APP_SECRET).update(raw).digest('hex')}`;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function webhook(value: Record<string, any>) {
  const raw = JSON.stringify({
    object: 'whatsapp_business_account',
    entry: [{ id: 'WABA', changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', metadata: { phone_number_id: PHONE_ID }, ...value } }] }],
  });
  return handleWebhookPost(raw, sign(raw));
}
let inSeq = 0;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function inbound(from: string, text: string, extra: { id?: string; name?: string; msg?: Record<string, any> } = {}) {
  const id = extra.id ?? `wamid.IN${Date.now()}${++inSeq}`;
  return webhook({
    contacts: [{ wa_id: from, profile: { name: extra.name ?? '' } }],
    messages: [{ from, id, timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: text }, ...extra.msg }],
  });
}
const status = (id: string, s: string, errors?: unknown[]) =>
  webhook({ statuses: [{ id, status: s, timestamp: String(Math.floor(Date.now() / 1000)), recipient_id: '0', ...(errors ? { errors } : {}) }] });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const outbox = (key: string) => one<Record<string, any>>(`SELECT * FROM message_outbox WHERE dedupe_key = $1`, [key]);

let me: SessionUser;
let dayN = 0;
const nextDay = () => dayFor(41, dayN++);

async function client(name: string, consent: 'OPTED_IN' | 'OPTED_OUT' | null = null) {
  const c = await newCustomer(`WA ${name} ${Math.random().toString(36).slice(2, 6)}`, me);
  const phone = normalizePhone((await one<{ phone: string }>(`SELECT phone FROM customers WHERE id = $1`, [c.id]))!.phone)!;
  if (consent) await recordWhatsappConsent({ consent, source: 'STAFF', customerId: c.id }, me);
  return { id: c.id, phone };
}

async function confirmed(customerId: string, over: { eventDate?: string; location?: string | null; startTime?: string; endTime?: string } = {}) {
  const b = await createBooking(
    {
      customerId,
      title: 'Bridal makeup',
      eventDate: over.eventDate ?? nextDay(),
      startTime: over.startTime ?? '07:00',
      endTime: over.endTime ?? '10:00',
      location: over.location === undefined ? 'Bandra, Mumbai' : over.location,
      peopleCount: 1,
      quotedAmount: 30000,
      discountAmount: 0,
      status: 'AWAITING_ADVANCE',
      assignees: [],
    },
    me,
  );
  await setBookingStatus(b.id, 'CONFIRMED', null, me);
  return b;
}

// ---- Setup ---------------------------------------------------------------------------------

const ENV_KEYS = ['WHATSAPP_CLOUD_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_APP_SECRET', 'WHATSAPP_VERIFY_TOKEN', 'WHATSAPP_API_BASE', 'CRON_SECRET'] as const;
const savedEnv: Record<string, string | undefined> = {};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let savedAutomations: Record<string, any>[] = [];
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let savedPolicies: Record<string, any> | null = null;

test.beforeAll(async () => {
  server = http.createServer((req, res) => {
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => {
      calls.push({ path: req.url ?? '', auth: req.headers.authorization, body: data ? JSON.parse(data) : null });
      const r = scripted.shift() ?? ok();
      res.writeHead(r.status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(r.json));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  for (const k of ENV_KEYS) savedEnv[k] = process.env[k];
  process.env.WHATSAPP_API_BASE = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.WHATSAPP_CLOUD_TOKEN = 'test-token';
  process.env.WHATSAPP_PHONE_NUMBER_ID = PHONE_ID;
  process.env.WHATSAPP_APP_SECRET = APP_SECRET;
  process.env.WHATSAPP_VERIFY_TOKEN = VERIFY;
  delete process.env.CRON_SECRET;

  me = await owner();
  savedAutomations = await many(`SELECT * FROM message_automations`);
  savedPolicies = await one(`SELECT balance_due_days_before, hold_days FROM site_settings LIMIT 1`);
  // Messages queued by earlier test files are not part of these scenarios.
  await exec(`UPDATE message_outbox SET status = 'SKIPPED', skip_reason = 'Set aside by the WhatsApp tests.' WHERE status IN ('PENDING', 'READY')`);
  await exec(`UPDATE message_templates SET wa_template_name = NULL`);
});

test.afterAll(async () => {
  for (const a of savedAutomations) {
    await exec(`UPDATE message_automations SET enabled = $2, template_key = $3, offset_hours = $4 WHERE event = $1`, [a.event, a.enabled, a.template_key, a.offset_hours]);
  }
  if (savedPolicies) await exec(`UPDATE site_settings SET balance_due_days_before = $1, hold_days = $2`, [savedPolicies.balance_due_days_before, savedPolicies.hold_days]);
  await exec(`UPDATE message_templates SET wa_template_name = NULL`);
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

// ---- Webhook -------------------------------------------------------------------------------

test('the webhook handshake answers Meta only with the right verify token', async () => {
  const good = handleVerification(new URLSearchParams({ 'hub.mode': 'subscribe', 'hub.verify_token': VERIFY, 'hub.challenge': '8675309' }));
  expect(good).toEqual({ status: 200, body: '8675309' });
  expect(handleVerification(new URLSearchParams({ 'hub.mode': 'subscribe', 'hub.verify_token': 'guess', 'hub.challenge': '1' })).status).toBe(403);
  delete process.env.WHATSAPP_VERIFY_TOKEN;
  expect(handleVerification(new URLSearchParams({ 'hub.mode': 'subscribe', 'hub.verify_token': VERIFY })).status).toBe(503);
  process.env.WHATSAPP_VERIFY_TOKEN = VERIFY;
});

test('webhook calls without Meta’s signature are refused and logged', async () => {
  const raw = JSON.stringify({ object: 'whatsapp_business_account', entry: [] });
  expect((await handleWebhookPost(raw, null)).status).toBe(401);
  expect((await handleWebhookPost(raw, `sha256=${createHmac('sha256', 'wrong').update(raw).digest('hex')}`)).status).toBe(401);
  expect((await handleWebhookPost(raw + ' ', sign(raw))).status).toBe(401);
  const rejected = await one<{ n: number }>(`SELECT count(*)::int AS n FROM integration_events WHERE kind = 'rejected' AND created_at > now() - interval '1 minute'`);
  expect(rejected!.n).toBeGreaterThanOrEqual(3);
  expect((await handleWebhookPost('not json', sign('not json'))).status).toBe(400);
  // Signed, but for another phone number on the same Meta account: acknowledged, not stored.
  const other = JSON.stringify({
    object: 'whatsapp_business_account',
    entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: '999' }, messages: [{ from: '919800000001', id: 'wamid.OTHER', type: 'text', text: { body: 'hi' } }] } }] }],
  });
  const r = await handleWebhookPost(other, sign(other));
  expect(r.status).toBe(200);
  expect(r.body).toMatchObject({ messages: 0, ignored: 1 });
  expect(await one(`SELECT 1 FROM messages WHERE provider_message_id = 'wamid.OTHER'`)).toBeNull();
});

test('a message from a new number becomes a WhatsApp enquiry, exactly once', async () => {
  const phone = `91${String(Date.now()).slice(-10).replace(/^./, '9')}`;
  const name = `New Enquirer ${Math.random().toString(36).slice(2, 6)}`;
  const id = `wamid.NEWLEAD${Date.now()}`;
  const first = await inbound(phone, 'Hi, are you free on 14 February for bridal makeup?', { id, name });
  expect(first.status).toBe(200);
  expect(first.body).toMatchObject({ messages: 1 });

  const lead = await one<{ id: string; source: string; name: string }>(`SELECT id, source, name FROM leads WHERE phone_normalized = $1 AND deleted_at IS NULL`, [phone]);
  expect(lead).toMatchObject({ source: 'WHATSAPP', name });
  const msg = await one(`SELECT direction, status, lead_id, body FROM messages WHERE provider_message_id = $1`, [id]);
  expect(msg).toMatchObject({ direction: 'IN', status: 'RECEIVED', lead_id: lead!.id });
  expect(await one(`SELECT 1 FROM activities WHERE lead_id = $1 AND type = 'WHATSAPP' AND body LIKE '%free on 14 February%'`, [lead!.id])).not.toBeNull();
  expect(await one(`SELECT 1 FROM notifications WHERE title LIKE $1`, [`%${name}%`])).not.toBeNull();

  // Meta retries the same delivery: nothing is stored twice.
  const again = await inbound(phone, 'Hi, are you free on 14 February for bridal makeup?', { id, name });
  expect(again.body).toMatchObject({ messages: 0, ignored: 1 });
  expect((await one<{ n: number }>(`SELECT count(*)::int AS n FROM leads WHERE phone_normalized = $1`, [phone]))!.n).toBe(1);
  expect((await one<{ n: number }>(`SELECT count(*)::int AS n FROM messages WHERE phone_normalized = $1`, [phone]))!.n).toBe(1);

  // The inbox shows it unread until the conversation is opened.
  const conv = (await listConversations({ q: phone.slice(-6) })).find((c) => c.phone === phone);
  expect(conv).toMatchObject({ unseen: 1, leadId: lead!.id, lastDirection: 'IN' });
  expect((await messageCounts()).unread).toBeGreaterThanOrEqual(1);
  expect(await markConversationSeen(phone)).toBe(1);
  expect((await listConversations({ q: phone.slice(-6) })).find((c) => c.phone === phone)?.unseen).toBe(0);
});

test('two first messages arriving at the same moment create one enquiry, not two', async () => {
  const phone = `91${String(Date.now() + 7).slice(-10).replace(/^./, '8')}`;
  const stamp = Date.now();
  const [a, b, c] = await Promise.all([
    inbound(phone, 'Hi', { id: `wamid.RACE-A-${stamp}`, name: 'Racing Client' }),
    inbound(phone, 'Is 20 March available?', { id: `wamid.RACE-B-${stamp}`, name: 'Racing Client' }),
    // Meta delivering the first message twice at once
    inbound(phone, 'Hi', { id: `wamid.RACE-A-${stamp}`, name: 'Racing Client' }),
  ]);
  expect([a.status, b.status, c.status]).toEqual([200, 200, 200]);
  expect((await one<{ n: number }>(`SELECT count(*)::int AS n FROM leads WHERE phone_normalized = $1`, [phone]))!.n).toBe(1);
  const msgs = await many<{ lead_id: string }>(`SELECT lead_id FROM messages WHERE phone_normalized = $1`, [phone]);
  expect(msgs).toHaveLength(2);
  expect(new Set(msgs.map((m) => m.lead_id)).size).toBe(1);
});

test('photos and other media are stored with a description and the media details', async () => {
  const c = await client('Media');
  const id = `wamid.IMG${Date.now()}`;
  await inbound(c.phone, '', { id, msg: { type: 'image', text: undefined, image: { id: 'MEDIA123', mime_type: 'image/jpeg', caption: 'My outfit' } } });
  const m = await one<{ message_type: string; body: string; media: { id: string; caption: string }; customer_id: string }>(
    `SELECT message_type, body, media, customer_id FROM messages WHERE provider_message_id = $1`,
    [id],
  );
  expect(m).toMatchObject({ message_type: 'image', customer_id: c.id, media: { id: 'MEDIA123', caption: 'My outfit' } });
  expect(m!.body).toContain('My outfit');
  // A known client writing in does not create an enquiry.
  expect(await one(`SELECT 1 FROM leads WHERE phone_normalized = $1`, [c.phone])).toBeNull();
});

// ---- Automatic messages ----------------------------------------------------------------------

test('without the client’s agreement the confirmation waits in Ready to send, then one tap logs it', async () => {
  const c = await client('NoConsent');
  const b = await confirmed(c.id);
  await dispatchOutbox();
  const row = await outbox(`BOOKING_CONFIRMED:${b.id}`);
  expect(row).toMatchObject({ status: 'READY' });
  expect(row!.skip_reason).toMatch(/not agreed/);
  expect(callsTo(c.phone)).toHaveLength(0);

  const item = (await listReady()).find((r) => r.id === row!.id)!;
  expect(item.body).toContain(b.reference);
  expect(item.missing).toEqual([]);
  expect(item.url).toMatch(new RegExp(`^https://wa\\.me/${c.phone}\\?text=`));

  await markReadyOpened(row!.id, item.body, me);
  expect(await outbox(`BOOKING_CONFIRMED:${b.id}`)).toMatchObject({ status: 'SENT' });
  expect(await one(`SELECT status, created_by FROM messages WHERE id = $1`, [(await outbox(`BOOKING_CONFIRMED:${b.id}`))!.message_id])).toMatchObject({
    status: 'PREPARED',
    created_by: me.id,
  });
  await expect(markReadyOpened(row!.id, item.body, me)).rejects.toThrow(/already sent or skipped/);
});

let templateWamid = '';
test('outside the 24-hour window only a Meta-approved template is sent, with details in order', async () => {
  const c = await client('Template', 'OPTED_IN');
  const b1 = await confirmed(c.id);
  await dispatchOutbox();
  const waiting = await outbox(`BOOKING_CONFIRMED:${b1.id}`);
  expect(waiting).toMatchObject({ status: 'READY' });
  expect(waiting!.skip_reason).toMatch(/Meta-approved template/);
  await skipReady(waiting!.id, me);
  expect((await outbox(`BOOKING_CONFIRMED:${b1.id}`))!.skip_reason).toMatch(/Skipped by/);

  await exec(`UPDATE message_templates SET wa_template_name = 'booking_confirmation_v1', wa_language = 'en_US' WHERE key = 'booking_confirmed'`);
  const b2 = await confirmed(c.id);
  await dispatchOutbox();
  const sent = await outbox(`BOOKING_CONFIRMED:${b2.id}`);
  expect(sent).toMatchObject({ status: 'SENT' });

  const call = callsTo(c.phone).at(-1)!;
  expect(call.path).toBe(`/v24.0/${PHONE_ID}/messages`);
  expect(call.auth).toBe('Bearer test-token');
  expect(call.body).toMatchObject({ messaging_product: 'whatsapp', type: 'template', template: { name: 'booking_confirmation_v1', language: { code: 'en_US' } } });
  const params = call.body.template.components[0].parameters.map((p: { text: string }) => p.text);
  // booking_confirmed: customer_name, reference, event_date, event_time, location, studio_name
  expect(params).toHaveLength(6);
  expect(params[1]).toBe(b2.reference);
  expect(params[4]).toBe('Bandra, Mumbai');
  expect(params.every((p: string) => p.trim().length > 0)).toBe(true);

  const msg = await one<{ status: string; direction: string; message_type: string; provider_message_id: string; booking_id: string }>(
    `SELECT status, direction, message_type, provider_message_id, booking_id FROM messages WHERE id = $1`,
    [sent!.message_id],
  );
  expect(msg).toMatchObject({ status: 'SENT', direction: 'OUT', message_type: 'template', booking_id: b2.id });
  templateWamid = msg!.provider_message_id;
  expect(await one(`SELECT 1 FROM activities WHERE booking_id = $1 AND body LIKE 'WhatsApp sent automatically%'`, [b2.id])).not.toBeNull();

  // Running again sends nothing more, and the same event cannot be queued twice.
  const before = calls.length;
  await dispatchOutbox();
  expect(calls.length).toBe(before);
  expect(await enqueueClientMessage({ event: 'BOOKING_CONFIRMED', dedupeKey: `BOOKING_CONFIRMED:${b2.id}`, links: { bookingId: b2.id } })).toBe(false);
});

let textWamid = '';
test('inside the window the message goes as free text; if Meta says the window closed, the template is used', async () => {
  const c = await client('Window', 'OPTED_IN');
  await inbound(c.phone, 'Hello! Looking forward to it.');
  const b = await confirmed(c.id);
  await dispatchOutbox();
  const call = callsTo(c.phone).at(-1)!;
  expect(call.body.type).toBe('text');
  expect(call.body.text.body).toContain(b.reference);
  const row = await outbox(`BOOKING_CONFIRMED:${b.id}`);
  expect(row).toMatchObject({ status: 'SENT' });
  textWamid = (await one<{ provider_message_id: string }>(`SELECT provider_message_id FROM messages WHERE id = $1`, [row!.message_id]))!.provider_message_id;

  scripted.push(metaError(400, 131047, 'Re-engagement message'));
  const b2 = await confirmed(c.id);
  await dispatchOutbox();
  const two = callsTo(c.phone).slice(-2);
  expect(two.map((x) => x.body.type)).toEqual(['text', 'template']);
  const row2 = await outbox(`BOOKING_CONFIRMED:${b2.id}`);
  expect(row2).toMatchObject({ status: 'SENT' });
  expect(await one(`SELECT message_type FROM messages WHERE id = $1`, [row2!.message_id])).toMatchObject({ message_type: 'template' });
});

test('delivery ticks only move forward, and a failed delivery is explained to the team', async () => {
  expect((await status(templateWamid, 'delivered')).body).toMatchObject({ statuses: 1 });
  expect((await status(templateWamid, 'read')).body).toMatchObject({ statuses: 1 });
  // Webhooks can arrive out of order: a late "delivered" does not undo "read".
  expect((await status(templateWamid, 'delivered')).body).toMatchObject({ statuses: 0, ignored: 1 });
  const m = await one<{ status: string; delivered_at: Date | null; read_at: Date | null }>(`SELECT status, delivered_at, read_at FROM messages WHERE provider_message_id = $1`, [
    templateWamid,
  ]);
  expect(m!.status).toBe('READ');
  expect(m!.delivered_at).not.toBeNull();
  expect(m!.read_at).not.toBeNull();

  await status(textWamid, 'failed', [{ code: 131026, title: 'Message undeliverable' }]);
  const f = await one<{ status: string; error: string; error_code: string; phone_normalized: string }>(
    `SELECT status, error, error_code, phone_normalized FROM messages WHERE provider_message_id = $1`,
    [textWamid],
  );
  expect(f).toMatchObject({ status: 'FAILED', error_code: '131026' });
  expect(f!.error).toMatch(/could not deliver/i);
  expect(await one(`SELECT 1 FROM notifications WHERE type = 'WHATSAPP_FAILED' AND link LIKE $1`, [`%${f!.phone_normalized}%`])).not.toBeNull();
  // Unknown message IDs are acknowledged and ignored.
  expect((await status('wamid.UNKNOWN', 'read')).body).toMatchObject({ statuses: 0, ignored: 1 });
});

test('STOP opts the number out everywhere and skips waiting messages; START opts back in', async () => {
  const c = await client('Stopper', 'OPTED_IN');
  const b = await confirmed(c.id); // queued, not yet dispatched
  expect(await outbox(`BOOKING_CONFIRMED:${b.id}`)).toMatchObject({ status: 'PENDING' });

  await inbound(c.phone, 'STOP');
  expect(await one(`SELECT whatsapp_consent, whatsapp_consent_source FROM customers WHERE id = $1`, [c.id])).toMatchObject({
    whatsapp_consent: 'OPTED_OUT',
    whatsapp_consent_source: 'WHATSAPP_REPLY',
  });
  expect(await outbox(`BOOKING_CONFIRMED:${b.id}`)).toMatchObject({ status: 'SKIPPED', skip_reason: 'The client replied STOP.' });
  // WhatsApp expects the opt-out to be confirmed to the client.
  expect(callsTo(c.phone).at(-1)!.body.text.body).toMatch(/Reply START/);

  const b2 = await confirmed(c.id);
  await dispatchOutbox();
  expect(await outbox(`BOOKING_CONFIRMED:${b2.id}`)).toMatchObject({ status: 'SKIPPED' });
  expect((await outbox(`BOOKING_CONFIRMED:${b2.id}`))!.skip_reason).toMatch(/opted out/);
  await expect(sendManual({ to: c.phone, body: 'Hello', links: { customerId: c.id } }, me)).rejects.toThrow(/opted out/);

  await inbound(c.phone, 'start');
  expect(await one(`SELECT whatsapp_consent FROM customers WHERE id = $1`, [c.id])).toMatchObject({ whatsapp_consent: 'OPTED_IN' });
  expect(callsTo(c.phone).at(-1)!.body.text.body).toMatch(/Reply STOP/);
});

test('temporary WhatsApp failures are retried with a pause, then the team is told', async () => {
  const c = await client('Retry', 'OPTED_IN');
  await inbound(c.phone, 'Hi');
  scripted.push(metaError(500, 131000), metaError(503, 2), metaError(429, 130429), metaError(500, 131000));
  const b = await confirmed(c.id);
  const key = `BOOKING_CONFIRMED:${b.id}`;
  await dispatchOutbox();
  let row = await outbox(key);
  expect(row).toMatchObject({ status: 'PENDING', attempts: 1 });
  expect(new Date(row!.send_after).getTime()).toBeGreaterThan(Date.now());
  expect(row!.last_error).toBeTruthy();
  // Not due yet: nothing happens.
  await dispatchOutbox();
  expect((await outbox(key))!.attempts).toBe(1);

  for (let i = 0; i < 3; i++) {
    await exec(`UPDATE message_outbox SET send_after = now() WHERE dedupe_key = $1`, [key]);
    await dispatchOutbox();
  }
  row = await outbox(key);
  expect(row).toMatchObject({ status: 'FAILED', attempts: 4 });
  expect(callsTo(c.phone).filter((x) => x.body.type !== undefined && x.body.text?.body?.includes(b.reference))).toHaveLength(4);
  expect(await one(`SELECT status FROM messages WHERE id = $1`, [row!.message_id])).toMatchObject({ status: 'FAILED' });
  expect(await one(`SELECT 1 FROM notifications WHERE type = 'WHATSAPP_FAILED' AND link LIKE $1`, [`%${c.phone}%`])).not.toBeNull();
});

test('a refusal that will not change (template not approved) fails at once with a readable reason', async () => {
  const c = await client('Refused', 'OPTED_IN');
  scripted.push(metaError(400, 132001, 'Template name does not exist in the translation'));
  const b = await confirmed(c.id);
  await dispatchOutbox();
  const row = await outbox(`BOOKING_CONFIRMED:${b.id}`);
  expect(row).toMatchObject({ status: 'FAILED', attempts: 1 });
  expect(row!.last_error).toMatch(/not approved/);
});

test('missing details, a disconnected API or a switched-off automation never send', async () => {
  const c = await client('Edge', 'OPTED_IN');
  const noLocation = await confirmed(c.id, { location: null });
  await dispatchOutbox();
  const r1 = await outbox(`BOOKING_CONFIRMED:${noLocation.id}`);
  expect(r1).toMatchObject({ status: 'READY' });
  expect(r1!.skip_reason).toMatch(/missing \(location\)/);
  expect((await listReady()).find((r) => r.id === r1!.id)?.missing).toEqual(['location']);

  delete process.env.WHATSAPP_CLOUD_TOKEN;
  const noApi = await confirmed(c.id);
  await dispatchOutbox();
  expect((await outbox(`BOOKING_CONFIRMED:${noApi.id}`))!.skip_reason).toMatch(/not connected/);
  await expect(sendManual({ to: c.phone, body: 'Hi', links: { customerId: c.id } }, me)).rejects.toThrow(/not connected/);
  process.env.WHATSAPP_CLOUD_TOKEN = 'test-token';

  await exec(`UPDATE message_automations SET enabled = false WHERE event = 'BOOKING_CONFIRMED'`);
  const off = await confirmed(c.id);
  await dispatchOutbox();
  expect(await outbox(`BOOKING_CONFIRMED:${off.id}`)).toMatchObject({ status: 'SKIPPED' });
  expect((await outbox(`BOOKING_CONFIRMED:${off.id}`))!.skip_reason).toMatch(/switched off/);
  await exec(`UPDATE message_automations SET enabled = true WHERE event = 'BOOKING_CONFIRMED'`);
  expect(callsTo(c.phone)).toHaveLength(0);
});

test('team replies follow WhatsApp’s rules: free text in the window, consent and an approved template outside it', async () => {
  const fresh = await client('ReplyNoConsent');
  await expect(sendManual({ to: fresh.phone, body: '', templateKey: 'booking_confirmed', links: { customerId: fresh.id } }, me)).rejects.toThrow(/not agreed/);

  const agreed = await client('ReplyAgreed', 'OPTED_IN');
  await expect(sendManual({ to: agreed.phone, body: '', templateKey: 'quotation', links: { customerId: agreed.id } }, me)).rejects.toThrow(/Meta-approved template/);

  await inbound(fresh.phone, 'Can I change the time?');
  const res = await sendManual({ to: fresh.phone, body: 'Of course, what time suits you?', links: { customerId: fresh.id } }, me);
  expect(res.mode).toBe('text');
  expect(callsTo(fresh.phone).at(-1)!.body).toMatchObject({ type: 'text', text: { body: 'Of course, what time suits you?' } });
  expect(await one(`SELECT created_by, status FROM messages WHERE id = $1`, [res.messageId])).toMatchObject({ created_by: me.id, status: 'SENT' });
});

// ---- Scheduler -----------------------------------------------------------------------------

test('the scheduler queues each reminder once, and drops ones that no longer apply', async () => {
  await exec(`UPDATE site_settings SET balance_due_days_before = 7, hold_days = 1`);
  await exec(`UPDATE message_automations SET offset_hours = -168 WHERE event = 'EVENT_REMINDER'`);
  await exec(`UPDATE message_automations SET enabled = true WHERE event = 'THANK_YOU'`);

  // Appointment in two days with the balance unpaid.
  const c = await client('Reminders', 'OPTED_IN');
  const soon = await confirmed(c.id, { eventDate: addDays(todayISO(), 2), startTime: '10:00', endTime: '13:00' });
  await dispatchOutbox(); // the confirmation
  // A date held for the advance two days ago.
  const held = await createBooking(
    { customerId: c.id, title: 'Party makeup', eventDate: nextDay(), startTime: '16:00', endTime: '18:00', location: 'Andheri', peopleCount: 1, quotedAmount: 8000, discountAmount: 0, status: 'AWAITING_ADVANCE', assignees: [] },
    me,
  );
  await exec(`UPDATE bookings SET created_at = now() - interval '2 days' WHERE id = $1`, [held.id]);
  await exec(`UPDATE activities SET created_at = now() - interval '2 days' WHERE booking_id = $1`, [held.id]);
  // An appointment completed three days ago.
  const done = await confirmed(c.id);
  await exec(`UPDATE bookings SET event_date = $2, status = 'COMPLETED' WHERE id = $1`, [done.id, addDays(todayISO(), -3)]);

  const first = await scheduleTimedMessages();
  const eventKey = `EVENT_REMINDER:${soon.id}:${addDays(todayISO(), 2)}`;
  const balanceKey = `BALANCE_REMINDER:BOOKING:${soon.id}:${addDays(todayISO(), 2)}`;
  expect(await outbox(eventKey)).toMatchObject({ status: 'PENDING' });
  expect(await outbox(balanceKey)).toMatchObject({ status: 'PENDING' });
  expect(await one(`SELECT 1 FROM message_outbox WHERE dedupe_key LIKE $1`, [`ADVANCE_REMINDER:${held.id}:%`])).not.toBeNull();
  expect(await outbox(`THANK_YOU:BOOKING:${done.id}`)).toMatchObject({ status: 'PENDING' });
  expect(first.expiredHolds).toBeGreaterThanOrEqual(1);
  const holdNotices = async () => (await one<{ n: number }>(`SELECT count(*)::int AS n FROM notifications WHERE type = 'HOLD_EXPIRED' AND link = $1`, [`/admin/bookings/${held.id}`]))!.n;
  const noticesAfterFirst = await holdNotices();
  expect(noticesAfterFirst).toBeGreaterThanOrEqual(1);

  // Running again queues nothing new and does not repeat the hold warning.
  await scheduleTimedMessages();
  expect((await one<{ n: number }>(`SELECT count(*)::int AS n FROM message_outbox WHERE booking_id IN ($1, $2, $3) AND event <> 'BOOKING_CONFIRMED'`, [soon.id, held.id, done.id]))!.n).toBe(4);
  expect(await holdNotices()).toBe(noticesAfterFirst);

  // The client pays in full before the reminder goes out: it is dropped.
  await recordPayment({ bookingId: soon.id, kind: 'FINAL', amount: 30000, method: 'UPI', paidOn: todayISO() }, me);
  // The client wrote today, so reminders can go as free text.
  await inbound(c.phone, 'Paid, thank you!');
  await dispatchOutbox({ limit: 50 });
  expect(await outbox(balanceKey)).toMatchObject({ status: 'SKIPPED', skip_reason: 'Nothing is due any more.' });
  expect(await outbox(eventKey)).toMatchObject({ status: 'SENT' });
  expect(await outbox(`THANK_YOU:BOOKING:${done.id}`)).toMatchObject({ status: 'SENT' });
  expect(callsTo(c.phone).some((x) => x.body.type === 'text' && /looking forward/i.test(x.body.text.body))).toBe(true);
});

test('the scheduler endpoint needs CRON_SECRET', async () => {
  const req = (auth?: string) => new Request('http://localhost/api/cron/messages', { headers: auth ? { authorization: auth } : {} });
  expect((await cronGET(req('Bearer anything'))).status).toBe(503);
  process.env.CRON_SECRET = 'cron-test-secret-value';
  expect((await cronGET(req())).status).toBe(401);
  expect((await cronGET(req('Bearer wrong-secret'))).status).toBe(401);
  const res = await cronGET(req('Bearer cron-test-secret-value'));
  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({ ok: true });
  expect(await one(`SELECT 1 FROM integration_events WHERE kind = 'cron' AND created_at > now() - interval '1 minute'`)).not.toBeNull();
});

test('automation settings are checked and recorded in the audit log', async () => {
  await expect(saveAutomation('EVENT_REMINDER', { enabled: true, templateKey: 'appointment_reminder', offsetHours: 5 }, me)).rejects.toThrow(/between -168 and -1/);
  await expect(saveAutomation('EVENT_REMINDER', { enabled: true, templateKey: 'no_such_template', offsetHours: -24 }, me)).rejects.toThrow(/existing WhatsApp template/);
  await saveAutomation('EVENT_REMINDER', { enabled: true, templateKey: 'appointment_reminder', offsetHours: -48 }, me);
  const a = (await listAutomations()).find((x) => x.event === 'EVENT_REMINDER')!;
  expect(a).toMatchObject({ enabled: true, offsetHours: -48, templateKey: 'appointment_reminder', range: { min: -168, max: -1 } });
  expect(await one(`SELECT 1 FROM audit_log WHERE entity_type = 'message_automation' AND user_id = $1 AND summary LIKE '%Appointment reminder%'`, [me.id])).not.toBeNull();
  // Instant messages have no timing to set.
  await saveAutomation('PAYMENT_RECEIVED', { enabled: true, templateKey: 'payment_receipt', offsetHours: 12 }, me);
  expect((await listAutomations()).find((x) => x.event === 'PAYMENT_RECEIVED')!.offsetHours).toBeNull();
});

// ---- Academy applicants ----------------------------------------------------------------------

async function academyApplication(phone: string, whatsappUpdates: boolean, name = 'Meera Academy') {
  const year = Number(todayISO().slice(0, 4)) - 24;
  return recordAcademyApplication(
    academyApplicationSchema.parse({
      name, phone, whatsappSame: true, whatsapp: '', email: '', city: 'Pune', dateOfBirth: `${year}${todayISO().slice(4)}`,
      guardianName: '', guardianPhone: '', guardianConsent: false, courseId: NOT_SURE, batchId: '', preferredSchedule: 'WEEKEND',
      modePreference: '', experience: 'NONE', goal: 'CAREER', heardFrom: 'Instagram', message: '', consent: true, feePolicySeen: false,
      whatsappUpdates, website: '', startedAt: Date.now() - 60_000,
    }),
  );
}

test.describe('academy applicants', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let savedAcademy: Record<string, any> | null = null;
  test.beforeAll(async () => {
    savedAcademy = await one(`SELECT enabled, accepting_applications FROM academy_settings WHERE id = 1`);
    await exec(`UPDATE academy_settings SET enabled = true, accepting_applications = true WHERE id = 1`);
    await exec(`UPDATE message_templates SET wa_template_name = 'academy_ack_v1', wa_language = 'en' WHERE key = 'academy_application_received'`);
  });
  test.afterAll(async () => {
    if (savedAcademy) await exec(`UPDATE academy_settings SET enabled = $1, accepting_applications = $2 WHERE id = 1`, [savedAcademy.enabled, savedAcademy.accepting_applications]);
  });

  test('an applicant who agreed gets the acknowledgement automatically; one who did not waits for a person', async () => {
    const yesPhone = normalizePhone(uniquePhone())!;
    const yes = await academyApplication(yesPhone.slice(2), true, 'Meera Joshi');
    const noPhone = normalizePhone(uniquePhone())!;
    const no = await academyApplication(noPhone.slice(2), false, 'Tara Shah');
    await dispatchOutbox({ limit: 50 });

    expect(await outbox(`ACADEMY_APPLICATION_RECEIVED:${yes.id}`)).toMatchObject({ status: 'SENT' });
    const call = callsTo(yesPhone).at(-1)!;
    expect(call.body).toMatchObject({ type: 'template', template: { name: 'academy_ack_v1' } });
    // academy_application_received: customer_name, studio_name, reference, course
    const params = call.body.template.components[0].parameters.map((p: { text: string }) => p.text);
    expect(params[0]).toBe('Meera');
    expect(params[2]).toBe(yes.reference);
    expect(params[3]).toBe('our makeup courses');
    expect(await one(`SELECT academy_application_id FROM messages WHERE phone_normalized = $1 AND direction = 'OUT'`, [yesPhone])).toMatchObject({
      academy_application_id: yes.id,
    });
    expect(await one(`SELECT 1 FROM academy_application_events WHERE application_id = $1 AND type = 'WHATSAPP' AND body LIKE 'WhatsApp sent automatically%'`, [yes.id])).not.toBeNull();

    const waiting = await outbox(`ACADEMY_APPLICATION_RECEIVED:${no.id}`);
    expect(waiting).toMatchObject({ status: 'READY' });
    expect(waiting!.skip_reason).toMatch(/not agreed/);
    expect(callsTo(noPhone)).toHaveLength(0);
    const ready = (await listReady(200)).find((r) => r.id === waiting!.id)!;
    expect(ready).toMatchObject({ name: 'Tara Shah', links: { academyApplicationId: no.id, leadId: null, customerId: null } });
    expect(ready.body).toContain(no.reference);
  });

  test('a reply from an applicant stays with the application instead of becoming a booking enquiry', async () => {
    const phone = normalizePhone(uniquePhone())!;
    const app = await academyApplication(phone.slice(2), false, 'Riya Kapoor');
    const leadsBefore = (await one<{ n: number }>(`SELECT count(*)::int AS n FROM leads WHERE phone_normalized = $1`, [phone]))!.n;

    await inbound(phone, 'Hi, what are the weekend batch timings?', { name: 'Riya' });
    expect((await one<{ n: number }>(`SELECT count(*)::int AS n FROM leads WHERE phone_normalized = $1`, [phone]))!.n).toBe(leadsBefore);
    expect(await one(`SELECT academy_application_id, lead_id, customer_id FROM messages WHERE phone_normalized = $1 AND direction = 'IN'`, [phone])).toMatchObject({
      academy_application_id: app.id,
      lead_id: null,
      customer_id: null,
    });
    expect(await one(`SELECT 1 FROM academy_application_events WHERE application_id = $1 AND body LIKE '%weekend batch timings%'`, [app.id])).not.toBeNull();
    const convo = (await listConversations()).find((c) => c.phone === phone)!;
    expect(convo).toMatchObject({ name: 'Riya Kapoor', academyApplicationId: app.id });
    expect(await one(`SELECT 1 FROM notifications WHERE title = 'WhatsApp from Riya Kapoor (academy applicant)'`)).not.toBeNull();
  });

  test('STOP from an applicant opts the application out and skips its waiting message; START opts back in', async () => {
    const phone = normalizePhone(uniquePhone())!;
    const app = await academyApplication(phone.slice(2), true, 'Neha Rao');
    expect(await outbox(`ACADEMY_APPLICATION_RECEIVED:${app.id}`)).toMatchObject({ status: 'PENDING' });

    await inbound(phone, 'STOP');
    expect(await one(`SELECT whatsapp_consent FROM academy_applications WHERE id = $1`, [app.id])).toMatchObject({ whatsapp_consent: 'OPTED_OUT' });
    expect(await outbox(`ACADEMY_APPLICATION_RECEIVED:${app.id}`)).toMatchObject({ status: 'SKIPPED', skip_reason: 'The client replied STOP.' });
    expect(await one(`SELECT 1 FROM academy_application_events WHERE application_id = $1 AND body LIKE '%replied STOP%'`, [app.id])).not.toBeNull();
    expect(await one(`SELECT count(*)::int AS n FROM leads WHERE phone_normalized = $1`, [phone])).toMatchObject({ n: 0 });

    await inbound(phone, 'START');
    expect(await one(`SELECT whatsapp_consent FROM academy_applications WHERE id = $1`, [app.id])).toMatchObject({ whatsapp_consent: 'OPTED_IN' });
  });

  test('a deleted application’s acknowledgement is not sent', async () => {
    const phone = normalizePhone(uniquePhone())!;
    const app = await academyApplication(phone.slice(2), true, 'Isha Gupta');
    await exec(`UPDATE academy_applications SET deleted_at = now() WHERE id = $1`, [app.id]);
    await dispatchOutbox({ limit: 50 });
    expect(await outbox(`ACADEMY_APPLICATION_RECEIVED:${app.id}`)).toMatchObject({ status: 'SKIPPED', skip_reason: 'The academy application was deleted.' });
    expect(callsTo(phone)).toHaveLength(0);
  });
});
