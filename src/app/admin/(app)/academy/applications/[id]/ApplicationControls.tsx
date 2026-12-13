'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Ban, CalendarClock, GraduationCap, Pencil, RotateCcw, Trash2 } from 'lucide-react';
import { Button, Field, FormError, Input, MoneyInput, Select, Textarea, formValues, useAction } from '@/components/admin/forms';
import { ConfirmAction, Dialog, Menu, menuItemClass } from '@/components/admin/overlay';
import { APPLICATION_STATUSES, OPEN_APPLICATION_STATUSES, academyOptions, type ApplicationStatus } from '@/lib/academy';
import { money } from '@/lib/format';
import { cn } from '@/lib/cn';
import { addApplicationNoteAction, archiveApplicationAction, enrolAction, setApplicationFollowUpAction, setApplicationStatusAction } from '../../actions';
import type { CourseOption, TeamOption } from '../../_components/types';

interface AppSummary {
  id: string;
  reference: string;
  name: string;
  status: ApplicationStatus;
  courseId: string | null;
  batchId: string | null;
  isMinor: boolean;
  hasGuardianConsent: boolean;
  nextFollowUpAt: string | null;
  assignedTo: string | null;
}

/** Clickable stages for an open application. Each move asks for an optional note. */
export function StageStepper({ app, canEdit }: { app: AppSummary; canEdit: boolean }) {
  const [target, setTarget] = React.useState<ApplicationStatus | null>(null);
  const current = OPEN_APPLICATION_STATUSES.indexOf(app.status);
  return (
    <>
      <ol className="flex gap-1 overflow-x-auto pb-1" aria-label="Application stage">
        {OPEN_APPLICATION_STATUSES.map((s, i) => {
          const active = s === app.status;
          const done = current >= 0 && i < current && s !== 'WAITLISTED';
          return (
            <li key={s} className="min-w-0 flex-1">
              <button
                type="button"
                disabled={!canEdit || active || current < 0}
                onClick={() => setTarget(s)}
                aria-current={active ? 'step' : undefined}
                className={cn(
                  'w-full rounded-lg border px-2 py-2 text-[13px] whitespace-nowrap transition-colors',
                  active && 'border-ink bg-ink font-medium text-bg',
                  done && 'border-line bg-accent-soft text-accent-ink',
                  !active && !done && 'border-line bg-surface text-muted',
                  canEdit && !active && current >= 0 && 'hover:border-line-strong hover:text-ink',
                )}
              >
                {APPLICATION_STATUSES[s]}
              </button>
            </li>
          );
        })}
      </ol>
      {target && <StatusDialog app={app} status={target} onClose={() => setTarget(null)} />}
    </>
  );
}

function StatusDialog({ app, status, onClose }: { app: AppSummary; status: ApplicationStatus; onClose: () => void }) {
  const move = useAction(setApplicationStatusAction, { success: `Moved to ${APPLICATION_STATUSES[status]}.`, onSuccess: onClose });
  const needsReason = status === 'NOT_JOINING';
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    move.run({ id: app.id, status, ...formValues(e.currentTarget) });
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={needsReason ? `${app.name} is not joining` : `Move to ${APPLICATION_STATUSES[status]}`}
      description={needsReason ? 'The application is kept for your records and reports.' : undefined}
      size="sm"
      footer={
        <>
          <Button type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="status-form" variant={needsReason ? 'danger' : 'primary'} pending={move.pending}>
            {needsReason ? 'Mark as not joining' : 'Move'}
          </Button>
        </>
      }
    >
      <form id="status-form" onSubmit={submit} className="space-y-4" noValidate>
        {needsReason ? (
          <Field label="Reason" name="reason" required error={move.fieldErrors.reason}>
            <Input name="reason" list="not-joining-reasons" maxLength={300} placeholder="e.g. Fee, timing, chose another academy" invalid={!!move.fieldErrors.reason} />
            <datalist id="not-joining-reasons">
              {['Fee is too high', 'Timings do not suit', 'Chose another academy', 'Not interested any more', 'Could not reach them', 'Will join a later batch'].map((r) => (
                <option key={r} value={r} />
              ))}
            </datalist>
          </Field>
        ) : (
          <Field label="Reason or note" name="reason" hint="Optional. Saved in the history.">
            <Input name="reason" maxLength={300} />
          </Field>
        )}
        <Field label="More detail" name="note">
          <Textarea name="note" rows={3} maxLength={1000} />
        </Field>
        <FormError error={move.error} />
      </form>
    </Dialog>
  );
}

