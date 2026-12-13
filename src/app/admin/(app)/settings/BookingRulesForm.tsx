'use client';

import * as React from 'react';
import { saveBookingRulesAction } from './actions';
import { Button, Field, FormError, Input, Textarea, formValues, useAction } from '@/components/admin/forms';
import { Panel } from '@/components/admin/primitives';
import { cn } from '@/lib/cn';

export interface BookingRules {
  dailyCapacity: number;
  defaultSessionMinutes: number;
  travelBufferMinutes: number;
  minNoticeDays: number;
  bookingWindowMonths: number;
  workingDays: number[];
  earliestStart: string;
  latestStart: string;
  referencePrefix: string;
  receiptFooter: string | null;
  gstNumber: string | null;
}

// Monday first, as studio calendars in India usually are. Values match JS getDay() (0 = Sunday).
const WEEKDAYS = [
  { value: 1, short: 'Mon', long: 'Monday' },
  { value: 2, short: 'Tue', long: 'Tuesday' },
  { value: 3, short: 'Wed', long: 'Wednesday' },
  { value: 4, short: 'Thu', long: 'Thursday' },
  { value: 5, short: 'Fri', long: 'Friday' },
  { value: 6, short: 'Sat', long: 'Saturday' },
  { value: 0, short: 'Sun', long: 'Sunday' },
];

