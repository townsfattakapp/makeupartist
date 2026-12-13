'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Button, Checkbox, Field, FormError, Input, MoneyInput, Select, Textarea, formValues, useAction } from '@/components/admin/forms';
import { Panel } from '@/components/admin/primitives';
import { WEEKDAY_SHORT, classDates } from '@/lib/academy';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/cn';
import { saveBatchAction } from '../actions';
import type { TeamOption } from '../_components/types';

export interface BatchFormInitial {
  courseId?: string | null;
  label?: string | null;
  startDate?: string;
  endDate?: string;
  classDays?: number[];
  startTime?: string | null;
  endTime?: string | null;
  seats?: number;
  feeOverride?: number | null;
  teacherId?: string | null;
  reserveCalendar?: boolean;
  notes?: string | null;
}

/** Monday first, as the studio's week reads. */
const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

export function BatchForm({
  batchId,
  initial,
  courses,
  team,
  showMoney,
  takenSeats = 0,
}: {
  batchId?: string;
  initial: BatchFormInitial;
  courses: { id: string; title: string; fee: number | null }[];
  team: TeamOption[];
  showMoney: boolean;
  takenSeats?: number;
}) {
  const router = useRouter();
  const [days, setDays] = React.useState<number[]>(initial.classDays ?? []);
  const [start, setStart] = React.useState(initial.startDate ?? '');
  const [end, setEnd] = React.useState(initial.endDate ?? '');
  const [courseId, setCourseId] = React.useState(initial.courseId ?? courses[0]?.id ?? '');
  const [reserve, setReserve] = React.useState(initial.reserveCalendar ?? false);
  const course = courses.find((c) => c.id === courseId);
  const count = start && end && end >= start ? classDates({ startDate: start, endDate: end, classDays: days }).length : 0;

  const save = useAction(saveBatchAction, {
    refresh: false,
    success: (d) =>
      d.conflicts.length
        ? `Batch saved. Teaching time overlaps confirmed bookings: ${d.conflicts.map((c) => `${c.reference} (${formatDate(c.date)})`).join(', ')}. Check the calendar.`
        : 'Batch saved.',
    onSuccess: (d) => router.push(`/admin/academy/batches/${d.id}`),
  });
  const fe = save.fieldErrors;
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    save.run({ id: batchId ?? null, data: formValues(e.currentTarget) });
  };
  const toggle = (d: number) => setDays((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d]));

  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      <Panel title="Batch">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Course" name="courseId" required error={fe.courseId}>
            <Select name="courseId" value={courseId} onChange={(e) => setCourseId(e.target.value)} options={courses.map((c) => ({ value: c.id, label: c.title }))} disabled={!!batchId && takenSeats > 0} />
            {!!batchId && takenSeats > 0 && <input type="hidden" name="courseId" value={courseId} />}
          </Field>
          <Field label="Name" name="label" hint="Optional, e.g. “January weekend batch”." error={fe.label}>
            <Input name="label" defaultValue={initial.label ?? ''} maxLength={120} />
          </Field>
          <Field label="First class" name="startDate" required error={fe.startDate}>
            <Input name="startDate" type="date" value={start} onChange={(e) => setStart(e.target.value)} invalid={!!fe.startDate} />
          </Field>
          <Field label="Last class" name="endDate" required error={fe.endDate}>
            <Input name="endDate" type="date" value={end} min={start || undefined} onChange={(e) => setEnd(e.target.value)} invalid={!!fe.endDate} />
          </Field>
          <div className="sm:col-span-2" data-field="classDays">
            <p className="mb-1.5 text-[13px] font-medium text-ink-2">Class days</p>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Class days">
              {DAY_ORDER.map((d) => (
                <label
                  key={d}
                  className={cn(
                    'inline-flex h-9 min-w-12 cursor-pointer items-center justify-center rounded-lg border px-3 text-sm transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-focus',
                    days.includes(d) ? 'border-ink bg-ink text-bg' : 'border-line bg-surface text-ink-2 hover:border-line-strong',
                  )}
                >
                  <input type="checkbox" name="classDays[]" value={d} checked={days.includes(d)} onChange={() => toggle(d)} className="sr-only" />
                  {WEEKDAY_SHORT[d]}
                </label>
              ))}
            </div>
            <p className={cn('mt-1 text-[13px]', fe.classDays ? 'text-bad' : 'text-muted')}>
              {fe.classDays ?? (count ? `${count} class day${count === 1 ? '' : 's'} between these dates.${days.length ? '' : ' No days chosen, so every day counts.'}` : 'Choose the dates first.')}
            </p>
          </div>
          <Field label="Class starts" name="startTime" error={fe.startTime}>
            <Input name="startTime" type="time" defaultValue={initial.startTime ?? ''} />
          </Field>
          <Field label="Class ends" name="endTime" error={fe.endTime}>
            <Input name="endTime" type="time" defaultValue={initial.endTime ?? ''} invalid={!!fe.endTime} />
          </Field>
          <Field label="Seats" name="seats" required error={fe.seats} hint={takenSeats ? `${takenSeats} already taken.` : undefined}>
            <Input name="seats" type="number" min={Math.max(1, takenSeats)} max={500} defaultValue={initial.seats ?? ''} invalid={!!fe.seats} />
          </Field>
          {showMoney && (
            <Field
              label="Fee for this batch"
              name="feeOverride"
              hint={course?.fee != null ? `Leave blank to use the course fee.` : 'Leave blank to use the course fee (on request).'}
              error={fe.feeOverride}
            >
              <MoneyInput name="feeOverride" defaultValue={initial.feeOverride ?? ''} invalid={!!fe.feeOverride} />
            </Field>
          )}
          <Field label="Teacher" name="teacherId" error={fe.teacherId}>
            <Select name="teacherId" defaultValue={initial.teacherId ?? ''} placeholder="Not assigned" options={team.map((t) => ({ value: t.id, label: t.name }))} />
          </Field>
          <Field label="Notes" name="notes" className="sm:col-span-2">
            <Textarea name="notes" defaultValue={initial.notes ?? ''} rows={2} maxLength={2000} />
          </Field>
        </div>
      </Panel>

      <Panel title="Calendar">
        <Checkbox
          name="reserveCalendar"
          checked={reserve}
          onChange={(e) => setReserve(e.target.checked)}
          label="Reserve teaching time in the calendar"
          description="Adds a Teaching block on each class day, for the teacher (or the whole studio if no teacher is chosen), so clients cannot book that time. Blocks follow the schedule when you change it and are removed if the batch is cancelled."
        />
        {reserve && count > 0 && <p className="mt-2 text-[13px] text-ink-2">{count} day{count === 1 ? '' : 's'} will be blocked.</p>}
      </Panel>

      <FormError error={save.error} />
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" onClick={() => router.back()}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" pending={save.pending}>
          {batchId ? 'Save batch' : 'Add batch'}
        </Button>
      </div>
    </form>
  );
}
