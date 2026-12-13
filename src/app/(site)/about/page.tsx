import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { getSettings } from '@/lib/server/domain/settings';
import { getPublishedLooks } from '@/lib/server/domain/content';
import { BookingBand, LookCard } from '@/components/site/cards';
import { JsonLd } from '@/components/site/JsonLd';
import { breadcrumbLd, businessId } from '@/components/site/structured-data';
import { SITE_URL, absoluteUrl, paragraphs } from '@/components/site/lib';
import * as ui from '@/components/site/styles';

export async function generateMetadata(): Promise<Metadata> {
  const s = await getSettings();
  const name = s.artistName || s.studioName;
  const description = (s.bio || s.tagline).slice(0, 200);
  return {
    // "About Kumkum Patel · Kumkum Patel" reads badly when the artist and studio share a name.
    title: name === s.studioName ? 'About' : `About ${name}`,
    description,
    alternates: { canonical: '/about' },
    openGraph: { type: 'profile', title: `About ${name}`, description, url: '/about', images: s.artistPhotoUrl ? [{ url: absoluteUrl(s.artistPhotoUrl)! }] : undefined },
  };
}

export default async function AboutPage() {
  const [s, looks] = await Promise.all([getSettings(), getPublishedLooks()]);
  const name = s.artistName || s.studioName;
  const bio = paragraphs(s.bio);
  const philosophy = paragraphs(s.philosophy);
  const credentials = [
    { title: 'Expertise', items: s.expertise },
    { title: 'Recognition', items: s.achievements },
    { title: 'Training and certification', items: s.certifications },
  ].filter((c) => c.items.length > 0);
  const recent = looks.slice(0, 3);

  return (
    <>
      <JsonLd
        data={[
          breadcrumbLd([
            { name: 'Home', path: '/' },
            { name: 'About', path: '/about' },
          ]),
          {
            '@context': 'https://schema.org',
            '@type': 'Person',
            name,
            jobTitle: s.tagline || undefined,
            url: `${SITE_URL}/about`,
            image: absoluteUrl(s.artistPhotoUrl),
            worksFor: { '@type': 'BeautySalon', '@id': businessId(), name: s.studioName },
          },
        ]}
      />

      <section className={`${ui.container} grid gap-12 pt-14 pb-16 md:grid-cols-12 md:pt-24 md:pb-24`}>
        <div className={s.artistPhotoUrl ? 'md:col-span-7' : 'md:col-span-9'}>
          <p className="eyebrow animate-fade-up">About</p>
          <h1 className="display animate-fade-up mt-4 text-[2.9rem] text-ink sm:text-6xl md:text-7xl">{name}</h1>
          {s.tagline && <p className="display animate-fade-up mt-4 text-2xl text-ink-2 italic md:text-3xl">{s.tagline}</p>}
          {bio.length > 0 && (
            <div className={`${ui.prose} mt-10 max-w-2xl text-[1.08rem]`}>
              {bio.map((p, i) => (
                <p key={i}>{p}</p>
              ))}
            </div>
          )}
          {(s.experienceYears || s.city) && (
            <dl className="mt-10 flex flex-wrap gap-x-12 gap-y-5 border-t border-line-strong pt-6">
              {s.experienceYears ? (
                <div>
                  <dt className={`${ui.smallCaps} text-muted`}>Experience</dt>
                  <dd className="display mt-1 text-3xl text-ink">
                    {s.experienceYears} {s.experienceYears === 1 ? 'year' : 'years'}
                  </dd>
                </div>
              ) : null}
              {s.city && (
                <div>
                  <dt className={`${ui.smallCaps} text-muted`}>Based in</dt>
                  <dd className="display mt-1 text-3xl text-ink">{s.city}</dd>
                </div>
              )}
            </dl>
          )}
        </div>
        {s.artistPhotoUrl && (
          <div className="md:col-span-5">
            <div className="relative aspect-[3/4] w-full overflow-hidden bg-surface-2">
              <Image src={s.artistPhotoUrl} alt={name} fill priority sizes="(min-width: 768px) 40vw, 100vw" className="object-cover" />
            </div>
          </div>
        )}
      </section>

      {(s.aboutIntro || philosophy.length > 0) && (
        <section className="bg-surface py-16 md:py-24">
          <div className={`${ui.container} grid gap-10 md:grid-cols-12`}>
            <p className="eyebrow md:col-span-3">The approach</p>
            <div className="md:col-span-9">
              {s.aboutIntro && <p className="display text-[1.9rem] leading-[1.25] text-ink italic md:text-[2.6rem]">{s.aboutIntro}</p>}
              {philosophy.length > 0 && (
                <div className={`${ui.prose} mt-8 max-w-2xl text-[1.05rem]`}>
                  {philosophy.map((p, i) => (
                    <p key={i}>{p}</p>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {credentials.length > 0 && (
        <section className="py-16 md:py-24">
          <div className={`${ui.container} grid gap-12 md:grid-cols-3`}>
            {credentials.map((c) => (
              <div key={c.title}>
                <h2 className={`${ui.smallCaps} text-muted`}>{c.title}</h2>
                <ul className="mt-5 border-t border-line-strong">
                  {c.items.map((it) => (
                    <li key={it} className="border-b border-line-strong py-3 text-[0.98rem] text-ink">
                      {it}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      )}

      {s.serviceAreas.length > 0 && (
        <section className="border-t border-line py-16 md:py-20">
          <div className={`${ui.container} grid gap-8 md:grid-cols-12`}>
            <h2 className="display text-3xl text-ink md:col-span-4 md:text-4xl">Travels to</h2>
            <ul className="flex flex-wrap gap-x-8 gap-y-3 md:col-span-8 md:pt-2">
              {s.serviceAreas.map((a) => (
                <li key={a} className="display text-2xl text-ink-2 md:text-3xl">
                  {a}
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      {recent.length > 0 && (
        <section className="border-t border-line py-16 md:py-24">
          <div className={ui.container}>
            <div className="flex items-end justify-between gap-4">
              <h2 className="display text-3xl text-ink md:text-4xl">Recent work</h2>
              <Link href="/portfolio" className={`${ui.link} text-[0.92rem] text-ink`}>
                Full portfolio
              </Link>
            </div>
            <ul className="mt-10 grid gap-x-8 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">
              {recent.map((l) => (
                <li key={l.id}>
                  <LookCard look={l} sizes="(min-width: 1024px) 30vw, (min-width: 640px) 45vw, 100vw" />
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      <BookingBand title={`Work with ${name}`} text="Check your date and tell us about your plans." />
    </>
  );
}