export function BookingRulesForm({ initial, year }: { initial: BookingRules; year: string }) {
  const { run, pending, error, fieldErrors } = useAction(saveBookingRulesAction, {
    success: (d) => (d.changed ? 'Booking rules saved.' : 'No changes to save.'),
  });
  const [prefix, setPrefix] = React.useState(initial.referencePrefix);
  const [days, setDays] = React.useState<number[]>(initial.workingDays);
  const shownPrefix = (prefix.trim().toUpperCase() || 'KP').slice(0, 6);

  return (
    <form
      className="space-y-5"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        run(formValues(e.currentTarget));
      }}
    >
      <Panel title="Capacity and timing" description="Used whenever a booking is confirmed, to stop the studio being double-booked.">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Bookings per day" name="dailyCapacity" required error={fieldErrors.dailyCapacity} hint="All artists together. A date is full once this many confirmed bookings hold it.">
            <Input name="dailyCapacity" type="number" inputMode="numeric" min={1} max={20} defaultValue={initial.dailyCapacity} invalid={!!fieldErrors.dailyCapacity} />
          </Field>
          <Field label="Default session length (minutes)" name="defaultSessionMinutes" required error={fieldErrors.defaultSessionMinutes} hint="Used for the finish time when a service has no duration of its own.">
            <Input name="defaultSessionMinutes" type="number" inputMode="numeric" min={15} max={720} step={15} defaultValue={initial.defaultSessionMinutes} invalid={!!fieldErrors.defaultSessionMinutes} />
          </Field>
          <Field label="Travel buffer (minutes)" name="travelBufferMinutes" required error={fieldErrors.travelBufferMinutes} hint="Kept free before and after each booking for the same artist. A booking can override it.">
            <Input name="travelBufferMinutes" type="number" inputMode="numeric" min={0} max={600} step={15} defaultValue={initial.travelBufferMinutes} invalid={!!fieldErrors.travelBufferMinutes} />
          </Field>
        </div>
      </Panel>

      <Panel title="Taking requests" description="What clients can choose on the website booking form.">
        <div className="space-y-5">
          <fieldset>
            <legend className="mb-1.5 text-[13px] font-medium text-ink-2">Working days</legend>
            <div className="flex flex-wrap gap-1.5">
              {WEEKDAYS.map((d) => {
                const on = days.includes(d.value);
                return (
                  <label
                    key={d.value}
                    className={cn(
                      'inline-flex h-9 min-w-12 cursor-pointer items-center justify-center rounded-full border px-3 text-[13px] transition-colors select-none has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-focus',
                      on ? 'border-ink bg-ink text-bg' : 'border-line bg-surface text-ink-2 hover:border-line-strong',
                    )}
                  >
                    <input
                      type="checkbox"
                      name="workingDays[]"
                      value={d.value}
                      checked={on}
                      onChange={(e) => setDays((prev) => (e.target.checked ? [...prev, d.value] : prev.filter((x) => x !== d.value)))}
                      className="sr-only"
                      aria-label={d.long}
                    />
                    {d.short}
                  </label>
                );
              })}
            </div>
            {fieldErrors.workingDays ? (
              <p className="mt-1 text-[13px] text-bad" role="alert">
                {fieldErrors.workingDays}
              </p>
            ) : (
              <p className="mt-1 text-[13px] text-muted">Other days show as unavailable on the website. The team can still book them from here, with a warning.</p>
            )}
          </fieldset>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Minimum notice (days)" name="minNoticeDays" required error={fieldErrors.minNoticeDays} hint="Website requests must be at least this many days ahead.">
              <Input name="minNoticeDays" type="number" inputMode="numeric" min={0} max={365} defaultValue={initial.minNoticeDays} invalid={!!fieldErrors.minNoticeDays} />
            </Field>
            <Field label="Booking window (months)" name="bookingWindowMonths" required error={fieldErrors.bookingWindowMonths} hint="How far ahead clients can request a date.">
              <Input name="bookingWindowMonths" type="number" inputMode="numeric" min={1} max={36} defaultValue={initial.bookingWindowMonths} invalid={!!fieldErrors.bookingWindowMonths} />
            </Field>
            <Field label="Earliest start" name="earliestStart" required error={fieldErrors.earliestStart} hint="Earliest start time offered to clients.">
              <Input name="earliestStart" type="time" step={900} defaultValue={initial.earliestStart} invalid={!!fieldErrors.earliestStart} />
            </Field>
            <Field label="Latest start" name="latestStart" required error={fieldErrors.latestStart} hint="Latest start time offered to clients.">
              <Input name="latestStart" type="time" step={900} defaultValue={initial.latestStart} invalid={!!fieldErrors.latestStart} />
            </Field>
          </div>
        </div>
      </Panel>

      <Panel title="Documents" description="The advance, overtime and cancellation terms are under Policies & charges.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Reference prefix"
            name="referencePrefix"
            required
            error={fieldErrors.referencePrefix}
            hint={
              <>
                New references will look like <span className="tabular font-medium text-ink-2">{shownPrefix}-B{year}-0001</span>. Existing ones keep their number.
              </>
            }
          >
            <Input
              name="referencePrefix"
              value={prefix}
              onChange={(e) => setPrefix(e.target.value.toUpperCase())}
              maxLength={6}
              autoComplete="off"
              className="uppercase"
              invalid={!!fieldErrors.referencePrefix}
            />
          </Field>
          <Field label="GSTIN" name="gstNumber" error={fieldErrors.gstNumber} hint="Printed on receipts when set. Leave blank if you are not GST-registered.">
            <Input name="gstNumber" defaultValue={initial.gstNumber ?? ''} maxLength={20} autoComplete="off" className="uppercase" placeholder="e.g. 27ABCDE1234F1Z5" invalid={!!fieldErrors.gstNumber} />
          </Field>
          <Field label="Receipt footer" name="receiptFooter" error={fieldErrors.receiptFooter} hint="Printed at the bottom of every payment receipt, e.g. bank or UPI details." className="sm:col-span-2">
            <Textarea name="receiptFooter" rows={3} maxLength={500} defaultValue={initial.receiptFooter ?? ''} />
          </Field>
        </div>
      </Panel>

      <FormError error={error} />
      <div className="sticky bottom-[calc(env(safe-area-inset-bottom)+4.5rem)] z-10 flex items-center justify-between gap-3 rounded-xl border border-line bg-surface/95 px-4 py-3 shadow-lg shadow-black/5 backdrop-blur lg:bottom-4">
        <p className="hidden text-[13px] text-muted sm:block">Changes apply to new bookings and the website straight away.</p>
        <Button type="submit" variant="primary" pending={pending} className="w-full sm:w-auto">
          Save booking rules
        </Button>
      </div>
    </form>
  );
}
