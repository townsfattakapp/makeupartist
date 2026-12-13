import { expect, test } from '@playwright/test';
import { exec, many, one } from '@/lib/server/db';
import { createBooking, getBooking, setBookingStatus, updateBooking, type BookingInput } from '@/lib/server/domain/bookings';
import { addBookingCharge, addOvertimeCharge, removeBookingCharge } from '@/lib/server/domain/charges';
import { getContractMoney, recordPayment } from '@/lib/server/domain/finance';
import { addDays, todayISO } from '@/lib/format';
import { artistUser, asRole, dayFor, newCustomer, owner } from '../support/fixtures';

// Extra charges after the quote: overtime beyond the booked time, early-morning starts, travel.
// Charges raise the booking value; payments stay separate. Example policy values only.

test.describe.configure({ mode: 'serial' });

const POLICY_COLUMNS = `overtime_rate, overtime_increment_minutes, overtime_grace_minutes, early_start_before, early_start_fee,
  advance_percent, advance_refundable, cancellation_tiers, reschedule_free_until_days, reschedule_fee, reschedule_max_count,
  reschedule_window_months`;
let original: Record<string, unknown> | null = null;

test.beforeAll(async () => {
  original = await one(`SELECT ${POLICY_COLUMNS} FROM site_settings LIMIT 1`);
  await exec(
    `UPDATE site_settings SET overtime_rate = 2000, overtime_increment_minutes = 30, overtime_grace_minutes = 15,
            early_start_before = '06:00', early_start_fee = 1500, advance_percent = 30`,
  );
});

test.afterAll(async () => {
  if (!original) return;
  const o = original;
  await exec(
    `UPDATE site_settings SET overtime_rate = $1, overtime_increment_minutes = $2, overtime_grace_minutes = $3, early_start_before = $4,
            early_start_fee = $5, advance_percent = $6, advance_refundable = $7, cancellation_tiers = $8::jsonb,
            reschedule_free_until_days = $9, reschedule_fee = $10, reschedule_max_count = $11, reschedule_window_months = $12`,
    [o.overtime_rate, o.overtime_increment_minutes, o.overtime_grace_minutes, o.early_start_before, o.early_start_fee, o.advance_percent,
     o.advance_refundable, JSON.stringify(o.cancellation_tiers), o.reschedule_free_until_days, o.reschedule_fee, o.reschedule_max_count,
     o.reschedule_window_months],
  );
});

// Dates no other test file uses, so the daily capacity is never in the way.
// Its own week (see dayFor), so these bookings never share a day with another test file.
const day = dayFor(43);
let bookingId = '';

async function confirmedBooking(over: Partial<BookingInput> = {}) {
  const me = await owner();
  const c = await newCustomer(`Charges ${Math.random().toString(36).slice(2, 7)}`, me);
  const b = await createBooking(
    {
      customerId: c.id,
      title: 'Bridal makeup',
      eventDate: day,
      startTime: '05:00',
      endTime: '08:00',
      peopleCount: 1,
      quotedAmount: 40000,
      discountAmount: 0,
      status: 'AWAITING_ADVANCE',
      assignees: [],
      ...over,
    },
    me,
  );
  await setBookingStatus(b.id, 'CONFIRMED', null, me);
  return b.id;
}

const outboxCount = async (key: string) => (await one<{ n: number }>(`SELECT count(*) AS n FROM message_outbox WHERE dedupe_key = $1`, [key]))!.n;

test('confirming keeps the policies the booking was agreed under and tells the client once', async () => {
  const me = await owner();
  bookingId = await confirmedBooking();
  const b = (await getBooking(bookingId))!;
  expect(b.policySnapshot).toMatchObject({ overtimeRate: 2000, earlyStartFee: 1500 });
  // Moving through the day does not send the confirmation again.
  await setBookingStatus(bookingId, 'IN_PREPARATION', null, me);
  await setBookingStatus(bookingId, 'CONFIRMED', null, me);
  expect(await outboxCount(`BOOKING_CONFIRMED:${bookingId}`)).toBe(1);
});

