import type { Metadata } from 'next';
import Link from 'next/link';
import { getSettings } from '@/lib/server/domain/settings';
import { publicPolicies } from '@/lib/public-prices';
import { formatDate } from '@/lib/format';
import { LegalPage } from '@/components/site/LegalPage';
import { listSentence, paragraphs } from '@/components/site/lib';
import {
  NO_SHOW_TEXT,
  REFUND_TEXT,
  STUDIO_CANCELS_TEXT,
  advanceRefundText,
  advanceText,
  balanceText,
  cancellationIntro,
  cancellationRows,
  earlyStartText,
  holdText,
  overtimeDetails,
  quoteValidityText,
  rescheduleTexts,
} from '@/components/site/policy-text';

export async function generateMetadata(): Promise<Metadata> {
  const s = await getSettings();
  return {
    title: 'Booking & cancellation policy',
    description: `How ${s.studioName} confirms bookings, charges for extra time, and handles date changes, cancellations and refunds.`,
    alternates: { canonical: '/policies' },
    openGraph: { title: `Booking & cancellation policy · ${s.studioName}`, url: '/policies' },
  };
}

export default async function PoliciesPage() {
  const s = await getSettings();
  const p = publicPolicies(s);
  const studio = s.studioName;
  const updated = formatDate(s.policiesUpdatedOn ?? s.updatedAt.slice(0, 10), 'long');
  const rows = cancellationRows(p);
  const contact = (
    <>
      {s.whatsapp || s.phone ? <>message or call us on {s.phone || s.whatsapp}</> : null}
      {(s.whatsapp || s.phone) && s.contactEmail ? ' or ' : ''}
      {s.contactEmail ? (
        <>
          email <a href={`mailto:${s.contactEmail}`}>{s.contactEmail}</a>
        </>
      ) : null}
    </>
  );

  const sections = [
    {
      id: 'confirming',
      title: 'Confirming and paying',
      body: (
        <>
          <p>
            A booking request is an enquiry. It does not reserve your date. We reply with a written quotation that sets out the looks, the number of people,
            the timings and the price.
          </p>
          <ul>
            <li>{advanceText(p)}</li>
            {advanceRefundText(p) && <li>{advanceRefundText(p)}</li>}
            <li>{balanceText(p)}</li>
            {quoteValidityText(p) && <li>{quoteValidityText(p)}</li>}
            {holdText(p) && <li>{holdText(p)}</li>}
          </ul>
          <p>We give you a receipt for every payment.{s.gstNumber ? ' GST is charged where it applies and shown on the quotation and receipts.' : ''}</p>
        </>
      ),
    },
    {
      id: 'time',
      title: 'Time included and extra time',
      body: (
        <>
          {overtimeDetails(p).map((t) => (
            <p key={t}>{t}</p>
          ))}
        </>
      ),
    },
    ...(earlyStartText(p)
      ? [{ id: 'early', title: 'Early-morning starts', body: <p>{earlyStartText(p)} The charge is added to your quotation when the start time is agreed.</p> }]
      : []),
    {
      id: 'travel',
      title: 'Travel',
      body: p.travelPolicy ? (
        <>
          {paragraphs(p.travelPolicy).map((t, i) => (
            <p key={i}>{t}</p>
          ))}
        </>
      ) : (
        <p>
          When we come to you, any travel charge, and travel and accommodation for outstation or destination events, is set out in your quotation.
          {s.serviceAreas.length ? ` We regularly work in ${listSentence(s.serviceAreas)}.` : ''}
        </p>
      ),
    },
    {
      id: 'trials',
      title: 'Trials',
      body: p.trialPolicy ? (
        <>
          {paragraphs(p.trialPolicy).map((t, i) => (
            <p key={i}>{t}</p>
          ))}
        </>
      ) : (
        <p>If you would like a trial before the day, ask us. Its price, and how it relates to your booking, are set out in your quotation.</p>
      ),
    },
    {
      id: 'changing',
      title: 'Changing your date',
      body: (
        <>
          {rescheduleTexts(p).map((t) => (
            <p key={t}>{t}</p>
          ))}
        </>
      ),
    },
    {
      id: 'cancelling',
      title: 'Cancelling',
      body: (
        <>
          <p>{cancellationIntro(p)}</p>
          {rows.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-[0.97rem]">
                <thead>
                  <tr className="border-b border-line-strong">
                    <th scope="col" className="py-2.5 pr-4 font-medium text-ink">
                      When you cancel
                    </th>
                    <th scope="col" className="py-2.5 font-medium text-ink">
                      What we keep
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.when} className="border-b border-line align-top">
                      <td className="py-2.5 pr-4 text-ink">{r.when}</td>
                      <td className="py-2.5 text-ink-2">{r.keep}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p>{REFUND_TEXT}</p>
          <p>{STUDIO_CANCELS_TEXT}</p>
          <p>{NO_SHOW_TEXT}</p>
        </>
      ),
    },
    {
      id: 'circumstances',
      title: 'When plans change for reasons outside anyone’s control',
      body: (
        <p>
          Sometimes an event has to move because of things no one can control, such as severe weather, a family emergency or official restrictions. If this
          happens, talk to us as soon as you can. We will work with you to find a new date, and the terms for changing your date apply.
        </p>
      ),
    },
    {
      id: 'on-the-day',
      title: 'On the day',
      body: (
        <ul>
          <li>Please have a space ready for us with good daylight or bright white light, a chair at a comfortable height, a small table and a power point nearby.</li>
          <li>Share the timings of photographs and ceremonies with us, so we can plan the order of looks around them.</li>
          <li>
            Tell us about allergies, skin conditions or sensitivities before your appointment. If you have sensitive skin, ask us about a patch test before the
            day. We may decline to use a product we think is not safe for you.
          </li>
          <li>If you or anyone we are working on has an eye or skin infection or a cold sore, tell us beforehand so we can plan safely.</li>
          <li>
            Jewellery, outfits, accessories and other belongings stay in your care. Please keep valuables with a family member; we cannot take responsibility
            for them.
          </li>
          <li>Please make sure young children are looked after by an adult while we work, for their safety and so we can keep to time.</li>
        </ul>
      ),
    },
    {
      id: 'photos',
      title: 'Photos of your look',
      body: (
        <p>
          We may photograph the finished look for our records. We share photos in which you can be recognised, on this website or on social media, only if
          you agree. You can say yes on the booking form or tell us later, and you can change your mind at any time: after that we do not use them in new
          posts and we take them off this website.
        </p>
      ),
    },
    ...(p.policyNotes
      ? [
          {
            id: 'more',
            title: 'Additional terms',
            body: (
              <>
                {paragraphs(p.policyNotes).map((t, i) => (
                  <p key={i}>{t}</p>
                ))}
              </>
            ),
          },
        ]
      : []),
    {
      id: 'questions',
      title: 'Questions',
      body: (
        <p>
          If anything here is unclear, {contact}. Read our <Link href="/terms">terms of service</Link> and <Link href="/privacy">privacy notice</Link> too.
        </p>
      ),
    },
  ];

  return (
    <LegalPage
      title="Booking & cancellation policy"
      path="/policies"
      updated={updated}
      intro={
        <p>
          This page explains how bookings with {studio} work: what confirms your date, what is included, how extra time is charged, and what happens if
          your plans change. Your written quotation sets out the details of your own booking. A confirmed booking keeps the terms that applied when it was
          confirmed.
        </p>
      }
      sections={sections}
    />
  );
}
