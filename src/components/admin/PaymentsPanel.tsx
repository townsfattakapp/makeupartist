'use client';

import * as React from 'react';
import Link from 'next/link';
import { Plus, Receipt } from 'lucide-react';
import { recordPaymentAction, voidPaymentAction } from '@/app/admin/(app)/finance/actions';
import { PAYMENT_KINDS, PAYMENT_METHODS, options, type PaymentKind, type PaymentMethod } from '@/lib/constants';
import { formatDate, money } from '@/lib/format';
import { cn } from '@/lib/cn';
import { Button, Field, FormError, Input, MoneyInput, Select, Textarea, formValues, useAction } from './forms';
import { ConfirmAction, Dialog } from './overlay';

export interface PaymentRow {
  id: string;
  receiptNumber: string;
  kind: PaymentKind;
  amount: number;
  method: PaymentMethod;
  paidOn: string;
  transactionRef: string | null;
  notes: string | null;
  recordedByName: string | null;
  voidedAt: string | null;
  voidReason: string | null;
}

export type PaymentStatus = 'NO_CHARGE' | 'UNPAID' | 'PARTIAL' | 'PAID' | 'OVERPAID';
export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  NO_CHARGE: 'No charge',
  UNPAID: 'Unpaid',
  PARTIAL: 'Part paid',
  PAID: 'Paid in full',
  OVERPAID: 'Overpaid',
};

/**
 * The money side of one contract (a booking or a project): agreed value, cash received,
 * balance, and the payment ledger. Value and received are always shown separately.
 */
