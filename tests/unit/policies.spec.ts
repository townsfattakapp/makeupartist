import { expect, test } from '@playwright/test';
import {
  balanceDueDate,
  cancellationOutcome,
  earlyStartCharge,
  holdExpiresOn,
  minutesOver,
  normaliseTiers,
  overtimeCharge,
  policyFor,
  rescheduleOutcome,
  snapshotOf,
  tierRange,
  validateTiers,
  type StudioPolicies,
} from '@/lib/policies';

// Booking policies: overtime beyond the booked time, early-morning starts, cancellations,
// date changes and payment timing. Example values only; the studio sets its own in Settings.

const base: StudioPolicies = {
  version: 3,
  updatedOn: '2026-12-01',
  advancePercent: 30,
  advanceRefundable: false,
  overtimeRate: 2000,
  overtimeIncrementMinutes: 30,
  overtimeGraceMinutes: 15,
  earlyStartBefore: '06:00',
  earlyStartFee: 1500,
  cancellationTiers: normaliseTiers([
    { minDays: 0, chargePercent: 100 },
    { minDays: 60, chargePercent: 0 },
    { minDays: 30, chargePercent: 50 },
  ]),
  rescheduleFreeUntilDays: 30,
  rescheduleFee: 2500,
  rescheduleMaxCount: 1,
  rescheduleWindowMonths: 6,
  balanceDueDaysBefore: 2,
  quoteValidityDays: 7,
  holdDays: 3,
  travelPolicy: null,
  trialPolicy: null,
  policyNotes: null,
};

test.describe('overtime', () => {
  test('nothing is charged within the grace period', () => {
    expect(overtimeCharge(15, base)).toMatchObject({ billableMinutes: 0, amount: 0 });
  });

  test('beyond the grace period, all extra time is charged in whole blocks', () => {
    // 40 minutes over → two 30-minute blocks → one hour at ₹2,000
    expect(overtimeCharge(40, base)).toMatchObject({ minutesOver: 40, blocks: 2, billableMinutes: 60, amount: 2000 });
    // 16 minutes over → one block
    expect(overtimeCharge(16, base)).toMatchObject({ blocks: 1, billableMinutes: 30, amount: 1000 });
  });

  test('is charged per artist', () => {
    expect(overtimeCharge(90, base, 3)!.amount).toBe(9000);
  });

  test('without a rate the team enters the amount', () => {
    expect(overtimeCharge(90, { ...base, overtimeRate: null })).toBeNull();
  });

  test('minutes past the booked finish, including just after midnight', () => {
    expect(minutesOver('22:00', '23:10')).toBe(70);
    expect(minutesOver('23:30', '00:15')).toBe(45);
    expect(minutesOver('14:00', '13:40')).toBe(0);
  });
});

test.describe('early-morning start', () => {
  test('applies before the set time, per artist', () => {
    expect(earlyStartCharge('05:30', base)).toBe(1500);
    expect(earlyStartCharge('05:30:00', base, 2)).toBe(3000);
    expect(earlyStartCharge('06:00', base)).toBeNull();
    expect(earlyStartCharge(null, base)).toBeNull();
    expect(earlyStartCharge('04:00', { ...base, earlyStartFee: null })).toBeNull();
  });
});