export function ApplicationActions({
  app,
  canEdit,
  courses,
  showMoney,
}: {
  app: AppSummary;
  canEdit: boolean;
  courses: CourseOption[];
  showMoney: boolean;
}) {
  const router = useRouter();
  const [enrolOpen, setEnrolOpen] = React.useState(false);
  const [status, setStatus] = React.useState<ApplicationStatus | null>(null);
  const isOpen = OPEN_APPLICATION_STATUSES.includes(app.status);
  if (!canEdit) return null;
  return (
    <>
      {isOpen && (
        <Button type="button" variant="primary" onClick={() => setEnrolOpen(true)}>
          <GraduationCap className="h-4 w-4" /> Enrol
        </Button>
      )}
      {app.status === 'NOT_JOINING' && (
        <Button type="button" onClick={() => setStatus('CONTACTED')}>
          <RotateCcw className="h-4 w-4" /> Reopen
        </Button>
      )}
      <Menu>
        <Link href={`/admin/academy/applications/${app.id}/edit`} className={menuItemClass} role="menuitem">
          <Pencil className="h-4 w-4 text-muted" /> Edit details
        </Link>
        {isOpen && (
          <button type="button" className={menuItemClass} role="menuitem" onClick={() => setStatus('NOT_JOINING')}>
            <Ban className="h-4 w-4 text-muted" /> Not joining
          </button>
        )}
        {app.status !== 'ENROLLED' && (
          <ConfirmAction
            label={
              <>
                <Trash2 className="h-4 w-4 text-muted" /> Delete
              </>
            }
            variant="ghost"
            className={menuItemClass}
            title={`Delete ${app.reference}?`}
            description="Use this for spam or test entries only. For real applicants, use “Not joining” so they stay in your records."
            confirmLabel="Delete application"
            confirmVariant="danger"
            success="Application deleted."
            action={() => archiveApplicationAction({ id: app.id })}
            onDone={() => router.push('/admin/academy')}
          />
        )}
      </Menu>
      {status && <StatusDialog app={app} status={status} onClose={() => setStatus(null)} />}
      {enrolOpen && <EnrolDialog app={app} courses={courses} showMoney={showMoney} onClose={() => setEnrolOpen(false)} />}
    </>
  );
}

