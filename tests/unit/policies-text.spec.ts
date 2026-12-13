import { expect, test } from '@playwright/test';
import { cancellationOutcome, type StudioPolicies } from '@/lib/policies';
import {
  advanceRefundText,
  advanceText,
  balanceText,
  bookingFormNotes,
  cancellationIntro,
  cancellationRows,
  earlyStartText,
  overtimeDetails,
  overtimeSummary,
  rescheduleTexts,
} from '@/components/site/policy-text';

// The public policy wording is built only from settings. Nothing set means "agreed in your
// quotation", never an invented number; what is set must say what the calculators charge.

const NOTHING_SET: StudioPolicies = {
  version: 1,
  updatedOn: null,
  advancePercent: 0,
  advanceRefundable: false,
  overtimeRate: null,
  overtimeIncrementMinutes: 30,
  overtimeGraceMinutes: 0,
  earlyStartBefore: null,
  earlyStartFee: null,
  cancellationTiers: [],
  rescheduleFreeUntilDays: null,
  rescheduleFee: null,
  rescheduleMaxCount: null,
  rescheduleWindowMonths: null,
  balanceDueDaysBefore: null,
  quoteValidityDays: null,
  holdDays: null,
  travelPolicy: null,
  trialPolicy: null,
  policyNotes: null,
};

const SET: StudioPolicies = {
  ...NOTHING_SET,
  advancePercent: 30,
  overtimeRate: 2000,
  overtimeGraceMinutes: 15,
  earlyStartBefore: '06:00',
  earlyStartFee: 1500,
  cancellationTiers: [
    { minDays: 60, chargePercent: 0 },
    { minDays: 30, chargePercent: 50 },
    { minDays: 0, chargePercent: 100 },
  ],
  rescheduleFreeUntilDays: 30,
  rescheduleFee: 2500,
  rescheduleMaxCount: 1,
  rescheduleWindowMonths: 12,
  balanceDueDaysBefore: 7,
};

test('nothing set: no amounts appear, everything defers to the quotation', () => {
  const all = [
    advanceText(NOTHING_SET),
    advanceRefundText(NOTHING_SET),
    balanceText(NOTHING_SET),
    overtimeSummary(NOTHING_SET),
    ...overtimeDetails(NOTHING_SET),
    earlyStartText(NOTHING_SET),
    ...rescheduleTexts(NOTHING_SET),
    cancellationIntro(NOTHING_SET),
    ...bookingFormNotes(NOTHING_SET),
  ].filter(Boolean) as string[];
  for (const line of all) expect(line).not.toMatch(/₹|\d+%/);
  expect(overtimeSummary(NOTHING_SET)).toBeNull();
  expect(earlyStartText(NOTHING_SET)).toBeNull();
  expect(advanceRefundText(NOTHING_SET)).toBeNull();
  expect(cancellationRows(NOTHING_SET)).toEqual([]);
  expect(balanceText(NOTHING_SET)).toContain('quotation');
  expect(overtimeDetails(NOTHING_SET).join(' ')).toContain('rate agreed in your quotation');
  expect(rescheduleTexts(NOTHING_SET).join(' ')).toContain('agreed in your quotation');
});

test('set values appear exactly as set', () => {
  expect(advanceText(SET)).toContain('30%');
  expect(advanceRefundText(SET)).toContain('not refundable');
  expect(overtimeSummary(SET)).toBe('Extra time is charged at ₹2,000 per artist per hour.');
  expect(overtimeDetails(SET).join(' ')).toContain('blocks of 30 minutes');
  expect(overtimeDetails(SET).join(' ')).toContain('first 15 minutes');
  expect(earlyStartText(SET)).toContain('₹1,500 per artist');
  expect(balanceText(SET)).toBe('The balance is due 7 days before the event.');
  expect(rescheduleTexts(SET).join(' ')).toContain('at least 30 days before the event');
  expect(rescheduleTexts(SET).join(' ')).toContain('moved once');
  expect(bookingFormNotes(SET)).toHaveLength(4);
});

test('the cancellation table has one row per tier, including the last days, and matches the calculator', () => {
  const rows = cancellationRows(SET);
  expect(rows.map((r) => r.when)).toEqual(['60 days or more before the event', '30 to 59 days before the event', 'Less than 30 days before the event']);
  // 60+ days: 0% tier, but a non-refundable 30% advance is kept.
  expect(rows[0].keep).toBe('The advance is kept. Anything paid beyond it is refunded.');
  expect(rows[1].keep).toContain('50% of the booking value, or the advance if that is more');
  expect(rows[2].keep).toBe('The full booking value.');

  // The calculator agrees: 90 days out with 30,000 paid on a 100,000 booking keeps the advance.
  const far = cancellationOutcome({ policy: SET, value: 100_000, received: 30_000, eventDate: '2027-06-01', cancelDate: '2027-03-01', by: 'CLIENT' });
  expect(far.charge).toBe(30_000);
  expect(far.refundDue).toBe(0);
  // 40 days out: 50% tier, more than the advance; the rest of what was paid is refunded.
  const mid = cancellationOutcome({ policy: SET, value: 100_000, received: 60_000, eventDate: '2027-06-01', cancelDate: '2027-04-22', by: 'CLIENT' });
  expect(mid.charge).toBe(50_000);
  expect(mid.refundDue).toBe(10_000);
});

test('a refundable advance changes the wording to match', () => {
  const p = { ...SET, advanceRefundable: true };
  expect(cancellationRows(p)[0].keep).toBe('Everything you paid is refunded.');
  expect(cancellationRows(p)[1].keep).toBe('50% of the booking value. Anything paid beyond that is refunded.');
  expect(advanceRefundText(p)).toContain('cancellation schedule');
});
