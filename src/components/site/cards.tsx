import Link from 'next/link';
import Image from 'next/image';
import { ArrowUpRight } from 'lucide-react';
import type { Look, Service } from '@/lib/server/domain/content';
import { cn } from '@/lib/cn';
import { durationLabel, priceLabel } from './lib';
import { InkBlossom } from './florals';
import * as ui from './styles';

export function LookCard({ look, sizes, aspect = 'aspect-[4/5]', priority }: { look: Look; sizes: string; aspect?: string; priority?: boolean }) {
  return (
    <Link href={`/portfolio/${look.slug}`} className="group block">
      <div className={cn(ui.zoomWrap, 'relative w-full bg-surface-2', aspect)}>
        <Image src={look.primaryImageUrl} alt={look.title} fill sizes={sizes} priority={priority} className={`object-cover ${ui.zoomImg}`} />
      </div>
      <div className="mt-3 flex items-baseline justify-between gap-3">
        <h3 className="display text-[1.35rem] leading-tight text-ink">{look.title}</h3>
        {look.categoryName && <span className="shrink-0 text-[0.75rem] tracking-[0.14em] text-muted uppercase">{look.categoryName}</span>}
      </div>
    </Link>
  );
}

export function ServiceCard({ service, sizes }: { service: Service; sizes: string }) {
  const duration = durationLabel(service.durationMinutes);
  return (
    <Link href={`/services/${service.slug}`} className="group flex h-full flex-col">
      {service.imageUrl ? (
        <div className={`${ui.zoomWrap} relative aspect-[4/5] w-full overflow-hidden bg-surface-2`}>
          <Image src={service.imageUrl} alt={service.title} fill sizes={sizes} className={`object-cover ${ui.zoomImg}`} />
        </div>
      ) : (
        <div className="aspect-[4/5] w-full bg-surface-2" aria-hidden />
      )}
      <div className="mt-4 flex flex-1 flex-col">
        <p className="eyebrow">{service.category}</p>
        <h3 className="display mt-2 text-[1.7rem] leading-tight text-ink">{service.title}</h3>
        <p className="mt-2 text-[0.95rem] leading-relaxed text-ink-2">{service.shortDescription}</p>
        <div className="mt-auto flex items-center justify-between gap-3 border-t border-line pt-3 text-[0.88rem]">
          <span className="text-ink">
            {priceLabel(service.priceFrom, service.priceType)}
            {duration && <span className="text-muted"> · {duration}</span>}
          </span>
          <ArrowUpRight className="h-4 w-4 text-muted transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-ink" strokeWidth={1.5} aria-hidden />
        </div>
      </div>
    </Link>
  );
}

/** Page opening used on inner pages: eyebrow, large display title, optional lede. */
export function PageIntro({ eyebrow, title, lede, children }: { eyebrow?: string; title: string; lede?: string; children?: React.ReactNode }) {
  return (
    <section className={`${ui.container} relative pt-14 pb-10 sm:pt-20 md:pt-24 md:pb-16`}>
      {/* The flower sits in the top-right corner. On phones it stays above the heading; from md
          the text keeps a clear column beside it, so it never sits behind words. */}
      <InkBlossom
        id="intro-blossom"
        stem={false}
        className="pointer-events-none absolute -top-2 right-1 h-28 w-28 opacity-70 sm:-top-4 sm:h-36 sm:w-36 md:right-0 md:h-[240px] md:w-[240px] md:opacity-80 lg:h-[300px] lg:w-[300px]"
      />
      <div className="relative md:pr-[220px] lg:pr-[280px]">
        {eyebrow && <p className="eyebrow animate-fade-up">{eyebrow}</p>}
        <h1 className="display animate-fade-up mt-4 max-w-4xl text-[2.8rem] text-ink sm:text-6xl lg:text-7xl">{title}</h1>
        {lede && <p className="animate-fade-up mt-6 max-w-2xl text-[1.05rem] leading-relaxed text-ink-2 md:text-[1.15rem]">{lede}</p>}
      </div>
      {children && <div className="relative">{children}</div>}
    </section>
  );
}

export function Breadcrumbs({ items }: { items: { name: string; href?: string }[] }) {
  return (
    <nav aria-label="Breadcrumb" className="text-[0.875rem] text-muted">
      <ol className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        {items.map((it, i) => (
          <li key={it.name + i} className="flex items-baseline gap-2">
            {i > 0 && <span aria-hidden>/</span>}
            {it.href ? (
              <Link href={it.href} className={`${ui.link} relative after:absolute after:inset-x-0 after:-inset-y-2.5 hover:text-ink`}>
                {it.name}
              </Link>
            ) : (
              <span aria-current="page" className="text-ink-2">
                {it.name}
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

/** Closing call to action shared by most pages. */
export function BookingBand({ title, text, href = '/book' }: { title: string; text?: string; href?: string }) {
  return (
    <section className="bg-blush/45">
      <div className={`${ui.container} flex flex-col items-start gap-8 py-16 md:flex-row md:items-end md:justify-between md:py-24`}>
        <div className="max-w-2xl">
          <h2 className="display text-4xl text-ink md:text-5xl">{title}</h2>
          {text && <p className="mt-4 text-[1.02rem] leading-relaxed text-ink-2">{text}</p>}
        </div>
        <Link href={href} data-float-guard className={ui.btnPrimary}>
          Check your date
        </Link>
      </div>
    </section>
  );
}