export function PaymentsPanel({
  target,
  summary,
  payments,
  canRecord,
  canVoid,
  today,
  suggestedAdvance,
  disabledReason,
  cancelled,
}: {
  target: { bookingId?: string; projectId?: string };
  summary: { value: number; received: number; balance: number; status: PaymentStatus };
  payments: PaymentRow[];
  canRecord: boolean;
  canVoid: boolean;
  today: string;
  suggestedAdvance?: number | null;
  /** When set, recording is not offered and this explains why. */
  disabledReason?: string;
  /** Cancelled with a decided cancellation charge: the value shown is that charge. */
  cancelled?: boolean;
}) {
  const [open, setOpen] = React.useState(false);
  const record = useAction(recordPaymentAction, {
    success: (d) => `Payment recorded. Receipt ${d.receiptNumber}.`,
    onSuccess: () => setOpen(false),
  });

  const firstPayment = summary.received <= 0;
  const refundDue = summary.balance < 0 ? -summary.balance : 0;
  // Money owed back to the client: offer a refund first.
  const defaultKind: PaymentKind = refundDue > 0 ? 'REFUND' : firstPayment ? 'ADVANCE' : 'FINAL';
  const defaultAmount =
    refundDue > 0 ? refundDue : firstPayment ? suggestedAdvance ?? (summary.balance > 0 ? summary.balance : '') : summary.balance > 0 ? summary.balance : '';
  const live = payments.filter((p) => !p.voidedAt);
  const voided = payments.filter((p) => p.voidedAt);

  return (
    <div>
      <dl className="grid grid-cols-3 gap-3 rounded-xl bg-surface-2/60 p-3">
        <div>
          <dt className="text-[13px] text-muted">{cancelled ? 'Cancellation charge' : 'Agreed value'}</dt>
          <dd className="tabular mt-0.5 text-[15px] font-semibold text-ink">{money(summary.value)}</dd>
        </div>
        <div>
          <dt className="text-[13px] text-muted">Received</dt>
          <dd className="tabular mt-0.5 text-[15px] font-semibold text-ok">{money(summary.received)}</dd>
        </div>
        <div>
          <dt className="text-[13px] text-muted">{summary.balance < 0 ? (cancelled ? 'Refund due' : 'Overpaid') : 'Balance due'}</dt>
          <dd className={cn('tabular mt-0.5 text-[15px] font-semibold', summary.balance > 0 ? 'text-warn' : summary.balance < 0 ? 'text-bad' : 'text-ink')}>
            {money(Math.abs(summary.balance))}
          </dd>
        </div>
      </dl>
      {summary.value > 0 && summary.balance >= 0 && (
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-2" aria-hidden>
          <div className="h-full rounded-full bg-ok" style={{ width: `${Math.min(100, Math.max(0, (summary.received / summary.value) * 100))}%` }} />
        </div>
      )}

      <div className="mt-4">
        {live.length === 0 ? (
          <p className="text-sm text-muted">No payments recorded yet.</p>
        ) : (
          <ul className="divide-y divide-line">
            {live.map((p) => (
              <li key={p.id} className="flex items-start justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="text-sm text-ink">
                    {PAYMENT_KINDS[p.kind]} · {PAYMENT_METHODS[p.method]}
                  </p>
                  <p className="text-[13px] text-muted">
                    {formatDate(p.paidOn)} · {p.receiptNumber}
                    {p.transactionRef ? ` · Ref ${p.transactionRef}` : ''}
                    {p.recordedByName ? ` · by ${p.recordedByName}` : ''}
                  </p>
                  {p.notes && <p className="mt-0.5 text-[13px] text-ink-2">{p.notes}</p>}
                  <div className="mt-1 flex items-center gap-3">
                    <Link href={`/admin/finance/payments/${p.id}/receipt`} className="inline-flex items-center gap-1 text-[13px] text-accent-ink hover:underline">
                      <Receipt className="h-3 w-3" /> Receipt
                    </Link>
                    {canVoid && (
                      <ConfirmAction
                        label="Void"
                        size="sm"
                        variant="ghost"
                        className="h-6 px-1.5 text-[13px] text-muted"
                        title={`Void ${p.receiptNumber}?`}
                        description="Use this when a payment was entered by mistake. It stays in the ledger, marked void, and no longer counts as received. To return money to a client, record a refund instead."
                        confirmLabel="Void payment"
                        confirmVariant="danger"
                        reason={{ label: 'Reason', required: true, placeholder: 'Entered twice' }}
                        success="Payment voided."
                        action={(i) => voidPaymentAction({ id: p.id, reason: i.reason })}
                      />
                    )}
                  </div>
                </div>
                <span className={cn('tabular shrink-0 text-sm font-medium', p.kind === 'REFUND' ? 'text-bad' : 'text-ink')}>
                  {p.kind === 'REFUND' ? '−' : ''}
                  {money(p.amount)}
                </span>
              </li>
            ))}
          </ul>
        )}
        {voided.length > 0 && (
          <details className="mt-2 text-[13px] text-muted">
            <summary className="cursor-pointer">{voided.length} voided</summary>
            <ul className="mt-1 space-y-1">
              {voided.map((p) => (
                <li key={p.id}>
                  <span className="line-through">
                    {p.receiptNumber} · {money(p.amount)}
                  </span>{' '}
                  · {p.voidReason}
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>

      {disabledReason ? (
        <p className="mt-4 text-[13px] text-muted">{disabledReason}</p>
      ) : (
        canRecord && (
          <div className="mt-4">
            <Button type="button" size="sm" variant="primary" onClick={() => setOpen(true)}>
              <Plus className="h-3.5 w-3.5" /> {refundDue > 0 ? 'Record refund' : 'Record payment'}
            </Button>
          </div>
        )
      )}

      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={refundDue > 0 ? 'Record refund' : 'Record payment'}
        description={refundDue > 0 ? `Due back to the client: ${money(refundDue)}` : `Balance due: ${money(Math.max(0, summary.balance))}`}
        size="sm"
        footer={
          <>
            <Button type="button" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="payment-form" variant="primary" pending={record.pending}>
              {refundDue > 0 ? 'Save' : 'Record payment'}
            </Button>
          </>
        }
      >
        <form
          id="payment-form"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            record.run({ ...target, ...formValues(e.currentTarget) });
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            <Field label="Payment for" name="kind" error={record.fieldErrors.kind}>
              <Select name="kind" defaultValue={defaultKind} options={options.paymentKind} />
            </Field>
            <Field label="Amount" name="amount" required error={record.fieldErrors.amount}>
              <MoneyInput name="amount" required defaultValue={defaultAmount === '' ? '' : String(defaultAmount)} />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Method" name="method" error={record.fieldErrors.method}>
              <Select name="method" defaultValue="UPI" options={options.paymentMethod} />
            </Field>
            <Field label={refundDue > 0 ? 'Date' : 'Date received'} name="paidOn" required error={record.fieldErrors.paidOn}>
              <Input name="paidOn" type="date" required defaultValue={today} max={today} />
            </Field>
          </div>
          <Field label="Transaction reference" name="transactionRef" hint="UPI reference, cheque number or bank reference.">
            <Input name="transactionRef" maxLength={120} autoComplete="off" />
          </Field>
          <Field label="Notes" name="notes">
            <Textarea name="notes" rows={2} maxLength={1000} />
          </Field>
          <FormError error={record.error} />
        </form>
      </Dialog>
    </div>
  );
}
