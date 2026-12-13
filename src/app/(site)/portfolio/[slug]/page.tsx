import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { getSettings } from '@/lib/server/domain/settings';
import { getLookBySlug, getPublishedLooks } from '@/lib/server/domain/content';
import { BookingBand, Breadcrumbs } from '@/components/site/cards';
import { BeforeAfter } from '@/components/site/BeforeAfter';
import { Gallery } from '@/components/site/Gallery';
import { JsonLd } from '@/components/site/JsonLd';
import { breadcrumbLd, businessId } from '@/components/site/structured-data';
import { SITE_URL, absoluteUrl, paragraphs } from '@/components/site/lib';
import * as ui from '@/components/site/styles';

type Props = { params: Promise<{ slug: string }> };

export async function generateStaticParams() {
  return (await getPublishedLooks()).map((l) => ({ slug: l.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const [look, s] = await Promise.all([getLookBySlug(slug), getSettings()]);
  if (!look) return { title: 'Look not found', robots: { index: false } };
  const description = look.excerpt || `${look.title}, makeup by ${s.artistName || s.studioName}.`;
  const image = absoluteUrl(look.primaryImageUrl);
  return {
    title: look.title,
    description,
    alternates: { canonical: `/portfolio/${look.slug}` },
    openGraph: { type: 'article', title: `${look.title} · ${s.studioName}`, description, url: `/portfolio/${look.slug}`, images: image ? [{ url: image }] : undefined },
  };
}

export default async function LookPage({ params }: Props) {
  const { slug } = await params;
  const [look, s, all] = await Promise.all([getLookBySlug(slug), getSettings(), getPublishedLooks()]);
  if (!look) notFound();

  const images = [...new Set([look.primaryImageUrl, ...look.galleryUrls].filter(Boolean))].map((src, i) => ({
    src,
    alt: i === 0 ? look.title : `${look.title}, photo ${i + 1}`,
  }));
  const hasCompare = !!(look.beforeImageUrl && look.afterImageUrl);
  const idx = all.findIndex((l) => l.id === look.id);
  const prev = idx > 0 ? all[idx - 1] : null;
  const next = idx >= 0 && idx < all.length - 1 ? all[idx + 1] : null;
  const description = paragraphs(look.description && look.description !== look.excerpt ? look.description : '');
  const bookHref = look.serviceSlug ? `/book?service=${encodeURIComponent(look.serviceSlug)}` : '/book';

  return (
    <>
      <JsonLd
        data={[
          breadcrumbLd([
            { name: 'Home', path: '/' },
            { name: 'Portfolio', path: '/portfolio' },
            { name: look.title, path: `/portfolio/${look.slug}` },
          ]),
          {
            '@context': 'https://schema.org',
            '@type': 'CreativeWork',
            name: look.title,
            description: look.excerpt || undefined,
            url: `${SITE_URL}/portfolio/${look.slug}`,
            image: images.map((im) => absoluteUrl(im.src)),
            creator: { '@type': 'BeautySalon', '@id': businessId(), name: s.studioName },
            genre: look.categoryName ?? undefined,
          },
        ]}
      />

      <div className={`${ui.container} pt-8 md:pt-12`}>
        <Breadcrumbs items={[{ name: 'Portfolio', href: '/portfolio' }, ...(look.categoryName && look.categorySlug ? [{ name: look.categoryName, href: `/portfolio?category=${look.categorySlug}` }] : []), { name: look.title }]} />
      </div>

      <article>
        <section className={`${ui.container} grid gap-10 pt-8 pb-16 md:grid-cols-12 md:gap-12 md:pb-24`}>
          <div className="md:col-span-7">
            <Gallery images={images} priority />
          </div>
          <div className="md:col-span-5 md:pt-6">
            {look.categoryName && <p className="eyebrow">{look.categoryName}</p>}
            <h1 className="display mt-4 text-5xl text-ink md:text-[3.25rem] lg:text-6xl">{look.title}</h1>
            {look.excerpt && <p className="mt-6 text-[1.1rem] leading-relaxed text-ink-2">{look.excerpt}</p>}
            {description.length > 0 && (
              <div className={`${ui.prose} mt-6`}>
                {description.map((p, i) => (
                  <p key={i}>{p}</p>
                ))}
              </div>
            )}

            {(look.keyTechniques.length > 0 || look.productsUsed.length > 0 || look.serviceTitle) && (
              <dl className="mt-10 space-y-6 border-t border-line-strong pt-6">
                {look.serviceTitle && look.serviceSlug && (
                  <div>
                    <dt className={`${ui.smallCaps} text-muted`}>Service</dt>
                    <dd className="mt-1.5">
                      <Link href={`/services/${look.serviceSlug}`} className={`${ui.link} relative text-ink after:absolute after:inset-x-0 after:-inset-y-2.5`}>
                        {look.serviceTitle}
                      </Link>
                    </dd>
                  </div>
                )}
                {look.keyTechniques.length > 0 && (
                  <div>
                    <dt className={`${ui.smallCaps} text-muted`}>Techniques</dt>
                    <dd className="mt-1.5 text-[0.97rem] text-ink">{look.keyTechniques.join(' · ')}</dd>
                  </div>
                )}
                {look.productsUsed.length > 0 && (
                  <div>
                    <dt className={`${ui.smallCaps} text-muted`}>Products</dt>
                    <dd className="mt-1.5 text-[0.97rem] text-ink">{look.productsUsed.join(' · ')}</dd>
                  </div>
                )}
              </dl>
            )}

            <Link href={bookHref} className={`${ui.btnPrimary} mt-10`}>
              Check your date
            </Link>
          </div>
        </section>

        {hasCompare && (
          <section className="border-t border-line bg-surface py-16 md:py-24" aria-labelledby="compare-heading">
            <div className={`${ui.container} grid gap-10 md:grid-cols-12`}>
              <div className="md:col-span-4">
                <h2 id="compare-heading" className="display text-3xl text-ink md:text-4xl">
                  Before and after
                </h2>
              </div>
              <div className="md:col-span-7 md:col-start-6">
                <BeforeAfter before={look.beforeImageUrl!} after={look.afterImageUrl!} title={look.title} />
              </div>
            </div>
          </section>
        )}
      </article>

      {(prev || next) && (
        <nav aria-label="More looks" className="border-t border-line">
          <div className={`${ui.container} grid grid-cols-2 gap-6 py-10`}>
            <div>
              {prev && (
                <Link href={`/portfolio/${prev.slug}`} className="group inline-flex flex-col">
                  <span className={`${ui.smallCaps} flex items-center gap-2 text-muted`}>
                    <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden /> Previous
                  </span>
                  <span className="display mt-2 text-xl text-ink group-hover:underline group-hover:underline-offset-4 md:text-2xl">{prev.title}</span>
                </Link>
              )}
            </div>
            <div className="text-right">
              {next && (
                <Link href={`/portfolio/${next.slug}`} className="group inline-flex flex-col items-end">
                  <span className={`${ui.smallCaps} flex items-center gap-2 text-muted`}>
                    Next <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden />
                  </span>
                  <span className="display mt-2 text-xl text-ink group-hover:underline group-hover:underline-offset-4 md:text-2xl">{next.title}</span>
                </Link>
              )}
            </div>
          </div>
        </nav>
      )}

      <BookingBand title="Planning something similar?" text="Send a request with your date and we will talk through the look." href={bookHref} />
    </>
  );
}
