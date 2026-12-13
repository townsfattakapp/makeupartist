import Link from 'next/link';
import { requirePageUser, userCan } from '@/lib/server/auth/guard';
import { listReceivables, listRefundsDue } from '@/lib/server/domain/finance';
import { receivableTotals } from '@/lib/server/domain/reports';
import { BOOKING_STATUS_LABELS, PROJECT_STATUSES, type BookingStatus, type ProjectStatus } from '@/lib/constants';
import { ENROLMENT_STATUSES, type EnrolmentStatus } from '@/lib/academy';
import { formatDate, money, number, roundMoney, todayISO } from '@/lib/format';
import { cn } from '@/lib/cn';
import { Badge, EmptyState, LinkButton, MobileList, NoAccess, PageHeader, Stat, Table, Td, Th } from '@/components/admin/primitives';
import { WhatsAppComposer } from '@/components/admin/WhatsAppComposer';
import { FinanceNav } from '../_components/FinanceNav';
import { RecordRefund } from './RecordRefund';

export const metadata = { title: 'Receivables' };

export default async function ReceivablesPage() {
  const user = await requirePageUser();
  if (!userCan(user, 'finance.view')) return <NoAccess what="receivables" />;
  const [rows, totals, refunds] = await Promise.all([listReceivables(500), receivableTotals(), listRefundsDue(200)]);
  const today = todayISO();
  const canMessage = userCan(user, 'messages.send');
  const canRecord = userCan(user, 'payments.record');

  const refundTotal = roundMoney(refunds.reduce((sum, r) => sum + r.refundDue, 0));
  const href = (r: { kind: string; id: string }) =>
    r.kind === 'PROJECT' ? `/admin/projects/${r.id}` : r.kind === 'ENROLMENT' ? `/admin/academy/enrolments/${r.id}` : `/admin/bookings/${r.id}`;
  const statusLabel = (r: { kind: string; status: string }) =>
    r.kind === 'PROJECT'
      ? PROJECT_STATUSES[r.status as ProjectStatus] ?? r.status
      : r.kind === 'ENROLMENT'
        ? ENROLMENT_STATUSES[r.status as EnrolmentStatus] ?? r.status
        : BOOKING_STATUS_LABELS[r.status as BookingStatus] ?? r.status;
  const kindLabel = (r: { kind: string; reason: string }) =>
    r.reason === 'ACADEMY_FEE' ? 'Course fee · ' : r.reason === 'CANCELLATION_CHARGE' ? 'Cancellation charge · ' : r.kind === 'PROJECT' ? 'Project · ' : '';
  // The payment reminder template names a booking and its event date, so it is offered for
  // bookings and projects only. Course fees are followed up from the student's page.
  const links = (r: { kind: string; id: string }) => (r.kind === 'PROJECT' ? { projectId: r.id } : r.kind === 'BOOKING' ? { bookingId: r.id } : null);
  // A balance is overdue once the event (or the course) is over; a decided cancellation charge is due now.
  const isPast = (r: { reason: string; startDate: string | null; endDate: string | null }) =>
    r.reason === 'CANCELLATION_CHARGE' || (r.endDate ?? r.startDate ?? today) < today;
  const pastLabel = (r: { reason: string }) => (r.reason === 'CANCELLATION_CHARGE' ? 'Cancelled' : r.reason === 'ACADEMY_FEE' ? 'Course ended' : 'Event passed');
  const breakdown = [
    totals.cancellationCount > 0 && `${money(totals.cancellationTotal)} in cancellation charges`,
    totals.academyCount > 0 && `${money(totals.academyTotal)} in course fees`,
  ].filter(Boolean);

  return (
    <>
      <PageHeader
        title="Receivables"
        description="Money still to collect: confirmed bookings and projects, unpaid cancellation charges and academy course fees, soonest date first."
        actions={canRecord ? <LinkButton href="/admin/finance/payments?record=1" variant="primary">Record payment</LinkButton> : undefined}
      />
      <FinanceNav active="receivables" />

      <section aria-label="Totals" className="mb-5 grid grid-cols-2 gap-3">
        <Stat
          label="To collect"
          value={money(totals.total)}
          hint={`${number(totals.count)} to follow up${breakdown.length ? `, including ${breakdown.join(' and ')}` : ''}`}
        />
        <Stat
          label="After the event"
          value={money(totals.pastTotal)}
          tone={totals.pastTotal > 0 ? 'danger' : undefined}
          hint={totals.pastCount ? `${number(totals.pastCount)} confirmed event${totals.pastCount === 1 ? '' : 's'} already happened` : 'No finished event left unpaid'}
        />
      </section>

      {rows.length === 0 ? (
        <EmptyState title="Nothing to collect" description="Every confirmed booking and project, cancellation charge and course fee is paid in full." />
      ) : (
        <>
          <div className="hidden md:block">
            <Table>
              <thead>
                <tr>
                  <Th>Date</Th>
                  <Th>Client</Th>
                  <Th>For</Th>
                  <Th align="right">Agreed</Th>
                  <Th align="right">Received</Th>
                  <Th align="right">Balance</Th>
                  <Th>
                    <span className="sr-only">Remind</span>
                  </Th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const past = isPast(r);
                  const remind = links(r);
                  return (
                    <tr key={`${r.kind}-${r.id}`}>
                      <Td className="whitespace-nowrap">
                        {formatDate(r.startDate)}
                        {past && (
                          <span className="block">
                            <Badge tone="danger">{pastLabel(r)}</Badge>
                          </span>
                        )}
                      </Td>
                      <Td>
                        <Link href={`/admin/customers/${r.customerId}`} className="hover:underline">
                          {r.customerName}
                        </Link>
                        {r.customerPhone && <span className="block text-[13px] text-muted">{r.customerPhone}</span>}
                      </Td>
                      <Td>
                        <Link href={href(r)} className="hover:underline">
                          <span className="tabular text-muted">{r.reference}</span> {r.title}
                        </Link>
                        <span className="block text-[13px] text-muted">
                          {kindLabel(r)}
                          {statusLabel(r)}
                        </span>
                      </Td>
                      <Td align="right">{money(r.value)}</Td>
                      <Td align="right">{money(r.received)}</Td>
                      <Td align="right" className={cn('font-medium', past ? 'text-bad' : 'text-warn')}>
                        {money(r.balance)}
                      </Td>
                      <Td className="text-right">
                        {canMessage && remind && <WhatsAppComposer links={remind} defaultTemplate="payment_reminder" label="Remind" size="sm" variant="ghost" />}
                      </Td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          </div>
          <div className="md:hidden">
            <MobileList>
              {rows.map((r) => {
                const past = isPast(r);
                const remind = links(r);
                return (
                  <li key={`${r.kind}-${r.id}`} className="px-4 py-3">
                    <div className="flex items-start justify-between gap-3">
                      <Link href={href(r)} className="min-w-0">
                        <p className="truncate text-sm font-medium text-ink">{r.customerName}</p>
                        <p className="truncate text-[13px] text-muted">
                          {kindLabel(r)}
                          {[r.reference, formatDate(r.startDate)].filter(Boolean).join(' · ')}
                        </p>
                        <p className="tabular text-[13px] text-muted">
                          {money(r.received)} of {money(r.value)} received
                        </p>
                      </Link>
                      <div className="shrink-0 text-right">
                        <span className={cn('tabular block text-sm font-semibold', past ? 'text-bad' : 'text-warn')}>{money(r.balance)}</span>
                        {past && <span className="text-[12px] text-bad">{pastLabel(r)}</span>}
                      </div>
                    </div>
                    {canMessage && remind && (
                      <div className="mt-2">
                        <WhatsAppComposer links={remind} defaultTemplate="payment_reminder" label="Send reminder" size="sm" />
                      </div>
                    )}
                  </li>
                );
              })}
            </MobileList>
          </div>
        </>
      )}

      {refunds.length > 0 && (
        <section aria-labelledby="refunds-due" className="mt-8">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="refunds-due" className="text-[15px] font-semibold text-ink">
              Refunds due
            </h2>
            <p className="text-[13px] text-muted">
              {money(refundTotal)} to return on {number(refunds.length)} account{refunds.length === 1 ? '' : 's'}: cancellations and overpayments.
            </p>
          </div>
          <MobileList>
            {refunds.map((r) => (
              <li key={`${r.kind}-${r.id}`} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <Link href={href(r)} className="text-sm font-medium text-ink hover:underline">
                    <span className="tabular text-muted">{r.reference}</span> {r.title}
                  </Link>
                  <p className="text-[13px] text-muted">
                    <Link href={`/admin/customers/${r.customerId}`} className="hover:underline">
                      {r.customerName}
                    </Link>
                    {r.customerPhone ? ` · ${r.customerPhone}` : ''} · {r.kind === 'ENROLMENT' ? 'Course fee · ' : ''}
                    {r.isCancelled ? 'Cancelled' : statusLabel(r)} · {formatDate(r.startDate)}
                  </p>
                  <p className="tabular text-[13px] text-muted">
                    Paid {money(r.received)}, {r.isCancelled ? 'cancellation charge' : r.kind === 'ENROLMENT' ? 'course fee' : 'value'} {money(r.value)}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <span className="tabular text-sm font-semibold text-bad">{money(r.refundDue)}</span>
                  {canRecord && r.kind === 'ENROLMENT' && (
                    <LinkButton href={href(r)} size="sm">
                      Refund on the student page
                    </LinkButton>
                  )}
                  {canRecord && r.kind !== 'ENROLMENT' && (
                    <RecordRefund
                      target={r.kind === 'PROJECT' ? { projectId: r.id } : { bookingId: r.id }}
                      reference={r.reference}
                      customerName={r.customerName}
                      refundDue={r.refundDue}
                      today={today}
                    />
                  )}
                </div>
              </li>
            ))}
          </MobileList>
        </section>
      )}
    </>
  );
}
