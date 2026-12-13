// Pure helpers shared by the server (charges, cancellations) and the admin dialogs, so what the
// team sees before saving is exactly what the server records.

import type { CancelledBy } from './constants';
import { money, todayISO } from './format';
import { cancellationOutcome, type CancellationOutcome, type OvertimeCharge, type StudioPolicies } from './policies';

/** "45 min", "1 h", "1 h 20 min" */
export function durationText(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
}

/** One line explaining an overtime calculation, e.g. "40 min over → 2 × 30-min blocks at ₹2,000 per hour → ₹2,000." */
export function describeOvertime(minutes: number, calc: OvertimeCharge | null, policy: StudioPolicies): string {
  if (!calc) return `${durationText(minutes)} over. No overtime rate is set, so enter the amount agreed with the client.`;
  if (calc.amount === 0) return `${durationText(minutes)} over, within the ${policy.overtimeGraceMinutes}-minute grace period: nothing to charge.`;
  return `${durationText(minutes)} over → ${calc.blocks} × ${policy.overtimeIncrementMinutes}-min block${calc.blocks === 1 ? '' : 's'}${
    calc.artists > 1 ? ` × ${calc.artists} artists` : ''
  } at ${money(policy.overtimeRate)} per hour → ${money(calc.amount)}.`;
}

/**
 * The policy result for cancelling a contract. Bookings never confirmed carry no cancellation
 * charge by default: the client had not agreed to the terms yet.
 */
export function cancellationFor(args: {
  value: number;
  received: number;
  eventDate: string;
  by: CancelledBy;
  wasConfirmed: boolean;
  policy: StudioPolicies;
  cancelDate?: string;
}): CancellationOutcome {
  const base = { value: args.value, received: args.received, eventDate: args.eventDate, cancelDate: args.cancelDate ?? todayISO(), policy: args.policy };
  if (!args.wasConfirmed && args.by === 'CLIENT') {
    const o = cancellationOutcome({ ...base, by: 'STUDIO' });
    return { ...o, by: 'CLIENT', explanation: 'The booking was never confirmed, so no cancellation charge applies; anything paid is refunded.' };
  }
  return cancellationOutcome({ ...base, by: args.by });
}
