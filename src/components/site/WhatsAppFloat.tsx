'use client';

import * as React from 'react';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/cn';
import { WhatsAppIcon } from './icons';
import * as ui from './styles';

/** The strip at the bottom of the screen where the button sits (its height plus its offset). */
const STRIP_PX = 96;

/**
 * Floating WhatsApp shortcut. Hidden on the booking flow, which has its own controls at the bottom
 * of the screen, and on quotation pages, which have their own WhatsApp button. It also steps aside while a group of main buttons (marked data-float-guard) passes
 * through the bottom strip, so it never covers a call to action on a small phone.
 */
export function WhatsAppFloat({ href }: { href: string }) {
  const pathname = usePathname();
  const [covered, setCovered] = React.useState(false);

  React.useEffect(() => {
    const guards = [...document.querySelectorAll('[data-float-guard]')];
    if (!guards.length || typeof IntersectionObserver === 'undefined') return;
    let observer: IntersectionObserver | undefined;
    const inStrip = new Set<Element>();
    const watch = () => {
      observer?.disconnect();
      inStrip.clear();
      // Only the bottom strip counts: shrink the viewport from the top down to it.
      observer = new IntersectionObserver(
        (entries) => {
          for (const e of entries) {
            if (e.isIntersecting) inStrip.add(e.target);
            else inStrip.delete(e.target);
          }
          setCovered(inStrip.size > 0);
        },
        { rootMargin: `-${Math.max(0, window.innerHeight - STRIP_PX)}px 0px 0px 0px` },
      );
      guards.forEach((g) => observer!.observe(g));
    };
    watch();
    window.addEventListener('resize', watch);
    return () => {
      window.removeEventListener('resize', watch);
      observer?.disconnect();
    };
  }, [pathname]);

  // The booking flow has its own controls; a quotation page has its own WhatsApp button.
  if (pathname.startsWith('/book') || pathname.startsWith('/quote/')) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(
        'glass-btn glass-btn-tint fixed right-4 bottom-4 z-50 flex h-13 w-13 items-center justify-center rounded-full hover:scale-105 sm:right-6 sm:bottom-6',
        ui.glassMotion,
        'transition-[background-color,box-shadow,color,transform,opacity]',
        covered && 'pointer-events-none translate-y-3 opacity-0',
      )}
      aria-label="Chat on WhatsApp (opens in a new tab)"
      tabIndex={covered ? -1 : undefined}
      aria-hidden={covered || undefined}
    >
      <WhatsAppIcon className="h-6 w-6" />
    </a>
  );
}
