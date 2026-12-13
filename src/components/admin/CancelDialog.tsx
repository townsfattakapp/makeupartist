'use client';

import * as React from 'react';
import { CANCELLED_BY, PAYMENT_METHODS, options, type CancelledBy, type PaymentMethod } from '@/lib/constants';
import { cancellationFor } from '@/lib/charges';
import { formatDate, money, roundMoney } from '@/lib/format';
import type { StudioPolicies } from '@/lib/policies';
import type { ActionResult } from '@/lib/action-result';
import { cn } from '@/lib/cn';
import { Button, Checkbox, Field, FormError, Input, MoneyInput, Segmented, Select, Textarea, useAction } from './forms';
import { Dialog } from './overlay';

export interface CancelPayload {
  reason: string;
  by: CancelledBy;
  charge?: number | null;
  overrideNote?: string | null;
  refund?: { method: PaymentMethod; paidOn: string; transactionRef: string | null } | null;
}

export interface CancelReply {
  charge: number;
  refundDue: number;
  stillOwed: number;
  refundReceipt: string | null;
  refundTask: boolean;
}

/** Money and policy for the cancellation preview. Leave out when the viewer cannot see money. */
export interface CancelMoney {
  value: number;
  received: number;
  eventDate: string;
  wasConfirmed: boolean;
  policy: StudioPolicies;
}

const BY_OPTIONS: { value: CancelledBy; label: string }[] = [
  { value: 'CLIENT', label: 'Client' },
  { value: 'STUDIO', label: 'Studio' },
  { value: 'NO_SHOW', label: 'No-show' },
];

function successText(noun: string, d: CancelReply | null): string {
  if (!d) return `${noun} was already cancelled.`;
  const parts = [`${noun} cancelled.`, d.charge > 0 ? `${money(d.charge)} kept.` : null];
  if (d.refundReceipt) parts.push(`Refund of ${money(d.refundDue)} recorded (${d.refundReceipt}).`);
  else if (d.refundTask) parts.push(`A task was added to refund ${money(d.refundDue)}.`);
  if (d.stillOwed > 0) parts.push(`${money(d.stillOwed)} is still owed by the client.`);
  return parts.filter(Boolean).join(' ');
}

/**
 * Cancel a booking or a whole project. Shows what the studio's policy keeps and what is due back
 * before anything is saved; the server repeats the same calculation and records the result.
 */
