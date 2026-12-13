// Studio booking policies and the arithmetic built on them: overtime, early-morning starts,
// cancellations, date changes and payment timing. Pure functions with no database access, so
// the admin, the public policy pages, client messages and the tests all get the same answers.
//
// A booking is governed by the policies in force when it was confirmed (bookings.policy_snapshot);
// use policyFor(snapshot, current) so later policy changes never rewrite an existing agreement.

import { addDays, addMonths, daysBetween, minutesOf, roundMoney } from './format';
import type { CancelledBy } from './constants';

export interface CancellationTier {
  /** Applies when the client cancels at least this many days before the event. */
  minDays: number;
  /** Share of the booking value the studio keeps. */
  chargePercent: number;
}

export interface StudioPolicies {
  version: number;
  updatedOn: string | null;
  advancePercent: number;
  advanceRefundable: boolean;
  /** Per artist, per hour. null: not set, agreed per booking. */
  overtimeRate: number | null;
  overtimeIncrementMinutes: number;
  overtimeGraceMinutes: number;
  /** 'HH:MM'. Start times before this attract the early-start fee. */
  earlyStartBefore: string | null;
  /** Per artist. */
  earlyStartFee: number | null;
  /** Sorted by minDays, largest first. Empty: decided per booking. */
  cancellationTiers: CancellationTier[];
  rescheduleFreeUntilDays: number | null;
  rescheduleFee: number | null;
  rescheduleMaxCount: number | null;
  rescheduleWindowMonths: number | null;
  balanceDueDaysBefore: number | null;
  quoteValidityDays: number | null;
  holdDays: number | null;
  travelPolicy: string | null;
  trialPolicy: string | null;
  policyNotes: string | null;
}

/** The settings fields policies are read from (a subset of StudioSettings). */
export type PolicySource = Omit<StudioPolicies, 'version' | 'updatedOn'> & { policiesVersion: number; policiesUpdatedOn: string | null };

export function policiesOf(s: PolicySource): StudioPolicies {
  return {
    version: s.policiesVersion,
    updatedOn: s.policiesUpdatedOn,
    advancePercent: s.advancePercent,
    advanceRefundable: s.advanceRefundable,
    overtimeRate: s.overtimeRate,
    overtimeIncrementMinutes: s.overtimeIncrementMinutes,
    overtimeGraceMinutes: s.overtimeGraceMinutes,
    earlyStartBefore: s.earlyStartBefore,
    earlyStartFee: s.earlyStartFee,
    cancellationTiers: normaliseTiers(s.cancellationTiers),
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
  };
}

const num = (v: unknown): number | null => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

/**
 * The policies that govern a booking: its snapshot from confirmation if it has one, else the
 * current policies. Unknown or missing snapshot fields fall back to the current value.
 */
export function policyFor(snapshot: unknown, current: StudioPolicies): StudioPolicies {
  if (!snapshot || typeof snapshot !== 'object') return current;
  const s = snapshot as Partial<Record<keyof StudioPolicies, unknown>>;
  const pick = <K extends keyof StudioPolicies>(k: K): StudioPolicies[K] => (k in s ? (s[k] as StudioPolicies[K]) : current[k]);
  return {
    ...current,
    version: num(s.version) ?? current.version,
    updatedOn: pick('updatedOn'),
    advancePercent: num(s.advancePercent) ?? current.advancePercent,
    advanceRefundable: typeof s.advanceRefundable === 'boolean' ? s.advanceRefundable : current.advanceRefundable,
    overtimeRate: 'overtimeRate' in s ? num(s.overtimeRate) : current.overtimeRate,
    overtimeIncrementMinutes: num(s.overtimeIncrementMinutes) ?? current.overtimeIncrementMinutes,
    overtimeGraceMinutes: num(s.overtimeGraceMinutes) ?? current.overtimeGraceMinutes,
    earlyStartBefore: pick('earlyStartBefore'),
    earlyStartFee: 'earlyStartFee' in s ? num(s.earlyStartFee) : current.earlyStartFee,
    cancellationTiers: 'cancellationTiers' in s ? normaliseTiers(s.cancellationTiers) : current.cancellationTiers,
    rescheduleFreeUntilDays: 'rescheduleFreeUntilDays' in s ? num(s.rescheduleFreeUntilDays) : current.rescheduleFreeUntilDays,
    rescheduleFee: 'rescheduleFee' in s ? num(s.rescheduleFee) : current.rescheduleFee,
    rescheduleMaxCount: 'rescheduleMaxCount' in s ? num(s.rescheduleMaxCount) : current.rescheduleMaxCount,
    rescheduleWindowMonths: 'rescheduleWindowMonths' in s ? num(s.rescheduleWindowMonths) : current.rescheduleWindowMonths,
    balanceDueDaysBefore: 'balanceDueDaysBefore' in s ? num(s.balanceDueDaysBefore) : current.balanceDueDaysBefore,
  };
}

