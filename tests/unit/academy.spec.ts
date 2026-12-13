import { expect, test } from '@playwright/test';
import { can, ROLES } from '@/lib/permissions';
import { addDays, weekdayOf } from '@/lib/format';
import { ageOn, batchFee, classDates, classDaysLabel, enrolmentMoney, isMinor, seatsLabel, seatsLeft } from '@/lib/academy';

// Academy rules that need no database: ages, class dates, seats, money and who may do what.

test('age is counted in whole years on the given day', () => {
  expect(ageOn('2008-12-13', '2026-12-13')).toBe(18);
  expect(ageOn('2008-12-14', '2026-12-13')).toBe(17);
  expect(ageOn('2008-02-29', '2026-02-28')).toBe(17);
  expect(ageOn('2008-02-29', '2026-03-01')).toBe(18);
  expect(isMinor('2008-12-14', '2026-12-13')).toBe(true);
  expect(isMinor('2008-12-13', '2026-12-13')).toBe(false);
  expect(isMinor(null, '2026-12-13')).toBe(false);
});

test('class dates follow the chosen weekdays, or every day when none are chosen', () => {
  const start = '2027-01-04'; // a Monday
  expect(weekdayOf(start)).toBe(1);
  expect(classDates({ startDate: start, endDate: addDays(start, 13), classDays: [1, 3] })).toEqual(['2027-01-04', '2027-01-06', '2027-01-11', '2027-01-13']);
  expect(classDates({ startDate: start, endDate: addDays(start, 2), classDays: [] })).toEqual(['2027-01-04', '2027-01-05', '2027-01-06']);
  expect(classDates({ startDate: start, endDate: start, classDays: [0] })).toEqual([]);
  // A long range with every day is capped.
  expect(classDates({ startDate: start, endDate: addDays(start, 3000), classDays: [] })).toHaveLength(400);
});

test('class days read naturally', () => {
  expect(classDaysLabel([1, 2, 3, 4, 5])).toBe('Monday to Friday');
  expect(classDaysLabel([0, 6])).toBe('Saturday and Sunday');
  expect(classDaysLabel([0, 1, 2, 3, 4, 5, 6])).toBe('Every day');
  expect(classDaysLabel([5, 1, 3])).toBe('Mon, Wed, Fri');
  expect(classDaysLabel([])).toBe('');
});

test('seats and fees', () => {
  expect(seatsLeft(10, 3)).toBe(7);
  expect(seatsLeft(2, 5)).toBe(0);
  expect(seatsLabel(1)).toBe('1 seat left');
  expect(seatsLabel(4)).toBe('4 seats left');
  expect(seatsLabel(0)).toBe('Batch full');
  expect(batchFee(20000, null)).toBe(20000);
  expect(batchFee(20000, 18000)).toBe(18000);
  expect(batchFee(null, 0)).toBe(0);
  expect(batchFee(null, null)).toBeNull();
});

test('the fee agreed and the money received stay separate', () => {
  expect(enrolmentMoney(20000, 2000, 5000)).toEqual({ feeAgreed: 20000, discount: 2000, value: 18000, received: 5000, balance: 13000 });
  // Overpaid shows as a negative balance, never a lower fee.
  expect(enrolmentMoney(10000, 0, 12000)).toMatchObject({ value: 10000, balance: -2000 });
  // Not agreed yet: received is still shown, but there is no balance to chase.
  expect(enrolmentMoney(null, 0, 3000)).toEqual({ feeAgreed: null, discount: 0, value: null, received: 3000, balance: null });
  expect(enrolmentMoney(0.1 + 0.2, 0, 0.3).balance).toBe(0);
});

test('academy permissions by role', () => {
  const view = Object.fromEntries(ROLES.map((r) => [r, can(r, 'academy.view')]));
  const manage = Object.fromEntries(ROLES.map((r) => [r, can(r, 'academy.manage')]));
  expect(view).toEqual({ OWNER: true, MANAGER: true, ARTIST: false, ASSISTANT: true, ACCOUNTANT: true });
  expect(manage).toEqual({ OWNER: true, MANAGER: true, ARTIST: false, ASSISTANT: true, ACCOUNTANT: false });
  // Fees follow finance access: assistants work applications but never see amounts.
  expect(can('ASSISTANT', 'finance.view')).toBe(false);
  expect(can('ACCOUNTANT', 'payments.record')).toBe(true);
});
