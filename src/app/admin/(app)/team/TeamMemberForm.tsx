'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Pencil, UserPlus } from 'lucide-react';
import { saveTeamMemberAction } from './actions';
import { options, type PayType, type TeamRoleTitle } from '@/lib/constants';
import { cn } from '@/lib/cn';
import { Button, Checkbox, Field, FormError, Input, MoneyInput, Select, Textarea, formValues, useAction } from '@/components/admin/forms';
import { Dialog } from '@/components/admin/overlay';

export interface TeamMemberFormValue {
  id: string;
  name: string;
  roleTitle: TeamRoleTitle;
  phone: string | null;
  email: string | null;
  payType: PayType;
  payRate: number | null;
  commissionPercent: number | null;
  color: string;
  workingDays: number[];
  workStart: string;
  workEnd: string;
  dailyCapacity: number;
  isActive: boolean;
  notes: string | null;
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
// Muted, distinguishable calendar colours that sit well on ivory and on the dark theme.
const SWATCHES = ['#8C6A4A', '#7A4E3A', '#9A4F42', '#B07A52', '#5E6B4E', '#3F6B6B', '#4A5A7A', '#6B4E7A', '#7A6A3F', '#4A4440'];

/** Add or edit a team member. Opens in a dialog from the team list or the member page. */
export function TeamMemberDialog({ member, showPay }: { member?: TeamMemberFormValue; showPay: boolean }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [color, setColor] = React.useState(member?.color ?? SWATCHES[0]);
  const [payType, setPayType] = React.useState<PayType>(member?.payType ?? 'PER_SESSION');
  const save = useAction(saveTeamMemberAction, {
    success: member ? 'Team member updated.' : 'Team member added.',
    onSuccess: (d) => {
      setOpen(false);
      if (!member) router.push(`/admin/team/${d.id}`);
    },
  });
  const [showErrors, setShowErrors] = React.useState(false);
  const fe = showErrors ? save.fieldErrors : {};
  const days = member?.workingDays ?? [0, 1, 2, 3, 4, 5, 6];

  return (
    <>
      {member ? (
        <Button type="button" onClick={() => { setShowErrors(false); setOpen(true); }}>
          <Pencil className="h-4 w-4" /> Edit
        </Button>
      ) : (
        <Button type="button" variant="primary" onClick={() => { setShowErrors(false); setOpen(true); }}>
          <UserPlus className="h-4 w-4" /> Add team member
        </Button>
      )}
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={member ? `Edit ${member.name}` : 'Add team member'}
        description="Working days, hours and capacity are used when checking availability."
        footer={
          <>
            <Button type="button" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="team-member-form" variant="primary" pending={save.pending}>
              {member ? 'Save changes' : 'Add team member'}
            </Button>
          </>
        }
      >
        <form
          id="team-member-form"
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            setShowErrors(true);
            save.run({ ...formValues(e.currentTarget), id: member?.id ?? null, color });
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name" name="name" required error={fe.name} className="sm:col-span-2">
              <Input name="name" required maxLength={120} defaultValue={member?.name} invalid={!!fe.name} autoComplete="off" />
            </Field>
            <Field label="Role" name="roleTitle" error={fe.roleTitle}>
              <Select name="roleTitle" defaultValue={member?.roleTitle ?? 'MAKEUP_ARTIST'} options={options.teamRole} />
            </Field>
            <Field label="Bookings per day" name="dailyCapacity" error={fe.dailyCapacity} hint="How many appointments they can take on one day.">
              <Input name="dailyCapacity" type="number" min={1} max={10} defaultValue={member?.dailyCapacity ?? 2} />
            </Field>
            <Field label="Mobile" name="phone" error={fe.phone}>
              <Input name="phone" type="tel" defaultValue={member?.phone ?? ''} placeholder="+91" invalid={!!fe.phone} />
            </Field>
            <Field label="Email" name="email" error={fe.email}>
              <Input name="email" type="email" defaultValue={member?.email ?? ''} invalid={!!fe.email} />
            </Field>
          </div>

          <fieldset>
            <legend className="mb-1.5 text-[13px] font-medium text-ink-2">Working days</legend>
            <div className="flex flex-wrap gap-1.5">
              {DAYS.map((d, i) => (
                <label key={d} className="cursor-pointer">
                  <input type="checkbox" name="workingDays[]" value={i} defaultChecked={days.includes(i)} className="peer sr-only" />
                  <span className="inline-flex h-9 w-12 items-center justify-center rounded-lg border border-line text-[13px] text-muted transition-colors peer-checked:border-ink peer-checked:bg-ink peer-checked:text-bg peer-focus-visible:ring-2 peer-focus-visible:ring-focus">
                    {d}
                  </span>
                </label>
              ))}
            </div>
            {fe.workingDays && <p className="mt-1 text-[13px] text-bad">{fe.workingDays}</p>}
          </fieldset>

          <div className="grid grid-cols-2 gap-4">
            <Field label="Earliest start" name="workStart" error={fe.workStart}>
              <Input name="workStart" type="time" required defaultValue={member?.workStart ?? '05:00'} />
            </Field>
            <Field label="Latest finish" name="workEnd" error={fe.workEnd}>
              <Input name="workEnd" type="time" required defaultValue={member?.workEnd ?? '21:00'} />
            </Field>
          </div>

          <fieldset>
            <legend className="mb-1.5 text-[13px] font-medium text-ink-2">Calendar colour</legend>
            <div className="flex flex-wrap items-center gap-2">
              {SWATCHES.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  aria-label={`Colour ${c}`}
                  aria-pressed={color.toLowerCase() === c.toLowerCase()}
                  className={cn('h-7 w-7 rounded-full ring-offset-2 ring-offset-surface', color.toLowerCase() === c.toLowerCase() && 'ring-2 ring-ink')}
                  style={{ background: c }}
                />
              ))}
              <label className="ml-1 flex items-center gap-1.5 text-[13px] text-muted">
                Custom
                <input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="h-7 w-9 cursor-pointer rounded border border-line bg-surface" />
              </label>
            </div>
            {fe.color && <p className="mt-1 text-[13px] text-bad">{fe.color}</p>}
          </fieldset>

