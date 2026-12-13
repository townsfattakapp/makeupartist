import type { Metadata } from 'next';
import Link from 'next/link';
import { getSettings } from '@/lib/server/domain/settings';
import { getCategories, getPublishedLooks } from '@/lib/server/domain/content';
import { cn } from '@/lib/cn';
import { BookingBand, LookCard, PageIntro } from '@/components/site/cards';
import { JsonLd } from '@/components/site/JsonLd';
import { breadcrumbLd } from '@/components/site/structured-data';
import * as ui from '@/components/site/styles';

type Props = { searchParams: Promise<{ category?: string }> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const [{ category }, s, cats] = await Promise.all([searchParams, getSettings(), getCategories()]);
  const cat = cats.find((c) => c.slug === category);
  const title = cat ? `${cat.name} portfolio` : 'Portfolio';
  const description = cat
    ? `${cat.name} looks by ${s.artistName || s.studioName}.`
    : `Bridal, occasion and editorial makeup by ${s.artistName || s.studioName}.`;
  return {
    title,
    description,
    // Filtered views point search engines at the main portfolio page.
    alternates: { canonical: '/portfolio' },
    openGraph: { title: `${title} · ${s.studioName}`, description, url: '/portfolio' },
  };
}

export default async function PortfolioPage({ searchParams }: Props) {
  const [{ category }, s, cats, looks] = await Promise.all([searchParams, getSettings(), getCategories(), getPublishedLooks()]);
  const active = cats.find((c) => c.slug === category) ?? null;
  // Only offer categories that have published work.
  const usedCats = cats.filter((c) => looks.some((l) => l.categoryId === c.id));
  const shown = active ? looks.filter((l) => l.categoryId === active.id) : looks;

  return (
    <>
      <JsonLd data={breadcrumbLd([{ name: 'Home', path: '/' }, { name: 'Portfolio', path: '/portfolio' }])} />
      <PageIntro
        eyebrow="Portfolio"
        title={active ? active.name : 'Selected work'}
        lede={`Looks created by ${s.artistName || s.studioName} for weddings, celebrations and shoots.`}
      />

      <section className={`${ui.container} pb-20 md:pb-28`} aria-label="Looks">
        {usedCats.length > 1 && (
          <nav aria-label="Filter by category" className="-mx-5 mb-10 flex gap-2 overflow-x-auto px-5 py-2 [scrollbar-width:none] sm:mx-0 sm:mb-12 sm:flex-wrap sm:overflow-visible sm:px-0 [&::-webkit-scrollbar]:hidden">
            {[{ name: 'All', slug: null as string | null }, ...usedCats.map((c) => ({ name: c.name, slug: c.slug as string | null }))].map((c) => {
              const current = (active?.slug ?? null) === c.slug;
              return (
                <Link
                  key={c.name}
                  href={c.slug ? `/portfolio?category=${encodeURIComponent(c.slug)}` : '/portfolio'}
                  aria-current={current ? 'page' : undefined}
                  scroll={false}
                  className={cn(
                    'glass-btn inline-flex h-10 shrink-0 items-center rounded-full px-4 text-[0.88rem] whitespace-nowrap',
                    ui.glassMotion,
                    current ? 'glass-btn-tint' : 'glass-btn-clear text-ink-2 hover:text-ink',
                  )}
                >
                  {c.name}
                </Link>
              );
            })}
          </nav>
        )}

        {shown.length === 0 ? (
          <p className="max-w-xl text-ink-2">
            {looks.length === 0 ? 'New work is being added to the portfolio. Please check back soon.' : 'There are no looks in this category yet.'}{' '}
            {looks.length > 0 && (
              <Link href="/portfolio" className="text-accent-ink underline underline-offset-4">
                See all work
              </Link>
            )}
          </p>
        ) : (
          <ul className="columns-1 gap-8 sm:columns-2 lg:columns-3">
            {shown.map((l, i) => (
              <li key={l.id} className="mb-12 break-inside-avoid">
                <LookCard
                  look={l}
                  priority={i < 3}
                  aspect={i % 3 === 1 ? 'aspect-[3/4]' : i % 3 === 2 ? 'aspect-[4/5]' : 'aspect-[5/6]'}
                  sizes="(min-width: 1024px) 30vw, (min-width: 640px) 45vw, 100vw"
                />
                {l.excerpt && <p className="mt-2 text-[0.9rem] leading-relaxed text-ink-2">{l.excerpt}</p>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <BookingBand title="Like what you see?" text="Tell us the date and the look you have in mind." />
    </>
  );
}
