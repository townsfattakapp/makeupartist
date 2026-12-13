'use client';

import * as React from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Pencil, Plus, Upload } from 'lucide-react';
import { deleteExpenseAction, saveExpenseAction } from '../actions';
import { ContractPicker, type PickedContract } from '../_components/ContractPicker';
import { options, type ExpenseCategory, type PaymentMethod } from '@/lib/constants';
import { prepareUpload, uploadTooLarge } from '@/lib/client/prepare-upload';
import { UPLOAD_LIMIT_LABEL } from '@/lib/uploads';
import { Button, Field, FormError, Input, MoneyInput, Select, Textarea, useAction } from '@/components/admin/forms';
import { ConfirmAction, Dialog } from '@/components/admin/overlay';

export interface ExpenseFormValue {
  id: string;
  title: string;
  category: ExpenseCategory;
  amount: number;
  expenseDate: string;
  paymentMethod: PaymentMethod | null;
  vendor: string | null;
  teamMemberId: string | null;
  notes: string | null;
  hasReceipt: boolean;
  contract: PickedContract | null;
}

type Team = { id: string; name: string }[];

function ExpenseForm({ initial, team, today, onDone }: { initial: ExpenseFormValue | null; team: Team; today: string; onDone: () => void }) {
  const [contract, setContract] = React.useState<PickedContract | null>(initial?.contract ?? null);
  const [linkJob, setLinkJob] = React.useState(!!initial?.contract);
  const [fileName, setFileName] = React.useState('');
  const [preparing, setPreparing] = React.useState(false);
  const [receiptError, setReceiptError] = React.useState<string | null>(null);
  const save = useAction(saveExpenseAction, { success: initial ? 'Expense updated.' : 'Expense added.', onSuccess: onDone });
  const fe = save.fieldErrors;

  return (
    <form
      id="expense-form"
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (preparing) return;
        const fd = new FormData(e.currentTarget);
        if (initial) fd.set('id', initial.id);
        fd.delete('bookingId');
        fd.delete('projectId');
        if (linkJob && contract) fd.set(contract.kind === 'PROJECT' ? 'projectId' : 'bookingId', contract.id);
        const file = fd.get('receipt');
        if (file instanceof File && file.size === 0) fd.delete('receipt');
        setReceiptError(null);
        if (file instanceof File && file.size > 0) {
          // A photo of a bill is resized in the browser first; the request must stay small (lib/uploads.ts).
          setPreparing(true);
          const ready = await prepareUpload(file).finally(() => setPreparing(false));
          const tooLarge = uploadTooLarge(ready);
          if (tooLarge) return setReceiptError(tooLarge);
          fd.set('receipt', ready);
        }
        save.run(fd);
      }}
    >
      <Field label="What was it for" name="title" required error={fe.title}>
        <Input name="title" required maxLength={200} defaultValue={initial?.title} placeholder="MAC foundation restock" />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Category" name="category" required error={fe.category}>
          <Select name="category" required defaultValue={initial?.category ?? ''} placeholder="Choose…" options={options.expenseCategory} />
        </Field>
        <Field label="Amount" name="amount" required error={fe.amount}>
          <MoneyInput name="amount" required defaultValue={initial ? String(initial.amount) : ''} />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Date" name="expenseDate" required error={fe.expenseDate}>
          <Input name="expenseDate" type="date" required defaultValue={initial?.expenseDate ?? today} />
        </Field>
        <Field label="Paid by" name="paymentMethod">
          <Select name="paymentMethod" defaultValue={initial?.paymentMethod ?? ''} placeholder="Not recorded" options={options.paymentMethod} />
        </Field>
      </div>
      <Field label="Vendor or payee" name="vendor">
        <Input name="vendor" maxLength={200} defaultValue={initial?.vendor ?? ''} placeholder="Shop, supplier or person paid" />
      </Field>
      {team.length > 0 && (
        <Field label="Paid to a team member" name="teamMemberId" hint="Counts towards that person's payouts.">
          <Select name="teamMemberId" defaultValue={initial?.teamMemberId ?? ''} placeholder="No" options={team.map((m) => ({ value: m.id, label: m.name }))} />
        </Field>
      )}
      <div className="rounded-lg border border-line p-3">
        <label className="flex items-center gap-2 text-sm text-ink">
          <input type="checkbox" checked={linkJob} onChange={(e) => setLinkJob(e.target.checked)} className="h-4 w-4 accent-[var(--ink)]" />
          Spent on a specific booking or project
        </label>
        <p className="mt-0.5 pl-6 text-[13px] text-muted">Shows up as a direct cost when working out that job&apos;s profit.</p>
        {linkJob && (
          <div className="mt-3">
            <ContractPicker value={contract} onChange={setContract} />
          </div>
        )}
      </div>
      <div>
        <div className="mb-1.5 text-[13px] font-medium text-ink-2">Receipt or bill</div>
        <label className="flex h-10 cursor-pointer items-center gap-2 truncate rounded-lg border border-dashed border-line-strong px-3 text-sm text-muted hover:text-ink">
          <Upload className="h-4 w-4 shrink-0" />
          <span className="truncate">{fileName || (initial?.hasReceipt ? 'Replace the attached receipt' : 'Attach a photo or PDF (optional)')}</span>
          <input
            type="file"
            name="receipt"
            accept="image/jpeg,image/png,image/webp,image/heic,application/pdf"
            className="sr-only"
            onChange={(e) => {
              setFileName(e.target.files?.[0]?.name ?? '');
              setReceiptError(null);
            }}
          />
        </label>
        <p className="mt-1 text-[13px] text-muted">Up to {UPLOAD_LIMIT_LABEL}; photos are resized as they upload. Kept private to the team.</p>
        <FormError error={receiptError} />
      </div>
      <Field label="Notes" name="notes">
        <Textarea name="notes" rows={2} maxLength={2000} defaultValue={initial?.notes ?? ''} />
      </Field>
      <FormError error={save.error} />
      <SubmitBar pending={save.pending || preparing} onCancel={onDone} label={initial ? 'Save changes' : 'Add expense'} />
    </form>
  );
}