test.describe('cancellation', () => {
  const booking = { value: 50000, eventDate: '2027-03-20', policy: base };

  test('far ahead: only the non-refundable advance is kept', () => {
    const o = cancellationOutcome({ ...booking, received: 15000, cancelDate: '2026-12-20', by: 'CLIENT' });
    expect(o.daysBefore).toBe(90);
    expect(o).toMatchObject({ charge: 15000, keptAdvance: 15000, refundDue: 0, stillOwed: 0, policySet: true });
  });

  test('advance paid above the advance percentage is refunded beyond the advance', () => {
    const o = cancellationOutcome({ ...booking, received: 25000, cancelDate: '2026-12-20', by: 'CLIENT' });
    expect(o).toMatchObject({ charge: 15000, refundDue: 10000 });
  });

  test('30–59 days before: half the booking value', () => {
    const o = cancellationOutcome({ ...booking, received: 15000, cancelDate: '2027-02-10', by: 'CLIENT' });
    expect(o.tier).toEqual({ minDays: 30, chargePercent: 50 });
    expect(o).toMatchObject({ charge: 25000, refundDue: 0, stillOwed: 10000 });
  });

  test('inside 30 days: full value', () => {
    const o = cancellationOutcome({ ...booking, received: 50000, cancelDate: '2027-03-19', by: 'CLIENT' });
    expect(o).toMatchObject({ charge: 50000, refundDue: 0, daysBefore: 1 });
  });

  test('refundable advance: far-ahead cancellation refunds everything', () => {
    const o = cancellationOutcome({ ...booking, policy: { ...base, advanceRefundable: true }, received: 15000, cancelDate: '2026-12-20', by: 'CLIENT' });
    expect(o).toMatchObject({ charge: 0, refundDue: 15000 });
  });

  test('studio cancels: everything is refunded', () => {
    const o = cancellationOutcome({ ...booking, received: 20000, cancelDate: '2027-03-19', by: 'STUDIO' });
    expect(o).toMatchObject({ charge: 0, refundDue: 20000 });
  });

  test('no-show: full value', () => {
    const o = cancellationOutcome({ ...booking, received: 15000, cancelDate: '2027-03-20', by: 'NO_SHOW' });
    expect(o).toMatchObject({ charge: 50000, stillOwed: 35000 });
  });

  test('without a schedule only the non-refundable advance is kept', () => {
    const o = cancellationOutcome({ ...booking, policy: { ...base, cancellationTiers: [] }, received: 15000, cancelDate: '2027-03-19', by: 'CLIENT' });
    expect(o).toMatchObject({ charge: 15000, policySet: false });
  });

  test('cancelling after the event date counts as on the day', () => {
    const o = cancellationOutcome({ ...booking, received: 0, cancelDate: '2027-03-25', by: 'CLIENT' });
    expect(o.daysBefore).toBe(0);
    expect(o.charge).toBe(50000);
  });

  test('tier wording', () => {
    expect(tierRange({ minDays: 60, chargePercent: 0 }, base.cancellationTiers)).toBe('60 days or more before the event');
    expect(tierRange({ minDays: 30, chargePercent: 50 }, base.cancellationTiers)).toBe('30 to 59 days before the event');
    expect(tierRange({ minDays: 0, chargePercent: 100 }, base.cancellationTiers)).toBe('less than 30 days before the event');
  });
});

test.describe('cancellation schedule validation', () => {
  test('needs a 0-day row', () => {
    expect(validateTiers([{ minDays: 30, chargePercent: 50 }])).toMatch(/0 days/);
  });
  test('the share kept cannot fall as the event gets closer', () => {
    expect(validateTiers([{ minDays: 30, chargePercent: 80 }, { minDays: 0, chargePercent: 50 }])).toMatch(/not go down/);
  });
  test('rejects duplicates and bad percentages', () => {
    expect(validateTiers([{ minDays: 0, chargePercent: 50 }, { minDays: 0, chargePercent: 60 }])).toMatch(/different/);
    expect(validateTiers([{ minDays: 0, chargePercent: 150 }])).toMatch(/between 0 and 100/);
  });
  test('accepts a sensible schedule and an empty one', () => {
    expect(validateTiers(base.cancellationTiers)).toBeNull();
    expect(validateTiers([])).toBeNull();
  });
});

test.describe('date changes', () => {
  test('free when asked early enough', () => {
    const o = rescheduleOutcome({ eventDate: '2027-03-20', requestDate: '2027-01-01', newDate: '2027-04-10', rescheduleCount: 0, policy: base });
    expect(o).toMatchObject({ free: true, fee: 0, problems: [] });
  });

  test('a fee applies inside the free period', () => {
    const o = rescheduleOutcome({ eventDate: '2027-03-20', requestDate: '2027-03-01', newDate: '2027-04-10', rescheduleCount: 0, policy: base });
    expect(o).toMatchObject({ free: false, fee: 2500 });
  });

  test('flags a second change and a date too far away', () => {
    const o = rescheduleOutcome({ eventDate: '2027-03-20', requestDate: '2027-01-01', newDate: '2027-12-01', rescheduleCount: 1, policy: base });
    expect(o.problems).toHaveLength(2);
  });
});

test.describe('payment timing', () => {
  test('balance due and hold expiry dates', () => {
    expect(balanceDueDate('2027-03-20', base)).toBe('2027-03-18');
    expect(balanceDueDate('2027-03-20', { ...base, balanceDueDaysBefore: null })).toBeNull();
    expect(holdExpiresOn('2026-12-13', base)).toBe('2026-12-16');
  });
});

test.describe('policy snapshots', () => {
  test('a confirmed booking keeps the policies it was confirmed under', () => {
    const snap = JSON.parse(JSON.stringify(snapshotOf(base)));
    const changed: StudioPolicies = { ...base, version: 4, overtimeRate: 3000, cancellationTiers: [{ minDays: 0, chargePercent: 100 }] };
    const p = policyFor(snap, changed);
    expect(p.overtimeRate).toBe(2000);
    expect(p.version).toBe(3);
    expect(p.cancellationTiers).toHaveLength(3);
  });

  test('without a snapshot the current policies apply', () => {
    expect(policyFor(null, base)).toBe(base);
  });

  test('a cleared value in the snapshot stays cleared', () => {
    const p = policyFor({ ...snapshotOf(base), overtimeRate: null }, base);
    expect(p.overtimeRate).toBeNull();
  });
});
