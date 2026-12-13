import { expect, test } from '@playwright/test';
import { exec, many, one } from '@/lib/server/db';
import type { SessionUser } from '@/lib/server/auth/session';
import { createBooking, setBookingStatus } from '@/lib/server/domain/bookings';
import { addDays, todayISO } from '@/lib/format';
import { catchUpMessages } from '@/lib/server/whatsapp/catch-up';
import { messageCounts } from '@/lib/server/whatsapp/inbox';
import { newCustomer, owner } from '../support/fixtures';

// Free mode: no WhatsApp API and no scheduled job. Reminders still become due on time, because the
// admin runs the scheduler when it is opened (at most every 10 minutes); every message then waits
// in Ready to send for one-tap sending.

test.describe.configure({ mode: 'serial' });

const ENV_KEYS = ['WHATSAPP_CLOUD_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'CRON_SECRET'] as const;
const savedEnv: Record<string, string | undefined> = {};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let savedReminder: Record<string, any> | null = null;
let me: SessionUser;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const outbox = (key: string) => one<Record<string, any>>(`SELECT * FROM message_outbox WHERE dedupe_key = $1`, [key]);
const adminRuns = () => many(`SELECT detail FROM integration_events WHERE kind = 'cron' AND detail LIKE '%admin was opened%'`);

async function confirmedOn(date: string, start: string) {
  const c = await newCustomer(`Free mode ${Math.random().toString(36).slice(2, 6)}`, me);
  const b = await createBooking(
    { customerId: c.id, title: 'Bridal makeup', eventDate: date, startTime: start, endTime: addHour(start), location: 'Pune', peopleCount: 1, quotedAmount: 20000, discountAmount: 0, status: 'AWAITING_ADVANCE', assignees: [] },
    me,
  );
  await setBookingStatus(b.id, 'CONFIRMED', null, me);
  return b;
}
const addHour = (t: string) => `${String(Number(t.slice(0, 2)) + 1).padStart(2, '0')}${t.slice(2)}`;

test.beforeAll(async () => {
  for (const k of ENV_KEYS) {
    savedEnv[k] = process.env[k];
    delete process.env[k];
  }
  me = await owner();
  savedReminder = await one(`SELECT enabled, offset_hours FROM message_automations WHERE event = 'EVENT_REMINDER'`);
  // A week ahead, so the bookings below are already due for their reminder.
  await exec(`UPDATE message_automations SET enabled = true, offset_hours = -168 WHERE event = 'EVENT_REMINDER'`);
  await exec(`DELETE FROM integration_events WHERE kind = 'cron'`);
});

test.afterAll(async () => {
  if (savedReminder) await exec(`UPDATE message_automations SET enabled = $1, offset_hours = $2 WHERE event = 'EVENT_REMINDER'`, [savedReminder.enabled, savedReminder.offset_hours]);
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
});

test('opening the admin prepares due reminders for one-tap sending, with no scheduler or API', async () => {
  const date = addDays(todayISO(), 5);
  const b = await confirmedOn(date, '09:00');
  const before = await messageCounts();

  await catchUpMessages();

  const reminder = await outbox(`EVENT_REMINDER:${b.id}:${date}`);
  expect(reminder).toMatchObject({ status: 'READY' });
  expect(reminder!.skip_reason).toMatch(/not connected|not agreed/);
  // The confirmation queued when the booking was confirmed is ready too.
  expect(await outbox(`BOOKING_CONFIRMED:${b.id}`)).toMatchObject({ status: 'READY' });
  expect((await messageCounts()).ready).toBeGreaterThanOrEqual(before.ready + 2);
  expect(await adminRuns()).toHaveLength(1);
});

test('it runs at most every 10 minutes, and catches up on the next run', async () => {
  const date = addDays(todayISO(), 6);
  const b = await confirmedOn(date, '11:00');

  await catchUpMessages(); // within 10 minutes of the last run: nothing happens
  expect(await outbox(`EVENT_REMINDER:${b.id}:${date}`)).toBeNull();
  expect(await adminRuns()).toHaveLength(1);

  await exec(`UPDATE integration_events SET created_at = now() - interval '11 minutes' WHERE kind = 'cron'`);
  await catchUpMessages();
  expect(await outbox(`EVENT_REMINDER:${b.id}:${date}`)).toMatchObject({ status: 'READY' });
  expect(await adminRuns()).toHaveLength(2);
});

test('two admin pages opening at once run the scheduler once', async () => {
  await exec(`UPDATE integration_events SET created_at = now() - interval '11 minutes' WHERE kind = 'cron'`);
  await Promise.all([catchUpMessages(), catchUpMessages(), catchUpMessages()]);
  expect(await adminRuns()).toHaveLength(3);
});
