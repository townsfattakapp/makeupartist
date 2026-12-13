import { expect, test } from '@playwright/test';
import { cancelBooking, createBooking, setBookingStatus } from '@/lib/server/domain/bookings';
import { getContractMoney, listPayments, listReceivables, listRefundsDue, recordPayment, voidPayment } from '@/lib/server/domain/finance';
import { financeSummary, incomeBySource, receivableTotals } from '@/lib/server/domain/reports';
import { customerMoney } from '@/lib/server/domain/customers';
import {
  createApplication,
  enrolApplicant,
  getEnrolment,
  recordFeePayment,
  saveBatch,
  saveCourse,
  setEnrolmentStatus,
  updateEnrolmentTerms,
  type ApplicationInput,
} from '@/lib/server/domain/academy';
import { addDays, todayISO } from '@/lib/format';
import { dayFor, newCustomer, owner, uniquePhone } from '../support/fixtures';

// Receivables are everything still owed to the studio: balances on confirmed bookings and
// projects, the unpaid part of a decided cancellation charge, and course fees due from current
// students. Course fees are cash and can be owed, but never count as booked value.

test.describe.configure({ mode: 'serial' });

const today = todayISO();

async function confirmedBooking(eventDate: string, quoted: number, name: string) {
  const me = await owner();
  const c = await newCustomer(name, me);
  const b = await createBooking(
    { customerId: c.id, title: 'Bridal makeup', eventDate, startTime: '07:00', endTime: null, peopleCount: 1, quotedAmount: quoted, discountAmount: 0, status: 'AWAITING_ADVANCE', assignees: [] },
    me,
  );
  await setBookingStatus(b.id, 'CONFIRMED', null, me);
  return { bookingId: b.id, customerId: c.id };
}

function application(courseId: string, over: Partial<ApplicationInput> = {}): ApplicationInput {
  return {
    name: 'Receivables Student',
    phone: uniquePhone(),
    whatsapp: null,
    email: null,
    dateOfBirth: `${Number(today.slice(0, 4)) - 24}${today.slice(4)}`,
    city: null,
    courseId,
    batchId: null,
    preferredStart: null,
    preferredSchedule: null,
    modePreference: null,
    experience: null,
    goal: null,
    heardFrom: null,
    message: null,
    guardianName: null,
    guardianPhone: null,
    guardianConsent: false,
    termsAccepted: true,
    feePolicySeen: false,
    whatsappOptIn: false,
    source: 'WALK_IN',
    ...over,
  };
}

async function enrolledStudent(courseTitle: string, fee: number, discount = 0) {
  const me = await owner();
  const c = await saveCourse(
    null,
    {
      title: courseTitle,
      slug: null,
      level: 'BEGINNER',
      summary: 'Receivables test course.',
      curriculum: ['Skin preparation'],
      durationText: null,
      mode: 'IN_STUDIO',
      fee,
      kitIncluded: null,
      certificate: null,
      imageUrl: null,
      isPublished: false,
      displayOrder: null,
    },
    me,
  );
  const start = dayFor(48);
  const b = await saveBatch(
    null,
    { courseId: c.id, label: 'Morning', startDate: start, endDate: addDays(start, 9), classDays: [], startTime: '09:00', endTime: '12:00', seats: 10, feeOverride: null, teacherId: null, reserveCalendar: false, notes: null },
    me,
  );
  const app = await createApplication(application(c.id), me);
  const { enrolmentId, customerId } = await enrolApplicant(app.id, { batchId: b.id, feeAgreed: fee, discount }, me);
  return { enrolmentId, customerId, reference: app.reference };
}

test('an unpaid cancellation charge is still owed, and shows as such', async () => {
  const me = await owner();
  const { bookingId, customerId } = await confirmedBooking(dayFor(46), 50000, 'Cancelled Client');
  await recordPayment({ bookingId, kind: 'ADVANCE', amount: 5000, method: 'UPI', paidOn: today }, me);
  const before = await receivableTotals();

  // The team keeps ₹20,000 of the ₹50,000; ₹5,000 was paid, so ₹15,000 is still owed.
  await cancelBooking(bookingId, { reason: 'Wedding postponed indefinitely', by: 'CLIENT', charge: 20000, overrideNote: 'Agreed with the client on a call' }, me);
  const m = (await getContractMoney('BOOKING', bookingId))!;
  expect(m).toMatchObject({ value: 20000, received: 5000, balance: 15000, isCancelled: true });

  const row = (await listReceivables(1000)).find((r) => r.id === bookingId);
  expect(row).toMatchObject({ kind: 'BOOKING', reason: 'CANCELLATION_CHARGE', balance: 15000 });

  const after = await receivableTotals();
  expect(after.cancellationTotal - before.cancellationTotal).toBe(15000);
  expect(after.cancellationCount - before.cancellationCount).toBe(1);
  // A cancelled booking is not a finished event.
  expect(after.pastTotal).toBe(before.pastTotal);

  expect((await customerMoney(customerId)).outstanding).toBe(15000);
  expect((await financeSummary(today, today)).outstanding).toBe(after.total);

  // Paying the rest of the charge clears it.
  await recordPayment({ bookingId, kind: 'FINAL', amount: 15000, method: 'UPI', paidOn: today }, me);
  expect((await listReceivables(1000)).find((r) => r.id === bookingId)).toBeUndefined();
});