function SubmitBar({ pending, onCancel, label }: { pending: boolean; onCancel: () => void; label: string }) {
  return (
    <div className="flex flex-col-reverse gap-2 border-t border-line pt-4 sm:flex-row sm:justify-end">
      <Button type="button" onClick={onCancel}>
        Cancel
      </Button>
      <Button type="submit" variant="primary" pending={pending}>
        {label}
      </Button>
    </div>
  );
}

/** "Add expense" button + dialog; opens itself when the page URL has ?new=1. */
export function AddExpenseButton({ initialOpen, team, today }: { initialOpen: boolean; team: Team; today: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [open, setOpen] = React.useState(initialOpen);
  const close = () => {
    setOpen(false);
    if (params.has('new')) {
      const sp = new URLSearchParams(params.toString());
      sp.delete('new');
      router.replace(sp.size ? `${pathname}?${sp}` : pathname, { scroll: false });
    }
  };
  return (
    <>
      <Button type="button" variant="primary" onClick={() => setOpen(true)}>
        <Plus className="h-4 w-4" /> Add expense
      </Button>
      <Dialog open={open} onClose={close} title="Add expense">
        <ExpenseForm initial={null} team={team} today={today} onDone={close} />
      </Dialog>
    </>
  );
}

export function EditExpenseButton({ expense, team, today }: { expense: ExpenseFormValue; team: Team; today: string }) {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <button type="button" className="rounded p-1.5 text-muted hover:bg-surface-2 hover:text-ink" aria-label={`Edit ${expense.title}`} onClick={() => setOpen(true)}>
        <Pencil className="h-3.5 w-3.5" />
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Edit expense">
        <ExpenseForm initial={expense} team={team} today={today} onDone={() => setOpen(false)} />
        <div className="mt-4 border-t border-line pt-4">
          <ConfirmAction
            label="Delete this expense"
            size="sm"
            variant="ghost"
            className="text-bad"
            title={`Delete “${expense.title}”?`}
            description="It will no longer count in totals or reports. The audit log keeps a record."
            confirmLabel="Delete expense"
            confirmVariant="danger"
            success="Expense deleted."
            action={() => deleteExpenseAction({ id: expense.id })}
            onDone={() => setOpen(false)}
          />
        </div>
      </Dialog>
    </>
  );
}
