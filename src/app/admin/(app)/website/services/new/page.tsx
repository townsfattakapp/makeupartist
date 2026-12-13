import { contentEditor } from '../../guard';
import { SectionHeader } from '../../SectionHeader';
import { ServiceForm } from '../ServiceForm';
import { loadSettings } from '@/lib/server/domain/settings';

export const metadata = { title: 'New service · Website' };

export default async function NewServicePage() {
  if (!(await contentEditor())) return null;
  const settings = await loadSettings();
  return (
    <>
      <SectionHeader title="New service" back={{ href: '/admin/website/services', label: 'Services' }} />
      <ServiceForm
        pricesHidden={!settings.showPrices}
        packagesHidden={!settings.showPackages}
        initial={{
          id: null,
          title: '',
          slug: '',
          category: '',
          shortDescription: '',
          fullDescription: '',
          priceFrom: null,
          priceType: 'STARTING_AT',
          durationMinutes: 120,
          inclusions: [],
          preparationGuide: null,
          travelPolicy: null,
          imageUrl: null,
          galleryUrls: [],
          isFeatured: false,
          isActive: true,
          displayOrder: null,
          packages: [],
        }}
      />
    </>
  );
}
