import { notFound } from 'next/navigation';
import { ExternalLink } from 'lucide-react';
import { getCategories, getLookById, listServices } from '@/lib/server/domain/content';
import { LinkButton } from '@/components/admin/primitives';
import { contentEditor } from '../../guard';
import { SectionHeader } from '../../SectionHeader';
import { LookForm } from '../LookForm';

export const metadata = { title: 'Edit look · Website' };

export default async function EditLookPage({ params }: { params: Promise<{ id: string }> }) {
  if (!(await contentEditor())) return null;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [look, categories, services] = await Promise.all([getLookById(id), getCategories(), listServices({ includeInactive: true })]);
  if (!look) notFound();
  return (
    <>
      <SectionHeader
        title={look.title}
        back={{ href: '/admin/website/portfolio', label: 'Portfolio' }}
        actions={
          look.status === 'PUBLISHED' && (
            <LinkButton href={`/portfolio/${look.slug}`} target="_blank" rel="noopener" size="sm">
              <ExternalLink className="h-3.5 w-3.5" /> View on site
            </LinkButton>
          )
        }
      />
      <LookForm
        key={look.id}
        categories={categories}
        services={services.map((s) => ({ id: s.id, title: s.title }))}
        initial={{
          id: look.id,
          title: look.title,
          slug: look.slug,
          categoryId: look.categoryId,
          serviceId: look.serviceId,
          eventDate: look.eventDate,
          excerpt: look.excerpt,
          description: look.description,
          primaryImageUrl: look.primaryImageUrl,
          galleryUrls: look.galleryUrls,
          beforeImageUrl: look.beforeImageUrl,
          afterImageUrl: look.afterImageUrl,
          productsUsed: look.productsUsed,
          keyTechniques: look.keyTechniques,
          isFeatured: look.isFeatured,
          status: look.status,
          displayOrder: look.displayOrder,
        }}
      />
    </>
  );
}
