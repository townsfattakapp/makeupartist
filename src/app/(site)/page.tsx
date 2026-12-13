import type { Metadata } from 'next';
import Link from 'next/link';
import Image from 'next/image';
import { ArrowRight, ArrowUpRight } from 'lucide-react';
import { getSettings } from '@/lib/server/domain/settings';
import { getAcademySettings } from '@/lib/server/domain/academy';
import { getPublicFaqs, getPublicInstagramPosts, getPublicServices, getPublicTestimonials, getPublishedLooks, type Look } from '@/lib/server/domain/content';
import { cn } from '@/lib/cn';
import { whatsappLink } from '@/lib/format';
import { ServiceCard } from '@/components/site/cards';
import { Faqs, faqLd } from '@/components/site/Faqs';
import { BrushBouquet, InkBlossom, PaperBloom, PaperBouquet, PaperSprig } from '@/components/site/florals';
import { HeroVideo } from '@/components/site/HeroVideo';
import { JsonLd } from '@/components/site/JsonLd';
import { Reveal } from '@/components/site/home/Reveal';
import { businessLd } from '@/components/site/structured-data';
import { firstSentence, instagramUrl, listSentence, priceLabel } from '@/components/site/lib';
import * as ui from '@/components/site/styles';

export async function generateMetadata(): Promise<Metadata> {
  const s = await getSettings();
  return {
    title: { absolute: s.seoTitle || s.studioName },
    alternates: { canonical: '/' },
  };
}

/** The bio without an opening sentence that only restates the name shown right above it. */
function heroLine(bio: string, name: string): string {
  const text = bio.trim();
  if (!text) return '';
  const first = firstSentence(text);
  const rest = text.slice(first.length).trim();
  const line = first.toLowerCase().includes(name.toLowerCase()) && rest ? rest : text;
  return line.length <= 240 ? line : firstSentence(line);
}

/** A row of horizontally swiping cards on phones that becomes a grid from `md` up. */
const swipeRow =
  '-mx-5 flex snap-x snap-mandatory scroll-px-5 gap-3 overflow-x-auto px-5 pb-2 sm:scroll-px-8 [scrollbar-width:none] sm:-mx-8 sm:px-8 [&::-webkit-scrollbar]:hidden md:mx-0 md:overflow-visible md:px-0 md:pb-0';