/** The snapshot stored on a booking or project when it is confirmed. */
export function snapshotOf(p: StudioPolicies): StudioPolicies {
  return { ...p, cancellationTiers: p.cancellationTiers.map((t) => ({ ...t })) };
}

// ---- Cancellation tiers -------------------------------------------------------

/** Clean, de-duplicated tiers, largest minDays first. Invalid entries are dropped. */
export function normaliseTiers(raw: unknown): CancellationTier[] {
  if (!Array.isArray(raw)) return [];
  const byDays = new Map<number, number>();
  for (const t of raw) {
    if (!t || typeof t !== 'object') continue;
    const minDays = num((t as CancellationTier).minDays);
    const pct = num((t as CancellationTier).chargePercent);
    if (minDays === null || pct === null || minDays < 0 || pct < 0 || pct > 100 || !Number.isInteger(minDays)) continue;
    byDays.set(minDays, pct);
  }
  return [...byDays.entries()].map(([minDays, chargePercent]) => ({ minDays, chargePercent })).sort((a, b) => b.minDays - a.minDays);
}

/** Problems with a tier list the studio typed in, or null when it is usable. */
export function validateTiers(raw: CancellationTier[]): string | null {
  if (!raw.length) return null;
  const days = raw.map((t) => t.minDays);
  if (new Set(days).size !== days.length) return 'Each row needs a different number of days.';
  for (const t of raw) {
    if (!Number.isInteger(t.minDays) || t.minDays < 0) return 'Days must be whole numbers of 0 or more.';
    if (!(t.chargePercent >= 0 && t.chargePercent <= 100)) return 'Each percentage must be between 0 and 100.';
  }
  const tiers = normaliseTiers(raw);
  if (tiers[tiers.length - 1].minDays !== 0) return 'Add a row for 0 days, so late cancellations are covered too.';
  for (let i = 1; i < tiers.length; i++) {
    if (tiers[i].chargePercent < tiers[i - 1].chargePercent) return 'The amount kept should not go down as the event gets closer.';
  }
  return null;
}

// ---- Overtime and early starts -------------------------------------------------

/** Minutes worked past the booked finish. Handles a finish just after midnight. */
export function minutesOver(bookedEnd: string, actualEnd: string): number {
  let diff = minutesOf(actualEnd) - minutesOf(bookedEnd);
  if (diff < -12 * 60) diff += 24 * 60;
  return Math.max(0, diff);
}

export interface OvertimeCharge {
  minutesOver: number;
  /** Minutes charged: whole blocks of overtimeIncrementMinutes. */
  billableMinutes: number;
  blocks: number;
  artists: number;
  amount: number;
}

/**
 * Overtime for `minutes` beyond the booked time. Up to the grace period nothing is charged;
 * beyond it, all the extra time is charged in whole blocks (a part block counts as a full one).
 * Returns null when the studio has not set an overtime rate.
 */
