import Link from 'next/link';
import { requirePageUser, userCan } from '@/lib/server/auth/guard';
import { listPayments } from '@/lib/server/domain/finance';
import { paymentTotals, PERIOD_OPTIONS, resolvePeriod } from '@/lib/server/domain/reports';
import { getSettings } from '@/lib/server/domain/settings';
import { PAYMENT_KINDS, PAYMENT_METHODS, options, type PaymentKind } from '@/lib/constants';
import { formatDate, money, number, todayISO } from '@/lib/format';
import { cn } from '@/lib/cn';
import { Badge, EmptyState, LinkButton, MobileList, NoAccess, PageHeader, Stat, Table, Td, Th, buttonClass } from '@/components/admin/primitives';
import { FinanceNav } from '../_components/FinanceNav';
import { PeriodPicker } from '../_components/PeriodPicker';
import { RecordPaymentDialog } from './RecordPaymentDialog';
import { VoidPaymentButton } from './VoidPaymentButton';

export const metadata = { title: 'Payments' };

type SP = Promise<{ period?: string; from?: string; to?: string; method?: string; kind?: string; voided?: string; record?: string }>;

const KIND_TONE: Record<PaymentKind, 'success' | 'info' | 'neutral' | 'danger' | 'accent'> = {
  ADVANCE: 'accent',
  PARTIAL: 'info',
  FINAL: 'success',
  ADDITIONAL: 'info',
  REFUND: 'danger',
};

