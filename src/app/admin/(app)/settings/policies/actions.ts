'use server';

import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { action } from '@/lib/server/auth/guard';
import { loadSettings, updatePolicies, type PolicyPatch } from '@/lib/server/domain/settings';
import { UserError } from '@/lib/server/errors';
import { audit } from '@/lib/server/security';
import { int, optInt, optMoney, optStr, optTime, bool } from '@/lib/server/validation';
import { validateTiers, type CancellationTier } from '@/lib/policies';

const tiers = z.preprocess(
  (v) => {
    if (typeof v !== 'string') return v ?? [];
    try {
      return JSON.parse(v);
    } catch {
      return null;
    }
  },
  z
    .array(
      z.object({
        minDays: z.coerce.number({ error: 'Enter the number of days.' }).int('Days must be a whole number.').min(0, 'Days cannot be negative.').max(730, 'Use 730 days or fewer.'),
        chargePercent: z.coerce.number({ error: 'Enter a percentage.' }).min(0, 'Use 0 to 100.').max(100, 'Use 0 to 100.'),
      }),
      { error: 'The cancellation schedule could not be read. Reload the page and try again.' },
    )
    .max(8, 'Use at most 8 rows.'),
);

const schema = z
  .object({
    legalName: optStr(200),
    grievanceContact: optStr(300),
    overtimeRate: optMoney,
    overtimeIncrementMinutes: z.coerce.number().refine((n) => [15, 30, 60].includes(n), 'Choose 15, 30 or 60 minutes.'),
    overtimeGraceMinutes: int('Grace period', 0, 120),
    earlyStartBefore: optTime,
    earlyStartFee: optMoney,
    advancePercent: int('Advance', 0, 100),
    advanceRefundable: bool,
    cancellationTiers: tiers,
    rescheduleFreeUntilDays: optInt(0, 730),
    rescheduleFee: optMoney,
    rescheduleMaxCount: optInt(0, 10),
    rescheduleWindowMonths: optInt(1, 36),
    balanceDueDaysBefore: optInt(0, 90),
    quoteValidityDays: optInt(1, 365),
    holdDays: optInt(1, 60),
    travelPolicy: optStr(2000),
    trialPolicy: optStr(2000),
    policyNotes: optStr(4000),
  })
  .superRefine((v, ctx) => {
    if (v.earlyStartFee !== null && !v.earlyStartBefore) {
      ctx.addIssue({ code: 'custom', path: ['earlyStartBefore'], message: 'Set the time the early-morning charge applies before.' });
    }
    if (v.rescheduleFreeUntilDays !== null && (v.rescheduleFee === null || v.rescheduleFee === 0)) {
      ctx.addIssue({ code: 'custom', path: ['rescheduleFee'], message: 'Set the date-change fee, or leave the free period blank.' });
    }
  });

const LABELS: Record<keyof PolicyPatch, string> = {
  legalName: 'business name',
  grievanceContact: 'grievance contact',
  overtimeRate: 'overtime rate',
  overtimeIncrementMinutes: 'overtime blocks',
  overtimeGraceMinutes: 'grace period',
  earlyStartBefore: 'early-morning time',
  earlyStartFee: 'early-morning charge',
  advancePercent: 'advance %',
  advanceRefundable: 'advance refundable',
  cancellationTiers: 'cancellation schedule',
  rescheduleFreeUntilDays: 'free date-change period',
  rescheduleFee: 'date-change fee',
  rescheduleMaxCount: 'date changes allowed',
  rescheduleWindowMonths: 'new-date window',
  balanceDueDaysBefore: 'balance due',
  quoteValidityDays: 'quotation validity',
  holdDays: 'tentative hold',
  travelPolicy: 'travel policy',
  trialPolicy: 'trial policy',
  policyNotes: 'additional terms',
};

export const savePoliciesAction = action('settings.manage', schema, async (input, user) => {
  const tierError = validateTiers(input.cancellationTiers as CancellationTier[]);
  if (tierError) throw new UserError(tierError, { cancellationTiers: tierError });

  const before = await loadSettings();
  const patch: PolicyPatch = { ...input, cancellationTiers: input.cancellationTiers as CancellationTier[] };
  const res = await updatePolicies(patch);
  const after = await loadSettings();

  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const k of Object.keys(LABELS) as (keyof PolicyPatch)[]) {
    const a = JSON.stringify(before[k] ?? null);
    const b = JSON.stringify(after[k] ?? null);
    if (a !== b) changes[k] = { from: before[k] ?? null, to: after[k] ?? null };
  }
  if (Object.keys(changes).length) {
    await audit(
      user,
      'update',
      'settings',
      before.id,
      `Changed policies${res.versionChanged ? ` (now version ${res.version})` : ''}: ${Object.keys(changes).map((k) => LABELS[k as keyof PolicyPatch]).join(', ')}`,
      changes,
    );
  }
  // Policies appear on the public policy, terms, service and booking pages.
  revalidatePath('/', 'layout');
  return { changed: Object.keys(changes).length, version: res.version, versionChanged: res.versionChanged };
});
