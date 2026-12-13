import { expect, test } from '@playwright/test';
import { exec, many, one } from '@/lib/server/db';
import { cancelBooking, createBooking, getBooking, rescheduleBooking, setBookingStatus, type BookingInput } from '@/lib/server/domain/bookings';
import { cancelProject, confirmProjectSessions, createProject, getProject } from '@/lib/server/domain/projects';
import { getContractMoney, listRefundsDue, recordPayment } from '@/lib/server/domain/finance';
import { addDays, todayISO } from '@/lib/format';
import { newCustomer, owner } from '../support/fixtures';

// Cancellations and date changes follow the policy the booking was confirmed under:
// what the studio keeps, what goes back to the client, and fees for moving the date.
// Example policy values only (the studio sets its own in Settings → Policies).

test.describe.configure({ mode: 'serial' });

let original: Record<string, unknown> | null = null;
const TIERS = [{ minDays: 60, chargePercent: 0 }, { minDays: 30, chargePercent: 50 }, { minDays: 0, chargePercent: 100 }];

test.beforeAll(async () => {
  original = await one(
    `SELECT advance_percent, advance_refundable, cancellation_tiers, reschedule_free_until_days, reschedule_fee, reschedule_max_count, reschedule_window_months FROM site_settings LIMIT 1`,
  );
  await exec(
    `UPDATE site_settings SET advance_percent = 30, advance_refundable = false, cancellation_tiers = $1::jsonb,
            reschedule_free_until_days = 30, reschedule_fee = 2500, reschedule_max_count = 1, reschedule_window_months = 6`,
    [JSON.stringify(TIERS)],
  );
});

test.afterAll(async () => {
  if (!original) return;
  const o = original;
  await exec(
    `UPDATE site_settings SET advance_percent = $1, advance_refundable = $2, cancellation_tiers = $3::jsonb, reschedule_free_until_days = $4,
            reschedule_fee = $5, reschedule_max_count = $6, reschedule_window_months = $7`,
    [o.advance_percent, o.advance_refundable, JSON.stringify(o.cancellation_tiers), o.reschedule_free_until_days, o.reschedule_fee, o.reschedule_max_count, o.reschedule_window_months],
  );
});

const today = todayISO();
let hour = 6;
/** A confirmed ₹50,000 booking `daysAhead` from today, with `paid` received. Each gets its own time slot. */
async function confirmed(daysAhead: number, paid: number, over: Partial<BookingInput> = {}) {
  const me = await owner();
  const c = await newCustomer(`Cancel ${Math.random().toString(36).slice(2, 7)}`, me);
  const start = `${String(hour).padStart(2, '0')}:00`;
  hour = hour >= 20 ? 6 : hour + 2;
  const b = await createBooking(
    {
      customerId: c.id,
      title: 'Bridal makeup',
      eventDate: addDays(today, daysAhead),
      startTime: start,
      endTime: null,
      peopleCount: 1,
      quotedAmount: 50000,
      discountAmount: 0,
      status: 'AWAITING_ADVANCE',
      assignees: [],
      ...over,
    },
    me,
  );
  await setBookingStatus(b.id, 'CONFIRMED', null, me);
  if (paid > 0) await recordPayment({ bookingId: b.id, kind: 'ADVANCE', amount: paid, method: 'UPI', paidOn: today }, me);
  return b.id;
}

test('client cancels far ahead: only the non-refundable advance is kept', async () => {
  const me = await owner();
  const id = await confirmed(95, 15000);
  const r = (await cancelBooking(id, { reason: 'Wedding called off', by: 'CLIENT' }, me))!;
  expect(r).toMatchObject({ charge: 15000, refundDue: 0, stillOwed: 0, refundReceipt: null, refundTaskId: null });
  const b = (await getBooking(id))!;
  expect(b).toMatchObject({ status: 'CANCELLED', cancelledBy: 'CLIENT', cancellationCharge: 15000 });
  const m = (await getContractMoney('BOOKING', id))!;
  expect([m.value, m.received, m.balance]).toEqual([15000, 15000, 0]);
});

test('the schedule in force at confirmation applies, not a later change', async () => {
  const me = await owner();
  const id = await confirmed(40, 15000);
  // Policies change after this booking was confirmed: cancelling now would cost 100%.
  await exec(`UPDATE site_settings SET cancellation_tiers = '[{"minDays":0,"chargePercent":100}]'::jsonb`);
  const r = (await cancelBooking(id, { reason: 'Family emergency', by: 'CLIENT' }, me))!;
  await exec(`UPDATE site_settings SET cancellation_tiers = $1::jsonb`, [JSON.stringify(TIERS)]);
  // 40 days before → 50% of ₹50,000 under the agreed schedule
  expect(r).toMatchObject({ charge: 25000, refundDue: 0, stillOwed: 10000 });
  const m = (await getContractMoney('BOOKING', id))!;
  expect([m.value, m.balance]).toEqual([25000, 10000]);
});

