import { expect, test } from '@playwright/test';
import { renderToStaticMarkup } from 'react-dom/server';
import { loadSettings, updatePolicies, updateSettings, type PolicyPatch, type StudioSettings } from '@/lib/server/domain/settings';
import { formatDate, todayISO } from '@/lib/format';
import PoliciesPage from '@/app/(site)/policies/page';

// Settings → Policies & charges: the version goes up only when something a client agrees to
// changes, tiers are stored in order, and the public /policies page is built from what is saved.
// The studio's original policies are put back afterwards for the other test files.

test.describe.configure({ mode: 'serial' });

const patchOf = (s: StudioSettings): PolicyPatch => ({
  legalName: s.legalName,
  grievanceContact: s.grievanceContact,
  overtimeRate: s.overtimeRate,
  overtimeIncrementMinutes: s.overtimeIncrementMinutes,
  overtimeGraceMinutes: s.overtimeGraceMinutes,
  earlyStartBefore: s.earlyStartBefore,
  earlyStartFee: s.earlyStartFee,
  advancePercent: s.advancePercent,
  advanceRefundable: s.advanceRefundable,
  cancellationTiers: s.cancellationTiers,
  rescheduleFreeUntilDays: s.rescheduleFreeUntilDays,
  rescheduleFee: s.rescheduleFee,
  rescheduleMaxCount: s.rescheduleMaxCount,
  rescheduleWindowMonths: s.rescheduleWindowMonths,
  balanceDueDaysBefore: s.balanceDueDaysBefore,
  quoteValidityDays: s.quoteValidityDays,
  holdDays: s.holdDays,
  travelPolicy: s.travelPolicy,
  trialPolicy: s.trialPolicy,
  policyNotes: s.policyNotes,
});

let original: PolicyPatch;
let originalShowPrices: boolean;

test.beforeAll(async () => {
  const s = await loadSettings();
  original = patchOf(s);
  originalShowPrices = s.showPrices;
});

test.afterAll(async () => {
  await updatePolicies(original);
  await updateSettings({ showPrices: originalShowPrices });
});

test('saving the policies unchanged keeps the version', async () => {
  const before = await loadSettings();
  const res = await updatePolicies(patchOf(before));
  expect(res.versionChanged).toBe(false);
  expect(res.version).toBe(before.policiesVersion);
  expect((await loadSettings()).policiesVersion).toBe(before.policiesVersion);
});

test('changing the cancellation schedule bumps the version, dates it today and stores the tiers in order', async () => {
  const before = await loadSettings();
  const res = await updatePolicies({
    ...patchOf(before),
    cancellationTiers: [
      { minDays: 0, chargePercent: 100 },
      { minDays: 90, chargePercent: 0 },
      { minDays: 30, chargePercent: 50 },
    ],
  });
  expect(res.versionChanged).toBe(true);
  expect(res.version).toBe(before.policiesVersion + 1);
  const after = await loadSettings();
  expect(after.policiesVersion).toBe(before.policiesVersion + 1);
  expect(after.policiesUpdatedOn).toBe(todayISO());
  expect(after.cancellationTiers).toEqual([
    { minDays: 90, chargePercent: 0 },
    { minDays: 30, chargePercent: 50 },
    { minDays: 0, chargePercent: 100 },
  ]);
});

test('the grievance contact is not part of what clients agree to, so it keeps the version', async () => {
  const before = await loadSettings();
  const res = await updatePolicies({ ...patchOf(before), grievanceContact: 'Grievance officer (test), grievance@example.test' });
  expect(res.versionChanged).toBe(false);
  const after = await loadSettings();
  expect(after.grievanceContact).toBe('Grievance officer (test), grievance@example.test');
  expect(after.policiesVersion).toBe(before.policiesVersion);
});

test('/policies is built from the saved settings', async () => {
  await updateSettings({ showPrices: true });
  const before = await loadSettings();
  await updatePolicies({
    ...patchOf(before),
    overtimeRate: 2345,
    overtimeIncrementMinutes: 30,
    advancePercent: 25,
    advanceRefundable: false,
    rescheduleFee: 1750,
    rescheduleFreeUntilDays: 45,
    trialPolicy: 'Trials are booked separately (test wording).',
    cancellationTiers: [
      { minDays: 60, chargePercent: 0 },
      { minDays: 30, chargePercent: 50 },
      { minDays: 0, chargePercent: 100 },
    ],
  });
  let html = renderToStaticMarkup(await PoliciesPage());
  expect(html).toContain('₹2,345 per artist per hour');
  expect(html).toContain('advance of 25%');
  expect(html).toContain('30 to 59 days before the event');
  expect(html).toContain('Less than 30 days before the event');
  expect(html).toContain('₹1,750');
  expect(html).toContain('Trials are booked separately (test wording).');
  expect(html).toContain(formatDate(todayISO(), 'long'));

  // Clearing the rate removes the number: the page defers to the quotation instead.
  await updatePolicies({ ...patchOf(await loadSettings()), overtimeRate: null });
  html = renderToStaticMarkup(await PoliciesPage());
  expect(html).not.toContain('₹2,345');
  expect(html).toContain('rate agreed in your quotation');
});

test('with prices hidden on the website, /policies keeps the rules but leaves out every amount', async () => {
  await updatePolicies({
    ...patchOf(await loadSettings()),
    overtimeRate: 2345,
    earlyStartBefore: '05:00',
    earlyStartFee: 1200,
    rescheduleFee: 1750,
    rescheduleFreeUntilDays: 45,
    advancePercent: 25,
  });
  await updateSettings({ showPrices: false });
  const html = renderToStaticMarkup(await PoliciesPage());
  expect(html).not.toMatch(/₹/);
  expect(html).toContain('rate agreed in your quotation');
  expect(html).toContain('early-morning charge, agreed in your quotation');
  expect(html).toContain('free if you tell us at least 45 days before the event. After that, any charge is agreed in your quotation');
  // Percentages are rules, not prices: they stay.
  expect(html).toContain('advance of 25%');
});
