import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getSettings } from '@/lib/server/domain/settings';
import { quotationForClient } from '@/lib/server/domain/quotations';
import { TOKEN_RE, acceptMessage, quotationPath } from '@/lib/quotation';
import { formatDate, whatsappLink } from '@/lib/format';
import { QuotationDocument } from '@/components/quotation/QuotationDocument';
import { PrintQuotationButton } from '@/components/quotation/PrintQuotationButton';
import { WhatsAppIcon } from '@/components/site/icons';
import * as ui from '@/components/site/styles';

// A client's quotation, opened from the link the studio sent. The link is the only way in: the
// page is never listed, indexed or cached, and it passes no address on to other sites.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Your quotation',
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  referrer: 'no-referrer',
};

/** Printing: only the quotation, in dark ink on white, whatever theme the page was in. */
const PRINT_CSS = `@media print {
  .site-root > header, .site-root > footer, .site-root > a[href="#main"] { display: none !important; }
  html, body, .site-root { background: #fff !important; }
  .quotation-page { padding: 0 !important; }
  .quotation { --ink: #1f1416; --ink-2: #4a3a3d; --muted: #6b5a5d; --line: #ded4d4; --surface: #fff; --surface-2: #f6f1f1; --accent-ink: #8f1736; color: var(--ink); }
  @page { margin: 14mm; }
}`;

export default async function QuotePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!TOKEN_RE.test(token)) notFound();
  const [found, settings] = await Promise.all([quotationForClient(token), getSettings()]);
  if (!found) notFound();
  const { row, latestToken } = found;
  const doc = row.doc;
  const ended = row.state === 'WITHDRAWN' || row.state === 'CLOSED';
  const firstDate = doc.sessions[0]?.date;

  const ask = (text: string) => whatsappLink(settings.whatsapp || settings.phone, text);
  const action =
    row.state === 'CURRENT'
      ? { label: 'Accept on WhatsApp', href: ask(acceptMessage(doc)) }
      : row.state === 'EXPIRED'
        ? { label: 'Ask us to check again', href: ask(`Hello, my quotation ${doc.number} has expired. Could you check ${firstDate ? formatDate(firstDate, 'long') : 'my date'} and the price again?`) }
        : row.state === 'REPLACED' && latestToken
          ? null
          : { label: 'Message us', href: ask(`Hello, I have a question about quotation ${doc.number}.`) };

  const buttons = (
    <>
      {action?.href && (
        <a href={action.href} target="_blank" rel="noopener noreferrer" className={ui.btnPrimary}>
          <WhatsAppIcon className="h-4 w-4" /> {action.label}
        </a>
      )}
      {!ended && <PrintQuotationButton className={ui.btnGhost} />}
    </>
  );

  return (
    <section className={`${ui.container} quotation-page py-10 md:py-14`}>
      <style>{PRINT_CSS}</style>

      <div className="no-print mx-auto mb-6 max-w-[820px]">
        <p className="eyebrow">Quotation from {doc.studio.name}</p>
        <h1 className="display mt-3 text-[2.2rem] leading-tight text-ink sm:text-5xl">{ended ? 'This quotation no longer applies' : `Hello ${doc.client.name.split(' ')[0]}`}</h1>
        <StateNote state={row.state} validUntil={row.validUntil} studio={doc.studio.name} hasNewer={!!latestToken} />
        {row.state === 'REPLACED' && latestToken && (
          <Link href={quotationPath(latestToken)} className={`${ui.btnPrimary} mt-5`}>
            See the latest quotation
          </Link>
        )}
        {/* The main action at the top as well, so a phone does not have to scroll past the whole quotation. */}
        {!ended && action && <div className="mt-6 flex flex-wrap gap-3">{buttons}</div>}
      </div>

      {!ended && <QuotationDocument doc={doc} />}

      <div className="no-print mx-auto mt-6 flex max-w-[820px] flex-wrap gap-3">{buttons}</div>
    </section>
  );
}

// The reason for a withdrawal is for the team only and never shown here.
function StateNote({ state, validUntil, studio, hasNewer }: { state: string; validUntil: string | null; studio: string; hasNewer: boolean }) {
  const text =
    state === 'CURRENT'
      ? `Here is your quotation. Take your time to read it${validUntil ? `: the price holds until ${formatDate(validUntil, 'long')}` : ''}. When you are ready, accept it on WhatsApp and we will confirm the advance and your date.`
      : state === 'EXPIRED'
        ? `The price on this quotation held until ${formatDate(validUntil, 'long')}. Message us and we will check the date and the price again.`
        : state === 'REPLACED'
          ? hasNewer
            ? 'We have sent you a newer quotation, which replaces this one.'
            : 'This quotation has been replaced and no longer applies. Message us for an up-to-date quotation.'
          : state === 'ACCEPTED'
            ? 'Your booking is confirmed and your date is reserved. This quotation is kept here for your records.'
            : state === 'WITHDRAWN'
              ? `${studio} has withdrawn this quotation. Message us for an up-to-date quotation.`
              : 'This booking has been cancelled, so the quotation no longer applies. Message us if you have any questions.';
  return <p className="mt-4 max-w-2xl text-[1.05rem] leading-relaxed text-ink-2">{text}</p>;
}
