import { notFound } from 'next/navigation';
import { ExternalLink } from 'lucide-react';
import { getServiceForEdit } from '@/lib/server/domain/content';
import { LinkButton } from '@/components/admin/primitives';
import { contentEditor } from '../../guard';
import { SectionHeader } from '../../SectionHeader';
import { ServiceForm } from '../ServiceForm';
import { loadSettings } from '@/lib/server/domain/settings';
import { packageDrafts } from '../package-drafts';

export const metadata = { title: 'Edit service · Website' };

export default async function EditServicePage({ params }: { params: Promise<{ id: string }> }) {
  if (!(await contentEditor())) return null;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [s, settings] = await Promise.all([getServiceForEdit(id), loadSettings()]);
  if (!s) notFound();
  return (
    <>
      <SectionHeader
        title={s.title}
        back={{ href: '/admin/website/services', label: 'Services' }}
        actions={
          s.isActive && (
            <LinkButton href={`/services/${s.slug}`} target="_blank" rel="noopener" size="sm">
              <ExternalLink className="h-3.5 w-3.5" /> View on site
            </LinkButton>
          )
        }
      />
      <ServiceForm
        pricesHidden={!settings.showPrices}
        packagesHidden={!settings.showPackages}
        key={s.id}
        initial={{
          id: s.id,
          title: s.title,
          slug: s.slug,
          category: s.category,
          shortDescription: s.shortDescription,
          fullDescription: s.fullDescription,
          priceFrom: s.storedPriceFrom,
          priceType: s.storedPriceType,
          durationMinutes: s.durationMinutes,
          inclusions: s.inclusions,
          preparationGuide: s.preparationGuide,
          travelPolicy: s.travelPolicy,
          imageUrl: s.imageUrl,
          galleryUrls: s.galleryUrls,
          isFeatured: s.isFeatured,
          isActive: s.isActive,
          displayOrder: s.displayOrder,
          packages: packageDrafts(s.packages),
        }}
      />
    </>
  );
}