test('refund recorded with the cancellation: one transaction, balance settles at zero', async () => {
  const me = await owner();
  const id = await confirmed(45, 40000);
  const r = (await cancelBooking(id, { reason: 'Moved abroad', by: 'CLIENT', refund: { method: 'BANK_TRANSFER', paidOn: today, transactionRef: 'NEFT-1' } }, me))!;
  expect(r.charge).toBe(25000);
  expect(r.refundDue).toBe(15000);
  expect(r.refundReceipt).toMatch(/-R\d{2}-/);
  const m = (await getContractMoney('BOOKING', id))!;
  expect([m.value, m.received, m.balance]).toEqual([25000, 25000, 0]);
  const refunds = await many(`SELECT amount FROM payments WHERE booking_id = $1 AND kind = 'REFUND'`, [id]);
  expect(refunds.map((x) => x.amount)).toEqual([15000]);
});

test('refund later: a task is created, the refund shows as due, recording it closes the task', async () => {
  const me = await owner();
  const id = await confirmed(100, 30000);
  const r = (await cancelBooking(id, { reason: 'Changed plans', by: 'CLIENT' }, me))!;
  // Far ahead: only the advance (30% of 50,000) is kept; 15,000 paid on top goes back.
  expect(r).toMatchObject({ charge: 15000, refundDue: 15000 });
  const task = await one(`SELECT title, status FROM tasks WHERE id = $1`, [r.refundTaskId]);
  expect(task).toMatchObject({ title: expect.stringMatching(/^Refund ₹15,000 to /), status: 'OPEN' });
  expect((await getContractMoney('BOOKING', id))!.balance).toBe(-15000);
  expect((await listRefundsDue()).find((x) => x.id === id)?.refundDue).toBe(15000);

  await recordPayment({ bookingId: id, kind: 'REFUND', amount: 15000, method: 'UPI', paidOn: today }, me);
  expect((await one(`SELECT status FROM tasks WHERE id = $1`, [r.refundTaskId]))?.status).toBe('DONE');
  expect((await getContractMoney('BOOKING', id))!.balance).toBe(0);
  expect((await listRefundsDue()).some((x) => x.id === id)).toBe(false);
});

test('studio cancels: everything paid goes back', async () => {
  const me = await owner();
  const id = await confirmed(20, 15000);
  const r = (await cancelBooking(id, { reason: 'Artist unwell', by: 'STUDIO' }, me))!;
  expect(r).toMatchObject({ charge: 0, refundDue: 15000 });
  expect((await getContractMoney('BOOKING', id))!.value).toBe(0);
});

test('no-show: the full value applies', async () => {
  const me = await owner();
  const id = await confirmed(2, 15000);
  const r = (await cancelBooking(id, { reason: 'Client did not answer the door', by: 'NO_SHOW' }, me))!;
  expect(r).toMatchObject({ charge: 50000, refundDue: 0, stillOwed: 35000 });
});

test('a different amount needs a note and cannot exceed the booking value', async () => {
  const me = await owner();
  const id = await confirmed(10, 15000);
  await expect(cancelBooking(id, { reason: 'Hospitalised', by: 'CLIENT', charge: 15000 }, me)).rejects.toThrow(/note/);
  await expect(cancelBooking(id, { reason: 'Hospitalised', by: 'CLIENT', charge: 60000, overrideNote: 'x' }, me)).rejects.toThrow(/more than/);
  const r = (await cancelBooking(id, { reason: 'Hospitalised', by: 'CLIENT', charge: 15000, overrideNote: 'Medical emergency: kept the advance only' }, me))!;
  expect(r).toMatchObject({ charge: 15000, refundDue: 0, stillOwed: 0 });
  const activity = await one(`SELECT body FROM activities WHERE booking_id = $1 AND type = 'STATUS_CHANGE' ORDER BY created_at DESC LIMIT 1`, [id]);
  expect(activity?.body).toMatch(/Medical emergency/);
});

test('a booking never confirmed carries no cancellation charge', async () => {
  const me = await owner();
  const c = await newCustomer('Unconfirmed client', me);
  const b = await createBooking(
    { customerId: c.id, title: 'Party makeup', eventDate: addDays(today, 15), startTime: '17:00', peopleCount: 1, quotedAmount: 8000, discountAmount: 0, status: 'QUOTATION_SENT', assignees: [] },
    me,
  );
  const r = (await cancelBooking(b.id, { reason: 'Went with someone else', by: 'CLIENT' }, me))!;
  expect(r).toMatchObject({ charge: 0, refundDue: 0 });
});

