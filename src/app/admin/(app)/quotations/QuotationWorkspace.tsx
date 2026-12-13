import Link from 'next/link';
import { Badge, NoAccess, PageHeader, Table, Td, Th } from '@/components/admin/primitives';
import { QuotationDocument } from '@/components/quotation/QuotationDocument';
import { userCan } from '@/lib/server/auth/guard';
import type { SessionUser } from '@/lib/server/auth/session';
import { isStale, listQuotations, quotationDraft, type QuotationTarget } from '@/lib/server/domain/quotations';
import { QUOTATION_STATE_LABELS, QUOTATION_STATE_TONES, SENT_VIA_LABELS, quotationUrl } from '@/lib/quotation';
import { formatDateTime, money, todayISO } from '@/lib/format';
import { PrintButton, PrintStyles } from '../finance/_components/PrintButton';
import { QuotationControls } from './QuotationControls';

/**
 * The quotation page of a booking or project: make it, send it, and see what the client sees.
 * Prices are shown, so it needs finance access as well as permission to edit the record.
 */
export async function QuotationWorkspace({
  user,
  target,
  back,
  customerId,
  reference,
  customerName,
  recordHref,
  guide = false,
}: {
  user: SessionUser;
  target: QuotationTarget;
  back: { href: string; label: string };
  customerId: string;
  reference: string;
  customerName: string;
  /** The booking or project page, linked from the header when the back link goes elsewhere. */
  recordHref?: string;
  /** Opened to quote this record now: start at the next step (make it, or send it). */
  guide?: boolean;
}) {
  if (!userCan(user, 'finance.view') || !userCan(user, target.kind === 'BOOKING' ? 'bookings.edit' : 'projects.edit')) {
    return <NoAccess what="quotations" />;
  }
  const [rows, draft] = await Promise.all([listQuotations(target), quotationDraft(target)]);
  if (!draft) return <NoAccess what="this quotation" />;
  // The newest quotation, whatever its state; a withdrawn one is shown with its status.
  const current = rows[0] ?? null;
  const stale = isStale(current, draft);
  const shown = current && current.state !== 'WITHDRAWN' ? current.doc : draft.doc;

  return (
    <>
      <PrintStyles />
      <div className="no-print">
        <PageHeader
          back={back}
          title="Quotation"
          meta={
            <>
              {recordHref ? (
                <Link href={recordHref} className="tabular text-[13px] text-accent-ink hover:underline">
                  {reference}
                </Link>
              ) : (
                <span className="tabular text-[13px] text-muted">{reference}</span>
              )}
              <span className="text-[13px] text-muted">{customerName}</span>
            </>
          }
          actions={current && current.state !== 'WITHDRAWN' ? <PrintButton label="Print or save as PDF" /> : undefined}
        />
        <QuotationControls
          target={target}
          customerId={customerId}
          current={
            current && {
              id: current.id,
              number: current.number,
              url: quotationUrl(current.token),
              state: current.state,
              total: current.total,
              validUntil: current.validUntil,
              createdAt: current.createdAt,
              sentAt: current.sentAt,
              sentVia: current.sentVia,
            }
          }
          stale={stale}
          blocked={draft.blocked}
          total={draft.doc.total}
          defaults={draft.defaults}
          canSend={userCan(user, 'messages.send')}
          today={todayISO()}
          fixHref={target.kind === 'BOOKING' ? `/admin/bookings/${target.id}/edit` : `/admin/projects/${target.id}`}
          guide={guide}
        />
        <p className="mt-5 mb-3 text-[13px] text-muted">
          {current && current.state !== 'WITHDRAWN' ? `What the client sees for ${current.number}:` : draft.blocked ? 'The quotation would look like this:' : `Draft, from the ${target.kind === 'BOOKING' ? 'booking' : 'project'} as it is now. Nothing is sent until you make and send it.`}
        </p>
      </div>

      <QuotationDocument doc={shown} draft={!current || current.state === 'WITHDRAWN'} />

      {rows.length > 0 && (
        <section className="no-print mt-8">
          <h2 className="mb-2 text-[15px] font-semibold text-ink">All quotations</h2>
          <Table>
            <thead>
              <tr>
                <Th>Number</Th>
                <Th>Made</Th>
                <Th align="right">Total</Th>
                <Th>Sent</Th>
                <Th>Status</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <Td className="tabular font-medium">{r.number}</Td>
                  <Td>
                    {formatDateTime(r.createdAt)}
                    {r.createdByName && <span className="block text-[13px] text-muted">{r.createdByName}</span>}
                  </Td>
                  <Td align="right" className="tabular">
                    {money(r.total)}
                  </Td>
                  <Td>{r.sentAt && r.sentVia ? `${SENT_VIA_LABELS[r.sentVia]}, ${formatDateTime(r.sentAt)}` : <span className="text-muted">Not sent</span>}</Td>
                  <Td>
                    <Badge tone={QUOTATION_STATE_TONES[r.state]}>{QUOTATION_STATE_LABELS[r.state]}</Badge>
                    {r.withdrawnReason && <span className="mt-0.5 block text-[13px] text-muted">{r.withdrawnReason}</span>}
                  </Td>
                  <Td align="right">
                    <a href={quotationUrl(r.token)} target="_blank" rel="noopener noreferrer" className="text-[13px] text-accent-ink hover:underline">
                      Client page
                    </a>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </section>
      )}
    </>
  );
}
