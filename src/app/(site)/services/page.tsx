import type { Metadata } from 'next';
import Link from 'next/link';
import Image from 'next/image';
import { ArrowUpRight } from 'lucide-react';
import { getSettings } from '@/lib/server/domain/settings';
import { getPublicServices } from '@/lib/server/domain/content';
import { BookingBand, PageIntro } from '@/components/site/cards';
import { JsonLd } from '@/components/site/JsonLd';
import { breadcrumbLd, serviceLd } from '@/components/site/structured-data';
import { durationLabel, priceLabel } from '@/components/site/lib';
import { overtimeSummary } from '@/components/site/policy-text';
import { publicPolicies } from '@/lib/public-prices';
import * as ui from '@/components/site/styles';

export async function generateMetadata(): Promise<Metadata> {
  const s = await getSettings();
  const services = await getPublicServices();
  const description = services.length
    ? `${services.map((x) => x.title).slice(0, 6).join(', ')} and more by ${s.artistName || s.studioName}. ${s.showPrices ? 'Prices, what' : 'What'} is included and how to book.`
    : `Makeup services by ${s.artistName || s.studioName}.`;
  return {
    title: 'Services',
    description,
    alternates: { canonical: '/services' },
    openGraph: { title: `Services · ${s.studioName}`, description, url: '/services' },
  };
}

export default async function ServicesPage() {
  const [s, services] = await Promise.all([getSettings(), getPublicServices()]);
  const overtime = overtimeSummary(publicPolicies(s));

  return (
    <>
      <JsonLd data={[breadcrumbLd([{ name: 'Home', path: '/' }, { name: 'Services', path: '/services' }]), ...services.map((x) => serviceLd(x, s))]} />
      <PageIntro
        eyebrow="Services"
        title="Makeup for every part of the celebration"
        lede="Each service is planned around your outfit, the venue and the time you need to be ready."
      />

      {services.length === 0 ? (
        <section className={`${ui.container} pb-24`}>
          <p className="max-w-xl text-ink-2">
            The service list is being updated. You can still{' '}
            <Link href="/book" className="text-accent-ink underline underline-offset-4">
              send a request
            </Link>{' '}
            with your date and we will reply with options.
          </p>
        </section>
      ) : (
        <section className={`${ui.container} pb-20 md:pb-28`} aria-label="All services">
          <ol className="border-t border-line-strong">
            {services.map((x, i) => {
              const duration = durationLabel(x.durationMinutes);
              return (
                <li key={x.id} className="border-b border-line-strong">
                  <Link href={`/services/${x.slug}`} className="group grid items-center gap-5 py-7 sm:grid-cols-[7rem_1fr_auto] sm:gap-8 md:grid-cols-[9rem_1fr_14rem_auto] md:py-9">
                    <div className={`${ui.zoomWrap} relative hidden aspect-[4/5] bg-surface-2 sm:block`}>
                      {x.imageUrl && <Image src={x.imageUrl} alt="" fill sizes="9rem" className={`object-cover ${ui.zoomImg}`} />}
                    </div>
                    <div>
                      <p className="flex items-baseline gap-3">
                        <span className="display text-[0.95rem] text-accent-ink">{String(i + 1).padStart(2, '0')}</span>
                        <span className={`${ui.smallCaps} text-muted`}>{x.category}</span>
                      </p>
                      <h2 className="display mt-2 text-[1.9rem] leading-tight text-ink md:text-[2.3rem]">{x.title}</h2>
                      <p className="mt-2 max-w-xl text-[0.97rem] leading-relaxed text-ink-2">{x.shortDescription}</p>
                    </div>
                    <p className="text-[0.92rem] text-ink md:text-right">
                      {priceLabel(x.priceFrom, x.priceType)}
                      {duration && <span className="block text-[0.875rem] text-muted">{duration} included</span>}
                    </p>
                    <ArrowUpRight className="hidden h-5 w-5 text-muted transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-ink md:block" strokeWidth={1.25} aria-hidden />
                  </Link>
                </li>
              );
            })}
          </ol>
          <p className="mt-8 max-w-2xl text-[0.88rem] leading-relaxed text-muted">
            {s.showPrices
              ? 'Prices are a starting point. Your written quotation confirms the final amount for the looks, people and travel involved.'
              : 'Prices are on request. Tell us about your day and we will send you a written quotation for the looks, people and travel involved.'}
            {overtime && <> {overtime}</>}{' '}
            <Link href="/policies" className="text-accent-ink underline underline-offset-4">
              Booking &amp; cancellation policy
            </Link>
          </p>
        </section>
      )}

      <BookingBand title="Not sure which service you need?" text="Send a request with your date and the events you are planning. We will suggest what fits." />
    </>
  );
}

