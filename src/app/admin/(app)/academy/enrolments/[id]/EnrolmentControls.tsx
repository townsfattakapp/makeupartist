'use client';

import * as React from 'react';
import { Award, Ban, CheckCircle2, RotateCcw } from 'lucide-react';
import { Button, Field, FormError, Input, MoneyInput, Select, Textarea, formValues, useAction } from '@/components/admin/forms';
import { ConfirmAction, Dialog, Menu, menuItemClass } from '@/components/admin/overlay';
import { PAYMENT_KINDS, PAYMENT_METHODS, type PaymentKind } from '@/lib/constants';
import { money } from '@/lib/format';
import type { EnrolmentStatus } from '@/lib/academy';
import { recordFeePaymentAction, setCertificateAction, setEnrolmentStatusAction, updateEnrolmentTermsAction, voidFeePaymentAction } from '../../actions';

const entries = (o: Record<string, string>) => Object.entries(o).map(([value, label]) => ({ value, label }));

export function EnrolmentActions({ id, status, certificateIssuedOn, today }: { id: string; status: EnrolmentStatus; certificateIssuedOn: string | null; today: string }) {
  const [certOpen, setCertOpen] = React.useState(false);
  return (
    <>
      {status !== 'DROPPED' && (
        <Button type="button" onClick={() => setCertOpen(true)}>
          <Award className="h-4 w-4" /> {certificateIssuedOn ? 'Certificate' : 'Issue certificate'}
        </Button>
      )}
      <Menu>
        {status === 'ENROLLED' && (
          <ConfirmAction
            label={<><CheckCircle2 className="h-4 w-4 text-muted" /> Mark completed</>}
            variant="ghost"
            className={menuItemClass}
            title="Mark the course completed?"
            description="The student keeps their seat in the batch record. Any fee still due stays due."
            confirmLabel="Mark completed"
            action={() => setEnrolmentStatusAction({ id, status: 'COMPLETED' })}
            success="Marked as completed."
          />
        )}
        {status === 'ENROLLED' && (
          <ConfirmAction
            label={<><Ban className="h-4 w-4 text-muted" /> Dropped out</>}
            variant="ghost"
            className={menuItemClass}
            title="Record that the student dropped out?"
            description="Their seat becomes free. Payments stay as they are: record a refund separately if one is due."
            confirmLabel="Record drop-out"
            confirmVariant="danger"
            reason={{ label: 'Reason', required: true, placeholder: 'e.g. Moved city, health, timing' }}
            action={({ reason }) => setEnrolmentStatusAction({ id, status: 'DROPPED', reason })}
            success="Recorded as dropped out."
          />
        )}
        {status !== 'ENROLLED' && (
          <ConfirmAction
            label={<><RotateCcw className="h-4 w-4 text-muted" /> Back to enrolled</>}
            variant="ghost"
            className={menuItemClass}
            title="Set back to enrolled?"
            description={status === 'DROPPED' ? 'This takes a seat in the batch again, if one is free.' : 'Use this if the course was marked completed by mistake.'}
            confirmLabel="Set to enrolled"
            action={() => setEnrolmentStatusAction({ id, status: 'ENROLLED' })}
            success="Set back to enrolled."
          />
        )}
      </Menu>
      {certOpen && <CertificateDialog id={id} issuedOn={certificateIssuedOn} today={today} onClose={() => setCertOpen(false)} />}
    </>
  );
}

function CertificateDialog({ id, issuedOn, today, onClose }: { id: string; issuedOn: string | null; today: string; onClose: () => void }) {
  const save = useAction(setCertificateAction, { success: 'Certificate record saved.', onSuccess: onClose });
  return (
    <Dialog
      open
      onClose={onClose}
      title="Certificate"
      description="Record the date you gave the student their certificate."
      size="sm"
      footer={
        <>
          {issuedOn && (
            <Button type="button" variant="ghost" pending={save.pending} onClick={() => save.run({ id, issuedOn: '' })}>
              Clear
            </Button>
          )}
          <Button type="submit" form="cert-form" variant="primary" pending={save.pending}>
            Save
          </Button>
        </>
      }
    >
      <form
        id="cert-form"
        onSubmit={(e) => {
          e.preventDefault();
          save.run({ id, ...formValues(e.currentTarget) });
        }}
        noValidate
      >
        <Field label="Issued on" name="issuedOn" error={save.fieldErrors.issuedOn}>
          <Input name="issuedOn" type="date" max={today} defaultValue={issuedOn ?? today} />
        </Field>
        <div className="mt-3">
          <FormError error={save.error} />
        </div>
      </form>
    </Dialog>
  );
}

