// Quotations: the written price a client receives before their date is reserved. Pure helpers
// shared by the admin, the client's quotation page and the tests (no database access).
//
// The document is stored with the quotation (quotations.doc) on the day it is made, so the client
// always sees exactly what was sent. Editing the booking later never changes it: the team makes a
// new quotation instead, and the newest one that was not withdrawn is the current one.

import { addDays, formatDate, money, roundMoney } from './format';
import type { StudioPolicies } from './policies';
import { earlyStartText, overtimeSummary } from '@/components/site/policy-text';
import { SITE_URL } from '@/components/site/lib';

export interface QuotationLine {
  description: string;
  /** A second, smaller line under the description (session, people). */
  detail: string | null;
  quantity: number;
  unitPrice: number;
  amount: number;
}

export interface QuotationSession {
  date: string;
  start: string | null;
  end: string | null;
  title: string;
  place: string | null;
  people: number;
}

export interface QuotationDoc {
  version: 1;
  number: string;
  kind: 'BOOKING' | 'PROJECT';
  /** The booking or project reference. */
  reference: string;
  issuedOn: string;
  validUntil: string | null;
  studio: {
    name: string;
    legalName: string | null;
    address: string | null;
    phone: string | null;
    email: string | null;
    gstNumber: string | null;
    website: string;
  };
  client: { name: string };
  title: string;
  sessions: QuotationSession[];
  lines: QuotationLine[];
  subtotal: number;
  discount: number;
  total: number;
  /** Asked for to reserve the date; 0 when no advance is needed. */
  advance: number;
  /** Payments already recorded when the quotation was made. Shown apart from the price, never mixed into it. */
  receivedSoFar: number;
  /** The studio's own words for this client (what the policies leave to the quotation). */
  note: string | null;
  terms: string[];
  policiesUrl: string;
  /** What the price depends on; a different fingerprint means the booking changed since. */
  fingerprint: string;
}

export type QuotationState = 'CURRENT' | 'EXPIRED' | 'REPLACED' | 'WITHDRAWN' | 'ACCEPTED' | 'CLOSED';

export const QUOTATION_STATE_LABELS: Record<QuotationState, string> = {
  CURRENT: 'Current',
  EXPIRED: 'Expired',
  REPLACED: 'Replaced',
  WITHDRAWN: 'Withdrawn',
  ACCEPTED: 'Booking confirmed',
  CLOSED: 'Booking cancelled',
};

export const QUOTATION_STATE_TONES: Record<QuotationState, 'success' | 'warning' | 'neutral' | 'danger' | 'info'> = {
  CURRENT: 'info',
  EXPIRED: 'warning',
  REPLACED: 'neutral',
  WITHDRAWN: 'neutral',
  ACCEPTED: 'success',
  CLOSED: 'danger',
};

export const SENT_VIA_LABELS = {
  WHATSAPP_API: 'Sent on WhatsApp',
  WHATSAPP_LINK: 'Opened in WhatsApp to send',
  OTHER: 'Marked as sent',
} as const;
export type QuotationSentVia = keyof typeof SENT_VIA_LABELS;

/**
 * Where a quotation stands. Withdrawn and cancelled come first (nothing on it applies any more),
 * then replaced (a newer one exists), then confirmed (the client went ahead), then expiry.
 */
export function quotationState(
  q: { validUntil: string | null; withdrawnAt: string | null; isLatest: boolean },
  contract: { committed: boolean; cancelled: boolean; gone: boolean },
  today: string,
): QuotationState {
  if (q.withdrawnAt) return 'WITHDRAWN';
  if (contract.cancelled || contract.gone) return 'CLOSED';
  if (!q.isLatest) return 'REPLACED';
  if (contract.committed) return 'ACCEPTED';
  if (q.validUntil && q.validUntil < today) return 'EXPIRED';
  return 'CURRENT';
}

/** The short status shown next to a booking or project: its newest quotation. */
export function quotationBadge(latest: { state: QuotationState; sentAt: string | null }, stale: boolean): { label: string; tone: (typeof QUOTATION_STATE_TONES)[QuotationState] } {
  if (stale) return { label: 'Out of date', tone: 'warning' };
  if (latest.state === 'CURRENT' && !latest.sentAt) return { label: 'Not sent yet', tone: 'neutral' };
  return { label: latest.state === 'CURRENT' ? 'Sent' : QUOTATION_STATE_LABELS[latest.state], tone: QUOTATION_STATE_TONES[latest.state] };
}