test('overtime is charged at the rate in force when the booking was confirmed', async () => {
  const me = await owner();
  // The studio raises its rate after this booking was confirmed.
  await exec(`UPDATE site_settings SET overtime_rate = 3000`);
  const { amount, id } = await addOvertimeCharge(bookingId, { actualEnd: '08:40', artists: 1 }, me);
  // 40 minutes over → two 30-minute blocks → one hour at the agreed ₹2,000
  expect(amount).toBe(2000);
  const item = (await getBooking(bookingId))!.items.find((i) => i.id === id)!;
  expect(item).toMatchObject({ kind: 'OVERTIME', minutes: 40, quantity: 1, unitPrice: 2000 });
  expect(await outboxCount(`CHARGE_ADDED:${id}`)).toBe(1);
  // A booking confirmed now uses the new rate.
  const fresh = await confirmedBooking({ eventDate: addDays(day, 1), startTime: '10:00', endTime: '12:00' });
  expect((await addOvertimeCharge(fresh, { extraMinutes: 60, artists: 2 }, me)).amount).toBe(6000);
  await exec(`UPDATE site_settings SET overtime_rate = 2000`);
});

test('overtime rules: grace period, overrides need a note, no rate means the team enters the amount', async () => {
  const me = await owner();
  await expect(addOvertimeCharge(bookingId, { extraMinutes: 10, artists: 1 }, me)).rejects.toThrow(/grace/);
  await expect(addOvertimeCharge(bookingId, { extraMinutes: 30, artists: 1, amount: 500 }, me)).rejects.toThrow(/note/);
  const r = await addOvertimeCharge(bookingId, { extraMinutes: 30, artists: 1, amount: 500, note: 'Goodwill: family photos ran late' }, me);
  expect(r.amount).toBe(500);
  await expect(addOvertimeCharge(bookingId, { actualEnd: '07:30', artists: 1 }, me)).rejects.toThrow(/no time beyond/i);

  const noRate = await confirmedBooking({ eventDate: addDays(day, 2), startTime: '10:00', endTime: '12:00' });
  await exec(`UPDATE bookings SET policy_snapshot = jsonb_set(policy_snapshot, '{overtimeRate}', 'null') WHERE id = $1`, [noRate]);
  await expect(addOvertimeCharge(noRate, { extraMinutes: 45, artists: 1 }, me)).rejects.toThrow(/enter the amount/i);
  expect((await addOvertimeCharge(noRate, { extraMinutes: 45, artists: 1, amount: 1800 }, me)).amount).toBe(1800);
});

test('the early-morning fee is added once, at the policy amount unless explained', async () => {
  const me = await owner();
  await expect(addBookingCharge(bookingId, { kind: 'EARLY_START', description: 'Early start (05:00)', quantity: 1, unitPrice: 1000 }, me)).rejects.toThrow(/note/);
  await addBookingCharge(bookingId, { kind: 'EARLY_START', description: 'Early start (05:00)', quantity: 1, unitPrice: 1500 }, me);
  await expect(addBookingCharge(bookingId, { kind: 'EARLY_START', description: 'Early start again', quantity: 1, unitPrice: 1500 }, me)).rejects.toThrow(/already/);
});

test('charges raise the booking value and balance; payments stay separate', async () => {
  const me = await owner();
  const before = (await getContractMoney('BOOKING', bookingId))!;
  // 40000 quoted + 2000 + 500 overtime + 1500 early start
  expect(before.value).toBe(44000);
  const pay = await recordPayment({ bookingId, kind: 'ADVANCE', amount: 12000, method: 'UPI', paidOn: todayISO() }, me);
  expect(await outboxCount(`PAYMENT_RECEIVED:${pay.id}`)).toBe(1);
  await addBookingCharge(bookingId, { kind: 'TRAVEL', description: 'Cab to Lonavala and back', quantity: 1, unitPrice: 3500 }, me);
  const after = (await getContractMoney('BOOKING', bookingId))!;
  expect(after.value).toBe(47500);
  expect(after.received).toBe(12000);
  expect(after.balance).toBe(35500);
});