export default async function PaymentsPage({ searchParams }: { searchParams: SP }) {
  const user = await requirePageUser();
  if (!userCan(user, 'finance.view')) return <NoAccess what="payments" />;
  const sp = await searchParams;
  const period = resolvePeriod(sp);
  const method = sp.method && sp.method in PAYMENT_METHODS ? sp.method : undefined;
  const kind = sp.kind && sp.kind in PAYMENT_KINDS ? sp.kind : undefined;
  const includeVoided = sp.voided === '1';
  const [payments, totals, settings] = await Promise.all([
    listPayments({ from: period.from, to: period.to, method, kind, includeVoided, limit: 500 }),
    paymentTotals({ from: period.from, to: period.to, method, kind }),
    getSettings(),
  ]);
  const canRecord = userCan(user, 'payments.record');
  const canVoid = userCan(user, 'payments.void');
  const exportQs = new URLSearchParams({ report: 'payment-ledger', period: period.key, from: period.from, to: period.to, ...(method ? { method } : {}), ...(kind ? { kind } : {}), ...(includeVoided ? { voided: '1' } : {}) });

  const contractLink = (p: (typeof payments)[number]) =>
    p.projectId ? (
      <Link href={`/admin/projects/${p.projectId}`} className="hover:underline">
        {p.projectReference}
      </Link>
    ) : p.bookingId ? (
      <Link href={`/admin/bookings/${p.bookingId}`} className="hover:underline">
        {p.bookingReference}
      </Link>
    ) : p.enrolmentId ? (
      <Link href={`/admin/academy/enrolments/${p.enrolmentId}`} className="hover:underline" title={p.contractTitle ?? undefined}>
        Course fee
        {p.contractTitle && <span className="block max-w-[14rem] truncate text-[13px] text-muted">{p.contractTitle}</span>}
      </Link>
    ) : (
      '—'
    );

  return (
    <>
      <PageHeader
        title="Payments"
        description={`Every payment and refund received · ${period.label}`}
        actions={
          <>
            <LinkButton href={`/admin/reports/export?${exportQs}`} prefetch={false}>
              Export CSV
            </LinkButton>
            {canRecord && <RecordPaymentDialog initialOpen={sp.record === '1'} today={todayISO()} advancePercent={settings.advancePercent} />}
          </>
        }
      />
      <FinanceNav active="payments" />
      <PeriodPicker period={period.key} from={period.from} to={period.to} options={PERIOD_OPTIONS}>
        <form method="get" className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="period" value={period.key} />
          {period.key === 'custom' && (
            <>
              <input type="hidden" name="from" value={period.from} />
              <input type="hidden" name="to" value={period.to} />
            </>
          )}
          <select name="method" defaultValue={method ?? ''} aria-label="Method" className="h-10 rounded-lg border border-line bg-surface px-3 pr-8 text-sm text-ink">
            <option value="">All methods</option>
            {options.paymentMethod.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <select name="kind" defaultValue={kind ?? ''} aria-label="Type" className="h-10 rounded-lg border border-line bg-surface px-3 pr-8 text-sm text-ink">
            <option value="">All types</option>
            {options.paymentKind.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <label className="flex h-10 items-center gap-2 px-1 text-sm text-ink-2">
            <input type="checkbox" name="voided" value="1" defaultChecked={includeVoided} className="h-4 w-4 accent-[var(--ink)]" /> Show voided
          </label>
          <button type="submit" className={buttonClass('secondary', 'md')}>
            Filter
          </button>
        </form>
      </PeriodPicker>

      <section aria-label="Totals" className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Received" value={money(totals.received)} hint={`${number(totals.count)} payment${totals.count === 1 ? '' : 's'}`} />
        <Stat label="Refunded" value={money(totals.refunds)} />
        <Stat label="Net received" value={money(totals.net)} />
        <Stat label="Voided" value={number(totals.voidedCount)} hint="Excluded from every total" />
      </section>

      {payments.length === 0 ? (
        <EmptyState
          title="No payments in this period"
          description={canRecord ? 'Record an advance or a part payment and it will appear here with its receipt.' : 'Try a different period or filter.'}
        />
      ) : (
        <>
          <div className="hidden md:block">
            <Table>
              <thead>
                <tr>
                  <Th>Date</Th>
                  <Th>Receipt</Th>
                  <Th>Client</Th>
                  <Th>For</Th>
                  <Th>Type</Th>
                  <Th>Method</Th>
                  <Th align="right">Amount</Th>
                  <Th>
                    <span className="sr-only">Actions</span>
                  </Th>
                </tr>
              </thead>
              <tbody>
                {payments.map((p) => (
                  <tr key={p.id} className={cn(p.voidedAt && 'text-muted')}>
                    <Td className="whitespace-nowrap">{formatDate(p.paidOn)}</Td>
                    <Td className="tabular whitespace-nowrap">
                      <Link href={`/admin/finance/payments/${p.id}/receipt`} className={cn('hover:underline', p.voidedAt && 'line-through')}>
                        {p.receiptNumber}
                      </Link>
                    </Td>
                    <Td>
                      <Link href={`/admin/customers/${p.customerId}`} className="hover:underline">
                        {p.customerName}
                      </Link>
                    </Td>
                    <Td className="tabular whitespace-nowrap">{contractLink(p)}</Td>
                    <Td>
                      {p.voidedAt ? (
                        <Badge tone="neutral" className="line-through">
                          Void
                        </Badge>
                      ) : (
                        <Badge tone={KIND_TONE[p.kind]}>{PAYMENT_KINDS[p.kind]}</Badge>
                      )}
                    </Td>
                    <Td className="whitespace-nowrap">
                      {PAYMENT_METHODS[p.method]}
                      {p.transactionRef && <span className="block text-[13px] text-muted">{p.transactionRef}</span>}
                    </Td>
                    <Td align="right" className={cn('whitespace-nowrap', p.voidedAt && 'line-through', !p.voidedAt && p.kind === 'REFUND' && 'text-bad')}>
                      {p.kind === 'REFUND' ? '−' : ''}
                      {money(p.amount)}
                    </Td>
                    <Td className="whitespace-nowrap text-right">
                      {!p.voidedAt && canVoid && <VoidPaymentButton id={p.id} receiptNumber={p.receiptNumber} />}
                      {p.voidedAt && <span className="text-[13px]" title={p.voidReason ?? undefined}>Voided</span>}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
          <div className="md:hidden">
            <MobileList>
              {payments.map((p) => (
                <li key={p.id} className={cn('px-4 py-3', p.voidedAt && 'text-muted')}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <Link href={`/admin/finance/payments/${p.id}/receipt`} className="block truncate text-sm font-medium text-ink">
                        {p.customerName}
                      </Link>
                      <p className="text-[13px] text-muted">
                        {formatDate(p.paidOn)} · {p.voidedAt ? 'Void' : PAYMENT_KINDS[p.kind]} · {PAYMENT_METHODS[p.method]}
                      </p>
                      <p className="tabular text-[13px] text-muted">
                        {p.receiptNumber} · {p.projectReference ?? p.bookingReference ?? (p.enrolmentId ? `Course fee${p.contractTitle ? `: ${p.contractTitle}` : ''}` : '')}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <span className={cn('tabular text-sm font-medium', p.voidedAt && 'line-through', !p.voidedAt && p.kind === 'REFUND' && 'text-bad')}>
                        {p.kind === 'REFUND' ? '−' : ''}
                        {money(p.amount)}
                      </span>
                      {!p.voidedAt && canVoid && (
                        <div className="mt-1">
                          <VoidPaymentButton id={p.id} receiptNumber={p.receiptNumber} />
                        </div>
                      )}
                    </div>
                  </div>
                </li>
              ))}
            </MobileList>
          </div>
          {payments.length >= 500 && <p className="mt-3 text-[13px] text-muted">Showing the latest 500. Narrow the period or export to CSV for the full list.</p>}
        </>
      )}
    </>
  );
}
