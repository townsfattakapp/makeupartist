// schema.org builders. Only facts stored in the admin are emitted; empty fields are left out.
import type { StudioSettings } from '@/lib/server/domain/settings';
import type { Service } from '@/lib/server/domain/content';
import { SITE_URL, absoluteUrl, instagramUrl } from './lib';

type Json = Record<string, unknown>;

function compact<T extends Json>(o: T): T {
  return Object.fromEntries(
    Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== '' && !(Array.isArray(v) && v.length === 0)),
  ) as T;
}

export function businessId(): string {
  return `${SITE_URL}/#business`;
}

export function businessLd(s: StudioSettings): Json {
  const sameAs = [instagramUrl(s.instagramHandle), s.facebookUrl, s.youtubeUrl].filter(Boolean);
  const address =
    s.address || s.city
      ? compact({ '@type': 'PostalAddress', streetAddress: s.address ?? undefined, addressLocality: s.city ?? undefined, addressCountry: 'IN' })
      : undefined;
  return compact({
    '@context': 'https://schema.org',
    '@type': 'BeautySalon',
    '@id': businessId(),
    name: s.studioName,
    description: s.seoDescription || s.tagline,
    url: SITE_URL,
    image: absoluteUrl(s.heroImageUrl),
    telephone: s.phone || undefined,
    email: s.contactEmail || undefined,
    address,
    areaServed: s.serviceAreas.map((name) => ({ '@type': 'Place', name })),
    founder: s.artistName ? { '@type': 'Person', name: s.artistName } : undefined,
    sameAs,
    hasMap: s.mapUrl ?? undefined,
  });
}

export function serviceLd(service: Service, s: StudioSettings): Json {
  const prices = [service.priceFrom, ...service.packages.map((p) => p.price)].filter((p): p is number => typeof p === 'number');
  const offers =
    service.priceType !== 'ON_REQUEST' && prices.length
      ? compact({
          '@type': 'Offer',
          priceCurrency: 'INR',
          price: service.priceType === 'FIXED' ? Math.min(...prices) : undefined,
          priceSpecification:
            service.priceType === 'STARTING_AT'
              ? { '@type': 'PriceSpecification', priceCurrency: 'INR', minPrice: Math.min(...prices) }
              : undefined,
          url: `${SITE_URL}/book?service=${encodeURIComponent(service.slug)}`,
        })
      : undefined;
  return compact({
    '@context': 'https://schema.org',
    '@type': 'Service',
    name: service.title,
    serviceType: service.category,
    description: service.shortDescription,
    url: `${SITE_URL}/services/${service.slug}`,
    image: absoluteUrl(service.imageUrl),
    provider: { '@type': 'BeautySalon', '@id': businessId(), name: s.studioName },
    areaServed: s.serviceAreas.map((name) => ({ '@type': 'Place', name })),
    offers,
  });
}

export function breadcrumbLd(items: { name: string; path: string }[]): Json {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((it, i) => ({ '@type': 'ListItem', position: i + 1, name: it.name, item: `${SITE_URL}${it.path}` })),
  };
}
