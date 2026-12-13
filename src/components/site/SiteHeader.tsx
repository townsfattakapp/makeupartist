import Link from 'next/link';
import { DesktopNav, MobileMenu } from './SiteNav';
import { Frangipani } from './florals';
import { SiteThemeToggle } from './SiteThemeToggle';
import { cn } from '@/lib/cn';
import * as ui from './styles';

export function SiteHeader({ studioName, tagline, academy = false }: { studioName: string; tagline: string; academy?: boolean }) {
  return (
    <header className="sticky top-0 z-40 border-b border-line/70 bg-bg/85 backdrop-blur-md">
      <div className={`${ui.container} flex h-16 items-center justify-between gap-4 md:h-20 md:gap-6`}>
        <Link href="/" className="group flex items-center gap-2.5 leading-none" aria-label={`${studioName}, home`}>
          <Frangipani id="brand-mark" className="h-6 w-6 shrink-0 transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:rotate-[72deg] md:h-7 md:w-7" />
          <span className="flex flex-col">
            <span className="display text-[1.45rem] text-ink md:text-[1.6rem]">{studioName}</span>
            {tagline && <span className="mt-1 hidden text-[0.75rem] tracking-[0.14em] whitespace-nowrap text-muted uppercase xl:block">{tagline}</span>}
          </span>
        </Link>
        <div className="flex items-center gap-2 lg:gap-5 xl:gap-7">
          <DesktopNav academy={academy} />
          <SiteThemeToggle className="-mr-1 lg:mr-0" />
          <Link href="/book" className={cn(ui.btnPrimary, 'hidden h-11 px-5 lg:inline-flex')}>
            Check your date
          </Link>
          <MobileMenu studioName={studioName} tagline={tagline} academy={academy} />
        </div>
      </div>
    </header>
  );
}