test('each cancellation and date change messages the client exactly once', async () => {
  const me = await owner();
  const id = await confirmed(70, 15000);
  await cancelBooking(id, { reason: 'Test', by: 'CLIENT' }, me);
  expect(await cancelBooking(id, { reason: 'Again', by: 'CLIENT' }, me)).toBeNull();
  const rows = await many(`SELECT vars FROM message_outbox WHERE dedupe_key = $1`, [`BOOKING_CANCELLED:${id}`]);
  expect(rows).toHaveLength(1);
  expect(rows[0].vars).toMatchObject({ cancellation_charge: '₹15,000', refund_amount: '' });
});

test('date change: free early, fee inside the window, warnings beyond the policy', async () => {
  const me = await owner();
  const id = await confirmed(50, 15000);
  const from = (await getBooking(id))!;
  // 50 days before: free
  const free = await rescheduleBooking(id, { eventDate: addDays(from.eventDate, 7), startTime: from.startTime, endTime: from.endTime, reason: 'Muhurat changed', addFee: true }, me);
  expect(free).toMatchObject({ feeAdded: 0 });
  expect(free.policy).toMatchObject({ free: true, problems: [] });
  let b = (await getBooking(id))!;
  expect(b.rescheduleCount).toBe(1);
  expect(b.status).toBe('RESCHEDULED');

  // Bring the date inside 30 days, then move again: a fee applies and the second change breaks the limit.
  await exec(`UPDATE bookings SET event_date = $2 WHERE id = $1`, [id, addDays(today, 20)]);
  const paid = await rescheduleBooking(id, { eventDate: addDays(today, 260), startTime: b.startTime, endTime: b.endTime, reason: 'Venue flooded', addFee: true }, me);
  expect(paid.feeAdded).toBe(2500);
  expect(paid.warnings.join(' ')).toMatch(/already been moved 1 time/);
  expect(paid.warnings.join(' ')).toMatch(/within 6 months/);
  b = (await getBooking(id))!;
  expect(b.rescheduleCount).toBe(2);
  expect(b.items.find((i) => i.kind === 'RESCHEDULE_FEE')?.unitPrice).toBe(2500);
  expect((await getContractMoney('BOOKING', id))!.value).toBe(52500);
  expect((await many(`SELECT 1 FROM message_outbox WHERE dedupe_key LIKE $1`, [`BOOKING_RESCHEDULED:${id}:%`])).length).toBe(2);

  // Waiving the fee leaves the value as it is.
  const waived = await rescheduleBooking(id, { eventDate: addDays(today, 262), startTime: b.startTime, endTime: b.endTime, reason: 'Again', addFee: false }, me);
  expect(waived.feeAdded).toBe(0);
  expect((await getContractMoney('BOOKING', id))!.value).toBe(52500);
});

test('project cancellation: one charge and refund for the whole wedding, all sessions released', async () => {
  const me = await owner();
  const c = await newCustomer('Cancelled wedding', me);
  const projectId = await createProject(
    { title: 'Test wedding: cancelled', customerId: c.id, type: 'WEDDING', agreedAmount: 120000, discountAmount: 0, status: 'PLANNING', members: [] },
    me,
  );
  const haldi = addDays(today, 41);
  const wedding = addDays(today, 42);
  const sessions: string[] = [];
  for (const [title, date] of [['Haldi', haldi], ['Wedding', wedding]] as const) {
    const s = await createBooking({ customerId: c.id, projectId, title, eventDate: date, startTime: '07:00', endTime: '09:00', peopleCount: 1, quotedAmount: 0, discountAmount: 0, status: 'QUOTATION_SENT', assignees: [] }, me);
    sessions.push(s.id);
  }
  await confirmProjectSessions(projectId, me);
  expect((await getProject(projectId))!.policySnapshot).toBeTruthy();
  expect((await many(`SELECT 1 FROM message_outbox WHERE dedupe_key = $1`, [`BOOKING_CONFIRMED:project:${projectId}`])).length).toBe(1);
  await recordPayment({ projectId, kind: 'ADVANCE', amount: 80000, method: 'BANK_TRANSFER', paidOn: today }, me);

  const r = (await cancelProject(projectId, { reason: 'Wedding postponed indefinitely', by: 'CLIENT' }, me))!;
  // Next session 41 days away → 50% of ₹1,20,000 kept; ₹20,000 of the ₹80,000 goes back.
  expect(r).toMatchObject({ charge: 60000, refundDue: 20000 });
  const p = (await getProject(projectId))!;
  expect(p).toMatchObject({ status: 'CANCELLED', cancelledBy: 'CLIENT', cancellationCharge: 60000 });
  for (const s of sessions) expect((await getBooking(s))!.status).toBe('CANCELLED');
  const m = (await getContractMoney('PROJECT', projectId))!;
  expect([m.value, m.received, m.balance]).toEqual([60000, 80000, -20000]);
  expect((await listRefundsDue()).find((x) => x.id === projectId)?.refundDue).toBe(20000);
  expect(await one(`SELECT 1 AS ok FROM tasks WHERE project_id = $1 AND title LIKE 'Refund %' AND status = 'OPEN'`, [projectId])).toBeTruthy();
});
