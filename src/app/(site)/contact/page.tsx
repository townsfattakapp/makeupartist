import * as React from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowUpRight, Mail, MapPin, Phone } from 'lucide-react';
import { getSettings } from '@/lib/server/domain/settings';
import { getPublicFaqs } from '@/lib/server/domain/content';
import { whatsappLink } from '@/lib/format';
import { PageIntro } from '@/components/site/cards';
import { Faqs, faqLd } from '@/components/site/Faqs';
import { InstagramIcon, WhatsAppIcon } from '@/components/site/icons';
import { JsonLd } from '@/components/site/JsonLd';
import { breadcrumbLd, businessLd } from '@/components/site/structured-data';
import { instagramUrl, telHref, workingDaysLabel } from '@/components/site/lib';
import * as ui from '@/components/site/styles';

export async function generateMetadata(): Promise<Metadata> {
  const s = await getSettings();
  const description = `Contact ${s.studioName}${s.city ? ` in ${s.city}` : ''}: WhatsApp, phone, email and booking requests.`;
  return {
    title: 'Contact',
    description,
    alternates: { canonical: '/contact' },
    openGraph: { title: `Contact · ${s.studioName}`, description, url: '/contact' },
  };
}

export default async function ContactPage() {
  const [s, faqs] = await Promise.all([getSettings(), getPublicFaqs()]);
  const wa = whatsappLink(s.whatsapp, s.publicWhatsappMessage ?? undefined);
  const tel = telHref(s.phone);
  const ig = instagramUrl(s.instagramHandle);
  const days = workingDaysLabel(s.workingDays);

  const methods = [
    wa && { href: wa, external: true, icon: <WhatsAppIcon className="h-5 w-5" />, label: 'WhatsApp', value: 'Send a message' },
    tel && { href: tel, external: false, icon: <Phone className="h-5 w-5" strokeWidth={1.5} />, label: 'Phone', value: s.phone },
    s.contactEmail && { href: `mailto:${s.contactEmail}`, external: false, icon: <Mail className="h-5 w-5" strokeWidth={1.5} />, label: 'Email', value: s.contactEmail },
    ig && { href: ig, external: true, icon: <InstagramIcon className="h-5 w-5" />, label: 'Instagram', value: `@${s.instagramHandle.replace(/^@/, '')}` },
  ].filter(Boolean) as { href: string; external: boolean; icon: React.ReactNode; label: string; value: string }[];

  return (
    <>
      <JsonLd data={[businessLd(s), breadcrumbLd([{ name: 'Home', path: '/' }, { name: 'Contact', path: '/contact' }]), ...(faqs.length ? [faqLd(faqs)] : [])]} />
      <PageIntro
        eyebrow="Contact"
        title="Let’s talk about your day"
        lede={
          s.responseTimeHours > 0
            ? `Messages are answered within ${s.responseTimeHours} hours. To check a date and get a quotation, the booking form is the quickest way.`
            : 'To check a date and get a quotation, the booking form is the quickest way.'
        }
      >
        <Link href="/book" className={`${ui.btnPrimary} animate-fade-up mt-8`}>
          Check your date
        </Link>
      </PageIntro>

      <section className={`${ui.container} grid gap-14 pb-20 md:grid-cols-12 md:pb-28`}>
        {methods.length > 0 && (
          <ul className="min-w-0 border-t border-line-strong md:col-span-7">
            {methods.map((m) => (
              <li key={m.label} className="border-b border-line-strong">
                <a
                  href={m.href}
                  {...(m.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                  className="group flex items-center gap-5 py-6"
                >
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-line-strong text-ink group-hover:border-ink">{m.icon}</span>
                  <span className="min-w-0 flex-1">
                    <span className={`${ui.smallCaps} block text-muted`}>{m.label}</span>
                    <span className="mt-1 block text-[1.15rem] [overflow-wrap:anywhere] tracking-[-0.01em] text-ink md:text-[1.45rem]">{softBreaks(m.value)}</span>
                  </span>
                  <ArrowUpRight className="h-5 w-5 shrink-0 text-muted group-hover:text-ink" strokeWidth={1.25} aria-hidden />
                  {m.external && <span className="sr-only">(opens in a new tab)</span>}
                </a>
              </li>
            ))}
          </ul>
        )}

        <aside className="space-y-10 md:col-span-4 md:col-start-9">
          {(s.address || s.city) && (
            <div>
              <h2 className={`${ui.smallCaps} text-muted`}>Studio</h2>
              <p className="mt-3 flex gap-3 text-[1rem] leading-relaxed text-ink">
                <MapPin className="mt-1 h-4 w-4 shrink-0 text-accent-ink" strokeWidth={1.5} aria-hidden />
                <span>{[s.address, s.city].filter(Boolean).join(', ')}</span>
              </p>
              {s.mapUrl && (
                <a href={s.mapUrl} target="_blank" rel="noopener noreferrer" className={`${ui.link} mt-3 inline-block text-[0.92rem] text-ink`}>
                  Open in Maps <span className="sr-only">(opens in a new tab)</span>
                </a>
              )}
            </div>
          )}
          {days && (
            <div>
              <h2 className={`${ui.smallCaps} text-muted`}>Booking days</h2>
              <p className="mt-3 text-[1rem] text-ink">{days}</p>
            </div>
          )}
          {s.serviceAreas.length > 0 && (
            <div>
              <h2 className={`${ui.smallCaps} text-muted`}>Travels to</h2>
              <ul className="mt-3 space-y-1.5 text-[1rem] text-ink">
                {s.serviceAreas.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      </section>

      {faqs.length > 0 && (
        <section id="questions" className="scroll-mt-24 border-t border-line bg-surface py-16 md:py-24" aria-labelledby="faq-heading">
          <div className={`${ui.container} grid gap-10 md:grid-cols-12`}>
            <h2 id="faq-heading" className="display text-3xl text-ink md:col-span-4 md:text-5xl">
              Common questions
            </h2>
            <div className="md:col-span-8">
              <Faqs faqs={faqs} />
            </div>
          </div>
        </section>
      )}
    </>
  );
}

/** Lets a long handle or address wrap after its underscores and dots instead of mid-word. */
function softBreaks(value: string) {
  return value.split(/(?<=[_.])/).map((part, i) => (
    <React.Fragment key={i}>
      {i > 0 && <wbr />}
      {part}
    </React.Fragment>
  ));
}
