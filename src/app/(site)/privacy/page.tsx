import type { Metadata } from 'next';
import Link from 'next/link';
import { getSettings } from '@/lib/server/domain/settings';
import { formatDate } from '@/lib/format';
import { LegalPage } from '@/components/site/LegalPage';

/** When the wording of this notice last changed. Update it with any change to the text below. */
const TEXT_UPDATED = '2026-12-13';

export async function generateMetadata(): Promise<Metadata> {
  const s = await getSettings();
  return {
    title: 'Privacy notice',
    description: `How ${s.studioName} collects, uses and protects your personal data under India’s Digital Personal Data Protection Act, 2023.`,
    alternates: { canonical: '/privacy' },
    openGraph: { title: `Privacy notice · ${s.studioName}`, url: '/privacy' },
  };
}

export default async function PrivacyPage() {
  const s = await getSettings();
  const studio = s.studioName;
  const who = s.legalName && s.legalName !== studio ? `${s.legalName}, trading as ${studio}` : studio;
  const email = s.contactEmail;
  const contactLine = (
    <>
      {email && (
        <>
          email <a href={`mailto:${email}`}>{email}</a>
        </>
      )}
      {email && s.phone && ' or '}
      {s.phone && <>call {s.phone}</>}
    </>
  );
  const grievance = s.grievanceContact ? <>contact {s.grievanceContact}</> : contactLine;

  return (
    <LegalPage
      title="Privacy notice"
      path="/privacy"
      updated={formatDate(TEXT_UPDATED, 'long')}
      intro={
        <>
          <p>
            This notice explains how {who} (“we”, “us”) collects and uses your personal data when you visit this website, send a booking request, book a
            service, message us on WhatsApp, or apply for or join a course at our academy. We handle personal data in line with India’s Digital Personal
            Data Protection Act, 2023 (DPDP Act) and the rules made under it.
          </p>
          <p>
            For any question about your data, {contactLine}
            {s.address ? `, or write to us at ${[s.address, s.city].filter(Boolean).join(', ')}` : ''}.
          </p>
        </>
      }
      sections={[
        {
          id: 'what-we-collect',
          title: 'What we collect',
          body: (
            <>
              <p>When you send a booking request through this website, we collect:</p>
              <ul>
                <li>your name, phone number, WhatsApp number and email address;</li>
                <li>the service, package and add-ons you are interested in, the type of event, the date and time, and how many people need makeup;</li>
                <li>where the makeup will take place (the studio, or the venue and area you give us);</li>
                <li>anything you write in the notes, and how you heard about us if you choose to tell us;</li>
                <li>
                  your choices on the form: that you agreed to our terms and booking policy (and which version, with the date and time), whether you want
                  booking updates on WhatsApp, and whether we may share photos of your look.
                </li>
              </ul>
              <p>If you go on to book with us, we also keep:</p>
              <ul>
                <li>the quotation, booking details, any extra charges, and the team members assigned to your booking;</li>
                <li>
                  payment records: amounts, dates, the payment method and any transaction reference you share. We do not collect or store card or bank
                  login details on this website;
                </li>
                <li>
                  information you choose to tell us about your skin, allergies or sensitivities. We use it only to plan products and techniques that are safe
                  for you;
                </li>
                <li>
                  messages and notes about your booking, including WhatsApp messages you send us and that we send you, with the delivery and read status
                  WhatsApp reports;
                </li>
                <li>photos you send us for reference.</li>
              </ul>
              <p>When you apply, or register interest, for a course at our academy, we collect:</p>
              <ul>
                <li>your name, phone and WhatsApp number, email address, date of birth and city;</li>
                <li>the course or batch you are interested in and your schedule preferences;</li>
                <li>your experience level, your goals and anything you write in your message;</li>
                <li>if you are under 18, your parent or guardian’s name and phone number, and their consent.</li>
              </ul>
              <p>If you enrol, we also keep your fee payments and receipts, and your enrolment and certificate records.</p>
              <p>
                To protect our forms from spam, we briefly record the IP address and phone number used to send requests, and count how many requests come
                from each.
              </p>
            </>
          ),
        },
        {
          id: 'why',
          title: 'Why we use it',
          body: (
            <>
              <p>We use your personal data only to:</p>
              <ul>
                <li>reply to your request, check availability and send you a quotation;</li>
                <li>schedule, prepare for and provide the services you book;</li>
                <li>consider academy applications, arrange classes, and issue fee receipts and certificates;</li>
                <li>record payments and issue receipts;</li>
                <li>contact you about your booking or course, including reminders and changes;</li>
                <li>keep the accounting and tax records the law requires;</li>
                <li>keep the website and our records secure.</li>
              </ul>
              <p>
                You give consent for this when you send a request or an application. We do not use your details for marketing messages unless you separately
                agree, and we never sell personal data.
              </p>
            </>
          ),
        },
        {
          id: 'whatsapp',
          title: 'WhatsApp messages',
          body: (
            <>
              <p>
                We use WhatsApp to reply to you and to keep you updated. Messages we send without you writing to us first, such as confirming that your
                request arrived, your booking confirmation, payment receipts and reminders before your appointment, are sent only if you have agreed to
                booking updates on WhatsApp. You can agree on the booking form or tell us at any time.
              </p>
              <p>
                Some messages are sent through the WhatsApp Business Platform, a service provided by Meta, which processes your phone number and the messages
                to deliver them, and may do so outside India. WhatsApp’s own terms and privacy policy apply to your use of WhatsApp.
              </p>
              <p>
                To stop these updates, reply STOP to any of our messages or tell us. We record your choice and stop sending them; you can still message us
                whenever you like. We keep a record of the messages we exchange with you, linked to your request or booking.
              </p>
            </>
          ),
        },
        {
          id: 'photos',
          title: 'Photos of your look',
          body: (
            <p>
              We may photograph the finished look for our records. We share photos in which you can be recognised, on this website or on social media, only
              if you agree, and we record your choice. You can withdraw it at any time by telling us: after that we do not use the photos in new posts and we
              take them off this website.
            </p>
          ),
        },
        {
          id: 'sharing',
          title: 'Who can see it',
          body: (
            <>
              <p>Your details are seen only by people who need them:</p>
              <ul>
                <li>members of our team, each seeing only what their role needs, such as the artist and assistants working on your day;</li>
                <li>
                  service providers who host this website, store our records and deliver messages for us (including Meta for WhatsApp), under arrangements
                  that require them to keep the data secure and use it only to provide their service. Some may store or process data outside India, where
                  the law allows it;
                </li>
                <li>government or law-enforcement authorities, only where the law requires us to share it.</li>
              </ul>
            </>
          ),
        },
        {
          id: 'retention',
          title: 'How long we keep it',
          body: (
            <>
              <p>
                We keep enquiry and application details while we are discussing your request and following up on it. If it does not lead to a booking or an
                enrolment, you can ask us to delete it at any time.
              </p>
              <p>
                Booking, payment, receipt and enrolment records are kept for as long as Indian tax and accounting laws require us to keep them. When you ask
                us to erase your data, or when we no longer need it, we remove the details that identify you; the amounts, dates and receipt numbers that
                the law requires us to keep stay in our accounts without your name or contact details.
              </p>
            </>
          ),
        },
        {
          id: 'your-rights',
          title: 'Your rights',
          body: (
            <>
              <p>Under the DPDP Act you can:</p>
              <ul>
                <li>ask for a summary of the personal data we hold about you and how we use it, and for a copy of it;</li>
                <li>ask us to correct, complete or update it;</li>
                <li>ask us to erase it, unless we have to keep it by law (for example, payment records);</li>
                <li>withdraw your consent at any time, including to WhatsApp updates or to the use of your photos. This does not affect anything we did before;</li>
                <li>nominate another person to exercise these rights for you if you die or become unable to do so;</li>
                <li>raise a complaint with us, and if you are not satisfied with our response, with the Data Protection Board of India.</li>
              </ul>
              <p>To use any of these rights, {contactLine}. We may ask you to confirm your identity before acting on the request.</p>
            </>
          ),
        },
        {
          id: 'children',
          title: 'Children',
          body: (
            <p>
              Bookings for anyone under 18 must be made by a parent or legal guardian. Academy applicants under 18 need a parent or guardian’s consent, which
              is why we ask for their name and phone number. We do not knowingly collect a child’s personal data without their parent or guardian’s consent.
            </p>
          ),
        },
        {
          id: 'security',
          title: 'Keeping it safe',
          body: (
            <p>
              Access to our records is limited to team members with their own login, and each person sees only what their role needs. Changes to bookings
              and payments are logged. No system is perfectly secure; if a breach affects your data, we will inform you and the Data Protection Board as the
              law requires.
            </p>
          ),
        },
        {
          id: 'cookies',
          title: 'Cookies and your browser',
          body: (
            <>
              <p>
                The public pages of this website do not set cookies, and we do not use advertising or analytics tools. A strictly necessary cookie is used
                only when our team signs in to manage bookings.
              </p>
              <p>
                While you fill in the booking form, your answers are kept in your browser for that tab only, so they survive a page refresh. They stay on
                your device and are cleared when you send the request or close the tab.
              </p>
              <p>Links to WhatsApp, Instagram and other services take you to those services, which have their own privacy terms.</p>
            </>
          ),
        },
        {
          id: 'grievances',
          title: 'Complaints',
          body: (
            <p>
              If you are unhappy with how we have handled your personal data, {grievance}. We will look into it and reply. If you are not satisfied, you can
              complain to the Data Protection Board of India.
            </p>
          ),
        },
        {
          id: 'changes',
          title: 'Changes to this notice',
          body: (
            <p>
              If we change how we use personal data, we will update this page and the date at the top. Please also read our <Link href="/terms">terms of
              service</Link> and <Link href="/policies">booking &amp; cancellation policy</Link>.
            </p>
          ),
        },
      ]}
    />
  );
}