test('only roles that see money can add or remove charges', async () => {
  const me = await owner();
  const artist = await artistUser();
  await expect(addBookingCharge(bookingId, { kind: 'OTHER', description: 'Lashes', quantity: 1, unitPrice: 800 }, artist)).rejects.toThrow(/role/i);
  await expect(addOvertimeCharge(bookingId, { extraMinutes: 60, artists: 1 }, asRole(me, 'ASSISTANT'))).rejects.toThrow(/role/i);
  const item = (await getBooking(bookingId))!.items.find((i) => i.kind === 'TRAVEL')!;
  await expect(removeBookingCharge(item.id, 'Mistake', artist)).rejects.toThrow(/role/i);
});

test('removing a charge needs a reason and is kept in the audit log', async () => {
  const me = await owner();
  const item = (await getBooking(bookingId))!.items.find((i) => i.kind === 'TRAVEL')!;
  await expect(removeBookingCharge(item.id, ' ', me)).rejects.toThrow(/reason/i);
  await removeBookingCharge(item.id, 'Client used their own car', me);
  expect((await getContractMoney('BOOKING', bookingId))!.value).toBe(44000);
  expect(await many(`SELECT 1 FROM audit_log WHERE entity_id = $1 AND action = 'delete'`, [item.id])).toHaveLength(1);
});

test('editing the booking form keeps overtime and other charges added on the day', async () => {
  const me = await owner();
  const b = (await getBooking(bookingId))!;
  const input: BookingInput = {
    customerId: b.customerId,
    title: b.title,
    eventDate: b.eventDate,
    startTime: b.startTime,
    endTime: b.endTime,
    peopleCount: b.peopleCount,
    quotedAmount: b.quotedAmount,
    discountAmount: 0,
    status: b.status,
    assignees: [],
    // The form only sends its own lines: here, one new add-on-style line.
    items: [{ description: 'Hair accessories', quantity: 1, unitPrice: 1200 }],
  };
  await updateBooking(bookingId, input, me);
  const after = (await getBooking(bookingId))!;
  expect(after.items.filter((i) => i.kind === 'OVERTIME')).toHaveLength(2);
  expect(after.items.filter((i) => i.kind === 'EARLY_START')).toHaveLength(1);
  const other = after.items.find((i) => i.kind === 'OTHER')!;
  expect(other.description).toBe('Hair accessories');

  // Editing that line by id keeps it; leaving it out removes it. Day-of charges are untouched.
  await updateBooking(bookingId, { ...input, items: [{ id: other.id, description: 'Hair accessories (gold)', quantity: 2, unitPrice: 1200 }] }, me);
  const edited = (await getBooking(bookingId))!.items.find((i) => i.id === other.id)!;
  expect(edited).toMatchObject({ description: 'Hair accessories (gold)', quantity: 2 });
  await updateBooking(bookingId, { ...input, items: [] }, me);
  const final = (await getBooking(bookingId))!;
  expect(final.items.some((i) => i.kind === 'OTHER')).toBe(false);
  expect(final.items.filter((i) => i.kind === 'OVERTIME')).toHaveLength(2);
});

test('cancelled bookings take no new charges', async () => {
  const me = await owner();
  const id = await confirmedBooking({ eventDate: addDays(day, 3), startTime: '10:00', endTime: '12:00' });
  const { cancelBooking } = await import('@/lib/server/domain/bookings');
  await cancelBooking(id, { reason: 'Test', by: 'STUDIO' }, me);
  await expect(addBookingCharge(id, { kind: 'OTHER', description: 'Late fee', quantity: 1, unitPrice: 500 }, me)).rejects.toThrow(/cancelled/);
});
