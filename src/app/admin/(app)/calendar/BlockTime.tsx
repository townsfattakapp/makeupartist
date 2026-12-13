'use client';

import * as React from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Ban, Trash2 } from 'lucide-react';
import { createBlockAction, deleteBlockAction } from './actions';
import { options } from '@/lib/constants';
import { Button, Checkbox, Field, FormError, Input, Select, formValues, useAction } from '@/components/admin/forms';
import { ConfirmAction, Dialog } from '@/components/admin/overlay';

/** "Block time" button + dialog. Opens itself when the URL has ?block=1 (quick-add menu, team page). */
export function BlockTimeButton({ team, defaultDate }: { team: { id: string; name: string }[]; defaultDate: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [open, setOpen] = React.useState(sp.get('block') === '1');
  const [allDay, setAllDay] = React.useState(true);
  const [start, setStart] = React.useState(defaultDate);
  const memberParam = sp.get('member');
  const presetMember = memberParam && team.some((t) => t.id === memberParam) ? memberParam : '';

  const close = () => {
    setOpen(false);
    if (sp.get('block')) {
      const next = new URLSearchParams(sp.toString());
      next.delete('block');
      router.replace(`${pathname}?${next.toString()}`);
    }
  };
  const run = useAction(createBlockAction, {
    success: (d) =>
      d.affected.length
        ? `Time blocked. Note: ${d.affected.length} confirmed booking${d.affected.length === 1 ? ' is' : 's are'} already in this time (${d.affected.map((a) => a.reference).join(', ')}). Reschedule or reassign them if needed.`
        : 'Time blocked. Online availability is updated.',
    onSuccess: close,
  });

  return (
    <>
      <Button type="button" onClick={() => setOpen(true)}>
        <Ban className="h-4 w-4" /> Block time
      </Button>
      <Dialog
        open={open}
        onClose={close}
        title="Block time"
        description="Holidays, travel or personal time. Blocked dates are not offered on the website booking form."
        size="sm"
        footer={
          <>
            <Button type="button" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" form="block-form" variant="primary" pending={run.pending}>
              Block time
            </Button>
          </>
        }
      >
        <form
          id="block-form"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            run.run({ ...formValues(e.currentTarget), allDay });
          }}
        >
          <Field label="Who" name="teamMemberId">
            <Select name="teamMemberId" defaultValue={presetMember} placeholder="Whole studio" options={team.map((t) => ({ value: t.id, label: t.name }))} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="From" name="startDate" required error={run.fieldErrors.startDate}>
              <Input name="startDate" type="date" required value={start} onChange={(e) => setStart(e.target.value)} />
            </Field>
            <Field label="Until" name="endDate" required error={run.fieldErrors.endDate}>
              <Input name="endDate" type="date" required defaultValue={defaultDate} min={start} key={start} />
            </Field>
          </div>
          <Checkbox label="All day" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} />
          {!allDay && (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Start" name="startTime" error={run.fieldErrors.startTime}>
                <Input name="startTime" type="time" defaultValue="13:00" />
              </Field>
              <Field label="End" name="endTime" error={run.fieldErrors.endTime}>
                <Input name="endTime" type="time" defaultValue="17:00" />
              </Field>
            </div>
          )}
          <Field label="Type" name="kind">
            <Select name="kind" defaultValue="PERSONAL" options={options.blockKind} />
          </Field>
          <Field label="Note" name="reason">
            <Input name="reason" maxLength={300} placeholder="Family wedding in Jaipur" />
          </Field>
          <FormError error={run.error} />
        </form>
      </Dialog>
    </>
  );
}

export function RemoveBlock({ id, label }: { id: string; label: string }) {
  return (
    <ConfirmAction
      label={<><Trash2 className="h-3.5 w-3.5" /><span className="sr-only">Remove block</span></>}
      size="sm"
      variant="ghost"
      className="h-7 w-7 p-0 text-muted"
      title="Remove this block?"
      description={`${label} will be open for bookings again.`}
      confirmLabel="Remove block"
      success="Block removed."
      action={() => deleteBlockAction({ id })}
    />
  );
}
