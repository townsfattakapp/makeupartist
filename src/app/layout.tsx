import type { Metadata, Viewport } from 'next';
import { Geist, Newsreader } from 'next/font/google';
import './globals.css';
import { SiteThemeScript } from '@/components/site/SiteThemeScript';

// Newsreader keeps visible strokes at every size (Bodoni's hairlines vanished on
// ordinary screens); the opsz axis tunes contrast for headline vs. small sizes.
const display = Newsreader({
  subsets: ['latin'],
  style: ['normal', 'italic'],
  axes: ['opsz'],
  variable: '--font-newsreader',
  display: 'swap',
});

const sans = Geist({
  subsets: ['latin'],
  variable: '--font-geist',
  display: 'swap',
});

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
};

export const viewport: Viewport = {
  themeColor: '#f8f4ee',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN" className={`${display.variable} ${sans.variable}`} suppressHydrationWarning>
      <head>
        {/* Applies the public site's light/dark choice before the first paint (no flash). */}
        <SiteThemeScript />
      </head>
      <body className="min-h-dvh bg-bg text-ink">{children}</body>
    </html>
  );
}
