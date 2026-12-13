import type { Metadata } from 'next';
import { getSettings } from '@/lib/server/domain/settings';
import { getAcademySettings } from '@/lib/server/domain/academy';
import { whatsappLink } from '@/lib/format';
import { SiteHeader } from '@/components/site/SiteHeader';
import { SiteFooter } from '@/components/site/SiteFooter';
import { WhatsAppFloat } from '@/components/site/WhatsAppFloat';
import { absoluteUrl } from '@/components/site/lib';

export async function generateMetadata(): Promise<Metadata> {
  const s = await getSettings();
  const image = absoluteUrl(s.heroImageUrl);
  return {
    title: { default: s.seoTitle || s.studioName, template: `%s · ${s.studioName}` },
    description: s.seoDescription || s.tagline,
    applicationName: s.studioName,
    openGraph: {
      type: 'website',
      locale: 'en_IN',
      siteName: s.studioName,
      title: s.seoTitle || s.studioName,
      description: s.seoDescription || s.tagline,
      images: image ? [{ url: image }] : undefined,
    },
    twitter: { card: image ? 'summary_large_image' : 'summary' },
    robots: { index: true, follow: true },
  };
}

export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  const [s, academy] = await Promise.all([getSettings(), getAcademySettings()]);
  const wa = whatsappLink(s.whatsapp, s.publicWhatsappMessage ?? undefined);
  return (
    <div className="flex min-h-dvh flex-col bg-bg text-ink">
      <a
        href="#main"
        className="sr-only z-[100] rounded-full bg-ink px-4 py-2 text-sm text-bg focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>
      <SiteHeader studioName={s.studioName} tagline={s.tagline} academy={academy.enabled} />
      <main id="main" className="flex-1">
        {children}
      </main>
      <SiteFooter settings={s} academy={academy.enabled} />
      {wa && <WhatsAppFloat href={wa} />}
    </div>
  );
}
