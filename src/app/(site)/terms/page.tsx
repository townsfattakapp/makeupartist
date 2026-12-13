import type { Metadata } from 'next';
import Link from 'next/link';
import { getSettings } from '@/lib/server/domain/settings';
import { publicPolicies } from '@/lib/public-prices';
import { formatDate } from '@/lib/format';
import { LegalPage } from '@/components/site/LegalPage';
import { NO_SHOW_TEXT, STUDIO_CANCELS_TEXT, advanceText, earlyStartText, overtimeSummary } from '@/components/site/policy-text';

/** When the wording of this page last changed. The page also shows a later date if the policies it quotes changed since. */
const TEXT_UPDATED = '2026-12-13';

export async function generateMetadata(): Promise<Metadata> {
  const s = await getSettings();
  return {
    title: 'Terms of service',
    description: `How booking requests, quotations, advance payments and changes work at ${s.studioName}.`,
    alternates: { canonical: '/terms' },
    openGraph: { title: `Terms of service · ${s.studioName}`, url: '/terms' },
  };
}

export default async function TermsPage() {
  const s = await getSettings();
  const p = publicPolicies(s);
  const studio = s.studioName;
  const who = s.legalName && s.legalName !== studio ? `${s.legalName}, trading as ${studio}` : studio;
  const updated = formatDate(s.policiesUpdatedOn && s.policiesUpdatedOn > TEXT_UPDATED ? s.policiesUpdatedOn : TEXT_UPDATED, 'long');
  const extras = [overtimeSummary(p), earlyStartText(p)].filter(Boolean);

  return (
    <LegalPage
      title="Terms of service"
      path="/terms"
      updated={updated}
      intro={
        <>
          <p>
            These terms apply when you send a booking request to {who} (“we”, “us”) or book a service with us. Your written quotation sets out the details
            of your booking; if it says something different from these terms, the quotation applies.
          </p>
          <p>
            Payments, extra time, date changes, cancellations and refunds are explained in our{' '}
            <Link href="/policies">booking &amp; cancellation policy</Link>, which forms part of these terms.
          </p>
        </>
      }
      sections={[
        {
          id: 'requests',
          title: 'Booking requests',
          body: (
            <>
              <p>
                Sending a request through this website, by WhatsApp, phone or email is an enquiry, not a booking. It does not reserve the date. The
                availability shown on the booking form is a guide and is confirmed only when we reply.
              </p>
              <p>
                {s.responseTimeHours > 0 ? `We aim to reply within ${s.responseTimeHours} hours` : 'We reply as soon as we can'} to confirm whether we can
                take the booking and to send a written quotation.
              </p>
            </>
          ),
        },
        {
          id: 'confirmation',
          title: 'Confirming your booking',
          body: (
            <>
              <p>{advanceText(p)} Until then, the date may be booked by someone else.</p>
              <p>
                We issue a receipt for every payment. When the balance is due, and how the advance is treated if plans change, is set out in the{' '}
                <Link href="/policies#confirming">booking &amp; cancellation policy</Link>.
              </p>
            </>
          ),
        },
        {
          id: 'prices',
          title: 'Prices and extra charges',
          body: (
            <>
              <p>
                {s.showPrices ? 'Prices on this website are a starting point.' : 'Prices are given on request.'} The final amount depends on the looks, the number of
                people, timings and location, and is stated in your quotation.
              </p>
              <p>
                Each service includes a set amount of artist time. {extras.length ? extras.join(' ') : 'Extra time and very early starts are charged as agreed in your quotation.'}{' '}
                Travel, and accommodation for outstation or destination events, is set out in your quotation.
              </p>
              {s.gstNumber && <p>GST is charged where applicable and shown on the quotation and receipts.</p>}
            </>
          ),
        },
        {
          id: 'changes',
          title: 'Changes and cancellation',
          body: (
            <>
              <p>
                Please tell us as early as possible if your plans change. A new date depends on our availability. Date-change charges, the cancellation
                schedule and refunds are set out in the <Link href="/policies#changing">booking &amp; cancellation policy</Link>.
              </p>
              <p>{STUDIO_CANCELS_TEXT}</p>
              <p>{NO_SHOW_TEXT}</p>
            </>
          ),
        },
        {
          id: 'on-the-day',
          title: 'On the day',
          body: (
            <>
              <p>
                We plan the schedule around the time you need to be ready. Please have the space ready for us at the agreed start time; what we need is listed
                in the <Link href="/policies#on-the-day">booking &amp; cancellation policy</Link>.
              </p>
              <p>
                Tell us about any allergies, skin conditions or sensitivities before your appointment so that we can plan suitable products. We may decline
                to use a product if we think it is not safe for you.
              </p>
              <p>Jewellery, outfits and other belongings stay in your care during the appointment.</p>
            </>
          ),
        },
        {
          id: 'photos',
          title: 'Photos of our work',
          body: (
            <p>
              We may photograph the finished look for our records. We publish photos in which you can be identified, on this website or social media, only
              with your permission, and you can ask us to take them down at any time.
            </p>
          ),
        },
        {
          id: 'privacy',
          title: 'Your personal data',
          body: (
            <p>
              We use your details only to handle your request and booking. Read our <Link href="/privacy">privacy notice</Link> for what we collect and your
              rights.
            </p>
          ),
        },
        {
          id: 'law',
          title: 'Your rights and the law',
          body: (
            <p>
              Nothing in these terms limits the rights you have under the Consumer Protection Act, 2019 or any other law. These terms are governed by the
              laws of India{s.city ? `, and the courts at ${s.city} have jurisdiction` : ''}.
            </p>
          ),
        },
        {
          id: 'contact',
          title: 'Contact and complaints',
          body: (
            <p>
              Questions or complaints about these terms or a booking:{' '}
              {s.grievanceContact ? (
                <>{s.grievanceContact}</>
              ) : (
                <>
                  {s.contactEmail ? <a href={`mailto:${s.contactEmail}`}>{s.contactEmail}</a> : null}
                  {s.contactEmail && s.phone ? ' or ' : ''}
                  {s.phone}
                </>
              )}
              .
            </p>
          ),
        },
      ]}
    />
  );
}
