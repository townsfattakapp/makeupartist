'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Ban, CalendarClock, Check, ListChecks, Pencil, Trash2 } from 'lucide-react';
import {
  cancelBookingAction,
  deleteBookingAction,
  rescheduleBookingAction,
  setBookingStatusAction,
} from '../actions';
import {
  BLOCKING_BOOKING_STATUSES,
  BOOKING_STATUS_LABELS,
  BOOKING_STATUS_TONES,
  PRE_CONFIRMATION_STATUSES,
  type BookingStatus,
} from '@/lib/constants';
import { formatDate, money } from '@/lib/format';
import { rescheduleOutcome, type StudioPolicies } from '@/lib/policies';
import { CancelDialog, type CancelMoney } from '@/components/admin/CancelDialog';
import { AvailabilityHint } from '@/components/admin/AvailabilityHint';
import { Button, Checkbox, Field, FormError, Input, Textarea, useAction } from '@/components/admin/forms';
import { ConfirmAction, Dialog, Menu, menuItemClass } from '@/components/admin/overlay';
import { Badge } from '@/components/admin/primitives';

const NEXT_STEP: Partial<Record<BookingStatus, { status: BookingStatus; label: string }>> = {
  CONFIRMED: { status: 'IN_PREPARATION', label: 'Start preparation' },
  RESCHEDULED: { status: 'IN_PREPARATION', label: 'Start preparation' },
  IN_PREPARATION: { status: 'IN_PROGRESS', label: 'Mark in progress' },
  IN_PROGRESS: { status: 'COMPLETED', label: 'Mark completed' },
};

const withWarnings = (base: string) => (d: { warnings: string[] }) => (d.warnings.length ? `${base} ${d.warnings.join(' ')}` : base);

