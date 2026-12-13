'use client';

import * as React from 'react';
import { recordPaymentAction } from '../actions';
import { options, type PaymentMethod } from '@/lib/constants';
import { money } from '@/lib/format';
import { Button, Field, FormError, Input, MoneyInput, Select, Textarea, useAction } from '@/components/admin/forms';
import { Dialog } from '@/components/admin/overlay';

/** Record money paid back to a client as a REFUND payment on the booking or project. */
export function RecordRefund({
  target,
  reference,
  customerName,
  refundDue,
  today,
  size = 'sm',
}: {
  target: { bookingId?: string; projectId?: string };
  reference: string;
  customerName: string;
  refundDue: number;
  today: string;
  size?: 'sm' | 'md';
}) {
  const [open, setOpen] = React.useState(false);
  const [amount, setAmount] = React.useState(String(refundDue));
  const [method, setMethod] = React.useState<PaymentMethod>('UPI');
  const [paidOn, setPaidOn] = React.useState(today);
  const [ref, setRef] = React.useState('');
  const [notes, setNotes] = React.useState('');
  const run = useAction(recordPaymentAction, { success: (d) => `Refund recorded. Receipt ${d.receiptNumber}.`, onSuccess: () => setOpen(false) });
  const value = Number(amount);
  const valid = Number.isFinite(value) && value > 0 && value <= refundDue && !!paidOn;

  return (
    <>
      <Button type="button" size={size} onClick={() => setOpen(true)}>
        Record refund
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={`Refund ${customerName}`}
        description={`${reference}: ${money(refundDue)} is due back.`}
        size="sm"
        footer={
          <>
            <Button type="button" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              pending={run.pending}
              disabled={!valid}
              onClick={() => run.run({ ...target, kind: 'REFUND', amount: value, method, paidOn, transactionRef: ref.trim() || null, notes: notes.trim() || null })}
            >
              Record refund
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Amount refunded" name="rf-amount" required error={run.fieldErrors.amount ?? (value > refundDue ? `At most ${money(refundDue)}.` : undefined)}>
              <MoneyInput name="rf-amount" value={amount} onChange={(e) => setAmount(e.target.value)} invalid={value > refundDue} />
            </Field>
            <Field label="Method" name="rf-method" error={run.fieldErrors.method}>
              <Select name="rf-method" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)} options={options.paymentMethod} />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Refunded on" name="rf-date" required error={run.fieldErrors.paidOn}>
              <Input name="rf-date" type="date" value={paidOn} max={today} onChange={(e) => setPaidOn(e.target.value)} />
            </Field>
            <Field label="Reference" name="rf-ref">
              <Input name="rf-ref" maxLength={120} value={ref} onChange={(e) => setRef(e.target.value)} autoComplete="off" />
            </Field>
          </div>
          <Field label="Notes" name="rf-notes">
            <Textarea name="rf-notes" rows={2} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          <FormError error={run.error} />
        </div>
      </Dialog>
    </>
  );
}
