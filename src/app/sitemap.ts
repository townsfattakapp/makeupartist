import type { MetadataRoute } from 'next';
import { getSettings } from '@/lib/server/domain/settings';
import { getPublicServices, getPublishedLooks } from '@/lib/server/domain/content';
import { getAcademySettings } from '@/lib/server/domain/academy';
import { SITE_URL } from '@/components/site/lib';

// Rebuilt with the rest of the public site whenever content changes (the admin revalidates '/').
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [s, services, looks, academy] = await Promise.all([getSettings(), getPublicServices(), getPublishedLooks(), getAcademySettings()]);
  const updated = new Date(s.updatedAt);
  const page = (path: string, priority: number, changeFrequency: MetadataRoute.Sitemap[number]['changeFrequency']) => ({
    url: `${SITE_URL}${path}`,
    lastModified: updated,
    changeFrequency,
    priority,
  });
  return [
    page('/', 1, 'weekly'),
    page('/book', 0.9, 'weekly'),
    page('/services', 0.8, 'monthly'),
    page('/portfolio', 0.8, 'weekly'),
    page('/about', 0.6, 'monthly'),
    page('/contact', 0.6, 'monthly'),
    ...(academy.enabled ? [page('/academy', 0.6, 'weekly')] : []),
    ...services.map((x) => ({
      url: `${SITE_URL}/services/${x.slug}`,
      lastModified: updated,
      changeFrequency: 'monthly' as const,
      priority: 0.7,
      images: x.imageUrl ? [x.imageUrl.startsWith('http') ? x.imageUrl : `${SITE_URL}${x.imageUrl}`] : undefined,
    })),
    ...looks.map((l) => ({
      url: `${SITE_URL}/portfolio/${l.slug}`,
      lastModified: updated,
      changeFrequency: 'yearly' as const,
      priority: 0.5,
      images: [l.primaryImageUrl.startsWith('http') ? l.primaryImageUrl : `${SITE_URL}${l.primaryImageUrl}`],
    })),
    { url: `${SITE_URL}/policies`, lastModified: s.policiesUpdatedOn ? new Date(`${s.policiesUpdatedOn}T00:00:00Z`) : updated, changeFrequency: 'monthly' as const, priority: 0.4 },
    page('/privacy', 0.2, 'yearly'),
    page('/terms', 0.2, 'yearly'),
  ];
}
