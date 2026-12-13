// The quotation as the client reads and prints it. Rendered only from the stored copy
// (quotations.doc), so it shows exactly what was sent. Used by the admin and the client's page;
// colours come from the surrounding theme (admin or public site).
import { cn } from '@/lib/cn';
import { formatDate, formatTimeRange, money, roundMoney } from '@/lib/format';
import type { QuotationDoc } from '@/lib/quotation';

export function QuotationDocument({ doc, draft, className }: { doc: QuotationDoc; draft?: boolean; className?: string }) {
  const balanceAfterAdvance = roundMoney(doc.total - doc.advance);
  const stillToPay = roundMoney(doc.total - doc.receivedSoFar);
  const studioLines = [doc.studio.address, [doc.studio.phone, doc.studio.email].filter(Boolean).join(' · ')].filter(Boolean);

  return (
    <article
      className={cn(
        'quotation relative mx-auto w-full max-w-[820px] overflow-hidden rounded-[var(--radius-card,1.25rem)] border border-line bg-surface px-5 py-7 text-ink sm:px-10 sm:py-10',
        'print:max-w-none print:rounded-none print:border-0 print:bg-white print:p-0 print:text-black',
        className,
      )}
    >
      {draft && (
        <div aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center print:hidden">
          <span className="-rotate-[20deg] rounded-xl border-4 border-muted/30 px-8 py-2 text-[64px] font-bold tracking-[0.2em] text-muted/25">DRAFT</span>
        </div>
      )}

      <header className="flex flex-col gap-6 border-b border-line pb-6 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="display text-[28px] leading-tight">{doc.studio.name}</p>
          <div className="mt-2 space-y-0.5 text-[13px] text-ink-2">
            {doc.studio.legalName && doc.studio.legalName !== doc.studio.name && <p>{doc.studio.legalName}</p>}
            {studioLines.map((l) => (
              <p key={l}>{l}</p>
            ))}
            <p>{doc.studio.website}</p>
            {doc.studio.gstNumber && <p>GSTIN {doc.studio.gstNumber}</p>}
          </div>
        </div>
        <div className="sm:text-right">
          <p className="eyebrow text-accent-ink">Quotation</p>
          <p className="tabular mt-1 text-lg font-semibold">{doc.number}</p>
          <p className="text-[13px] text-ink-2">Issued {formatDate(doc.issuedOn, 'long')}</p>
          {doc.validUntil && <p className="text-[13px] text-ink-2">Price holds until {formatDate(doc.validUntil, 'long')}</p>}
        </div>
      </header>

      <section className="grid gap-5 border-b border-line py-6 sm:grid-cols-2">
        <div>
          <p className="text-[13px] text-muted">Prepared for</p>
          <p className="mt-1 font-medium">{doc.client.name}</p>
        </div>
        <div>
          <p className="text-[13px] text-muted">For</p>
          <p className="mt-1 font-medium">{doc.title}</p>
          <p className="tabular text-[13px] text-ink-2">Reference {doc.reference}</p>
        </div>
      </section>

      {doc.sessions.length > 0 && (
        <section className="border-b border-line py-6">
          <h2 className="text-[13px] font-medium text-muted">{doc.sessions.length === 1 ? 'When and where' : `Sessions (${doc.sessions.length})`}</h2>
          <ul className="mt-3 divide-y divide-line">
            {doc.sessions.map((s, i) => (
              <li key={i} className="grid gap-1 py-2.5 break-inside-avoid sm:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] sm:gap-6">
                <div>
                  <p className="font-medium">{formatDate(s.date, 'long')}</p>
                  <p className="text-[13px] text-ink-2">{formatTimeRange(s.start, s.end)}</p>
                </div>
                <div className="min-w-0">
                  <p>{s.title}</p>
                  <p className="text-[13px] text-ink-2">
                    {[s.place, s.people > 1 ? `${s.people} people` : null].filter(Boolean).join(' · ') || 'Place to be confirmed'}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="py-6">
        <table className="w-full text-sm">
          <caption className="sr-only">Price</caption>
          <thead>
            <tr className="border-b border-line text-left text-[13px] text-muted">
              <th scope="col" className="pb-2 font-medium">
                Item
              </th>
              <th scope="col" className="hidden pb-2 text-right font-medium sm:table-cell">
                Qty
              </th>
              <th scope="col" className="hidden pb-2 text-right font-medium sm:table-cell">
                Rate
              </th>
              <th scope="col" className="pb-2 text-right font-medium">
                Amount
              </th>
            </tr>
          </thead>
          <tbody>
            {doc.lines.map((l, i) => (
              <tr key={i} className="border-b border-line align-top break-inside-avoid">
                <td className="py-3 pr-4">
                  <p>{l.description}</p>
                  {l.detail && <p className="text-[13px] text-ink-2">{l.detail}</p>}
                  {l.quantity !== 1 && (
                    <p className="tabular text-[13px] text-ink-2 sm:hidden">
                      {l.quantity} × {money(l.unitPrice)}
                    </p>
                  )}
                </td>
                <td className="tabular hidden py-3 pl-3 text-right sm:table-cell">{l.quantity}</td>
                <td className="tabular hidden py-3 pl-3 text-right whitespace-nowrap sm:table-cell">{money(l.unitPrice)}</td>
                <td className="tabular py-3 pl-3 text-right whitespace-nowrap">{money(l.amount)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            {doc.discount > 0 && (
              <>
                <tr>
                  <th scope="row" colSpan={3} className="hidden pt-3 text-right font-normal text-ink-2 sm:table-cell">
                    Subtotal
                  </th>
                  <th scope="row" className="pt-3 text-left font-normal text-ink-2 sm:hidden">
                    Subtotal
                  </th>
                  <td className="tabular pt-3 text-right">{money(doc.subtotal)}</td>
                </tr>
                <tr>
                  <th scope="row" colSpan={3} className="hidden pt-1 text-right font-normal text-ink-2 sm:table-cell">
                    Discount
                  </th>
                  <th scope="row" className="pt-1 text-left font-normal text-ink-2 sm:hidden">
                    Discount
                  </th>
                  <td className="tabular pt-1 text-right">−{money(doc.discount)}</td>
                </tr>
              </>
            )}
            <tr className="text-base font-semibold">
              <th scope="row" colSpan={3} className="hidden pt-3 text-right sm:table-cell">
                Total
              </th>
              <th scope="row" className="pt-3 text-left sm:hidden">
                Total
              </th>
              <td className="tabular pt-3 text-right text-lg">{money(doc.total)}</td>
            </tr>
          </tfoot>
        </table>
      </section>

      <section className="rounded-xl bg-surface-2/70 px-5 py-4 break-inside-avoid print:border print:border-line print:bg-transparent">
        <table className="w-full text-sm">
          <caption className="sr-only">Payment</caption>
          <tbody>
            {doc.advance > 0 ? (
              <>
                <tr>
                  <th scope="row" className="py-1 text-left font-normal text-ink-2">
                    Advance to reserve the date
                  </th>
                  <td className="tabular py-1 text-right font-semibold">{money(doc.advance)}</td>
                </tr>
                <tr>
                  <th scope="row" className="py-1 text-left font-normal text-ink-2">
                    Balance after the advance
                  </th>
                  <td className="tabular py-1 text-right">{money(balanceAfterAdvance)}</td>
                </tr>
              </>
            ) : (
              <tr>
                <th scope="row" className="py-1 text-left font-normal text-ink-2">
                  Advance to reserve the date
                </th>
                <td className="py-1 text-right">None</td>
              </tr>
            )}
          </tbody>
        </table>
        {doc.receivedSoFar > 0 && (
          <p className="mt-3 border-t border-line pt-3 text-[13px] text-ink-2">
            Payments already received when this quotation was made: <span className="tabular font-medium text-ink">{money(doc.receivedSoFar)}</span>. Still to pay
            on this quotation: <span className="tabular font-medium text-ink">{money(Math.max(0, stillToPay))}</span>.
          </p>
        )}
      </section>

      {doc.note && (
        <section className="pt-6 break-inside-avoid">
          <h2 className="text-[13px] font-medium text-muted">Notes</h2>
          <p className="mt-2 text-sm leading-relaxed whitespace-pre-line">{doc.note}</p>
        </section>
      )}

      <section className="pt-6 break-inside-avoid">
        <h2 className="text-[13px] font-medium text-muted">Terms</h2>
        <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-ink-2 marker:text-muted">
          {doc.terms.map((t) => (
            <li key={t}>{t}</li>
          ))}
          <li>
            Cancellations and date changes follow our policies:{' '}
            <a href={doc.policiesUrl} className="break-all text-ink underline underline-offset-2">
              {doc.policiesUrl.replace(/^https?:\/\//, '')}
            </a>
            . Where this quotation says something different, the quotation applies.
          </li>
        </ul>
      </section>

      <footer className="mt-8 border-t border-line pt-5 text-[13px] text-muted">
        This is a quotation, not a confirmed booking. {doc.advance > 0 ? 'Your date is reserved only once you accept it and the advance is received.' : 'Your date is reserved only once you accept it.'}
      </footer>
    </article>
  );
}