test('course fees due from current students are receivables, never booked value', async () => {
  const me = await owner();
  const bookedBefore = await financeSummary(addDays(today, -400), addDays(today, 400));
  const totalsBefore = await receivableTotals();

  const s = await enrolledStudent('Receivables Basics', 18000, 1000);
  const pay = await recordFeePayment(s.enrolmentId, { kind: 'ADVANCE', amount: 5000, method: 'UPI', paidOn: today }, me);

  const row = (await listReceivables(1000)).find((r) => r.id === s.enrolmentId);
  expect(row).toMatchObject({ kind: 'ENROLMENT', reason: 'ACADEMY_FEE', value: 17000, received: 5000, balance: 12000, reference: s.reference });
  expect(row!.title).toContain('Receivables Basics');
  expect(row!.title).toContain('Morning');

  const totals = await receivableTotals();
  expect(totals.academyTotal - totalsBefore.academyTotal).toBe(12000);
  expect(totals.total - totalsBefore.total).toBe(12000);
  expect((await customerMoney(s.customerId)).outstanding).toBe(12000);
  expect((await customerMoney(s.customerId)).received).toBe(5000);

  // Booked value (bookings and projects) does not move; cash received does.
  const bookedAfter = await financeSummary(addDays(today, -400), addDays(today, 400));
  expect(bookedAfter.bookedValue).toBe(bookedBefore.bookedValue);
  expect(bookedAfter.bookedCount).toBe(bookedBefore.bookedCount);
  expect(bookedAfter.cashIn - bookedBefore.cashIn).toBe(5000);

  // The payments list names the course; income by source has its own line for course fees.
  const p = (await listPayments({ from: today, to: today, limit: 1000 })).find((x) => x.id === pay.id)!;
  expect(p).toMatchObject({ enrolmentId: s.enrolmentId, bookingId: null, projectId: null });
  expect(p.contractTitle).toContain('Receivables Basics');
  const income = await incomeBySource(today, today);
  const academy = income.find((r) => r.key === 'ACADEMY');
  expect(academy?.label).toBe('Academy course fees');
  expect(academy!.amount).toBeGreaterThanOrEqual(5000);

  // A student who dropped out is not chased for the rest of the fee.
  await setEnrolmentStatus(s.enrolmentId, 'DROPPED', 'Moved city', me);
  expect((await listReceivables(1000)).find((r) => r.id === s.enrolmentId)).toBeUndefined();
  await setEnrolmentStatus(s.enrolmentId, 'ENROLLED', null, me);
  expect((await listReceivables(1000)).find((r) => r.id === s.enrolmentId)).toBeTruthy();
});

test('a student who paid more than the agreed fee shows under refunds due', async () => {
  const me = await owner();
  const s = await enrolledStudent('Receivables Overpaid', 12000);
  await recordFeePayment(s.enrolmentId, { kind: 'ADVANCE', amount: 5000, method: 'UPI', paidOn: today }, me);
  await updateEnrolmentTerms(s.enrolmentId, { feeAgreed: 4000, discount: 0, notes: 'Short course instead' }, me);
  expect((await getEnrolment(s.enrolmentId))!.money).toMatchObject({ value: 4000, received: 5000, balance: -1000 });

  const due = (await listRefundsDue(1000)).find((r) => r.id === s.enrolmentId);
  expect(due).toMatchObject({ kind: 'ENROLMENT', reason: 'ACADEMY_FEE', refundDue: 1000 });
  expect((await listReceivables(1000)).find((r) => r.id === s.enrolmentId)).toBeUndefined();
});

test('a payment cannot be voided while a refund of it stands', async () => {
  const me = await owner();
  const { bookingId } = await confirmedBooking(dayFor(47), 40000, 'Void Order Client');
  const advance = await recordPayment({ bookingId, kind: 'ADVANCE', amount: 10000, method: 'UPI', paidOn: today }, me);
  const refund = await recordPayment({ bookingId, kind: 'REFUND', amount: 4000, method: 'UPI', paidOn: today }, me);

  await expect(voidPayment(advance.id, 'Entered on the wrong booking', me)).rejects.toThrow(/Void the refund first/);
  expect((await getContractMoney('BOOKING', bookingId))!.received).toBe(6000);

  // Voiding a refund is always allowed; then the receipt can go too, and nothing goes below zero.
  await voidPayment(refund.id, 'Refund not actually sent', me);
  await voidPayment(advance.id, 'Entered on the wrong booking', me);
  expect((await getContractMoney('BOOKING', bookingId))!.received).toBe(0);

  // A second receipt that still covers the refund can be voided.
  const a1 = await recordPayment({ bookingId, kind: 'ADVANCE', amount: 10000, method: 'UPI', paidOn: today }, me);
  const a2 = await recordPayment({ bookingId, kind: 'PARTIAL', amount: 5000, method: 'CASH', paidOn: today }, me);
  await recordPayment({ bookingId, kind: 'REFUND', amount: 3000, method: 'UPI', paidOn: today }, me);
  await voidPayment(a2.id, 'Duplicate', me);
  expect((await getContractMoney('BOOKING', bookingId))!.received).toBe(7000);
  await expect(voidPayment(a1.id, 'Wrong', me)).rejects.toThrow(/Void the refund first/);
});