          {showPay && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Pay" name="payType" error={fe.payType}>
                <Select name="payType" value={payType} onChange={(e) => setPayType(e.target.value as PayType)} options={options.payType} />
              </Field>
              {payType === 'COMMISSION' ? (
                <Field label="Commission (%)" name="commissionPercent" error={fe.commissionPercent}>
                  <Input name="commissionPercent" type="number" min={0} max={100} step="0.5" defaultValue={member?.commissionPercent ?? ''} />
                </Field>
              ) : payType === 'NONE' ? null : (
                <Field
                  label={payType === 'SALARY' ? 'Monthly salary' : 'Usual fee per session'}
                  name="payRate"
                  error={fe.payRate}
                  hint={payType === 'PER_SESSION' ? 'A starting point; set the actual fee on each booking.' : undefined}
                >
                  <MoneyInput name="payRate" defaultValue={member?.payRate ?? ''} />
                </Field>
              )}
            </div>
          )}
          {!showPay && <input type="hidden" name="payType" value={member?.payType ?? 'PER_SESSION'} />}

          <Field label="Notes" name="notes">
            <Textarea name="notes" rows={2} maxLength={2000} defaultValue={member?.notes ?? ''} placeholder="Specialities, kit, languages…" />
          </Field>

          <Checkbox name="isActive" defaultChecked={member?.isActive ?? true} label="Active" description="Inactive members stay in history but cannot be assigned to new bookings." />
          <FormError error={showErrors ? save.error : null} />
        </form>
      </Dialog>
    </>
  );
}
