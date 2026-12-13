// Plain-language wording for the studio's booking policies, built only from what the studio has
// set in Settings → Policies & charges. Anything not set is described as "agreed in your
// quotation" so the website never shows a number or promise the studio did not make.
// Pure functions: shared by /policies, /terms, the booking form and the service pages, and tested.

import { formatTime, money } from '@/lib/format';
import { tierRange, type StudioPolicies } from '@/lib/policies';

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ---- Confirming and paying ------------------------------------------------------

export function advanceText(p: StudioPolicies): string {
  return p.advancePercent > 0
    ? `Your date is reserved once you accept the quotation and pay an advance of ${p.advancePercent}% of the booking value.`
    : 'Your date is reserved once you accept the quotation. Any advance is set out in your quotation.';
}

export function advanceRefundText(p: StudioPolicies): string | null {
  if (p.advancePercent <= 0) return null;
  return p.advanceRefundable
    ? 'The advance counts towards the booking value. If you cancel, it is treated in line with the cancellation schedule below.'
    : 'The advance is not refundable, because it holds the date for you. It counts towards the booking value.';
}

export function balanceText(p: StudioPolicies): string {
  if (p.balanceDueDaysBefore === null) return 'The balance is due as set out in your quotation.';
  if (p.balanceDueDaysBefore === 0) return 'The balance is due on the day of the event, before we begin.';
  return `The balance is due ${plural(p.balanceDueDaysBefore, 'day')} before the event.`;
}

export function quoteValidityText(p: StudioPolicies): string | null {
  if (p.quoteValidityDays === null) return null;
  return `A quotation holds its price for ${plural(p.quoteValidityDays, 'day')}. After that we may need to check availability and the price again.`;
}

export function holdText(p: StudioPolicies): string | null {
  if (p.holdDays === null) return null;
  return `While you arrange the advance, we can pencil your date in for up to ${plural(p.holdDays, 'day')}. A pencilled-in date is not guaranteed: it is reserved only once the advance arrives.`;
}

// ---- Time included and overtime -------------------------------------------------

/** One line for service pages and the booking form, or null when no rate is set. */
export function overtimeSummary(p: StudioPolicies): string | null {
  if (p.overtimeRate === null) return null;
  return `Extra time is charged at ${money(p.overtimeRate)} per artist per hour.`;
}

/** Matches overtimeCharge(): past the grace period, all extra time counts, in whole blocks. */
export function overtimeDetails(p: StudioPolicies): string[] {
  const out = ['Each service and package includes a set amount of artist time, shown on its page and in your quotation.'];
  if (p.overtimeRate === null) {
    out.push('If you need us for longer, extra time is charged at the rate agreed in your quotation.');
  } else {
    out.push(
      `If you need us for longer, extra time is charged at ${money(p.overtimeRate)} per artist per hour, in blocks of ${p.overtimeIncrementMinutes} minutes. Part of a block counts as a full block.`,
    );
    if (p.overtimeGraceMinutes > 0) {
      out.push(`We do not charge for the first ${plural(p.overtimeGraceMinutes, 'minute')} past the booked finish. Beyond that, all the extra time is charged.`);
    }
  }
  out.push(
    'We start at the agreed time. If we are kept waiting, we still try to finish as planned; when that is not possible, the time beyond the booked finish counts as extra time.',
    'Any extra time is added to your booking and to the balance you pay.',
  );
  return out;
}

export function earlyStartText(p: StudioPolicies): string | null {
  if (!p.earlyStartBefore) return null;
  const when = formatTime(p.earlyStartBefore);
  return p.earlyStartFee === null
    ? `Start times before ${when} carry an early-morning charge, agreed in your quotation.`
    : `Start times before ${when} carry an early-morning charge of ${money(p.earlyStartFee)} per artist.`;
}

// ---- Changing your date ---------------------------------------------------------

export function rescheduleTexts(p: StudioPolicies): string[] {
  const out = ['If your date changes, tell us as soon as you can. A new date depends on our availability, and the payments you have made move to the new date.'];
  if (p.rescheduleFee === null)
    out.push(
      p.rescheduleFreeUntilDays !== null
        ? `Changing your date is free if you tell us at least ${plural(p.rescheduleFreeUntilDays, 'day')} before the event. After that, any charge is agreed in your quotation.`
        : 'Any charge for changing your date is agreed in your quotation.',
    );
  else if (p.rescheduleFee === 0) out.push('There is no charge for changing your date.');
  else if (p.rescheduleFreeUntilDays !== null)
    out.push(`Changing your date is free if you tell us at least ${plural(p.rescheduleFreeUntilDays, 'day')} before the event. After that, there is a date-change fee of ${money(p.rescheduleFee)}.`);
  else out.push(`Each change of date has a fee of ${money(p.rescheduleFee)}.`);
  if (p.rescheduleMaxCount === 0) out.push('We are not able to move a booking to a new date.');
  else if (p.rescheduleMaxCount !== null) out.push(`A booking can be moved ${p.rescheduleMaxCount === 1 ? 'once' : `up to ${p.rescheduleMaxCount} times`}.`);
  if (p.rescheduleWindowMonths !== null) out.push(`The new date needs to be within ${plural(p.rescheduleWindowMonths, 'month')} of the original date.`);
  return out;
}

// ---- Cancelling -----------------------------------------------------------------

export interface CancellationRow {
  when: string;
  keep: string;
}

/** The cancellation table, matching cancellationOutcome() for a client cancellation. */
export function cancellationRows(p: StudioPolicies): CancellationRow[] {
  const keepsAdvance = !p.advanceRefundable && p.advancePercent > 0;
  return p.cancellationTiers.map((t) => ({
    when: cap(tierRange(t, p.cancellationTiers)),
    keep:
      t.chargePercent === 0
        ? keepsAdvance
          ? 'The advance is kept. Anything paid beyond it is refunded.'
          : 'Everything you paid is refunded.'
        : t.chargePercent >= 100
          ? 'The full booking value.'
          : `${t.chargePercent}% of the booking value${keepsAdvance ? ', or the advance if that is more' : ''}. Anything paid beyond that is refunded.`,
  }));
}

export function cancellationIntro(p: StudioPolicies): string {
  if (p.cancellationTiers.length) {
    return 'If you cancel, what we keep depends on how close to the event you tell us. We count the days from the day you let us know to the event date.';
  }
  if (!p.advanceRefundable && p.advancePercent > 0) {
    return 'If you cancel, the advance is not refunded. How anything else you have paid is treated is set out in your quotation.';
  }
  return 'If you cancel, how your payments are treated is set out in your quotation.';
}

export const STUDIO_CANCELS_TEXT =
  'If we have to cancel, for example because of illness or an emergency, we tell you straight away and refund everything you have paid for the booking.';

export const NO_SHOW_TEXT =
  'If no one is there to meet us at the agreed time and place, or the booking cannot go ahead once we arrive, it is treated as a no-show and the full booking value applies.';

export const REFUND_TEXT = 'Any refund due is paid back to you, and we give you a receipt for it.';

/** The short "good to know" list on the booking form's review step. */
export function bookingFormNotes(p: StudioPolicies): string[] {
  return [advanceText(p), advanceRefundText(p), overtimeSummary(p), earlyStartText(p)].filter((x): x is string => !!x);
}