function EnrolDialog({ app, courses, showMoney, onClose }: { app: AppSummary; courses: CourseOption[]; showMoney: boolean; onClose: () => void }) {
  const router = useRouter();
  const withBatches = courses.filter((c) => c.batches.length);
  const initialCourse = withBatches.find((c) => c.id === app.courseId) ?? withBatches[0];
  const [courseId, setCourseId] = React.useState(initialCourse?.id ?? '');
  const course = withBatches.find((c) => c.id === courseId);
  const [batchId, setBatchId] = React.useState(() => {
    const pre = course?.batches.find((b) => b.id === app.batchId && b.open);
    return pre?.id ?? course?.batches.find((b) => b.open)?.id ?? '';
  });
  const batch = course?.batches.find((b) => b.id === batchId);
  const full = !!batch && (batch.seatsLeft <= 0 || !batch.open);
  const suggestedFee = batch?.fee ?? course?.fee ?? null;

  const enrol = useAction(enrolAction, {
    refresh: false,
    success: 'Enrolled.',
    onSuccess: (d) => router.push(`/admin/academy/enrolments/${d.enrolmentId}`),
  });
  const waitlist = useAction(setApplicationStatusAction, { success: 'Added to the waitlist.', onSuccess: onClose });
  const fe = enrol.fieldErrors;
  const blockedMinor = app.isMinor && !app.hasGuardianConsent;

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    enrol.run({ applicationId: app.id, ...formValues(e.currentTarget) });
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={`Enrol ${app.name}`}
      description="Takes a seat in the batch and adds the student to your customers. The fee agreed is what they owe; payments are recorded separately."
      footer={
        <>
          <Button type="button" onClick={onClose}>
            Cancel
          </Button>
          {full && batch ? (
            <Button type="button" variant="primary" pending={waitlist.pending} onClick={() => waitlist.run({ id: app.id, status: 'WAITLISTED', batchId: batch.id, reason: 'Batch full' })}>
              Add to the waitlist
            </Button>
          ) : (
            <Button type="submit" form="enrol-form" variant="primary" pending={enrol.pending} disabled={!batch || blockedMinor}>
              Enrol
            </Button>
          )}
        </>
      }
    >
      {withBatches.length === 0 ? (
        <p className="text-sm text-ink-2">
          There are no upcoming batches yet.{' '}
          <Link href="/admin/academy/courses" className="text-accent-ink underline underline-offset-2">
            Add a batch
          </Link>{' '}
          first, or move the applicant to the waitlist.
        </p>
      ) : (
        <form id="enrol-form" onSubmit={submit} className="space-y-4" noValidate>
          {blockedMinor && (
            <p className="rounded-lg bg-warn-bg px-3 py-2 text-sm text-warn">This applicant is under 18. Record a parent or guardian’s agreement (Edit details) before enrolling.</p>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Course" name="courseIdPick">
              <Select
                name="courseIdPick"
                value={courseId}
                onChange={(e) => {
                  setCourseId(e.target.value);
                  const c = withBatches.find((x) => x.id === e.target.value);
                  setBatchId(c?.batches.find((b) => b.open)?.id ?? c?.batches[0]?.id ?? '');
                }}
                options={withBatches.map((c) => ({ value: c.id, label: c.title }))}
              />
            </Field>
            <Field label="Batch" name="batchId" required error={fe.batchId}>
              <Select name="batchId" value={batchId} onChange={(e) => setBatchId(e.target.value)} options={course?.batches.map((b) => ({ value: b.id, label: b.label })) ?? []} invalid={!!fe.batchId} />
            </Field>
          </div>
          {full && (
            <p className="rounded-lg bg-warn-bg px-3 py-2 text-sm text-warn">
              {batch?.open ? 'This batch is full.' : 'Enrolment for this batch is closed.'} You can add the applicant to its waitlist instead.
            </p>
          )}
          {!full && showMoney && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Fee agreed" name="feeAgreed" error={fe.feeAgreed} hint={suggestedFee !== null ? `Listed fee ${money(suggestedFee)}.` : 'No listed fee. Leave blank if not agreed yet.'}>
                <MoneyInput key={batchId} name="feeAgreed" defaultValue={suggestedFee ?? ''} invalid={!!fe.feeAgreed} />
              </Field>
              <Field label="Discount" name="discount" error={fe.discount}>
                <MoneyInput name="discount" defaultValue="" placeholder="0" invalid={!!fe.discount} />
              </Field>
            </div>
          )}
          {!full && !showMoney && <p className="text-[13px] text-muted">The listed fee for the batch is used. The owner or manager can adjust it later.</p>}
          {!full && (
            <Field label="Notes" name="notes">
              <Textarea name="notes" rows={2} maxLength={1000} />
            </Field>
          )}
          <FormError error={enrol.error ?? waitlist.error} />
        </form>
      )}
    </Dialog>
  );
}

