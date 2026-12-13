import { expect, test } from '@playwright/test';
import { createBooking, setBookingStatus } from '@/lib/server/domain/bookings';
import { getContractMoney, recordPayment, saveExpense, voidPayment } from '@/lib/server/domain/finance';
import { financeSummary } from '@/lib/server/domain/reports';
import { customerMoney } from '@/lib/server/domain/customers';
import { addDays, todayISO } from '@/lib/format';
import { dayFor, newCustomer, owner } from '../support/fixtures';

// Scenarios 9 (advance), 10 (balance), 11 (expenses), 12 (profit per job) and 17 (reports update).
// Booked value and cash received are separate numbers everywhere: one never stands in for the other.

test.describe.configure({ mode: 'serial' });

const eventDate = dayFor(4);
const monthOf = (d: string) => ({ from: `${d.slice(0, 7)}-01`, to: addDays(`${addDays(`${d.slice(0, 7)}-28`, 4).slice(0, 7)}-01`, -1) });
let bookingId = '';
let customerId = '';
let before: Awaited<ReturnType<typeof financeSummary>>;
let beforeEventMonth: Awaited<ReturnType<typeof financeSummary>>;

test('9. an advance on an unconfirmed booking counts as cash, not as booked value', async () => {
  const me = await owner();
  const today = todayISO();
  before = await financeSummary(today, today);
  const m = monthOf(eventDate);
  beforeEventMonth = await financeSummary(m.from, m.to);

  const c = await newCustomer('Money Client', me);
  customerId = c.id;
  const b = await createBooking(
    { customerId: c.id, title: 'Reception makeup', eventDate, startTime: '17:00', endTime: '19:00', peopleCount: 1, quotedAmount: 52000, discountAmount: 2000, status: 'AWAITING_ADVANCE', assignees: [] },
    me,
  );
  bookingId = b.id;

  const advance = await recordPayment({ bookingId, kind: 'ADVANCE', amount: 15000, method: 'UPI', paidOn: today, transactionRef: 'UPI-TEST-1' }, me);
  expect(advance.receiptNumber).toMatch(/^KP-R\d{2}-\d{4}$/);

  const money = (await getContractMoney('BOOKING', bookingId))!;
  expect(money.value).toBe(50000); // quote 52,000 less 2,000 discount
  expect(money.received).toBe(15000);
  expect(money.balance).toBe(35000);
  expect(money.paymentStatus).toBe('PARTIAL');
  expect(money.isCommitted).toBe(false);

  const m2 = await financeSummary(m.from, m.to);
  expect(m2.bookedValue).toBe(beforeEventMonth.bookedValue); // not confirmed yet, so not booked value
  const t2 = await financeSummary(today, today);
  expect(t2.cashIn - before.cashIn).toBe(15000);
});

test('payments cannot be dated in the future or be zero', async () => {
  const me = await owner();
  await expect(recordPayment({ bookingId, kind: 'PARTIAL', amount: 100, method: 'CASH', paidOn: addDays(todayISO(), 1) }, me)).rejects.toThrow(/future/i);
  await expect(recordPayment({ bookingId, kind: 'PARTIAL', amount: 0, method: 'CASH', paidOn: todayISO() }, me)).rejects.toThrow(/greater than zero/i);
});

test('10. the balance follows payments, refunds and voids exactly', async () => {
  const me = await owner();
  const today = todayISO();
  await setBookingStatus(bookingId, 'CONFIRMED', null, me);
  const m = monthOf(eventDate);
  expect((await financeSummary(m.from, m.to)).bookedValue - beforeEventMonth.bookedValue).toBe(50000);

  await recordPayment({ bookingId, kind: 'FINAL', amount: 35000, method: 'BANK_TRANSFER', paidOn: today }, me);
  let money = (await getContractMoney('BOOKING', bookingId))!;
  expect([money.received, money.balance, money.paymentStatus]).toEqual([50000, 0, 'PAID']);

  const refund = await recordPayment({ bookingId, kind: 'REFUND', amount: 5000, method: 'UPI', paidOn: today, notes: 'One person fewer' }, me);
  money = (await getContractMoney('BOOKING', bookingId))!;
  expect([money.received, money.balance, money.paymentStatus]).toEqual([45000, 5000, 'PARTIAL']);

  await voidPayment(refund.id, 'Entered by mistake', me);
  money = (await getContractMoney('BOOKING', bookingId))!;
  expect([money.received, money.balance, money.paymentStatus]).toEqual([50000, 0, 'PAID']);

  await recordPayment({ bookingId, kind: 'ADDITIONAL', amount: 1500.5, method: 'CASH', paidOn: today }, me);
  money = (await getContractMoney('BOOKING', bookingId))!;
  expect(money.received).toBe(51500.5);
  expect(money.balance).toBe(-1500.5);
  expect(money.paymentStatus).toBe('OVERPAID');

  const cm = await customerMoney(customerId);
  expect(cm.committedValue).toBe(50000);
  expect(cm.received).toBe(51500.5);
});

test('11–12. expenses on a job reduce its profit; profit is cash received minus costs', async () => {
  const me = await owner();
  const today = todayISO();
  await saveExpense(null, { title: 'Hotel for the reception', category: 'ACCOMMODATION', amount: 4200, expenseDate: today, bookingId }, me);
  await saveExpense(null, { title: 'Lashes and pins', category: 'MAKEUP_PRODUCTS', amount: 799.5, expenseDate: today, bookingId }, me);
  await expect(saveExpense(null, { title: 'Nothing', category: 'MISCELLANEOUS', amount: 0, expenseDate: today }, me)).rejects.toThrow();

  const money = (await getContractMoney('BOOKING', bookingId))!;
  expect(money.expenses).toBe(4999.5);
  expect(money.profit).toBe(51500.5 - 4999.5);
});

test('17. the finance summary reflects every change, and net = cash − expenses', async () => {
  const today = todayISO();
  const after = await financeSummary(today, today);
  // 15,000 + 35,000 + 1,500.50 received; the 5,000 refund was voided.
  expect(after.cashIn - before.cashIn).toBe(51500.5);
  expect(after.refunds - before.refunds).toBe(0);
  expect(after.expenses - before.expenses).toBe(4999.5);
  expect(after.net).toBe(Math.round((after.cashIn - after.expenses) * 100) / 100);
  expect(after.paymentCount - before.paymentCount).toBe(3);
});