export default async function HomePage() {
  const [s, services, looks, testimonials, faqs, posts, academy] = await Promise.all([
    getSettings(),
    getPublicServices(),
    getPublishedLooks(),
    getPublicTestimonials(),
    getPublicFaqs(),
    getPublicInstagramPosts(),
    getAcademySettings(),
  ]);

  const name = s.artistName || s.studioName;
  const orderedLooks = [...looks.filter((l) => l.isFeatured), ...looks.filter((l) => !l.isFeatured)];
  const heroImage = s.heroImageUrl ?? orderedLooks[0]?.primaryImageUrl ?? null;
  const heroLook = orderedLooks.find((l) => l.primaryImageUrl === heroImage) ?? null;
  // The work grid avoids repeating the hero photograph when there is enough other work.
  const others = orderedLooks.filter((l) => l.primaryImageUrl !== heroImage);
  const accentLook = others[0] ?? null;
  let pool = others.length >= 3 ? others : orderedLooks;
  // …and does not open with the small photograph already pinned beside the hero.
  if (accentLook && pool.length > 5) pool = pool.filter((l) => l !== accentLook);
  else if (accentLook && pool.length > 1 && pool[0] === accentLook) pool = [...pool.slice(1), accentLook];
  const workLooks = pool.slice(0, 5);

  const featuredServices = (services.some((x) => x.isFeatured) ? services.filter((x) => x.isFeatured) : services).slice(0, 3);
  const otherServices = services.filter((x) => !featuredServices.includes(x));
  const line = heroLine(s.bio, name);
  // What the approach section adds to the hero line: nothing, if all that is left is "<name> is a makeup artist."
  const bioRest = (line ? s.bio.replace(line, '') : s.bio).trim();
  const approachBio = bioRest && !(firstSentence(bioRest) === bioRest && bioRest.toLowerCase().includes(name.toLowerCase())) ? bioRest : '';
  // The header already carries the tagline; the hero names the places she works instead.
  const shortAreas = s.serviceAreas.filter((a) => a.length <= 18).slice(0, 3);
  const heroEyebrow = shortAreas.length >= 2 ? shortAreas.join(' · ') : s.city || s.tagline;
  const ig = instagramUrl(s.instagramHandle);
  const wa = whatsappLink(s.whatsapp, s.publicWhatsappMessage ?? undefined);
  const shownReviews = (testimonials.some((t) => t.isFeatured) ? testimonials.filter((t) => t.isFeatured) : testimonials).slice(0, 3);
  const closingLook = orderedLooks.find((l) => l.primaryImageUrl !== heroImage && !workLooks.slice(0, 1).includes(l)) ?? accentLook;

  const academyIntro = academy.intro ? (academy.intro.length <= 260 ? academy.intro : firstSentence(academy.intro)) : '';

  const facts = [
    s.city && { label: 'Based in', value: s.city },
    s.serviceAreas.length > 0 && { label: 'Travels to', value: listSentence(s.serviceAreas) },
    s.experienceYears && { label: 'Experience', value: `${s.experienceYears} years` },
    s.responseTimeHours > 0 && { label: 'Replies', value: `Within ${s.responseTimeHours} hours` },
  ].filter(Boolean) as { label: string; value: string }[];

  return (
    <>
      <JsonLd data={businessLd(s)} />
      {faqs.length > 0 && <JsonLd data={faqLd(faqs)} />}

      {/* ── Opening ─────────────────────────────────────────────────────────────
          Phones and tablets: the photograph first, with the name over it. From lg: split screen,
          the photograph running to the right edge of the window. */}
      {heroImage ? (
        <section className="relative lg:grid lg:min-h-[min(calc(100svh-10.5rem),820px)] lg:grid-cols-2" aria-labelledby="hero-name">
          <div className="relative h-[52svh] max-h-[560px] min-h-[300px] overflow-hidden md:h-[56svh] md:max-h-[640px] bg-surface-2 lg:order-2 lg:h-auto lg:max-h-none lg:min-h-0">
            {s.heroVideoUrl ? (
              <HeroVideo src={s.heroVideoUrl} poster={heroImage} label={`${name}: makeup work`} />
            ) : (
              <Image src={heroImage} alt={heroLook?.title ?? `Makeup by ${name}`} fill priority sizes="(min-width: 768px) 50vw, 100vw" className="hero-settle object-cover object-[50%_22%]" />
            )}
            {/* Legibility for the name on phones; a soft vignette at the seam on larger screens */}
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#2b1519]/80 via-[#2b1519]/10 to-transparent lg:bg-gradient-to-r lg:from-[#2b1519]/15 lg:via-transparent" aria-hidden />
            <div className="absolute inset-x-0 bottom-0 px-5 pb-7 sm:px-8 lg:hidden">
              {s.tagline && <p className="text-[0.75rem] font-medium tracking-[0.16em] text-[#fbd3db] uppercase">{s.tagline}</p>}
              <p className="display mt-2 text-[3.1rem] leading-[0.95] text-[#fffdf9] md:text-[4.4rem]" aria-hidden>
                {name}
              </p>
            </div>
            {heroLook && (
              <Link
                href={`/portfolio/${heroLook.slug}`}
                className={`${ui.glassChip} group absolute bottom-6 left-6 hidden items-center gap-3 rounded-full py-2 pr-2 pl-5 text-[0.88rem] lg:inline-flex`}
              >
                <span className="max-w-[16rem] truncate">{heroLook.title}</span>
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#b5173f]/90 text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.35)] transition-transform group-hover:rotate-45">
                  <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden />
                </span>
              </Link>
            )}
          </div>

          <div className="relative flex flex-col justify-center px-5 pt-8 pb-14 sm:px-8 lg:order-1 lg:py-16 lg:pr-14 lg:pl-[max(2rem,calc((100vw-1240px)/2+2rem))] xl:pr-20">
            <InkBlossom id="hero-blossom" stem={false} className="pointer-events-none absolute -top-14 -right-6 hidden h-[280px] w-[280px] opacity-80 lg:block xl:-top-16 xl:h-[360px] xl:w-[360px]" />
            {heroEyebrow && (
              <p className="eyebrow animate-fade-up relative hidden items-center gap-3 lg:flex">
                <span className="h-px w-10 bg-accent-ink/60" aria-hidden />
                {heroEyebrow}
              </p>
            )}
            <h1 id="hero-name" className="display animate-fade-up sr-only relative text-ink lg:not-sr-only lg:mt-6 lg:text-[5rem] lg:leading-[0.95] xl:text-[6.4rem]">
              {name}
            </h1>
            {/* On phones the sprig shares the row with the line, in the flow, so it never covers the buttons. */}
            <div className="relative flex items-end gap-4 lg:block">
              {line && <p className="animate-fade-up max-w-lg text-[1.08rem] leading-relaxed text-ink-2 lg:mt-8 lg:text-[1.15rem]">{line}</p>}
              <PaperSprig className="pointer-events-none ml-auto h-[4.5rem] w-auto shrink-0 lg:hidden" />
            </div>
            <div data-float-guard className="animate-fade-up relative mt-8 grid grid-cols-2 gap-3 sm:flex sm:flex-wrap lg:mt-10 [&>a]:px-4 sm:[&>a]:px-6">
              <Link href="/book" className={ui.btnPrimary}>
                Check your date
              </Link>
              {looks.length > 0 && (
                <Link href="/portfolio" className={ui.btnGhost}>
                  See the work
                </Link>
              )}
            </div>
            {s.responseTimeHours > 0 && (
              <p className="animate-fade-up relative mt-6 flex items-center gap-2.5 text-[0.9rem] text-muted">
                <span className="relative flex h-2 w-2" aria-hidden>
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-ok/50 motion-reduce:animate-none" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-ok" />
                </span>
                Live availability · replies within {s.responseTimeHours} hours
              </p>
            )}
            {accentLook && (
              <Link
                href={`/portfolio/${accentLook.slug}`}
                className={`${ui.zoomWrap} absolute top-1/2 right-0 z-10 hidden aspect-[3/4] w-[24%] max-w-[190px] translate-x-1/2 -translate-y-[10%] border-[6px] border-bg bg-surface-2 shadow-[0_24px_50px_rgba(31,26,23,0.22)] lg:block`}
                aria-label={accentLook.title}
              >
                <Image src={accentLook.primaryImageUrl} alt="" fill sizes="190px" className={`object-cover ${ui.zoomImg}`} />
              </Link>
            )}
          </div>
        </section>
      ) : (
        <section className={`${ui.container} pt-14 pb-16 md:pt-24 md:pb-24`} aria-labelledby="hero-name">
          {s.tagline && <p className="eyebrow animate-fade-up">{s.tagline}</p>}
          <h1 id="hero-name" className="display animate-fade-up mt-5 text-[3.3rem] text-ink sm:text-7xl lg:text-[6.2rem]">
            {name}
          </h1>
          {line && <p className="animate-fade-up mt-7 max-w-xl text-[1.1rem] leading-relaxed text-ink-2">{line}</p>}
          <div className="animate-fade-up mt-9 flex flex-wrap gap-3">
            <Link href="/book" className={ui.btnPrimary}>
              Check your date
            </Link>
          </div>
        </section>
      )}

      {/* ── Services ribbon (decorative: the same services are listed below) ── */}
      {services.length > 2 && (
        <div className="marquee overflow-hidden border-y border-line bg-surface py-5 md:py-6" aria-hidden>
          <div className="marquee-track flex w-max items-center">
            {[0, 1].map((copy) => (
              <div key={copy} className="flex shrink-0 items-center">
                {services.map((x) => (
                  <span key={`${copy}-${x.id}`} className="flex items-center">
                    <span className="display px-6 text-[1.5rem] whitespace-nowrap text-ink italic md:px-9 md:text-[1.9rem]">{x.title}</span>
                    <PaperBloom className="h-4 w-4 md:h-5 md:w-5" color={3} />
                  </span>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── Approach ───────────────────────────────────────────────────────── */}
      {(s.aboutIntro || s.bio) && (
        <section className="py-20 md:py-32" aria-labelledby="approach-heading">
          <div className={`${ui.container} grid gap-16 md:grid-cols-12 md:gap-10`}>
            <Reveal className="md:col-span-4">
              <p className="eyebrow" id="approach-heading">
                The approach
              </p>
              {s.artistPhotoUrl && (
                <div className="relative mt-8 aspect-[4/5] w-full max-w-sm overflow-hidden bg-surface-2">
                  <Image src={s.artistPhotoUrl} alt={name} fill sizes="(min-width: 768px) 30vw, 90vw" className="object-cover" />
                </div>
              )}
              {facts.length > 0 && (
                <dl className="mt-8 grid grid-cols-2 gap-x-6 gap-y-6 border-t border-line-strong pt-6 md:grid-cols-1">
                  {facts.map((f) => (
                    <div key={f.label}>
                      <dt className="text-[0.75rem] tracking-[0.14em] text-muted uppercase">{f.label}</dt>
                      <dd className="mt-1.5 text-[1rem] leading-snug text-ink">{f.value}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </Reveal>
            <Reveal className="relative md:col-span-8 md:pl-6 lg:pl-12" delay={120}>
              {/* Above the quote, never behind it: in the flow on phones, in the section's top space from md. */}
              <InkBlossom
                id="approach-blossom"
                stem={false}
                className="pointer-events-none -mt-12 mb-1 ml-auto block h-[132px] w-[132px] opacity-75 md:absolute md:-top-[8.5rem] md:right-0 md:m-0 md:h-[150px] md:w-[150px] md:opacity-80"
              />
              <blockquote className="display relative text-[2rem] leading-[1.18] text-ink italic md:text-[3rem]">
                <span className="absolute -top-8 -left-1 font-display text-[5rem] leading-none text-accent/50 not-italic md:-top-12 md:-left-10 md:text-[7rem]" aria-hidden>
                  “
                </span>
                {s.aboutIntro || firstSentence(s.bio)}
              </blockquote>
              {s.aboutIntro && approachBio && <p className="mt-10 max-w-2xl text-[1.06rem] leading-[1.8] text-ink-2">{approachBio}</p>}
              {s.philosophy && <p className="mt-5 max-w-2xl text-[1.06rem] leading-[1.8] text-ink-2">{s.philosophy}</p>}
              {s.expertise.length > 0 && (
                <ul className="mt-8 flex flex-wrap gap-2" aria-label="Expertise">
                  {s.expertise.map((x) => (
                    <li key={x} className="rounded-full border border-line-strong px-4 py-1.5 text-[0.88rem] text-ink-2">
                      {x}
                    </li>
                  ))}
                </ul>
              )}
              <Link href="/about" className={`${ui.link} mt-10 inline-flex items-center gap-2 text-[0.98rem] text-ink`}>
                About {s.artistName || 'the studio'} <ArrowRight className="h-4 w-4" strokeWidth={1.5} aria-hidden />
              </Link>
            </Reveal>
          </div>
        </section>
      )}

      {/* ── Selected work: swipe on phones, an even grid from md ─────────────── */}
      {workLooks.length > 0 && (
        <section className="border-t border-line bg-surface py-20 md:py-28" aria-labelledby="work-heading">
          <div className={ui.container}>
            <Reveal className="flex items-end justify-between gap-6">
              <div>
                <p className="eyebrow">Portfolio</p>
                <h2 id="work-heading" className="display mt-3 text-[2.6rem] leading-[1.02] text-ink md:text-6xl">
                  Selected work
                </h2>
              </div>
              <Link href="/portfolio" className={`${ui.link} hidden items-center gap-2 text-[0.95rem] text-ink sm:inline-flex`}>
                Full portfolio <ArrowRight className="h-4 w-4" strokeWidth={1.5} aria-hidden />
              </Link>
            </Reveal>
            <Reveal delay={100}>
              <ul className={cn(swipeRow, 'mt-10 md:mt-12', workGrid(workLooks.length))}>
                {workLooks.map((l, i) => (
                  <li key={l.id} className={cn('w-[78%] shrink-0 snap-start sm:w-[46%] md:w-auto', workCell(workLooks.length, i))}>
                    <WorkTile look={l} large={i === 0 && workLooks.length >= 3} />
                  </li>
                ))}
              </ul>
            </Reveal>
            <Link href="/portfolio" className={`${ui.btnGhost} mt-8 w-full sm:hidden`}>
              Full portfolio
            </Link>
          </div>
        </section>
      )}

      {/* ── Services ───────────────────────────────────────────────────────── */}
      {services.length > 0 && (
        <section className="py-20 md:py-28" aria-labelledby="services-heading">
          <div className={ui.container}>
            <Reveal className="flex items-end justify-between gap-6">
              <div>
                <p className="eyebrow">Services</p>
                <h2 id="services-heading" className="display mt-3 max-w-3xl text-[2.6rem] leading-[1.02] text-ink md:text-6xl">
                  For the day, and the days around it
                </h2>
              </div>
              <Link href="/services" className={`${ui.link} hidden shrink-0 items-center gap-2 text-[0.95rem] text-ink sm:inline-flex`}>
                All services <ArrowRight className="h-4 w-4" strokeWidth={1.5} aria-hidden />
              </Link>
            </Reveal>
            <Reveal delay={100}>
              <ul className={cn(swipeRow, 'mt-10 md:mt-12 md:grid md:grid-cols-3 md:gap-x-8')}>
                {featuredServices.map((x) => (
                  <li key={x.id} className="w-[78%] shrink-0 snap-start sm:w-[46%] md:w-auto">
                    <ServiceCard service={x} sizes="(min-width: 768px) 30vw, 78vw" />
                  </li>
                ))}
              </ul>
            </Reveal>
            {otherServices.length > 0 && (
              <Reveal className="mt-16">
                <h3 className="text-[0.75rem] tracking-[0.14em] text-muted uppercase">Also available</h3>
                <ul className="mt-4 grid border-t border-line-strong sm:grid-cols-2 sm:gap-x-10">
                  {otherServices.map((x) => (
                    <li key={x.id} className="border-b border-line-strong">
                      <Link href={`/services/${x.slug}`} className="group flex min-h-14 items-center justify-between gap-4 py-3">
                        <span className="text-[1.02rem] text-ink transition-transform duration-300 group-hover:translate-x-1">{x.title}</span>
                        <span className="flex shrink-0 items-center gap-3 text-[0.88rem] text-muted">
                          {priceLabel(x.priceFrom, x.priceType)}
                          <ArrowUpRight className="h-4 w-4 opacity-0 transition-opacity group-hover:opacity-100" strokeWidth={1.5} aria-hidden />
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </Reveal>
            )}
          </div>
        </section>
      )}

      {/* ── Academy: only while the studio has it switched on ───────────────── */}
      {academy.enabled && (
        <section className="pb-20 md:pb-28" aria-labelledby="academy-heading">
          <Reveal className={ui.container}>
            <div className="grid gap-8 overflow-hidden rounded-[24px] border border-line-strong bg-gradient-to-br from-surface via-surface to-blush/60 p-7 sm:p-10 md:grid-cols-12 md:items-center md:gap-10 md:p-14">
              <BrushBouquet className="mx-auto h-52 w-auto md:order-last md:col-span-3 md:h-72" />
              <div className="md:col-span-5">
                <p className="eyebrow">The academy</p>
                <h2 id="academy-heading" className="display mt-3 text-[2.3rem] leading-[1.05] text-ink md:text-5xl">
                  Learn makeup with {s.artistName || s.studioName}
                </h2>
              </div>
              <div className="md:col-span-4">
                {academyIntro && <p className="text-[1.02rem] leading-relaxed text-ink-2">{academyIntro}</p>}
                <Link href="/academy" className={`${ui.btnPrimary} mt-6 w-full sm:w-auto`}>
                  {academy.acceptingApplications ? 'Explore the academy' : 'About the academy'}
                  <ArrowRight className="h-4 w-4" strokeWidth={1.5} aria-hidden />
                </Link>
              </div>
            </div>
          </Reveal>
        </section>
      )}

      {/* ── How booking works ──────────────────────────────────────────────── */}
      <section className="relative overflow-hidden bg-band py-20 text-band-ink [--paper:var(--band)] md:py-28" aria-labelledby="booking-heading">
        <PaperBloom className="pointer-events-none absolute -top-40 -right-40 h-[520px] w-[520px] opacity-[0.13] md:-top-48 md:-right-32 md:h-[640px] md:w-[640px]" color={2} />
        <div className={`${ui.container} relative`}>
          <Reveal className="grid gap-6 md:grid-cols-12 md:items-end md:gap-10">
            <div className="md:col-span-7">
              <p className="text-[0.75rem] font-medium tracking-[0.14em] text-band-accent uppercase">Booking</p>
              <h2 id="booking-heading" className="display mt-3 text-[2.6rem] leading-[1.02] text-band-ink md:text-6xl">
                How a date is held
              </h2>
            </div>
            <div className="md:col-span-5">
              <p className="max-w-md text-[1.02rem] leading-relaxed text-band-ink-2">A request is not a booking. Your date is yours once it is confirmed in writing.</p>
              <Link href="/policies" className="mt-1.5 inline-flex items-center gap-2 py-2.5 text-[0.95rem] text-band-ink underline-offset-4 hover:text-band-accent hover:underline">
                Booking &amp; cancellation policy <ArrowRight className="h-4 w-4" strokeWidth={1.5} aria-hidden />
              </Link>
            </div>
          </Reveal>
          <ol className="mt-12 grid gap-3 md:mt-14 md:grid-cols-3 md:gap-5">
            {[
              ['Send your request', 'Choose the service, the date and where you will be getting ready. Sending a request does not reserve the date yet.'],
              [
                'Receive a quotation',
                s.responseTimeHours > 0
                  ? `We reply within ${s.responseTimeHours} hours to confirm availability and share a written quotation.`
                  : 'We reply to confirm availability and share a written quotation.',
              ],
              [
                'Hold the date',
                s.advancePercent > 0
                  ? `Your date is reserved for you once the ${s.advancePercent}% advance is received.`
                  : 'Your date is reserved for you once the quotation is accepted.',
              ],
            ].map(([title, text], i) => (
              <li key={title}>
                <Reveal delay={i * 110} className="grid h-full grid-cols-[auto_1fr] gap-x-5 rounded-[18px] border border-band-line bg-white/[0.04] p-5 backdrop-blur-[2px] md:block md:p-8">
                  <span className="display text-[2rem] leading-none text-band-accent md:text-[3rem]">0{i + 1}</span>
                  <div>
                    <h3 className="text-[1.08rem] font-medium text-band-ink md:mt-8">{title}</h3>
                    <p className="mt-2 text-[0.96rem] leading-relaxed text-band-ink-2">{text}</p>
                  </div>
                </Reveal>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* ── Reviews: only genuine reviews with recorded consent ────────────── */}
      {shownReviews.length > 0 && (
        <section className="py-20 md:py-28" aria-labelledby="reviews-heading">
          <div className={ui.container}>
            <p className="eyebrow" id="reviews-heading">
              Kind words
            </p>
            <ul className={cn('mt-10 grid gap-12', shownReviews.length > 1 && 'md:grid-cols-2', shownReviews.length > 2 && 'lg:grid-cols-3')}>
              {shownReviews.map((t, i) => (
                <li key={t.id}>
                  <Reveal delay={i * 100}>
                    <figure>
                      <blockquote className="display text-[1.6rem] leading-snug text-ink italic">“{t.quote}”</blockquote>
                      <figcaption className="mt-5 text-[0.9rem] text-ink-2">
                        <span className="font-medium text-ink">{t.clientName}</span>
                        {[t.eventType, t.location].filter(Boolean).length > 0 && <span className="text-muted"> · {[t.eventType, t.location].filter(Boolean).join(', ')}</span>}
                      </figcaption>
                    </figure>
                  </Reveal>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      {/* ── Questions ──────────────────────────────────────────────────────── */}
      {faqs.length > 0 && (
        <section className={cn('py-20 md:py-28', shownReviews.length > 0 && 'border-t border-line')} aria-labelledby="faq-heading">
          <div className={`${ui.container} grid gap-10 md:grid-cols-12`}>
            <Reveal className="md:col-span-4">
              <p className="eyebrow">Questions</p>
              <h2 id="faq-heading" className="display mt-3 text-[2.6rem] leading-[1.02] text-ink md:text-5xl">
                Before you book
              </h2>
              <p className="mt-5 max-w-xs text-[1rem] leading-relaxed text-ink-2">
                Something else on your mind?{' '}
                <Link href="/contact" className="text-accent-ink underline underline-offset-4">
                  Get in touch
                </Link>
                .
              </p>
            </Reveal>
            <Reveal className="md:col-span-8" delay={100}>
              <Faqs faqs={faqs.slice(0, 8)} />
              {faqs.length > 8 && (
                <Link href="/contact#questions" className={`${ui.link} mt-6 inline-flex items-center gap-2 text-[0.95rem] text-ink`}>
                  More questions <ArrowRight className="h-4 w-4" strokeWidth={1.5} aria-hidden />
                </Link>
              )}
            </Reveal>
          </div>
        </section>
      )}

      {/* ── Instagram: only posts the studio chose to feature ──────────────── */}
      {posts.length > 0 && (
        <section className="border-t border-line py-20 md:py-24" aria-labelledby="ig-heading">
          <div className={ui.container}>
            {/* A long handle wraps instead of pushing the link off a phone screen. */}
            <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
              <h2 id="ig-heading" className="display min-w-0 text-[1.6rem] [overflow-wrap:anywhere] text-ink sm:text-3xl md:text-4xl">
                {s.instagramHandle ? `@${s.instagramHandle.replace(/^@/, '')}` : 'Instagram'}
              </h2>
              {ig && (
                <a href={ig} target="_blank" rel="noopener noreferrer" className={`${ui.link} text-[0.92rem] text-ink`}>
                  Follow on Instagram
                </a>
              )}
            </div>
            <ul className="mt-8 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {posts.map((p) => {
                const media =
                  p.mediaType === 'VIDEO' ? (
                    <video src={p.mediaUrl} muted playsInline preload="metadata" className="absolute inset-0 h-full w-full object-cover" aria-label={p.caption || 'Instagram video'} />
                  ) : (
                    <Image src={p.mediaUrl} alt={p.caption || 'Instagram post'} fill sizes="(min-width: 640px) 25vw, 50vw" className={`object-cover ${ui.zoomImg}`} />
                  );
                return (
                  <li key={p.id} className={`${ui.zoomWrap} relative aspect-square overflow-hidden bg-surface-2`}>
                    {p.permalink ? (
                      <a href={p.permalink} target="_blank" rel="noopener noreferrer" className="absolute inset-0" aria-label={`${p.caption || 'Instagram post'} (opens Instagram)`}>
                        {media}
                      </a>
                    ) : (
                      media
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        </section>
      )}

      {/* ── Closing ────────────────────────────────────────────────────────── */}
      <section className="relative overflow-hidden bg-surface-2 [--paper:var(--surface-2)] md:grid md:grid-cols-2" aria-labelledby="closing-heading">
        {closingLook && (
          <div className="relative h-64 overflow-hidden sm:h-80 md:h-auto md:min-h-[520px]">
            <Image src={closingLook.primaryImageUrl} alt="" fill sizes="(min-width: 768px) 50vw, 100vw" className="object-cover object-[50%_30%]" />
          </div>
        )}
        <Reveal className={cn('flex flex-col justify-center px-5 py-16 sm:px-8 md:py-24 md:pl-16 lg:pl-20', closingLook ? 'md:pr-[max(2rem,calc((100vw-1240px)/2+2rem))]' : `${ui.container} md:col-span-2`)}>
          {/* Below the buttons on phones; beside them from xl. In between, the column is too narrow for both. */}
          <PaperBouquet className="pointer-events-none absolute right-3 bottom-0 h-40 w-auto sm:right-8 md:hidden xl:right-[max(0.75rem,calc((100vw-1240px)/2))] xl:block xl:h-52" />
          <p className="eyebrow relative">Bookings</p>
          <h2 id="closing-heading" className="display relative mt-4 text-[2.7rem] leading-[1.02] text-ink md:text-[3.6rem]">
            Planning a wedding or an event?
          </h2>
          <p className="relative mt-5 max-w-md text-[1.05rem] leading-relaxed text-ink-2">
            Check your date online and tell us about the events, the venue and where you will be getting ready.
          </p>
          <div data-float-guard className="relative mt-9 mb-28 grid grid-cols-1 gap-3 sm:flex sm:flex-wrap md:mb-0">
            <Link href="/book" className={ui.btnPrimary}>
              Check your date
            </Link>
            {wa && (
              <a href={wa} target="_blank" rel="noopener noreferrer" className={ui.btnGhost}>
                Message on WhatsApp
              </a>
            )}
          </div>
        </Reveal>
      </section>
    </>
  );
}

/** Grid shapes for 1–5 looks, so the layout never leaves holes. */
function workGrid(n: number): string {
  if (n >= 5) return 'md:grid md:grid-cols-4 md:grid-rows-[repeat(2,minmax(0,300px))] md:gap-4 lg:grid-rows-[repeat(2,minmax(0,340px))]';
  if (n === 4) return 'md:grid md:grid-cols-4 md:gap-4';
  if (n === 3) return 'md:grid md:grid-cols-3 md:grid-rows-[repeat(2,minmax(0,300px))] md:gap-4 lg:grid-rows-[repeat(2,minmax(0,340px))]';
  if (n === 2) return 'md:grid md:grid-cols-2 md:gap-4';
  return 'md:block';
}

function workCell(n: number, i: number): string {
  if ((n >= 5 || n === 3) && i === 0) return 'md:col-span-2 md:row-span-2';
  if (n === 3) return 'md:col-span-1';
  return '';
}

function WorkTile({ look, large }: { look: Look; large: boolean }) {
  return (
    <Link href={`/portfolio/${look.slug}`} className={`${ui.zoomWrap} group relative block aspect-[4/5] h-full w-full bg-surface-2 md:aspect-auto md:min-h-[300px]`}>
      <Image
        src={look.primaryImageUrl}
        alt={look.title}
        fill
        sizes={large ? '(min-width: 768px) 50vw, 78vw' : '(min-width: 768px) 25vw, 78vw'}
        className={`object-cover object-[50%_25%] ${ui.zoomImg}`}
      />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#2b1519]/75 via-[#2b1519]/5 to-transparent transition-opacity duration-500 md:opacity-0 md:group-hover:opacity-100 md:group-focus-visible:opacity-100" aria-hidden />
      <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 p-4 transition-all duration-500 md:translate-y-2 md:p-5 md:opacity-0 md:group-hover:translate-y-0 md:group-hover:opacity-100 md:group-focus-visible:translate-y-0 md:group-focus-visible:opacity-100">
        <div className="min-w-0">
          {look.categoryName && <p className="text-[0.75rem] font-medium tracking-[0.14em] text-[#fbd3db] uppercase">{look.categoryName}</p>}
          <p className={cn('display mt-1 leading-tight text-[#fffdf9]', large ? 'text-[1.5rem] md:text-[2rem]' : 'text-[1.3rem]')}>{look.title}</p>
        </div>
        <span className={`${ui.glassChip} flex h-9 w-9 shrink-0 items-center justify-center rounded-full`} aria-hidden>
          <ArrowUpRight className="h-4 w-4" strokeWidth={1.75} />
        </span>
      </div>
    </Link>
  );
}