export function overtimeCharge(minutes: number, p: StudioPolicies, artists = 1): OvertimeCharge | null {
  if (p.overtimeRate === null) return null;
  const over = Math.max(0, Math.round(minutes));
  const people = Math.max(1, Math.round(artists));
  if (over <= p.overtimeGraceMinutes) return { minutesOver: over, billableMinutes: 0, blocks: 0, artists: people, amount: 0 };
  const step = p.overtimeIncrementMinutes > 0 ? p.overtimeIncrementMinutes : 30;
  const blocks = Math.ceil(over / step);
  const billableMinutes = blocks * step;
  return { minutesOver: over, billableMinutes, blocks, artists: people, amount: roundMoney((p.overtimeRate * billableMinutes * people) / 60) };
}

export function earlyStartApplies(startTime: string | null | undefined, p: StudioPolicies): boolean {
  if (!startTime || !p.earlyStartBefore || p.earlyStartFee === null) return false;
  return minutesOf(startTime.slice(0, 5)) < minutesOf(p.earlyStartBefore.slice(0, 5));
}

/** The early-start surcharge for a start time, or null when it does not apply. */
export function earlyStartCharge(startTime: string | null | undefined, p: StudioPolicies, artists = 1): number | null {
  if (!earlyStartApplies(startTime, p)) return null;
  return roundMoney(p.earlyStartFee! * Math.max(1, Math.round(artists)));
}

// ---- Cancellation ---------------------------------------------------------------

export interface CancellationOutcome {
  by: CancelledBy;
  /** Whole days from the cancellation to the event; 0 on the day or after. */
  daysBefore: number;
  tier: CancellationTier | null;
  /** What the studio keeps or charges. Never more than the booking value. */
  charge: number;
  /** The part of `charge` that is the non-refundable advance already paid. */
  keptAdvance: number;
  /** Paid minus charge, when positive: to be refunded to the client. */
  refundDue: number;
  /** Charge minus paid, when positive: still owed by the client. */
  stillOwed: number;
  /** False when the studio has no cancellation schedule, so the charge is the team's decision. */
  policySet: boolean;
  /** One plain sentence explaining the result. */
  explanation: string;
}

export function cancellationOutcome(input: {
  value: number;
  received: number;
  eventDate: string;
  cancelDate: string;
  by: CancelledBy;
  policy: StudioPolicies;
}): CancellationOutcome {
  const { value, received, policy: p, by } = input;
  const daysBefore = Math.max(0, daysBetween(input.cancelDate, input.eventDate));
  const paid = Math.max(0, roundMoney(received));
  const finish = (charge: number, keptAdvance: number, tier: CancellationTier | null, policySet: boolean, explanation: string): CancellationOutcome => {
    const c = roundMoney(Math.min(Math.max(0, value), Math.max(0, charge)));
    return {
      by,
      daysBefore,
      tier,
      charge: c,
      keptAdvance: roundMoney(Math.min(keptAdvance, c)),
      refundDue: roundMoney(Math.max(0, paid - c)),
      stillOwed: roundMoney(Math.max(0, c - paid)),
      policySet,
      explanation,
    };
  };

  if (by === 'STUDIO') {
    return finish(0, 0, null, true, 'The studio cancelled, so everything the client paid is refunded.');
  }
  if (by === 'NO_SHOW') {
    return finish(value, 0, null, true, 'The client did not show up or cancelled on the day, so the full booking value applies.');
  }

  const advance = p.advanceRefundable ? 0 : Math.min(paid, roundMoney((Math.max(0, value) * p.advancePercent) / 100));
  const tier = p.cancellationTiers.find((t) => daysBefore >= t.minDays) ?? null;
  const tierCharge = tier ? roundMoney((Math.max(0, value) * tier.chargePercent) / 100) : 0;
  const policySet = p.cancellationTiers.length > 0;
  const charge = Math.max(tierCharge, advance);

  let explanation: string;
  if (!policySet) {
    explanation = advance > 0
      ? 'No cancellation schedule is set. The advance is non-refundable, so it is kept; anything else is the team’s decision.'
      : 'No cancellation schedule is set, so the amount kept is the team’s decision.';
  } else {
    const when = daysBefore === 0 ? 'on the day of the event' : `${daysBefore} day${daysBefore === 1 ? '' : 's'} before the event`;
    explanation = `Cancelled ${when}: the policy keeps ${tier!.chargePercent}% of the booking value (${tierRange(tier!, p.cancellationTiers)}).`;
    if (advance > tierCharge) explanation += ' The non-refundable advance is more than that, so the advance is kept.';
  }
  return finish(charge, advance, tier, policySet, explanation);
}

