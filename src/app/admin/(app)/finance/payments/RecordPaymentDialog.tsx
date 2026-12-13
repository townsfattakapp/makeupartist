'use client';

import * as React from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Plus } from 'lucide-react';
import { recordPaymentAction } from '../actions';
import { ContractPicker, type PickedContract } from '../_components/ContractPicker';
import { options } from '@/lib/constants';
import { money } from '@/lib/format';
import { Button, Field, FormError, Input, MoneyInput, Select, Textarea, formValues, useAction } from '@/components/admin/forms';
import { Dialog } from '@/components/admin/overlay';

/** "Record payment" from the ledger: pick the booking or project first, then the amount. */
export function RecordPaymentDialog({ initialOpen, today, advancePercent }: { initialOpen: boolean; today: string; advancePercent: number }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [open, setOpen] = React.useState(initialOpen);
  const [contract, setContract] = React.useState<PickedContract | null>(null);
  const record = useAction(recordPaymentAction, {
    success: (d) => `Payment recorded. Receipt ${d.receiptNumber}.`,
    onSuccess: () => close(),
  });

  function close() {
    setOpen(false);
    setContract(null);
    if (params.has('record')) {
      const sp = new URLSearchParams(params.toString());
      sp.delete('record');
      router.replace(sp.size ? `${pathname}?${sp}` : pathname, { scroll: false });
    }
  }

  const first = contract ? contract.received <= 0 : true;
  const suggested = contract
    ? first && contract.value > 0
      ? Math.round((contract.value * advancePercent) / 100)
      : Math.max(0, contract.balance)
    : 0;

  return (
    <>
      <Button type="button" variant="primary" onClick={() => setOpen(true)} className="no-print">
        <Plus className="h-4 w-4" /> Record payment
      </Button>
      <Dialog
        open={open}
        onClose={close}
        title="Record payment"
        description={contract ? `Agreed ${money(contract.value)} · received ${money(contract.received)} · balance ${money(contract.balance)}` : 'Choose the booking or project the money is for.'}
        footer={
          <>
            <Button type="button" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" form="ledger-payment-form" variant="primary" pending={record.pending} disabled={!contract}>
              Record payment
            </Button>
          </>
        }
      >
        <form
          id="ledger-payment-form"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!contract) return;
            record.run({
              ...(contract.kind === 'PROJECT' ? { projectId: contract.id } : { bookingId: contract.id }),
              ...formValues(e.currentTarget),
            });
          }}
        >
          <ContractPicker value={contract} onChange={setContract} />
          {contract && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Payment for" name="kind" error={record.fieldErrors.kind}>
                  <Select name="kind" key={`kind-${contract.id}`} defaultValue={first ? 'ADVANCE' : 'FINAL'} options={options.paymentKind} />
                </Field>
                <Field label="Amount" name="amount" required error={record.fieldErrors.amount}>
                  <MoneyInput name="amount" key={`amt-${contract.id}`} required defaultValue={suggested > 0 ? String(suggested) : ''} />
                </Field>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Method" name="method" error={record.fieldErrors.method}>
                  <Select name="method" defaultValue="UPI" options={options.paymentMethod} />
                </Field>
                <Field label="Date received" name="paidOn" required error={record.fieldErrors.paidOn}>
                  <Input name="paidOn" type="date" required defaultValue={today} max={today} />
                </Field>
              </div>
              <Field label="Transaction reference" name="transactionRef" hint="UPI reference, cheque number or bank reference.">
                <Input name="transactionRef" maxLength={120} autoComplete="off" />
              </Field>
              <Field label="Notes" name="notes">
                <Textarea name="notes" rows={2} maxLength={1000} />
              </Field>
            </>
          )}
          <FormError error={record.error} />
        </form>
      </Dialog>
    </>
  );
}