export function FeeTermsButton({ id, feeAgreed, discount, notes }: { id: string; feeAgreed: number | null; discount: number; notes: string | null }) {
  const [open, setOpen] = React.useState(false);
  const save = useAction(updateEnrolmentTermsAction, { success: 'Fee updated.', onSuccess: () => setOpen(false) });
  const fe = save.fieldErrors;
  return (
    <>
      <Button type="button" size="sm" onClick={() => setOpen(true)}>
        {feeAgreed === null ? 'Set fee' : 'Change'}
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Fee agreed"
        description="What the student owes for the course. Payments are recorded separately and never change this."
        size="sm"
        footer={
          <Button type="submit" form="terms-form" variant="primary" pending={save.pending}>
            Save
          </Button>
        }
      >
        <form
          id="terms-form"
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            save.run({ id, ...formValues(e.currentTarget) });
          }}
          noValidate
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Fee" name="feeAgreed" error={fe.feeAgreed} hint="Blank if not agreed yet.">
              <MoneyInput name="feeAgreed" defaultValue={feeAgreed ?? ''} invalid={!!fe.feeAgreed} />
            </Field>
            <Field label="Discount" name="discount" error={fe.discount}>
              <MoneyInput name="discount" defaultValue={discount || ''} placeholder="0" invalid={!!fe.discount} />
            </Field>
          </div>
          <Field label="Notes" name="notes">
            <Textarea name="notes" defaultValue={notes ?? ''} rows={2} maxLength={1000} />
          </Field>
          <FormError error={save.error} />
        </form>
      </Dialog>
    </>
  );
}

export function RecordFeePayment({ enrolmentId, balance, received, today }: { enrolmentId: string; balance: number | null; received: number; today: string }) {
  const [open, setOpen] = React.useState(false);
  const [kind, setKind] = React.useState<PaymentKind>(received > 0 ? 'PARTIAL' : 'ADVANCE');
  const save = useAction(recordFeePaymentAction, { success: (d) => `Payment recorded. Receipt ${d.receiptNumber}.`, onSuccess: () => setOpen(false) });
  const fe = save.fieldErrors;
  const suggested = kind === 'REFUND' ? '' : balance && balance > 0 ? String(balance) : '';
  return (
    <>
      <Button type="button" size="sm" variant="primary" onClick={() => setOpen(true)}>
        Record payment
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Record a fee payment"
        description={balance !== null ? (balance > 0 ? `${money(balance)} is still due.` : 'Nothing is due on the agreed fee.') : 'No fee has been agreed yet.'}
        footer={
          <Button type="submit" form="fee-payment-form" variant="primary" pending={save.pending}>
            {kind === 'REFUND' ? 'Record refund' : 'Record payment'}
          </Button>
        }
      >
        <form
          id="fee-payment-form"
          className="grid gap-4 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            save.run({ enrolmentId, ...formValues(e.currentTarget) });
          }}
          noValidate
        >
          <Field label="Type" name="kind" error={fe.kind}>
            <Select name="kind" value={kind} onChange={(e) => setKind(e.target.value as PaymentKind)} options={entries(PAYMENT_KINDS)} />
          </Field>
          <Field label="Amount" name="amount" required error={fe.amount} hint={kind === 'REFUND' ? `Up to ${money(received)}.` : undefined}>
            <MoneyInput key={kind} name="amount" defaultValue={suggested} invalid={!!fe.amount} />
          </Field>
          <Field label="Method" name="method" error={fe.method}>
            <Select name="method" defaultValue="UPI" options={entries(PAYMENT_METHODS)} />
          </Field>
          <Field label="Date" name="paidOn" error={fe.paidOn}>
            <Input name="paidOn" type="date" max={today} defaultValue={today} invalid={!!fe.paidOn} />
          </Field>
          <Field label="Transaction reference" name="transactionRef" className="sm:col-span-2">
            <Input name="transactionRef" maxLength={120} placeholder="UPI or bank reference, if any" />
          </Field>
          <Field label="Notes" name="notes" className="sm:col-span-2">
            <Textarea name="notes" rows={2} maxLength={1000} />
          </Field>
          <div className="sm:col-span-2">
            <FormError error={save.error} />
          </div>
        </form>
      </Dialog>
    </>
  );
}

export function VoidFeePayment({ id, receiptNumber }: { id: string; receiptNumber: string }) {
  return (
    <ConfirmAction
      label="Void"
      variant="ghost"
      size="sm"
      title={`Void ${receiptNumber}?`}
      description="Use this for a payment recorded by mistake. It stops counting as received; the receipt is kept and marked void. For money returned to the student, record a refund instead."
      confirmLabel="Void payment"
      confirmVariant="danger"
      reason={{ label: 'Reason', required: true }}
      action={({ reason }) => voidFeePaymentAction({ id, reason })}
      success="Payment voided."
    />
  );
}
