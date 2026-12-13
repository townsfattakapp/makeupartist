import { expect, test } from '@playwright/test';
import { publicPolicies, withoutCourseFees, withoutServicePrices } from '@/lib/public-prices';
import { overtimeSummary, rescheduleTexts, earlyStartText } from '@/components/site/policy-text';
import type { PolicySource } from '@/lib/policies';

// "Prices on the website" off: the website gets copies with no amounts in them. Rules that are
// not prices (percentages, free date changes, time limits) stay.

const SOURCE: PolicySource = {
  policiesVersion: 3,
  policiesUpdatedOn: '2026-12-01',
  advancePercent: 30,
  advanceRefundable: false,
  overtimeRate: 2000,
  overtimeIncrementMinutes: 30,
  overtimeGraceMinutes: 15,
  earlyStartBefore: '05:00',
  earlyStartFee: 1500,
  cancellationTiers: [{ minDays: 30, chargePercent: 50 }],
  rescheduleFreeUntilDays: 30,
  rescheduleFee: 2500,
  rescheduleMaxCount: 1,
  rescheduleWindowMonths: 6,
  balanceDueDaysBefore: 7,
  quoteValidityDays: 10,
  holdDays: 3,
  travelPolicy: null,
  trialPolicy: null,
  policyNotes: null,
};

test('a service loses every amount but keeps its packages and add-ons', () => {
  const s = withoutServicePrices({
    title: 'Bridal',
    priceFrom: 15000,
    priceType: 'STARTING_AT' as const,
    storedPriceFrom: 15000,
    storedPriceType: 'STARTING_AT' as const,
    packages: [{ name: 'Classic', price: 18000 }],
    addons: [{ name: 'Draping', price: 1000 }],
  });
  expect(s).toEqual({
    title: 'Bridal',
    priceFrom: null,
    priceType: 'ON_REQUEST',
    storedPriceFrom: null,
    storedPriceType: 'ON_REQUEST',
    packages: [{ name: 'Classic', price: null }],
    addons: [{ name: 'Draping', price: null }],
  });
  expect(JSON.stringify(s)).not.toMatch(/15000|18000|1000/);
});

test('a course loses its fee and every batch fee', () => {
  expect(withoutCourseFees({ title: 'Basics', fee: 30000, batches: [{ label: 'Jan', fee: 32000 }] })).toEqual({
    title: 'Basics',
    fee: null,
    batches: [{ label: 'Jan', fee: null }],
  });
});

test('policies: shown as set when prices are shown; amounts left out when hidden, rules kept', () => {
  const shown = publicPolicies({ ...SOURCE, showPrices: true });
  expect(overtimeSummary(shown)).toBe('Extra time is charged at ₹2,000 per artist per hour.');

  const hidden = publicPolicies({ ...SOURCE, showPrices: false });
  expect(hidden).toMatchObject({ overtimeRate: null, earlyStartFee: null, rescheduleFee: null, advancePercent: 30, rescheduleFreeUntilDays: 30 });
  expect(overtimeSummary(hidden)).toBeNull();
  expect(earlyStartText(hidden)).toContain('agreed in your quotation');
  const resched = rescheduleTexts(hidden).join(' ');
  expect(resched).toContain('free if you tell us at least 30 days before the event');
  expect(resched).toContain('any charge is agreed in your quotation');
  expect(resched).not.toMatch(/₹/);

  // "No charge" is a promise, not a price: it stays.
  expect(rescheduleTexts(publicPolicies({ ...SOURCE, rescheduleFee: 0, showPrices: false })).join(' ')).toContain('There is no charge for changing your date.');
});
