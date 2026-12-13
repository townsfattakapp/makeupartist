'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Banknote } from 'lucide-react';
import { archiveTeamMemberAction } from '../actions';
import { saveExpenseAction } from '@/app/admin/(app)/finance/actions';
import { EXPENSE_CATEGORIES, options } from '@/lib/constants';
import { money } from '@/lib/format';
import { Button, Field, FormError, Input, MoneyInput, Select, Textarea, useAction } from '@/components/admin/forms';
import { ConfirmAction, Dialog } from '@/components/admin/overlay';

export function ArchiveMember({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  return (
    <ConfirmAction
      label="Remove"
      variant="ghost"
      title={`Remove ${name}?`}
      description="They will no longer appear when assigning bookings. Past bookings, fees and payouts keep their name. Upcoming bookings must be reassigned first."
      confirmLabel="Remove from team"
      confirmVariant="danger"
      success="Team member removed."
      action={() => archiveTeamMemberAction({ id })}
      onDone={() => router.push('/admin/team')}
    />
  );
}

const PAYOUT_CATEGORIES = ['FREELANCE_ARTISTS', 'ASSISTANT_PAYMENTS', 'STAFF_SALARIES'] as const;

/**
 * Record money paid to a team member. Saved as an expense linked to them, so it shows in
 * Finance and counts as "paid" in their payout summary. No separate ledger.
 */
export function RecordPayout({
  member,
  defaultCategory,
  outstanding,
  today,
}: {
  member: { id: string; name: string };
  defaultCategory: (typeof PAYOUT_CATEGORIES)[number];
  outstanding: number;
  today: string;
}) {
  const [open, setOpen] = React.useState(false);
  const save = useAction(saveExpenseAction, { success: 'Payout recorded as an expense.', onSuccess: () => setOpen(false) });
  const fe = save.fieldErrors;

  return (
    <>
      <Button type="button" size="sm" variant="primary" onClick={() => setOpen(true)}>
        <Banknote className="h-3.5 w-3.5" /> Record payout
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={`Pay ${member.name}`}
        description={outstanding > 0 ? `Fees not yet paid for this period: ${money(outstanding)}` : 'Recorded under Finance → Expenses.'}
        size="sm"
        footer={
          <>
            <Button type="button" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="payout-form" variant="primary" pending={save.pending}>
              Record payout
            </Button>
          </>
        }
      >
        <form
          id="payout-form"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            fd.set('teamMemberId', member.id);
            fd.set('vendor', member.name);
            save.run(fd);
          }}
        >
          <Field label="Description" name="title" required error={fe.title}>
            <Input name="title" required maxLength={200} defaultValue={`Payout to ${member.name}`} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Amount" name="amount" required error={fe.amount}>
              <MoneyInput name="amount" required defaultValue={outstanding > 0 ? String(outstanding) : ''} />
            </Field>
            <Field label="Paid on" name="expenseDate" required error={fe.expenseDate}>
              <Input name="expenseDate" type="date" required defaultValue={today} max={today} />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Category" name="category" error={fe.category}>
              <Select name="category" defaultValue={defaultCategory} options={PAYOUT_CATEGORIES.map((c) => ({ value: c, label: EXPENSE_CATEGORIES[c] }))} />
            </Field>
            <Field label="Method" name="paymentMethod">
              <Select name="paymentMethod" defaultValue="UPI" options={options.paymentMethod} />
            </Field>
          </div>
          <Field label="Notes" name="notes">
            <Textarea name="notes" rows={2} maxLength={2000} placeholder="Which bookings this covers" />
          </Field>
          <FormError error={save.error} />
        </form>
      </Dialog>
    </>
  );
}