export function BookingActions({
  booking,
  canEdit,
  canConfirm,
  hasPayments,
  received,
  isProjectSession,
  projectReference,
  today,
  rescheduleCount,
  policy,
  cancelMoney,
  canRecordRefund,
}: {
  booking: { id: string; reference: string; status: BookingStatus; eventDate: string; startTime: string | null; endTime: string | null; assignees: string[] };
  canEdit: boolean;
  canConfirm: boolean;
  hasPayments: boolean;
  /** Cash received on the contract; null when the viewer cannot see money. */
  received: number | null;
  isProjectSession: boolean;
  projectReference: string | null;
  today: string;
  rescheduleCount: number;
  /** The booking's policies; null when the viewer cannot see money. */
  policy: StudioPolicies | null;
  /** Money for the cancellation preview; null for project sessions and people who cannot see money. */
  cancelMoney: CancelMoney | null;
  canRecordRefund: boolean;
}) {
  const router = useRouter();
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const [cancelOpen, setCancelOpen] = React.useState(false);
  const [rescheduleOpen, setRescheduleOpen] = React.useState(false);
  const status = booking.status;
  const held = BLOCKING_BOOKING_STATUSES.includes(status);
  const pre = PRE_CONFIRMATION_STATUSES.includes(status);
  const closed = status === 'CANCELLED' || status === 'COMPLETED';

  const confirm = useAction(setBookingStatusAction, { success: withWarnings('Booking confirmed. The date is now held.'), onSuccess: () => setConfirmOpen(false) });
  const move = useAction(setBookingStatusAction, { success: withWarnings('Status updated.') });
  const next = NEXT_STEP[status];

  // Which statuses this person may pick from the "Change status" list.
  const choices = (Object.keys(BOOKING_STATUS_LABELS) as BookingStatus[]).filter((s) => {
    if (s === status || s === 'CANCELLED' || s === 'RESCHEDULED') return false;
    if (canConfirm) return true;
    // Without confirm rights, only moves that do not change availability.
    return pre ? PRE_CONFIRMATION_STATUSES.includes(s) : held && BLOCKING_BOOKING_STATUSES.includes(s);
  });

  const [statusOpen, setStatusOpen] = React.useState(false);
  const showMenu = canEdit || canConfirm;

  return (
    <>
      {pre && canConfirm && (
        <Button type="button" variant="primary" onClick={() => setConfirmOpen(true)}>
          <Check className="h-4 w-4" /> Confirm booking
        </Button>
      )}
      {next && canEdit && (
        <Button type="button" variant="primary" pending={move.pending} onClick={() => move.run({ id: booking.id, status: next.status })}>
          {next.label}
        </Button>
      )}
      {status === 'CANCELLED' && canConfirm && (
        <Button type="button" pending={move.pending} onClick={() => move.run({ id: booking.id, status: 'INQUIRY', note: 'Reopened.' })}>
          Reopen as inquiry
        </Button>
      )}

      {showMenu && (
        <Menu>
          {canEdit && !closed && (
            <Link href={`/admin/bookings/${booking.id}/edit`} className={menuItemClass} role="menuitem">
              <Pencil className="h-4 w-4 text-muted" /> Edit details
            </Link>
          )}
          {canConfirm && !closed && (
            <button type="button" className={menuItemClass} role="menuitem" onClick={() => setRescheduleOpen(true)}>
              <CalendarClock className="h-4 w-4 text-muted" /> Reschedule
            </button>
          )}
          {canEdit && status !== 'CANCELLED' && choices.length > 0 && (
            <button type="button" className={menuItemClass} role="menuitem" onClick={() => setStatusOpen(true)}>
              <ListChecks className="h-4 w-4 text-muted" /> Change status
            </button>
          )}
          {canConfirm && !closed && (
            <button type="button" className={menuItemClass} role="menuitem" onClick={() => setCancelOpen(true)}>
              <Ban className="h-4 w-4 text-muted" /> Cancel booking
            </button>
          )}
          {canConfirm && !hasPayments && (pre || status === 'CANCELLED') && (
            <ConfirmAction
              label={<><Trash2 className="h-4 w-4 text-muted" /> Delete</>}
              variant="ghost"
              className={menuItemClass}
              title={`Delete ${booking.reference}?`}
              description="Use this only for bookings created by mistake. It is removed from lists and the calendar; the audit log keeps a record."
              confirmLabel="Delete booking"
              confirmVariant="danger"
              success="Booking deleted."
              action={() => deleteBookingAction({ id: booking.id })}
              onDone={() => router.push('/admin/bookings')}
            />
          )}
        </Menu>
      )}

      <Dialog
        open={statusOpen}
        onClose={() => setStatusOpen(false)}
        title="Change status"
        description={`Currently ${BOOKING_STATUS_LABELS[status]}.`}
        size="sm"
      >
        <ul className="space-y-1">
          {choices.map((s) => (
            <li key={s}>
              <button
                type="button"
                className={menuItemClass}
                disabled={move.pending}
                onClick={() => {
                  setStatusOpen(false);
                  if (s === 'CONFIRMED' && pre) return setConfirmOpen(true);
                  move.run({ id: booking.id, status: s });
                }}
              >
                <Badge tone={BOOKING_STATUS_TONES[s]} dot>
                  {BOOKING_STATUS_LABELS[s]}
                </Badge>
                {BLOCKING_BOOKING_STATUSES.includes(s) && !held && <span className="ml-auto text-[13px] text-muted">holds the date</span>}
                {!BLOCKING_BOOKING_STATUSES.includes(s) && held && <span className="ml-auto text-[13px] text-muted">releases the date</span>}
              </button>
            </li>
          ))}
        </ul>
      </Dialog>

      <Dialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title={`Confirm ${booking.reference}`}
        description={`${formatDate(booking.eventDate, 'long')}`}
        size="sm"
        footer={
          <>
            <Button type="button" onClick={() => setConfirmOpen(false)}>
              Not yet
            </Button>
            <Button type="button" variant="primary" pending={confirm.pending} onClick={() => confirm.run({ id: booking.id, status: 'CONFIRMED' })}>
              Confirm and hold date
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-sm text-ink-2">
          <p>Confirming holds this date and time on the calendar. It then counts against capacity and blocks overlapping bookings for the assigned team.</p>
          {received !== null && !isProjectSession && (
            <p className={received > 0 ? 'text-ok' : 'text-warn'}>
              {received > 0 ? `Advance received: ${money(received)}.` : 'No advance has been recorded yet.'}
            </p>
          )}
          <AvailabilityHint bookingId={booking.id} date={booking.eventDate} start={booking.startTime ?? ''} end={booking.endTime ?? ''} assignees={booking.assignees} />
          <FormError error={confirm.error} />
        </div>
      </Dialog>

      {cancelOpen && (
        <CancelDialog
          open
          onClose={() => setCancelOpen(false)}
          title={`Cancel ${booking.reference}`}
          noun={isProjectSession ? 'Session' : 'Booking'}
          intro={
            isProjectSession
              ? `This session's date is released and its open tasks cancelled. Money is handled on ${projectReference ?? 'the project'}; cancel the project there to settle charges and refunds.`
              : 'The date is released and open tasks are cancelled. The client gets a WhatsApp update if they agreed to messages.'
          }
          money={cancelMoney}
          today={today}
          canRecordRefund={canRecordRefund}
          action={(i) => cancelBookingAction({ id: booking.id, ...i })}
        />
      )}

      {rescheduleOpen && (
        <RescheduleDialog
          onClose={() => setRescheduleOpen(false)}
          booking={booking}
          held={held}
          today={today}
          rescheduleCount={rescheduleCount}
          policy={policy}
        />
      )}
    </>
  );
}

function RescheduleDialog({
  onClose,
  booking,
  held,
  today,
  rescheduleCount,
  policy,
}: {
  onClose: () => void;
  booking: { id: string; eventDate: string; startTime: string | null; endTime: string | null; assignees: string[] };
  held: boolean;
  today: string;
  rescheduleCount: number;
  policy: StudioPolicies | null;
}) {
  const [date, setDate] = React.useState(booking.eventDate);
  const [start, setStart] = React.useState(booking.startTime ?? '');
  const [end, setEnd] = React.useState(booking.endTime ?? '');
  const [reason, setReason] = React.useState('');
  const [addFee, setAddFee] = React.useState(true);
  const run = useAction(rescheduleBookingAction, {
    success: (d) => `Booking rescheduled.${d.feeAdded ? ` Date-change fee of ${money(d.feeAdded)} added.` : ''}${d.warnings.length ? ` ${d.warnings.join(' ')}` : ''}`,
    onSuccess: onClose,
  });

  // The policy applies to a held booking moving to another date; a time change on the same day is free.
  const outcome =
    policy && held && date && date !== booking.eventDate
      ? rescheduleOutcome({ eventDate: booking.eventDate, requestDate: today, newDate: date, rescheduleCount, policy })
      : null;
  const fee = outcome && !outcome.free ? outcome.fee : 0;

  return (
    <Dialog
      open
      onClose={onClose}
      title="Reschedule"
      description={held ? 'The new date is checked against capacity and team availability before it is saved.' : 'This booking is not holding a date yet, so only the details change.'}
      size="sm"
      footer={
        <>
          <Button type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            pending={run.pending}
            disabled={!date || !reason.trim()}
            onClick={() => run.run({ id: booking.id, eventDate: date, startTime: start || null, endTime: end || null, reason, addFee: fee > 0 && addFee })}
          >
            Save new date
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="New date" name="rs-date" required error={run.fieldErrors.eventDate}>
          <Input name="rs-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Start" name="rs-start">
            <Input name="rs-start" type="time" value={start} onChange={(e) => setStart(e.target.value)} />
          </Field>
          <Field label="End" name="rs-end" error={run.fieldErrors.endTime}>
            <Input name="rs-end" type="time" value={end} onChange={(e) => setEnd(e.target.value)} />
          </Field>
        </div>
        <Field label="Reason" name="rs-reason" required error={run.fieldErrors.reason}>
          <Textarea name="rs-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Family asked to move the reception" />
        </Field>
        {outcome && (
          <div className="space-y-2 rounded-xl border border-line bg-surface-2/60 p-3.5 text-sm">
            <p className="text-ink">
              {outcome.free
                ? `Free date change: requested ${outcome.daysBefore} day${outcome.daysBefore === 1 ? '' : 's'} before the event.`
                : `Requested ${outcome.daysBefore} day${outcome.daysBefore === 1 ? '' : 's'} before the event: the policy fee is ${money(outcome.fee)}.`}
            </p>
            {rescheduleCount > 0 && <p className="text-[13px] text-muted">Moved {rescheduleCount} time{rescheduleCount === 1 ? '' : 's'} before.</p>}
            {outcome.problems.map((p) => (
              <p key={p} className="text-[13px] text-warn">
                {p} You can still go ahead.
              </p>
            ))}
            {fee > 0 && (
              <Checkbox
                label={`Add the ${money(fee)} date-change fee to the booking`}
                description="Untick to waive it. The timeline records the decision either way."
                checked={addFee}
                onChange={(e) => setAddFee(e.target.checked)}
              />
            )}
          </div>
        )}
        {held && <AvailabilityHint bookingId={booking.id} date={date} start={start} end={end} assignees={booking.assignees} />}
        <FormError error={run.error} />
      </div>
    </Dialog>
  );
}
