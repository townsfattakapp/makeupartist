import Link from 'next/link';
import { DesktopNav, MobileMenu } from './SiteNav';
import * as ui from './styles';

export function SiteHeader({ studioName, tagline, academy = false }: { studioName: string; tagline: string; academy?: boolean }) {
  return (
    <header className="sticky top-0 z-40 border-b border-line/70 bg-bg/90 backdrop-blur-md">
      <div className={`${ui.container} flex h-16 items-center justify-between gap-6 md:h-20`}>
        <Link href="/" className="group flex flex-col leading-none" aria-label={`${studioName}, home`}>
          <span className="display text-[1.45rem] text-ink md:text-[1.6rem]">{studioName}</span>
          {tagline && <span className="mt-1 hidden text-[0.7rem] tracking-[0.16em] whitespace-nowrap text-muted uppercase lg:block">{tagline}</span>}
        </Link>
        <div className="flex items-center gap-6 lg:gap-8">
          <DesktopNav academy={academy} />
          <Link href="/book" className="hidden h-11 items-center justify-center rounded-full bg-ink px-5 text-[0.9rem] font-medium whitespace-nowrap text-bg transition-colors hover:bg-[#3a322c] md:inline-flex">
            Check your date
          </Link>
          <MobileMenu studioName={studioName} tagline={tagline} academy={academy} />
        </div>
      </div>
    </header>
  );
}