export function CancelDialog({
  open,
  onClose,
  title,
  noun,
  intro,
  money: m,
  today,
  canRecordRefund,
  action,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  /** "Booking", "Project" or "Session", used in messages. */
  noun: string;
  intro: React.ReactNode;
  money: CancelMoney | null;
  today: string;
  canRecordRefund: boolean;
  action: (input: CancelPayload) => Promise<ActionResult<CancelReply | null>>;
}) {
  const [by, setBy] = React.useState<CancelledBy>('CLIENT');
  const [reason, setReason] = React.useState('');
  const [override, setOverride] = React.useState(false);
  const [charge, setCharge] = React.useState('');
  const [note, setNote] = React.useState('');
  const [refundNow, setRefundNow] = React.useState(false);
  const [method, setMethod] = React.useState<PaymentMethod>('UPI');
  const [paidOn, setPaidOn] = React.useState(today);
  const [ref, setRef] = React.useState('');
  const run = useAction(action, { success: (d) => successText(noun, d), onSuccess: onClose });

  const outcome = m ? cancellationFor({ value: m.value, received: m.received, eventDate: m.eventDate, by, wasConfirmed: m.wasConfirmed, policy: m.policy, cancelDate: today }) : null;
  const typed = override && charge.trim() !== '' ? Number(charge) : null;
  const typedValid = typed === null || (Number.isFinite(typed) && typed >= 0 && m !== null && typed <= m.value);
  const kept = outcome ? (typed !== null && typedValid ? roundMoney(typed) : outcome.charge) : 0;
  const refundDue = m ? roundMoney(Math.max(0, m.received - kept)) : 0;
  const stillOwed = m ? roundMoney(Math.max(0, kept - m.received)) : 0;
  const changed = outcome !== null && typed !== null && typedValid && roundMoney(typed) !== outcome.charge;
  const canSave = reason.trim() !== '' && typedValid && (!changed || note.trim() !== '');

  const submit = () =>
    run.run({
      reason,
      by,
      charge: outcome && typed !== null ? typed : null,
      overrideNote: changed ? note : null,
      refund: refundNow && refundDue > 0 && canRecordRefund ? { method, paidOn, transactionRef: ref.trim() || null } : null,
    });

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      description={intro}
      size="md"
      footer={
        <>
          <Button type="button" onClick={onClose}>
            Keep {noun.toLowerCase()}
          </Button>
          <Button type="button" variant="danger" pending={run.pending} disabled={!canSave} onClick={submit}>
            Cancel {noun.toLowerCase()}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div>
          <p className="mb-1.5 text-[13px] font-medium text-ink-2">Who cancelled?</p>
          <Segmented value={by} onChange={setBy} options={BY_OPTIONS} />
          <p className="mt-1 text-[13px] text-muted">{CANCELLED_BY[by]}.</p>
        </div>

        <Field label="Reason" name="cx-reason" required error={run.fieldErrors.reason}>
          <Textarea name="cx-reason" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Client postponed the wedding" />
        </Field>

        {m && outcome && (
          <div className="rounded-xl border border-line bg-surface-2/60 p-3.5">
            <p className="text-sm text-ink">{outcome.explanation}</p>
            <p className="mt-1 text-[13px] text-muted">
              Event on {formatDate(m.eventDate, 'long')} · {outcome.daysBefore === 0 ? 'today or past' : `${outcome.daysBefore} day${outcome.daysBefore === 1 ? '' : 's'} away`}
              {m.policy.updatedOn ? ` · policy of ${formatDate(m.policy.updatedOn)}` : ''}
            </p>
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">
              <div>
                <dt className="text-[13px] text-muted">Value</dt>
                <dd className="tabular font-medium">{money(m.value)}</dd>
              </div>
              <div>
                <dt className="text-[13px] text-muted">Received</dt>
                <dd className="tabular font-medium">{money(m.received)}</dd>
              </div>
              <div>
                <dt className="text-[13px] text-muted">Studio keeps</dt>
                <dd className="tabular font-semibold">{money(kept)}</dd>
              </div>
              <div>
                <dt className="text-[13px] text-muted">{stillOwed > 0 ? 'Client still owes' : 'Refund due'}</dt>
                <dd className={cn('tabular font-semibold', stillOwed > 0 ? 'text-warn' : refundDue > 0 ? 'text-bad' : 'text-ink')}>{money(stillOwed > 0 ? stillOwed : refundDue)}</dd>
              </div>
            </dl>
            {outcome.keptAdvance > 0 && !changed && <p className="mt-2 text-[13px] text-muted">Includes the non-refundable advance of {money(outcome.keptAdvance)}.</p>}
          </div>
        )}

        {m && outcome && (
          <div className="space-y-3">
            <Checkbox
              label="Keep a different amount"
              description={outcome.policySet ? 'For a goodwill gesture or an agreement with the client. A note is required.' : 'No cancellation schedule is set, so enter what was agreed.'}
              checked={override}
              onChange={(e) => {
                setOverride(e.target.checked);
                if (e.target.checked && charge === '') setCharge(String(outcome.charge));
              }}
            />
            {override && (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field
                  label="Amount kept"
                  name="cx-charge"
                  error={run.fieldErrors.charge ?? (!typedValid ? `Between ₹0 and ${money(m.value)}.` : undefined)}
                >
                  <MoneyInput name="cx-charge" value={charge} onChange={(e) => setCharge(e.target.value)} invalid={!typedValid} />
                </Field>
                <Field label="Note" name="cx-note" required={changed} error={run.fieldErrors.overrideNote}>
                  <Input name="cx-note" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Agreed on a call with the client" />
                </Field>
              </div>
            )}
          </div>
        )}

        {m && refundDue > 0 && (
          <div className="space-y-3 rounded-xl border border-line p-3.5">
            <p className="text-sm font-medium text-ink">Refund of {money(refundDue)}</p>
            {canRecordRefund ? (
              <>
                <Segmented
                  value={refundNow ? 'now' : 'later'}
                  onChange={(v) => setRefundNow(v === 'now')}
                  options={[
                    { value: 'later', label: 'Refund later' },
                    { value: 'now', label: 'Already refunded' },
                  ]}
                />
                {refundNow ? (
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Field label="Method" name="cx-method" error={run.fieldErrors['refund.method']}>
                      <Select name="cx-method" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)} options={options.paymentMethod} />
                    </Field>
                    <Field label="Refunded on" name="cx-paid" error={run.fieldErrors['refund.paidOn']}>
                      <Input name="cx-paid" type="date" value={paidOn} max={today} onChange={(e) => setPaidOn(e.target.value)} />
                    </Field>
                    <Field label="Reference" name="cx-ref">
                      <Input name="cx-ref" maxLength={120} value={ref} onChange={(e) => setRef(e.target.value)} placeholder={method === 'UPI' ? 'UPI reference' : ''} />
                    </Field>
                  </div>
                ) : (
                  <p className="text-[13px] text-muted">A task is added to refund {money(refundDue)}. It closes when the refund is recorded as a payment.</p>
                )}
              </>
            ) : (
              <p className="text-[13px] text-muted">A task is added for someone who records payments to refund {money(refundDue)}.</p>
            )}
            {refundNow && <p className="text-[13px] text-muted">Recorded as a refund of {money(refundDue)} by {PAYMENT_METHODS[method]}, with a receipt.</p>}
          </div>
        )}

        {m && stillOwed > 0 && (
          <p className="text-[13px] text-ink-2">{money(stillOwed)} stays as the balance due on this {noun.toLowerCase()}. Record it as a payment when the client pays.</p>
        )}

        <FormError error={run.error} />
      </div>
    </Dialog>
  );
}
