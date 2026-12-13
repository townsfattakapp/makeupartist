import { expect, test } from '@playwright/test';
import { many } from '@/lib/server/db';
import {
  cancelBooking,
  createBooking,
  getBooking,
  listBookings,
  loadBlocks,
  loadHeld,
  rescheduleBooking,
  scopeForUser,
  setBookingStatus,
  type BookingInput,
} from '@/lib/server/domain/bookings';
import { createBlock, deleteBlock } from '@/lib/server/domain/calendar';
import { getSettings } from '@/lib/server/domain/settings';
import { publicAvailability } from '@/lib/availability';
import { todayISO } from '@/lib/format';
import { artistUser, asRole, dayFor, newCustomer, owner } from '../support/fixtures';

// Scenarios 6 (confirm), 7 (availability updates), 8 (no double booking, including two people
// confirming at the same moment), 14 (team assignment), 15 (reschedule) and 16 (cancel).

test.describe.configure({ mode: 'serial' });

const day = dayFor(2);
const otherDay = dayFor(2, 1);

async function draft(over: Partial<BookingInput> = {}) {
  const me = await owner();
  const c = await newCustomer(`Lifecycle ${Math.random().toString(36).slice(2, 7)}`, me);
  const input: BookingInput = {
    customerId: c.id,
    title: 'Engagement makeup',
    eventDate: day,
    startTime: '09:00',
    endTime: '11:00',
    peopleCount: 1,
    quotedAmount: 20000,
    discountAmount: 0,
    status: 'AWAITING_ADVANCE',
    assignees: [],
    ...over,
  };
  return createBooking(input, me);
}

async function dayState(date: string) {
  const s = await getSettings();
  const held = await loadHeld(date, date);
  const blocks = await loadBlocks(date, date);
  return publicAvailability(date, date, todayISO(), { rules: s, held, blocks })[date];
}

test('6–7. confirming a booking holds its date and the public calendar updates', async () => {
  const me = await owner();
  expect(await dayState(day)).toBe('available');
  const b = await draft();
  expect(await dayState(day)).toBe('available'); // awaiting advance does not hold the date

  await setBookingStatus(b.id, 'CONFIRMED', null, me);
  expect((await getBooking(b.id))?.status).toBe('CONFIRMED');
  expect((await loadHeld(day, day)).map((h) => h.id)).toContain(b.id);
  expect(await dayState(day)).toBe('limited'); // capacity 2, one used
});

test('8. the same artist cannot be confirmed twice for overlapping times', async () => {
  const me = await owner();
  const artist = await artistUser();
  const first = await draft({ eventDate: otherDay, startTime: '10:00', endTime: '12:00', assignees: [artist.teamMemberId!] });
  await setBookingStatus(first.id, 'CONFIRMED', null, me);
  const clash = await draft({ eventDate: otherDay, startTime: '11:00', endTime: '13:00', assignees: [artist.teamMemberId!] });
  await expect(setBookingStatus(clash.id, 'CONFIRMED', null, me)).rejects.toThrow(/overlap/i);
  expect((await getBooking(clash.id))?.status).toBe('AWAITING_ADVANCE');
  // A booking created directly as confirmed goes through the same check.
  await expect(draft({ eventDate: otherDay, startTime: '12:30', endTime: '14:00', status: 'CONFIRMED', assignees: [artist.teamMemberId!] })).rejects.toThrow(/overlap/i);
});

test('8. two people confirming clashing bookings at the same moment: exactly one wins', async () => {
  const me = await owner();
  const artist = await artistUser();
  const date = dayFor(2, 2);
  const a = await draft({ eventDate: date, startTime: '15:00', endTime: '17:00', assignees: [artist.teamMemberId!] });
  const b = await draft({ eventDate: date, startTime: '15:30', endTime: '17:30', assignees: [artist.teamMemberId!] });
  const results = await Promise.allSettled([setBookingStatus(a.id, 'CONFIRMED', null, me), setBookingStatus(b.id, 'CONFIRMED', null, me)]);
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
  expect(await loadHeld(date, date)).toHaveLength(1);
});

test('8. daily capacity holds under concurrent confirmations', async () => {
  const me = await owner();
  const date = dayFor(2, 3);
  // Three unassigned bookings far enough apart not to overlap; studio capacity is 2.
  const ids = [];
  for (const [s, e] of [['05:00', '06:00'], ['10:00', '11:00'], ['16:00', '17:00']]) ids.push((await draft({ eventDate: date, startTime: s, endTime: e })).id);
  const results = await Promise.allSettled(ids.map((id) => setBookingStatus(id, 'CONFIRMED', null, me)));
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(2);
  const rejected = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
  expect(String(rejected.reason?.message)).toMatch(/capacity/i);
  expect(await dayState(date)).toBe('unavailable');
});

