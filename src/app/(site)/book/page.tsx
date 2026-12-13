import type { Metadata } from 'next';
import { EVENT_TYPES } from '@/lib/constants';
import { getPublicServices } from '@/lib/server/domain/content';
import { getSettings } from '@/lib/server/domain/settings';
import { publicPolicies } from '@/lib/public-prices';
import { bookingFormNotes } from '@/components/site/policy-text';
import { BookingFlow } from '@/components/site/booking/BookingFlow';
import { type BookingConfig, type CatalogService } from '@/components/site/booking/shared';

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSettings();
  return {
    title: 'Request a booking',
    description: `Check live availability and send a booking request to ${settings.studioName}. Your date is reserved once the studio confirms and the advance is received.`,
    alternates: { canonical: '/book' },
  };
}

export default async function BookPage({ searchParams }: { searchParams: Promise<{ service?: string; package?: string }> }) {
  const [settings, services, sp] = await Promise.all([getSettings(), getPublicServices(), searchParams]);

  const catalog: CatalogService[] = services.map((s) => ({
    id: s.id,
    slug: s.slug,
    title: s.title,
    category: s.category,
    shortDescription: s.shortDescription,
    priceFrom: s.priceFrom,
    priceType: s.priceType,
    imageUrl: s.imageUrl,
    packages: s.packages.map((p) => ({ id: p.id, name: p.name, description: p.description, price: p.price, inclusions: p.inclusions })),
    addons: s.addons.map((a) => ({ id: a.id, name: a.name, description: a.description, price: a.price })),
  }));

  const config: BookingConfig = {
    studioName: settings.studioName,
    earliestStart: settings.earliestStart,
    latestStart: settings.latestStart,
    advancePercent: settings.advancePercent,
    responseTimeHours: settings.responseTimeHours,
    serviceAreas: settings.serviceAreas,
    hasStudio: !!settings.address,
    studioArea: settings.address ? [settings.address, settings.city].filter(Boolean).join(', ') : null,
    whatsapp: settings.whatsapp || null,
    eventTypes: EVENT_TYPES,
    policyNotes: bookingFormNotes(publicPolicies(settings)),
  };

  // Deep links from service pages: /book?service=<slug>&package=<id>
  const preService = catalog.find((s) => s.slug === sp.service);
  const prePackage = preService?.packages.find((p) => p.id === sp.package);

  return (
    <div className="mx-auto w-full max-w-3xl px-5 pt-10 pb-32 sm:px-8 sm:pt-16 sm:pb-24">
      <header className="mb-8 sm:mb-10">
        <p className="eyebrow">Booking request</p>
        <h1 className="display mt-3 text-[2.4rem] text-ink sm:text-[3.2rem]">Tell us about your day</h1>
        <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-ink-2">
          A few short questions, with live availability. Sending a request does not reserve your date: {settings.studioName} confirms it once the details
          {settings.advancePercent > 0 ? ` and the ${settings.advancePercent}% advance are agreed.` : ' are agreed.'}
        </p>
      </header>
      {catalog.length === 0 ? (
        <p className="rounded-[var(--radius-card)] border border-line bg-surface p-6 text-[15px] text-ink-2">
          Online booking requests are paused at the moment. Please contact the studio directly.
        </p>
      ) : (
        <BookingFlow catalog={catalog} config={config} preset={preService ? { serviceId: preService.id, packageId: prePackage?.id ?? null } : null} />
      )}
    </div>
  );
}
