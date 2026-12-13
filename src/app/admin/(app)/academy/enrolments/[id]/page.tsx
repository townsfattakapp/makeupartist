import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Mail, MessageCircle, Phone } from 'lucide-react';
import { requirePageUser, userCan } from '@/lib/server/auth/guard';
import { getEnrolment, listFeePayments } from '@/lib/server/domain/academy';
import { Badge, KeyValue, NoAccess, PageHeader, Panel, Table, Td, Th } from '@/components/admin/primitives';
import { ENROLMENT_STATUSES, ENROLMENT_STATUS_TONES } from '@/lib/academy';
import { PAYMENT_KINDS, PAYMENT_METHODS } from '@/lib/constants';
import { formatDate, formatDateTime, money, todayISO, whatsappLink } from '@/lib/format';
import { cn } from '@/lib/cn';
import { EnrolmentActions, FeeTermsButton, RecordFeePayment, VoidFeePayment } from './EnrolmentControls';

export const metadata = { title: 'Student · Academy' };

export default async function EnrolmentPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePageUser();
  if (!userCan(user, 'academy.view')) return <NoAccess what="the academy" />;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const e = await getEnrolment(id);
  if (!e) notFound();
  const canEdit = userCan(user, 'academy.manage');
  const showMoney = userCan(user, 'finance.view');
  const payments = showMoney ? await listFeePayments(e.id) : [];
  const today = todayISO();
  const m = e.money;
  const wa = whatsappLink(e.whatsapp ?? e.phone);

  return (
    <>
      <PageHeader
        back={{
          href: `/admin/academy/batches/${e.batchId}`,
          label: e.batchLabel ? `${e.courseTitle}: ${e.batchLabel}` : e.courseTitle,
        }}
        title={e.studentName}
        meta={
          <>
            <Badge tone={ENROLMENT_STATUS_TONES[e.status]} dot>
              {ENROLMENT_STATUSES[e.status]}
            </Badge>
            <span className="text-[13px] text-muted">
              {e.courseTitle} · starts {formatDate(e.batchStartDate)}
            </span>
            {e.certificateIssuedOn && <Badge tone="info">Certificate issued {formatDate(e.certificateIssuedOn)}</Badge>}
          </>
        }
        actions={canEdit && <EnrolmentActions id={e.id} status={e.status} certificateIssuedOn={e.certificateIssuedOn} today={today} />}
      />

      {e.status === 'DROPPED' && (
        <div className="mb-5 rounded-xl border border-line bg-surface-2 px-4 py-3 text-sm text-ink-2">
          Dropped out: <span className="font-medium text-ink">{e.droppedReason}</span>
          {showMoney && m.received > 0 && <span> · {money(m.received)} received. Record a refund if one is due.</span>}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(300px,360px)]">
        <div className="min-w-0 space-y-5">
          {showMoney && (
            <Panel title="Fee" actions={canEdit && <FeeTermsButton id={e.id} feeAgreed={m.feeAgreed} discount={m.discount} notes={e.notes} />}>
              {m.value === null ? (
                <p className="text-sm text-ink-2">No fee agreed yet. Set it once you have agreed it with the student, so the balance can be tracked.</p>
              ) : (
                <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                  <div>
                    <dt className="text-[13px] text-muted">Fee</dt>
                    <dd className="tabular mt-0.5 font-medium">{money(m.feeAgreed)}</dd>
                  </div>
                  <div>
                    <dt className="text-[13px] text-muted">Discount</dt>
                    <dd className="tabular mt-0.5">{m.discount ? `− ${money(m.discount)}` : '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-[13px] text-muted">Received</dt>
                    <dd className="tabular mt-0.5">{money(m.received)}</dd>
                  </div>
                  <div>
                    <dt className="text-[13px] text-muted">{m.balance !== null && m.balance < 0 ? 'Paid in excess' : 'Balance due'}</dt>
                    <dd className={cn('tabular mt-0.5 font-semibold', m.balance && m.balance > 0 ? 'text-ink' : 'text-ok')}>{money(Math.abs(m.balance ?? 0))}</dd>
                  </div>
                </dl>
              )}
            </Panel>
          )}

          {showMoney && (
            <Panel
              title="Payments"
              description="Course-fee payments and refunds. They count in cash received with the studio’s other payments."
              actions={userCan(user, 'payments.record') && <RecordFeePayment enrolmentId={e.id} balance={m.balance} received={m.received} today={today} />}
              bodyClassName="p-0"
            >
              {payments.length === 0 ? (
                <p className="px-4 py-4 text-sm text-muted sm:px-5">No payments recorded yet.</p>
              ) : (
                <>
                  <ul className="divide-y divide-line sm:hidden">
                    {payments.map((p) => (
                      <li key={p.id} className={cn('flex items-start justify-between gap-3 px-4 py-3', p.voidedAt && 'text-muted')}>
                        <div className="min-w-0">
                          <Link
                            href={`/admin/academy/enrolments/${e.id}/receipt/${p.id}`}
                            className={cn('tabular font-medium hover:underline', p.voidedAt && 'line-through')}
                          >
                            {p.receiptNumber}
                          </Link>
                          <p className="text-[13px] text-muted">
                            {formatDate(p.paidOn)} · {PAYMENT_KINDS[p.kind]} · {PAYMENT_METHODS[p.method]}
                          </p>
                          {p.voidedAt && <p className="text-[13px]">Void: {p.voidReason}</p>}
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-1">
                          <span className="tabular">{p.kind === 'REFUND' ? `− ${money(p.amount)}` : money(p.amount)}</span>
                          {!p.voidedAt && userCan(user, 'payments.void') && <VoidFeePayment id={p.id} receiptNumber={p.receiptNumber} />}
                        </div>
                      </li>
                    ))}
                  </ul>
                  <div className="hidden sm:block">
                    <Table className="rounded-none border-0">
                      <thead>
                        <tr>
                          <Th>Receipt</Th>
                          <Th>Date</Th>
                          <Th>Type</Th>
                          <Th align="right">Amount</Th>
                          <Th />
                        </tr>
                      </thead>
                      <tbody>
                        {payments.map((p) => (
                          <tr key={p.id} className={cn(p.voidedAt && 'text-muted')}>
                            <Td>
                              <Link
                                href={`/admin/academy/enrolments/${e.id}/receipt/${p.id}`}
                                className={cn('tabular font-medium hover:underline', p.voidedAt && 'line-through')}
                              >
                                {p.receiptNumber}
                              </Link>
                              {p.voidedAt && <div className="text-[13px]">Void: {p.voidReason}</div>}
                            </Td>
                            <Td>{formatDate(p.paidOn)}</Td>
                            <Td>
                              {PAYMENT_KINDS[p.kind]}
                              <div className="text-[13px] text-muted">{PAYMENT_METHODS[p.method]}</div>
                            </Td>
                            <Td align="right">{p.kind === 'REFUND' ? `− ${money(p.amount)}` : money(p.amount)}</Td>
                            <Td align="right">{!p.voidedAt && userCan(user, 'payments.void') && <VoidFeePayment id={p.id} receiptNumber={p.receiptNumber} />}</Td>
                          </tr>
                        ))}
                      </tbody>
                    </Table>
                  </div>
                </>
              )}
            </Panel>
          )}

          {!showMoney && (
            <Panel title="Fees">
              <p className="text-sm text-ink-2">Fees and payments are visible to the owner, manager and accountant.</p>
            </Panel>
          )}
        </div>

        <div className="min-w-0 space-y-5">
          <Panel title="Student">
            <ul className="space-y-2 text-sm">
              {e.phone && (
                <li className="flex items-center gap-2">
                  <Phone className="h-3.5 w-3.5 text-muted" />
                  <a href={`tel:${e.phone}`} className="hover:underline">
                    {e.phone}
                  </a>
                </li>
              )}
              {wa && (
                <li className="flex items-center gap-2">
                  <MessageCircle className="h-3.5 w-3.5 text-muted" />
                  <a href={wa} target="_blank" rel="noopener" className="hover:underline">
                    {e.whatsapp ?? e.phone} (WhatsApp)
                  </a>
                </li>
              )}
              {e.email && (
                <li className="flex items-center gap-2">
                  <Mail className="h-3.5 w-3.5 text-muted" />
                  <a href={`mailto:${e.email}`} className="truncate hover:underline">
                    {e.email}
                  </a>
                </li>
              )}
            </ul>
            <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 border-t border-line pt-3 text-[13px]">
              <Link href={`/admin/customers/${e.customerId}`} className="text-accent-ink hover:underline">
                Customer profile →
              </Link>
              {e.applicationId && (
                <Link href={`/admin/academy/applications/${e.applicationId}`} className="text-accent-ink hover:underline">
                  Application {e.applicationReference} →
                </Link>
              )}
            </div>
          </Panel>
          <Panel title="Enrolment">
            <KeyValue
              items={[
                { label: 'Course', value: e.courseTitle },
                {
                  label: 'Batch',
                  value: e.batchLabel ?? `${formatDate(e.batchStartDate)} – ${formatDate(e.batchEndDate)}`,
                },
                { label: 'Enrolled', value: formatDateTime(e.createdAt) },
                {
                  label: 'Certificate',
                  value: e.certificateIssuedOn ? formatDate(e.certificateIssuedOn, 'long') : 'Not issued',
                },
                {
                  label: 'Notes',
                  value: e.notes && <span className="whitespace-pre-line">{e.notes}</span>,
                  full: true,
                },
              ]}
            />
          </Panel>
        </div>
      </div>
    </>
  );
}
