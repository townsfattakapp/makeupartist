import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Check } from 'lucide-react';
import { getSettings } from '@/lib/server/domain/settings';
import { getPublicServices, getPublishedLooks, getServiceBySlug } from '@/lib/server/domain/content';
import { whatsappLink } from '@/lib/format';
import { cn } from '@/lib/cn';
import { Breadcrumbs, BookingBand, LookCard, ServiceCard } from '@/components/site/cards';
import { Gallery } from '@/components/site/Gallery';
import { JsonLd } from '@/components/site/JsonLd';
import { WhatsAppIcon } from '@/components/site/icons';
import { breadcrumbLd, serviceLd } from '@/components/site/structured-data';
import { absoluteUrl, durationLabel, packagePrice, paragraphs, priceLabel } from '@/components/site/lib';
import { overtimeSummary } from '@/components/site/policy-text';
import { publicPolicies } from '@/lib/public-prices';
import * as ui from '@/components/site/styles';

type Props = { params: Promise<{ slug: string }> };

export async function generateStaticParams() {
  return (await getPublicServices()).map((s) => ({ slug: s.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const [svc, s] = await Promise.all([getServiceBySlug(slug), getSettings()]);
  if (!svc) return { title: 'Service not found', robots: { index: false } };
  const description = `${svc.shortDescription} ${priceLabel(svc.priceFrom, svc.priceType)}.`;
  const image = absoluteUrl(svc.imageUrl);
  return {
    title: svc.title,
    description,
    alternates: { canonical: `/services/${svc.slug}` },
    openGraph: { title: `${svc.title} · ${s.studioName}`, description, url: `/services/${svc.slug}`, images: image ? [{ url: image }] : undefined },
  };
}

export default async function ServicePage({ params }: Props) {
  const { slug } = await params;
  const [svc, s, all, looks] = await Promise.all([getServiceBySlug(slug), getSettings(), getPublicServices(), getPublishedLooks()]);
  if (!svc) notFound();

  const images = [...new Set([svc.imageUrl, ...svc.galleryUrls].filter((u): u is string => !!u))].map((src, i) => ({
    src,
    alt: i === 0 ? svc.title : `${svc.title}, photo ${i + 1}`,
  }));
  const duration = durationLabel(svc.durationMinutes);
  const overtime = overtimeSummary(publicPolicies(s));
  const relatedLooks = looks.filter((l) => l.serviceId === svc.id).slice(0, 3);
  const others = all.filter((x) => x.id !== svc.id && (x.isFeatured || x.category === svc.category)).slice(0, 3);
  const wa = whatsappLink(s.whatsapp, `Hello! I have a question about ${svc.title}.`);
  const bookHref = `/book?service=${encodeURIComponent(svc.slug)}`;
  const description = paragraphs(svc.fullDescription);
  const infoBlocks = [svc.addons.length > 0, !!svc.preparationGuide, !!svc.travelPolicy].filter(Boolean).length;

  return (
    <>
      <JsonLd
        data={[
          serviceLd(svc, s),
          breadcrumbLd([
            { name: 'Home', path: '/' },
            { name: 'Services', path: '/services' },
            { name: svc.title, path: `/services/${svc.slug}` },
          ]),
        ]}
      />

      <div className={`${ui.container} pt-8 md:pt-12`}>
        <Breadcrumbs items={[{ name: 'Services', href: '/services' }, { name: svc.title }]} />
      </div>

      <section className={`${ui.container} grid gap-10 pt-8 pb-16 md:grid-cols-12 md:gap-12 md:pb-24`}>
        <div className={cn(images.length ? 'md:col-span-6' : 'hidden')}>
          <Gallery images={images} priority />
        </div>
        <div className={cn('md:pt-6', images.length ? 'md:col-span-6' : 'md:col-span-8')}>
          <p className="eyebrow">{svc.category}</p>
          <h1 className="display mt-4 text-5xl text-ink md:text-[3.25rem] lg:text-6xl">{svc.title}</h1>
          <p className="mt-6 text-[1.1rem] leading-relaxed text-ink-2">{svc.shortDescription}</p>

          <dl className="mt-8 grid grid-cols-2 gap-6 border-y border-line-strong py-5">
            <div>
              <dt className={`${ui.smallCaps} text-muted`}>Price</dt>
              <dd className="mt-1 text-[1.05rem] text-ink">{priceLabel(svc.priceFrom, svc.priceType)}</dd>
            </div>
            {duration && (
              <div>
                <dt className={`${ui.smallCaps} text-muted`}>Time included</dt>
                <dd className="mt-1 text-[1.05rem] text-ink">{duration}</dd>
              </div>
            )}
          </dl>
          {overtime && (
            <p className="mt-3 text-[0.92rem] leading-relaxed text-ink-2">
              {overtime}{' '}
              <Link href="/policies" className="text-accent-ink underline underline-offset-4">
                See the booking policy
              </Link>
            </p>
          )}

          <div data-float-guard className="mt-8 grid gap-3 sm:flex sm:flex-wrap md:grid lg:flex">
            <Link href={bookHref} className={ui.btnPrimary}>
              Check your date
            </Link>
            {wa && (
              <a href={wa} target="_blank" rel="noopener noreferrer" className={ui.btnGhost}>
                <WhatsAppIcon className="h-4 w-4" /> Ask a question
              </a>
            )}
          </div>

          {svc.inclusions.length > 0 && (
            <div className="mt-12">
              <h2 className={`${ui.smallCaps} text-muted`}>Included</h2>
              <ul className="mt-4 space-y-3">
                {svc.inclusions.map((inc) => (
                  <li key={inc} className="flex gap-3 text-[0.98rem] text-ink">
                    <Check className="mt-1 h-4 w-4 shrink-0 text-accent-ink" strokeWidth={1.75} aria-hidden />
                    {inc}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </section>

      {description.length > 0 && (
        <section className="border-t border-line bg-surface py-16 md:py-24">
          <div className={`${ui.container} grid gap-8 md:grid-cols-12`}>
            <h2 className="display text-3xl text-ink md:col-span-4 md:text-4xl">About this service</h2>
            <div className={`${ui.prose} md:col-span-7 md:col-start-6`}>
              {description.map((p, i) => (
                <p key={i}>{p}</p>
              ))}
            </div>
          </div>
        </section>
      )}

      {svc.packages.length > 0 && (
        <section className="py-16 md:py-24" aria-labelledby="packages-heading">
          <div className={ui.container}>
            <h2 id="packages-heading" className="display text-3xl text-ink md:text-5xl">
              Packages
            </h2>
            <ul className={cn('mt-10 grid gap-6', svc.packages.length > 1 && 'md:grid-cols-2', svc.packages.length > 2 && 'lg:grid-cols-3')}>
              {svc.packages.map((p) => {
                const d = durationLabel(p.durationMinutes);
                return (
                  <li key={p.id} className="flex flex-col border border-line-strong bg-surface p-6 md:p-8">
                    <h3 className="display text-[1.7rem] leading-tight text-ink">{p.name}</h3>
                    <p className="mt-2 text-[1.1rem] text-ink">
                      {packagePrice(p.price)}
                      {d && <span className="text-[0.88rem] text-muted"> · {d}</span>}
                    </p>
                    {p.description && <p className="mt-4 text-[0.95rem] leading-relaxed text-ink-2">{p.description}</p>}
                    {p.inclusions.length > 0 && (
                      <ul className="mt-5 space-y-2.5 border-t border-line pt-5">
                        {p.inclusions.map((inc) => (
                          <li key={inc} className="flex gap-3 text-[0.93rem] text-ink-2">
                            <Check className="mt-1 h-3.5 w-3.5 shrink-0 text-accent-ink" strokeWidth={1.75} aria-hidden />
                            {inc}
                          </li>
                        ))}
                      </ul>
                    )}
                    <Link href={`${bookHref}&package=${encodeURIComponent(p.id)}`} className={`${ui.btnGhost} mt-8 self-start`}>
                      Choose {p.name}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        </section>
      )}

      {(svc.addons.length > 0 || svc.preparationGuide || svc.travelPolicy) && (
        <section className={cn('py-16 md:py-24', (svc.packages.length > 0 || description.length > 0) && 'border-t border-line')}>
          <div className={cn(ui.container, 'grid gap-14 md:gap-10', infoBlocks >= 3 ? 'md:grid-cols-3' : 'md:grid-cols-2')}>
            {svc.addons.length > 0 && (
              <div>
                <h2 className="display text-2xl text-ink md:text-3xl">Add-ons</h2>
                <ul className="mt-6 border-t border-line-strong">
                  {svc.addons.map((a) => (
                    <li key={a.id} className="border-b border-line-strong py-3.5">
                      <p className="flex items-baseline justify-between gap-4 text-[0.97rem] text-ink">
                        <span>{a.name}</span>
                        <span className="shrink-0 text-[0.88rem] text-muted">{packagePrice(a.price)}</span>
                      </p>
                      {a.description && <p className="mt-1 text-[0.88rem] text-ink-2">{a.description}</p>}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {svc.preparationGuide && (
              <div>
                <h2 className="display text-2xl text-ink md:text-3xl">Before your appointment</h2>
                <div className={`${ui.prose} mt-6 text-[0.97rem]`}>
                  {paragraphs(svc.preparationGuide).map((p, i) => (
                    <p key={i}>{p}</p>
                  ))}
                </div>
              </div>
            )}
            {svc.travelPolicy && (
              <div>
                <h2 className="display text-2xl text-ink md:text-3xl">Travel</h2>
                <div className={`${ui.prose} mt-6 text-[0.97rem]`}>
                  {paragraphs(svc.travelPolicy).map((p, i) => (
                    <p key={i}>{p}</p>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {relatedLooks.length > 0 && (
        <section className="border-t border-line py-16 md:py-24" aria-labelledby="looks-heading">
          <div className={ui.container}>
            <h2 id="looks-heading" className="display text-3xl text-ink md:text-5xl">
              {svc.title} in the portfolio
            </h2>
            <ul className="mt-10 grid gap-x-8 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">
              {relatedLooks.map((l) => (
                <li key={l.id}>
                  <LookCard look={l} sizes="(min-width: 1024px) 30vw, (min-width: 640px) 45vw, 100vw" />
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      {others.length > 0 && (
        <section className="border-t border-line py-16 md:py-24" aria-labelledby="more-heading">
          <div className={ui.container}>
            <div className="flex items-end justify-between gap-4">
              <h2 id="more-heading" className="display text-3xl text-ink md:text-4xl">
                Other services
              </h2>
              <Link href="/services" className={`${ui.link} text-[0.92rem] text-ink`}>
                All services
              </Link>
            </div>
            <ul className="mt-10 grid gap-x-8 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">
              {others.map((x) => (
                <li key={x.id}>
                  <ServiceCard service={x} sizes="(min-width: 1024px) 30vw, (min-width: 640px) 45vw, 100vw" />
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      <BookingBand title={`Check your date for ${svc.title.toLowerCase()}`} text="Choose the date and tell us about the event. Sending a request does not reserve the date until the quotation is accepted." href={bookHref} />
    </>
  );
}
