'use client';

import { usePathname } from 'next/navigation';
import { WhatsAppIcon } from './icons';
import * as ui from './styles';

/** Floating WhatsApp shortcut. Hidden on the booking flow, which has its own controls at the bottom of the screen. */
export function WhatsAppFloat({ href }: { href: string }) {
  const pathname = usePathname();
  if (pathname.startsWith('/book')) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={`glass-btn glass-btn-tint ${ui.glassMotion} fixed right-4 bottom-4 z-50 flex h-13 w-13 items-center justify-center rounded-full hover:scale-105 sm:right-6 sm:bottom-6`}
      aria-label="Chat on WhatsApp (opens in a new tab)"
    >
      <WhatsAppIcon className="h-6 w-6" />
    </a>
  );
}
