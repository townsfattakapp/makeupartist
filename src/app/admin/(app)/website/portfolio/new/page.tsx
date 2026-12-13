import { getCategories, listServices } from '@/lib/server/domain/content';
import { contentEditor } from '../../guard';
import { SectionHeader } from '../../SectionHeader';
import { LookForm } from '../LookForm';

export const metadata = { title: 'New look · Website' };

export default async function NewLookPage() {
  if (!(await contentEditor())) return null;
  const [categories, services] = await Promise.all([getCategories(), listServices({ includeInactive: true })]);
  return (
    <>
      <SectionHeader title="New look" back={{ href: '/admin/website/portfolio', label: 'Portfolio' }} />
      <LookForm
        categories={categories}
        services={services.map((s) => ({ id: s.id, title: s.title }))}
        initial={{
          id: null,
          title: '',
          slug: '',
          categoryId: null,
          serviceId: null,
          eventDate: null,
          excerpt: '',
          description: '',
          primaryImageUrl: null,
          galleryUrls: [],
          beforeImageUrl: null,
          afterImageUrl: null,
          productsUsed: [],
          keyTechniques: [],
          isFeatured: false,
          status: 'DRAFT',
          displayOrder: null,
        }}
      />
    </>
  );
}
