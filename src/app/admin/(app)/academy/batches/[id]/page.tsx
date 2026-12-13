import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AlertTriangle, CalendarDays } from 'lucide-react';
import { requirePageUser, userCan } from '@/lib/server/auth/guard';
import { getBatch, getTeachingConflicts, listApplications, listEnrolments } from '@/lib/server/domain/academy';
import { Badge, EmptyState, KeyValue, LinkButton, MobileList, Money, NoAccess, PageHeader, Panel, Stat, Table, Td, Th } from '@/components/admin/primitives';
import { BATCH_STATUSES, BATCH_STATUS_TONES, ENROLMENT_STATUSES, ENROLMENT_STATUS_TONES, batchScheduleLabel } from '@/lib/academy';
import { formatDate, money, roundMoney } from '@/lib/format';
import { BatchControls } from './BatchControls';

export const metadata = { title: 'Batch · Academy' };

export default async function BatchPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePageUser();
  if (!userCan(user, 'academy.view')) return <NoAccess what="the academy" />;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const b = await getBatch(id);
  if (!b) notFound();
  const canEdit = userCan(user, 'academy.manage');
  const showMoney = userCan(user, 'finance.view');
  const [students, waitlist, conflicts] = await Promise.all([
    listEnrolments({ batchId: b.id }),
    listApplications({ batchId: b.id, status: ['WAITLISTED'], pageSize: 100 }),
    b.calendarBlocks ? getTeachingConflicts(b.id) : Promise.resolve([]),
  ]);
  const active = students.filter((s) => s.status === 'ENROLLED').length;
  const counted = students.filter((s) => s.status !== 'DROPPED');
  const totals = {
    value: roundMoney(counted.reduce((s, e) => s + (e.money.value ?? 0), 0)),
    received: roundMoney(students.reduce((s, e) => s + e.money.received, 0)),
    due: roundMoney(counted.reduce((s, e) => s + Math.max(0, e.money.balance ?? 0), 0)),
    notSet: counted.filter((e) => e.money.value === null).length,
  };

  return (
    <>
      <PageHeader
        back={{ href: `/admin/academy/courses/${b.courseId}`, label: b.courseTitle }}
        title={b.label ? `${b.courseTitle}: ${b.label}` : b.courseTitle}
        meta={
          <>
            <Badge tone={BATCH_STATUS_TONES[b.status]} dot>
              {BATCH_STATUSES[b.status]}
            </Badge>
            <span className="text-[13px] text-muted">{batchScheduleLabel(b)}</span>
            {b.status === 'OPEN' && !b.coursePublished && <span className="text-[13px] text-warn">Course hidden, so this batch is not on the website</span>}
          </>
        }
        actions={
          canEdit && (
            <>
              {b.status === 'OPEN' && <LinkButton href={`/admin/academy/applications/new?course=${b.courseId}`}>New application</LinkButton>}
              <BatchControls id={b.id} status={b.status} activeStudents={active} />
            </>
          )
        }
      />

      {conflicts.length > 0 && (
        <div className="mb-5 flex gap-3 rounded-xl border border-warn/25 bg-warn-bg px-4 py-3 text-sm text-ink">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warn" />
          <div>
            Teaching time overlaps {conflicts.length === 1 ? 'a confirmed booking' : `${conflicts.length} confirmed bookings`}:{' '}
            {conflicts.map((c, i) => (
              <span key={c.id}>
                {i > 0 && ', '}
                <Link href={`/admin/bookings/${c.id}`} className="font-medium underline underline-offset-2">
                  {c.reference}
                </Link>{' '}
                ({formatDate(c.date)})
              </span>
            ))}
            . Move the booking, change the teacher or adjust the class times.
          </div>
        </div>
      )}

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Seats taken" value={`${b.taken} / ${b.seats}`} hint={b.seatsLeft > 0 ? `${b.seatsLeft} left` : 'Full'} />
        <Stat label="Waitlist" value={String(waitlist.total)} />
        {showMoney ? (
          <>
            <Stat label="Fees agreed" value={money(totals.value)} hint={totals.notSet ? `${totals.notSet} not set yet` : undefined} />
            <Stat label="Received" value={money(totals.received)} hint={totals.due > 0 ? `${money(totals.due)} still due` : 'Nothing due'} />
          </>
        ) : (
          <Stat label="Teaching days reserved" value={String(b.calendarBlocks)} />
        )}
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(300px,360px)]">
        <div className="min-w-0 space-y-5">
          <Panel title="Students" bodyClassName="p-0">
            {students.length === 0 ? (
              <div className="p-4 sm:p-5">
                <EmptyState
                  className="border-0"
                  title="No students yet"
                  description="Enrol applicants from their application page. Enrolling takes a seat; an application alone does not."
                  action={canEdit ? <LinkButton href={`/admin/academy?course=${b.courseId}`}>See applications</LinkButton> : undefined}
                />
              </div>
            ) : (
              <>
                <div className="hidden md:block">
                  <Table className="rounded-none border-0">
                    <thead>
                      <tr>
                        <Th>Student</Th>
                        <Th>Status</Th>
                        {showMoney && <Th align="right">Fee</Th>}
                        {showMoney && <Th align="right">Received</Th>}
                        {showMoney && <Th align="right">Balance</Th>}
                        <Th>Certificate</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {students.map((e) => (
                        <tr key={e.id} className="hover:bg-surface-2/50">
                          <Td>
                            <Link href={`/admin/academy/enrolments/${e.id}`} className="font-medium text-ink hover:underline">
                              {e.studentName}
                            </Link>
                            <div className="text-[13px] text-muted">{e.phone ?? e.email}</div>
                          </Td>
                          <Td>
                            <Badge tone={ENROLMENT_STATUS_TONES[e.status]}>{ENROLMENT_STATUSES[e.status]}</Badge>
                          </Td>
                          {showMoney && <Td align="right">{e.money.value === null ? <span className="text-muted">Not set</span> : <Money value={e.money.value} />}</Td>}
                          {showMoney && (
                            <Td align="right">
                              <Money value={e.money.received} />
                            </Td>
                          )}
                          {showMoney && (
                            <Td align="right">{e.money.balance === null ? <span className="text-muted">—</span> : <span className={e.money.balance > 0 ? 'font-medium text-ink' : 'text-muted'}>{money(e.money.balance)}</span>}</Td>
                          )}
                          <Td>{e.certificateIssuedOn ? formatDate(e.certificateIssuedOn) : <span className="text-muted">—</span>}</Td>
                        </tr>
                      ))}
                    </tbody>
                  </Table>
                </div>
                <div className="md:hidden">
                  <MobileList>
                    {students.map((e) => (
                      <li key={e.id}>
                        <Link href={`/admin/academy/enrolments/${e.id}`} className="block px-4 py-3">
                          <div className="flex items-start justify-between gap-3">
                            <p className="font-medium text-ink">{e.studentName}</p>
                            <Badge tone={ENROLMENT_STATUS_TONES[e.status]}>{ENROLMENT_STATUSES[e.status]}</Badge>
                          </div>
                          {showMoney && e.money.balance !== null && <p className="tabular mt-1 text-[13px] text-ink-2">{e.money.balance > 0 ? `${money(e.money.balance)} due` : 'Paid'}</p>}
                        </Link>
                      </li>
                    ))}
                  </MobileList>
                </div>
              </>
            )}
          </Panel>

          {waitlist.total > 0 && (
            <Panel title="Waitlist" description="Applicants waiting for a seat in this batch. Enrol them from their application when a seat frees up.">
              <ul className="space-y-2 text-sm">
                {waitlist.rows.map((a) => (
                  <li key={a.id} className="flex items-center justify-between gap-3">
                    <Link href={`/admin/academy/applications/${a.id}`} className="font-medium hover:underline">
                      {a.name}
                    </Link>
                    <span className="tabular text-[13px] text-muted">{a.reference}</span>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
        </div>

        <div className="min-w-0 space-y-5">
          <Panel title="Details">
            <KeyValue
              items={[
                { label: 'Dates', value: b.startDate === b.endDate ? formatDate(b.startDate, 'long') : `${formatDate(b.startDate)} – ${formatDate(b.endDate)}` },
                { label: 'Schedule', value: batchScheduleLabel(b) },
                { label: 'Teacher', value: b.teacherName ?? 'Not assigned' },
                ...(showMoney ? [{ label: 'Fee', value: b.fee !== null ? `${money(b.fee)}${b.feeOverride !== null ? ' (this batch)' : ' (course fee)'}` : 'On request' }] : []),
                { label: 'Notes', value: b.notes && <span className="whitespace-pre-line">{b.notes}</span>, full: true },
              ]}
            />
          </Panel>
          <Panel title="Calendar">
            <p className="flex items-start gap-2 text-sm text-ink-2">
              <CalendarDays className="mt-0.5 h-4 w-4 shrink-0 text-muted" />
              {b.reserveCalendar
                ? b.calendarBlocks
                  ? `${b.calendarBlocks} teaching day${b.calendarBlocks === 1 ? '' : 's'} reserved ${b.teacherName ? `for ${b.teacherName}` : 'for the whole studio'}. Clients cannot book that time.`
                  : 'Teaching time is not reserved (the batch is cancelled).'
                : 'Teaching time is not reserved in the calendar. Edit the batch to reserve it.'}
            </p>
            {b.calendarBlocks > 0 && (
              <Link href={`/admin/calendar?date=${b.startDate}`} className="mt-3 inline-block text-[13px] text-accent-ink hover:underline">
                Open the calendar →
              </Link>
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}
