import { expect, test } from '@playwright/test';
import {
  acceptMessage,
  defaultAdvance,
  defaultValidUntil,
  priceFingerprint,
  quotationBadge,
  quotationNumber,
  quotationState,
  quotationTerms,
  TOKEN_RE,
} from '@/lib/quotation';
import { withoutEmptyOptional } from '@/lib/whatsapp';
import { policiesOf, type PolicySource } from '@/lib/policies';

const base: PolicySource = {
  policiesVersion: 1,
  policiesUpdatedOn: null,
  advancePercent: 30,
  advanceRefundable: false,
  overtimeRate: null,
  overtimeIncrementMinutes: 30,
  overtimeGraceMinutes: 15,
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
const policy = (over: Partial<PolicySource> = {}) => policiesOf({ ...base, ...over });

test('state: withdrawn and cancelled first, then replaced, confirmed, expired', () => {
  const open = { committed: false, cancelled: false, gone: false };
  const q = { validUntil: '2027-01-10', withdrawnAt: null, isLatest: true };
  expect(quotationState(q, open, '2027-01-10')).toBe('CURRENT');
  expect(quotationState(q, open, '2027-01-11')).toBe('EXPIRED');
  expect(quotationState({ ...q, validUntil: null }, open, '2030-01-01')).toBe('CURRENT');
  expect(quotationState({ ...q, isLatest: false }, open, '2027-01-01')).toBe('REPLACED');
  expect(quotationState(q, { ...open, committed: true }, '2027-02-01')).toBe('ACCEPTED');
  expect(quotationState(q, { ...open, cancelled: true }, '2027-01-01')).toBe('CLOSED');
  expect(quotationState(q, { ...open, gone: true }, '2027-01-01')).toBe('CLOSED');
  expect(quotationState({ ...q, withdrawnAt: '2027-01-02T00:00:00Z' }, { ...open, cancelled: true }, '2027-01-01')).toBe('WITHDRAWN');
});

test('defaults: advance in whole rupees, validity capped at the first session', () => {
  expect(defaultAdvance(41000, 30)).toBe(12300);
  expect(defaultAdvance(999, 33)).toBe(330);
  expect(defaultAdvance(41000, 0)).toBe(0);
  expect(defaultValidUntil('2027-01-01', 7, '2027-03-01')).toBe('2027-01-08');
  expect(defaultValidUntil('2027-01-01', 7, '2027-01-04')).toBe('2027-01-04');
  expect(defaultValidUntil('2027-01-01', null, '2027-03-01')).toBeNull();
  expect(quotationNumber('KP-B27-0042', 2)).toBe('KP-B27-0042-Q2');
});

test('terms say the date is not held until the quotation is accepted, and use only set policies', () => {
  const none = quotationTerms({ total: 41000, advance: 0, validUntil: null, firstDate: '2027-02-14', issuedOn: '2027-01-01', policy: policy({ advancePercent: 0 }) });
  expect(none).toEqual(['Your date is reserved once you accept this quotation. Until then the date is not held for you.']);

  const full = quotationTerms({
    total: 41000,
    advance: 12300,
    validUntil: '2027-01-08',
    firstDate: '2027-02-14',
    issuedOn: '2027-01-01',
    policy: policy({ balanceDueDaysBefore: 3, overtimeRate: 2000, travelPolicy: 'Travel within the city is included.' }),
  });
  expect(full[0]).toContain('the advance of ₹12,300 is received');
  expect(full.join(' ')).toContain('not refundable');
  expect(full.join(' ')).toContain('The balance of ₹28,700 is due by Thursday, 11 February 2027.');
  expect(full.join(' ')).toContain('This price holds until Friday, 8 January 2027.');
  expect(full.join(' ')).toContain('₹2,000 per artist per hour');
  expect(full).toContain('Travel within the city is included.');

  const late = quotationTerms({ total: 1000, advance: 300, validUntil: null, firstDate: '2027-01-02', issuedOn: '2027-01-01', policy: policy({ balanceDueDaysBefore: 7 }) });
  expect(late.join(' ')).toContain('The balance of ₹700 is due before the event.');
});

test('the fingerprint follows the price and dates, not the wording around them', () => {
  const parts = {
    sessions: [{ date: '2027-02-14', start: '06:00', end: '09:00', title: 'Bridal', place: 'Chhindwara', people: 1 }],
    lines: [{ description: 'Bridal makeup', detail: null, quantity: 1, unitPrice: 40000, amount: 40000 }],
    discount: 0,
    total: 40000,
  };
  const a = priceFingerprint(parts);
  expect(a).toMatch(/^[0-9a-f]{8}$/);
  expect(priceFingerprint({ ...parts })).toBe(a);
  expect(priceFingerprint({ ...parts, total: 41000 })).not.toBe(a);
  expect(priceFingerprint({ ...parts, sessions: [{ ...parts.sessions[0], date: '2027-02-15' }] })).not.toBe(a);
});

test('the quotation message drops sentences whose optional detail is missing', () => {
  const body =
    'Hi {{customer_name}}, the quotation for {{service}} is {{amount}}. An advance of {{advance_amount}} confirms the date. The price holds until {{valid_until}}. Reference: {{reference}}.\n\nSee the full quotation: {{quotation_link}}';
  const all = { customer_name: 'Priya', service: 'Bridal', amount: '₹1', advance_amount: '₹0.3', valid_until: 'Monday', reference: 'R', quotation_link: 'https://x/q' };
  expect(withoutEmptyOptional(body, all)).toBe(body);
  const quick = withoutEmptyOptional(body, { ...all, valid_until: '', quotation_link: '' });
  expect(quick).toBe('Hi {{customer_name}}, the quotation for {{service}} is {{amount}}. An advance of {{advance_amount}} confirms the date. Reference: {{reference}}.');
  // Required details are never dropped: a missing amount still shows as [amount] for the team to fix.
  expect(withoutEmptyOptional(body, { ...all, amount: '' })).toContain('{{amount}}');
  expect(withoutEmptyOptional(body, { ...all, advance_amount: '' }, ['advance_amount'])).not.toContain('advance');
});

test('badge, token and accept message', () => {
  expect(quotationBadge({ state: 'CURRENT', sentAt: null }, false)).toEqual({ label: 'Not sent yet', tone: 'neutral' });
  expect(quotationBadge({ state: 'CURRENT', sentAt: 'x' }, false).label).toBe('Sent');
  expect(quotationBadge({ state: 'CURRENT', sentAt: 'x' }, true)).toEqual({ label: 'Out of date', tone: 'warning' });
  expect(quotationBadge({ state: 'ACCEPTED', sentAt: 'x' }, false).label).toBe('Booking confirmed');
  expect(TOKEN_RE.test('a'.repeat(32))).toBe(true);
  expect(TOKEN_RE.test('short')).toBe(false);
  expect(TOKEN_RE.test(`${'a'.repeat(32)}/../x`)).toBe(false);
  expect(acceptMessage({ number: 'KP-1-Q1', sessions: [{ date: '2027-02-14', start: null, end: null, title: 'x', place: null, people: 1 }], advance: 100 })).toBe(
    'Hello, I would like to go ahead with quotation KP-1-Q1 for Sunday, 14 February 2027. Please let me know how to pay the advance.',
  );
  expect(acceptMessage({ number: 'KP-1-Q1', sessions: [], advance: 0 })).toBe('Hello, I would like to go ahead with quotation KP-1-Q1.');
});