/** "30 to 59 days before", "60 or more days before", "less than 30 days before". */
export function tierRange(tier: CancellationTier, tiers: CancellationTier[]): string {
  const sorted = normaliseTiers(tiers);
  const i = sorted.findIndex((t) => t.minDays === tier.minDays);
  const above = i > 0 ? sorted[i - 1].minDays : null;
  const d = (n: number) => `${n} day${n === 1 ? '' : 's'}`;
  if (above === null) return tier.minDays === 0 ? 'any time before the event' : `${d(tier.minDays)} or more before the event`;
  if (tier.minDays === 0) return `less than ${d(above)} before the event`;
  return `${tier.minDays} to ${d(above - 1)} before the event`;
}

// ---- Date changes ------------------------------------------------------------------

export interface RescheduleOutcome {
  daysBefore: number;
  fee: number;
  free: boolean;
  /** Policy limits the new date breaks. The team may still go ahead. */
  problems: string[];
}

export function rescheduleOutcome(input: {
  eventDate: string;
  requestDate: string;
  newDate: string;
  rescheduleCount: number;
  policy: StudioPolicies;
}): RescheduleOutcome {
  const p = input.policy;
  const daysBefore = Math.max(0, daysBetween(input.requestDate, input.eventDate));
  const problems: string[] = [];
  if (p.rescheduleMaxCount !== null && input.rescheduleCount >= p.rescheduleMaxCount) {
    problems.push(
      p.rescheduleMaxCount === 0
        ? 'The policy does not allow date changes.'
        : `This booking has already been moved ${input.rescheduleCount} time${input.rescheduleCount === 1 ? '' : 's'}; the policy allows ${p.rescheduleMaxCount}.`,
    );
  }
  if (p.rescheduleWindowMonths !== null && input.newDate > addMonths(input.eventDate, p.rescheduleWindowMonths)) {
    problems.push(`The new date should be within ${p.rescheduleWindowMonths} month${p.rescheduleWindowMonths === 1 ? '' : 's'} of the original date.`);
  }
  const free = p.rescheduleFee === null || p.rescheduleFee === 0 || (p.rescheduleFreeUntilDays !== null && daysBefore >= p.rescheduleFreeUntilDays);
  return { daysBefore, fee: free ? 0 : roundMoney(p.rescheduleFee!), free, problems };
}

// ---- Payment timing ----------------------------------------------------------------

/** When the balance is due, or null when the quotation decides. */
export function balanceDueDate(eventDate: string, p: StudioPolicies): string | null {
  return p.balanceDueDaysBefore === null ? null : addDays(eventDate, -p.balanceDueDaysBefore);
}

/** The last day a tentative hold (awaiting the advance) is kept, or null when there is no limit. */
export function holdExpiresOn(heldOn: string, p: StudioPolicies): string | null {
  return p.holdDays === null ? null : addDays(heldOn, p.holdDays);
}

/** The last day a quotation can be accepted at the quoted price, or null when there is no limit. */
export function quoteValidUntil(sentOn: string, p: StudioPolicies): string | null {
  return p.quoteValidityDays === null ? null : addDays(sentOn, p.quoteValidityDays);
}
