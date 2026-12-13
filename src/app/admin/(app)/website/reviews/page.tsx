import { listTestimonials } from '@/lib/server/domain/content';
import { contentEditor } from '../guard';
import { SectionHeader } from '../SectionHeader';
import { ReviewsManager } from './ReviewsManager';

export const metadata = { title: 'Reviews · Website' };

export default async function ReviewsPage() {
  if (!(await contentEditor())) return null;
  const reviews = await listTestimonials();
  return (
    <>
      <SectionHeader
        title="Reviews"
        description="Real words from real clients. A review only appears on the website once you have recorded the client’s permission to publish it."
      />
      <ReviewsManager reviews={reviews} />
    </>
  );
}