export function FollowUpButton({ app, team, today }: { app: AppSummary; team: TeamOption[]; today: string }) {
  const [open, setOpen] = React.useState(false);
  const save = useAction(setApplicationFollowUpAction, { success: 'Follow-up saved.', onSuccess: () => setOpen(false) });
  const existing = app.nextFollowUpAt ? new Date(app.nextFollowUpAt) : null;
  const pad = (n: number) => String(n).padStart(2, '0');
  const dDate = existing ? `${existing.getFullYear()}-${pad(existing.getMonth() + 1)}-${pad(existing.getDate())}` : today;
  const dTime = existing ? `${pad(existing.getHours())}:${pad(existing.getMinutes())}` : '11:00';
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    save.run({ id: app.id, ...formValues(e.currentTarget) });
  };
  return (
    <>
      <Button type="button" size="sm" onClick={() => setOpen(true)}>
        <CalendarClock className="h-4 w-4" /> {app.nextFollowUpAt ? 'Change' : 'Set follow-up'}
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Follow-up and owner"
        size="sm"
        footer={
          <>
            {app.nextFollowUpAt && (
              <Button type="button" variant="ghost" pending={save.pending} onClick={() => save.run({ id: app.id, followUpDate: '', followUpTime: '', assignedTo: app.assignedTo ?? '' })}>
                Clear follow-up
              </Button>
            )}
            <Button type="submit" form="follow-form" variant="primary" pending={save.pending}>
              Save
            </Button>
          </>
        }
      >
        <form id="follow-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
          <Field label="Date" name="followUpDate" error={save.fieldErrors.followUpDate}>
            <Input name="followUpDate" type="date" defaultValue={dDate} />
          </Field>
          <Field label="Time" name="followUpTime">
            <Input name="followUpTime" type="time" defaultValue={dTime} />
          </Field>
          <Field label="Assigned to" name="assignedTo" className="sm:col-span-2">
            <Select name="assignedTo" defaultValue={app.assignedTo ?? ''} placeholder="Unassigned" options={team.map((t) => ({ value: t.id, label: t.name }))} />
          </Field>
          <div className="sm:col-span-2">
            <FormError error={save.error} />
          </div>
        </form>
      </Dialog>
    </>
  );
}

export function NoteForm({ app }: { app: AppSummary }) {
  const [type, setType] = React.useState('CALL');
  const [followUp, setFollowUp] = React.useState(false);
  const formRef = React.useRef<HTMLFormElement>(null);
  const add = useAction(addApplicationNoteAction, {
    success: 'Saved to the history.',
    onSuccess: () => {
      formRef.current?.reset();
      setFollowUp(false);
    },
  });
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    add.run({ id: app.id, ...formValues(e.currentTarget) });
  };
  return (
    <form ref={formRef} onSubmit={submit} className="space-y-3" noValidate>
      <div className="flex flex-wrap gap-2">
        <Select name="type" value={type} onChange={(e) => setType(e.target.value)} options={academyOptions.noteType} className="w-36" aria-label="Type" />
      </div>
      <Textarea name="body" rows={3} maxLength={4000} placeholder={type === 'NOTE' ? 'Add a note' : 'What was discussed?'} invalid={!!add.fieldErrors.body} aria-label="Note" />
      {add.fieldErrors.body && <p className="text-[13px] text-bad">{add.fieldErrors.body}</p>}
      <label className="flex items-center gap-2 text-sm text-ink-2">
        <input type="checkbox" checked={followUp} onChange={(e) => setFollowUp(e.target.checked)} className="h-4 w-4 accent-[var(--ink)]" />
        Set the next follow-up
      </label>
      {followUp && (
        <div className="grid grid-cols-2 gap-2 sm:max-w-sm">
          <Input name="followUpDate" type="date" aria-label="Follow-up date" />
          <Input name="followUpTime" type="time" defaultValue="11:00" aria-label="Follow-up time" />
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13px] text-muted">
          {app.status === 'NEW' ? 'Logging a call, WhatsApp, email or meeting moves the application to Contacted.' : 'Logging a conversation clears the follow-up unless you set a new one.'}
        </p>
        <Button type="submit" size="sm" variant="primary" pending={add.pending}>
          Save
        </Button>
      </div>
      <FormError error={add.error} />
    </form>
  );
}
