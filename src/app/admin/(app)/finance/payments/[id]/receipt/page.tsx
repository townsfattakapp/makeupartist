import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { requirePageUser, userCan } from '@/lib/server/auth/guard';
import { receiptDetails } from '@/lib/server/domain/finance';
import { getSettings } from '@/lib/server/domain/settings';
import { PAYMENT_KINDS, PAYMENT_METHODS } from '@/lib/constants';
import { formatDate, formatDateTime, money } from '@/lib/format';
import { NoAccess } from '@/components/admin/primitives';
import { PrintButton, PrintStyles } from '../../../_components/PrintButton';
import { rupeesInWords } from '../../../_components/words';

export const metadata = { title: 'Receipt' };

export default async function ReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePageUser();
  if (!userCan(user, 'finance.view')) return <NoAccess what="receipts" />;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [r, settings] = await Promise.all([receiptDetails(id), getSettings()]);
  if (!r) notFound();
  // Course fees have their own receipt, with the course, batch and the student's fee balance.
  if (r.payment.enrolmentId) redirect(`/admin/academy/enrolments/${r.payment.enrolmentId}/receipt/${r.payment.id}`);
  const p = r.payment;
  const isRefund = p.kind === 'REFUND';
  const voided = !!p.voidedAt;
  const contractHref = r.contract ? (r.contract.kind === 'PROJECT' ? `/admin/projects/${r.contract.id}` : `/admin/bookings/${r.contract.id}`) : null;
  const studioAddress = [settings.address, settings.city].filter(Boolean).join(', ');

  return (
    <>
      <PrintStyles />
      <div className="no-print mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="text-[13px] text-muted">
          {contractHref ? (
            <Link href={contractHref} className="hover:text-ink">
              ← {r.contract?.reference}
            </Link>
          ) : (
            <Link href="/admin/finance/payments" className="hover:text-ink">
              ← Payments
            </Link>
          )}
        </div>
        <PrintButton label="Print or save as PDF" />
      </div>

      {voided && (
        <div className="no-print mb-4 rounded-xl border border-bad/20 bg-bad-bg px-4 py-3 text-sm text-bad">
          This payment was voided {formatDateTime(p.voidedAt)}. Reason: {p.voidReason}. The receipt is kept for the record and is not valid.
        </div>
      )}

      <article className="relative mx-auto max-w-[760px] overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface px-6 py-8 text-ink sm:px-10 sm:py-10 print:max-w-none print:rounded-none print:border-0 print:p-0">
        {voided && (
          <div aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <span className="-rotate-[24deg] rounded-xl border-4 border-bad/60 px-8 py-2 text-[72px] font-bold tracking-[0.2em] text-bad/50">VOID</span>
          </div>
        )}

        <header className="flex flex-col gap-6 border-b border-line pb-6 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="display text-[28px] leading-tight">{settings.studioName}</p>
            <div className="mt-2 space-y-0.5 text-[13px] text-ink-2">
              {studioAddress && <p>{studioAddress}</p>}
              <p>{[settings.phone, settings.contactEmail].filter(Boolean).join(' · ')}</p>
              {settings.gstNumber && <p>GSTIN {settings.gstNumber}</p>}
            </div>
          </div>
          <div className="sm:text-right">
            <p className="eyebrow text-accent-ink">{isRefund ? 'Refund receipt' : 'Payment receipt'}</p>
            <p className="tabular mt-1 text-lg font-semibold">{p.receiptNumber}</p>
            <p className="text-[13px] text-ink-2">{formatDate(p.paidOn, 'long')}</p>
          </div>
        </header>

        <section className="grid gap-6 border-b border-line py-6 sm:grid-cols-2">
          <div>
            <p className="text-[13px] text-muted">{isRefund ? 'Refunded to' : 'Received from'}</p>
            <p className="mt-1 font-medium">{r.customer.name}</p>
            <div className="text-[13px] text-ink-2">
              {r.customer.phone && <p>{r.customer.phone}</p>}
              {r.customer.email && <p>{r.customer.email}</p>}
              {(r.customer.address || r.customer.city) && <p>{[r.customer.address, r.customer.city].filter(Boolean).join(', ')}</p>}
            </div>
          </div>
          {r.contract && (
            <div>
              <p className="text-[13px] text-muted">For</p>
              <p className="mt-1 font-medium">{r.contract.title}</p>
              <p className="text-[13px] text-ink-2">
                <span className="tabular">{r.contract.reference}</span>
                {r.contract.startDate ? ` · ${formatDate(r.contract.startDate, 'long')}` : ''}
              </p>
            </div>
          )}
        </section>

        <section className="py-6">
          <p className="text-[13px] text-muted">{isRefund ? 'Amount refunded' : 'Amount received'}</p>
          <p className="mt-1 text-[40px] leading-none font-semibold tracking-tight">{money(p.amount)}</p>
          <p className="mt-2 text-[13px] text-ink-2">{rupeesInWords(p.amount)}</p>

          <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-[13px] text-muted">Payment for</dt>
              <dd>{PAYMENT_KINDS[p.kind]}</dd>
            </div>
            <div>
              <dt className="text-[13px] text-muted">Method</dt>
              <dd>{PAYMENT_METHODS[p.method]}</dd>
            </div>
            {p.transactionRef && (
              <div>
                <dt className="text-[13px] text-muted">Reference</dt>
                <dd className="tabular break-all">{p.transactionRef}</dd>
              </div>
            )}
          </dl>
          {p.notes && <p className="mt-4 text-[13px] text-ink-2">{p.notes}</p>}
        </section>

        {r.contract && !voided && (
          <section className="rounded-xl bg-surface-2/70 px-5 py-4 print:border print:border-line print:bg-transparent">
            <table className="w-full text-sm">
              <caption className="sr-only">Account summary</caption>
              <tbody>
                <tr>
                  <th scope="row" className="py-1 text-left font-normal text-ink-2">
                    Agreed amount
                  </th>
                  <td className="tabular py-1 text-right">{money(r.contract.value)}</td>
                </tr>
                <tr>
                  <th scope="row" className="py-1 text-left font-normal text-ink-2">
                    Received to date, including this {isRefund ? 'refund' : 'payment'}
                  </th>
                  <td className="tabular py-1 text-right">{money(r.receivedToDate)}</td>
                </tr>
                <tr className="border-t border-line font-semibold">
                  <th scope="row" className="pt-2 text-left">
                    {r.balanceAfter < 0 ? 'Paid in excess' : 'Balance due'}
                  </th>
                  <td className="tabular pt-2 text-right">{money(Math.abs(r.balanceAfter))}</td>
                </tr>
              </tbody>
            </table>
          </section>
        )}

        <footer className="mt-8 space-y-2 border-t border-line pt-5 text-[13px] text-muted">
          {settings.receiptFooter && <p className="whitespace-pre-line text-ink-2">{settings.receiptFooter}</p>}
          <p>
            Recorded {formatDateTime(p.createdAt)}
            {p.recordedByName ? ` by ${p.recordedByName}` : ''}. This is a computer-generated receipt.
          </p>
        </footer>
      </article>
    </>
  );
}