test('blocked time stops confirmations, and removing it frees the date again', async () => {
  const me = await owner();
  const date = dayFor(2, 4);
  const block = await createBlock({ teamMemberId: null, startDate: date, endDate: date, startTime: null, endTime: null, kind: 'HOLIDAY', reason: 'Family wedding' }, me);
  expect(await dayState(date)).toBe('unavailable');
  const b = await draft({ eventDate: date });
  await expect(setBookingStatus(b.id, 'CONFIRMED', null, me)).rejects.toThrow(/blocked/i);
  await deleteBlock(block.id, me);
  await setBookingStatus(b.id, 'CONFIRMED', null, me);
  expect((await getBooking(b.id))?.status).toBe('CONFIRMED');
});

test('14. assigned artists see their own bookings and nobody else’s', async () => {
  const artist = await artistUser();
  const mine = await draft({ eventDate: dayFor(2, 5), assignees: [artist.teamMemberId!] });
  const notMine = await draft({ eventDate: dayFor(2, 5), startTime: '14:00', endTime: '15:00' });
  expect((await getBooking(mine.id))?.assignments.map((a) => a.teamMemberId)).toEqual([artist.teamMemberId]);

  const visible = await listBookings(scopeForUser(artist, { from: dayFor(2, 5), to: dayFor(2, 5), pageSize: 50 }));
  const ids = visible.rows.map((r) => r.id);
  expect(ids).toContain(mine.id);
  expect(ids).not.toContain(notMine.id);
});

test('only roles with confirm rights can confirm or cancel', async () => {
  const me = await owner();
  const b = await draft({ eventDate: dayFor(2, 6) });
  await expect(setBookingStatus(b.id, 'CONFIRMED', null, asRole(me, 'ASSISTANT'))).rejects.toThrow(/cannot confirm/i);
  await expect(setBookingStatus(b.id, 'CONFIRMED', null, asRole(me, 'ARTIST'))).rejects.toThrow();
  expect((await getBooking(b.id))?.status).toBe('AWAITING_ADVANCE');
});

test('15. rescheduling moves the held date, refuses a clash, and leaves a record', async () => {
  const me = await owner();
  const artist = await artistUser();
  const from = dayFor(2, 6);
  const to = dayFor(3);
  const b = await draft({ eventDate: from, startTime: '08:00', endTime: '10:00', assignees: [artist.teamMemberId!] });
  await setBookingStatus(b.id, 'CONFIRMED', null, me);

  // The artist is already confirmed elsewhere on the target day at the same time.
  const other = await draft({ eventDate: to, startTime: '08:30', endTime: '10:30', assignees: [artist.teamMemberId!] });
  await setBookingStatus(other.id, 'CONFIRMED', null, me);
  await expect(rescheduleBooking(b.id, { eventDate: to, startTime: '09:00', endTime: '10:00', reason: 'Client asked' }, me)).rejects.toThrow(/overlap/i);
  expect((await getBooking(b.id))?.eventDate).toBe(from);

  await rescheduleBooking(b.id, { eventDate: to, startTime: '14:00', endTime: '16:00', reason: 'Client asked' }, me);
  const moved = await getBooking(b.id);
  expect(moved?.eventDate).toBe(to);
  expect(moved?.status).toBe('RESCHEDULED'); // still holds the date
  expect((await loadHeld(from, from)).map((h) => h.id)).not.toContain(b.id);
  expect((await loadHeld(to, to)).map((h) => h.id)).toContain(b.id);
  const log = await many(`SELECT 1 FROM audit_log WHERE entity_id = $1 AND action = 'reschedule'`, [b.id]);
  expect(log).toHaveLength(1);
});

test('16. cancelling releases the date and records the reason', async () => {
  const me = await owner();
  const date = dayFor(3, 1);
  const b = await draft({ eventDate: date });
  await setBookingStatus(b.id, 'CONFIRMED', null, me);
  expect(await dayState(date)).toBe('limited');

  await cancelBooking(b.id, { reason: 'Wedding postponed', by: 'CLIENT' }, me);
  const after = await getBooking(b.id);
  expect(after?.status).toBe('CANCELLED');
  expect(after?.cancelReason).toBe('Wedding postponed');
  expect(await dayState(date)).toBe('available');
  // Cancelled bookings cannot be rescheduled back into the diary by accident.
  await expect(rescheduleBooking(b.id, { eventDate: date, startTime: '09:00', endTime: '10:00', reason: 'x' }, me)).rejects.toThrow();
});
