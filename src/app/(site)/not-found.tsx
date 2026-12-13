import type { Metadata } from 'next';
import Link from 'next/link';
import { PaperBouquet } from '@/components/site/florals';
import * as ui from '@/components/site/styles';

export const metadata: Metadata = { title: 'Page not found', robots: { index: false } };

export default function SiteNotFound() {
  return (
    <section className={`${ui.container} relative py-24 md:py-36`}>
      <PaperBouquet className="pointer-events-none absolute right-5 bottom-6 h-44 w-auto opacity-90 sm:right-8 md:h-56 lg:top-20 lg:bottom-auto lg:h-[26rem]" />
      <p className="eyebrow">404</p>
      <h1 className="display mt-4 max-w-3xl text-5xl text-ink md:text-7xl lg:max-w-[36rem]">This page could not be found</h1>
      <p className="mt-6 max-w-xl text-[1.05rem] leading-relaxed text-ink-2">
        The link may be old, or the page may have moved. These are good places to continue:
      </p>
      <div data-float-guard className="relative mt-10 mb-36 grid grid-cols-2 gap-3 max-[359px]:grid-cols-1 sm:flex sm:flex-wrap md:mb-60 lg:mb-0 lg:max-w-xl [&>a]:px-4 sm:[&>a]:px-6">
        <Link href="/" className={ui.btnPrimary}>
          Home
        </Link>
        <Link href="/portfolio" className={ui.btnGhost}>
          Portfolio
        </Link>
        <Link href="/services" className={ui.btnGhost}>
          Services
        </Link>
        <Link href="/book" className={ui.btnGhost}>
          Check your date
        </Link>
      </div>
    </section>
  );
}