/** States in which the client may still act on the quotation (send it, accept it). */
export const LIVE_STATES: QuotationState[] = ['CURRENT', 'EXPIRED', 'ACCEPTED'];

export const TOKEN_RE = /^[A-Za-z0-9_-]{32,64}$/;

export function quotationPath(token: string): string {
  return `/quote/${token}`;
}

export function quotationUrl(token: string): string {
  return `${SITE_URL}${quotationPath(token)}`;
}

/** The number on a quotation: the booking or project reference and the revision. */
export function quotationNumber(reference: string, revision: number): string {
  return `${reference}-Q${revision}`;
}

/** The default advance: the studio's advance percentage of the total, in whole rupees. */
export function defaultAdvance(total: number, advancePercent: number): number {
  if (!(total > 0) || !(advancePercent > 0)) return 0;
  return Math.min(total, Math.round((total * advancePercent) / 100));
}

/**
 * The default last day the price holds: the studio's validity period from today, never past the
 * first session. null when the studio has not set a validity period.
 */
export function defaultValidUntil(today: string, validityDays: number | null, firstDate: string | null): string | null {
  if (validityDays === null) return null;
  const until = addDays(today, validityDays);
  return firstDate && firstDate < until ? (firstDate < today ? today : firstDate) : until;
}

/**
 * The terms printed on the quotation, built only from what the studio has set in Settings →
 * Policies & charges and from this quotation's own amounts. Stored with the quotation.
 */
export function quotationTerms(a: {
  total: number;
  advance: number;
  validUntil: string | null;
  firstDate: string | null;
  issuedOn: string;
  policy: StudioPolicies;
}): string[] {
  const out: string[] = [];
  const balance = roundMoney(a.total - a.advance);
  out.push(
    a.advance > 0
      ? `Your date is reserved once you accept this quotation and the advance of ${money(a.advance)} is received. Until then the date is not held for you.`
      : 'Your date is reserved once you accept this quotation. Until then the date is not held for you.',
  );
  if (a.advance > 0) {
    out.push(
      a.policy.advanceRefundable
        ? 'The advance counts towards the total. If you cancel, it is treated in line with our cancellation policy.'
        : 'The advance is not refundable, because it holds the date for you. It counts towards the total.',
    );
  }
  if (balance > 0 && a.policy.balanceDueDaysBefore !== null && a.firstDate) {
    const due = addDays(a.firstDate, -a.policy.balanceDueDaysBefore);
    out.push(
      a.policy.balanceDueDaysBefore === 0
        ? `The balance of ${money(balance)} is due on the day, before we begin.`
        : due < a.issuedOn
          ? `The balance of ${money(balance)} is due before the event.`
          : `The balance of ${money(balance)} is due by ${formatDate(due, 'long')}.`,
    );
  }
  if (a.validUntil) out.push(`This price holds until ${formatDate(a.validUntil, 'long')}. After that we may need to check availability and the price again.`);
  const overtime = overtimeSummary(a.policy);
  if (overtime) out.push(overtime);
  const early = earlyStartText(a.policy);
  if (early) out.push(early);
  if (a.policy.travelPolicy?.trim()) out.push(a.policy.travelPolicy.trim());
  if (a.policy.trialPolicy?.trim()) out.push(a.policy.trialPolicy.trim());
  return out;
}

/** A short, stable hash of what the price depends on (FNV-1a, 32 bit). */
export function priceFingerprint(parts: { sessions: QuotationSession[]; lines: QuotationLine[]; discount: number; total: number }): string {
  const text = JSON.stringify([
    parts.sessions.map((s) => [s.date, s.start, s.end, s.title, s.place, s.people]),
    parts.lines.map((l) => [l.description, l.detail, l.quantity, l.unitPrice]),
    parts.discount,
    parts.total,
  ]);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** The client's WhatsApp message to accept a quotation. */
export function acceptMessage(doc: Pick<QuotationDoc, 'number' | 'sessions' | 'advance'>): string {
  const first = doc.sessions[0]?.date;
  return `Hello, I would like to go ahead with quotation ${doc.number}${first ? ` for ${formatDate(first, 'long')}` : ''}.${doc.advance > 0 ? ' Please let me know how to pay the advance.' : ''}`;
}
