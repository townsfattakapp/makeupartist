'use client';

import * as React from 'react';
import { Pencil, Plus } from 'lucide-react';
import { recordRecurringAction, saveRecurringAction } from '../actions';
import { options, type ExpenseCategory, type PaymentMethod, type RecurringFrequency } from '@/lib/constants';
import { formatDate, money } from '@/lib/format';
import { Button, Checkbox, Field, FormError, Input, MoneyInput, Select, Textarea, formValues, useAction } from '@/components/admin/forms';
import { ConfirmAction, Dialog } from '@/components/admin/overlay';

export interface RecurringValue {
  id: string;
  title: string;
  category: ExpenseCategory;
  amount: number;
  paymentMethod: PaymentMethod | null;
  vendor: string | null;
  frequency: RecurringFrequency;
  nextDueDate: string;
  isActive: boolean;
  notes: string | null;
}

function RecurringForm({ initial, today, onDone }: { initial: RecurringValue | null; today: string; onDone: () => void }) {
  const save = useAction(saveRecurringAction, { success: initial ? 'Saved.' : 'Recurring expense added.', onSuccess: onDone });
  const fe = save.fieldErrors;
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        save.run({ ...formValues(e.currentTarget), id: initial?.id ?? null });
      }}
    >
      <Field label="Description" name="title" required error={fe.title}>
        <Input name="title" required maxLength={200} defaultValue={initial?.title} placeholder="Studio rent" />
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
        <Field label="How often" name="frequency" error={fe.frequency}>
          <Select name="frequency" defaultValue={initial?.frequency ?? 'MONTHLY'} options={options.recurringFrequency} />
        </Field>
        <Field label="Next due" name="nextDueDate" required error={fe.nextDueDate}>
          <Input name="nextDueDate" type="date" required defaultValue={initial?.nextDueDate ?? today} />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Paid by" name="paymentMethod">
          <Select name="paymentMethod" defaultValue={initial?.paymentMethod ?? ''} placeholder="Not recorded" options={options.paymentMethod} />
        </Field>
        <Field label="Vendor or payee" name="vendor">
          <Input name="vendor" maxLength={200} defaultValue={initial?.vendor ?? ''} />
        </Field>
      </div>
      <Field label="Notes" name="notes">
        <Textarea name="notes" rows={2} maxLength={2000} defaultValue={initial?.notes ?? ''} />
      </Field>
      <Checkbox name="isActive" defaultChecked={initial?.isActive ?? true} label="Active" description="Paused items are not shown as due." />
      <FormError error={save.error} />
      <div className="flex flex-col-reverse gap-2 border-t border-line pt-4 sm:flex-row sm:justify-end">
        <Button type="button" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" pending={save.pending}>
          {initial ? 'Save changes' : 'Add recurring expense'}
        </Button>
      </div>
    </form>
  );
}

export function AddRecurringButton({ today }: { today: string }) {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Button type="button" variant="primary" onClick={() => setOpen(true)}>
        <Plus className="h-4 w-4" /> Add recurring expense
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Add recurring expense" description="Rent, subscriptions, salaries: anything you pay on a schedule.">
        <RecurringForm initial={null} today={today} onDone={() => setOpen(false)} />
      </Dialog>
    </>
  );
}

export function EditRecurringButton({ item, today }: { item: RecurringValue; today: string }) {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <button type="button" className="rounded p-1.5 text-muted hover:bg-surface-2 hover:text-ink" aria-label={`Edit ${item.title}`} onClick={() => setOpen(true)}>
        <Pencil className="h-3.5 w-3.5" />
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Edit recurring expense">
        <RecurringForm initial={item} today={today} onDone={() => setOpen(false)} />
      </Dialog>
    </>
  );
}

/** Adds this occurrence to expenses and moves the due date forward. */
export function RecordOccurrenceButton({ item, nextAfter, expenseDate }: { item: RecurringValue; nextAfter: string; expenseDate: string }) {
  return (
    <ConfirmAction
      label="Record payment"
      size="sm"
      title={`Record ${item.title}?`}
      description={`Adds an expense of ${money(item.amount)} dated ${formatDate(expenseDate)} and moves the next due date to ${formatDate(nextAfter)}.`}
      confirmLabel="Record expense"
      success="Expense recorded."
      action={() => recordRecurringAction({ id: item.id })}
    />
  );
}
