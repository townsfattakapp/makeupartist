import { listFaqs } from '@/lib/server/domain/content';
import { contentEditor } from '../guard';
import { SectionHeader } from '../SectionHeader';
import { FaqManager } from './FaqManager';

export const metadata = { title: 'FAQs · Website' };

export default async function FaqsPage() {
  if (!(await contentEditor())) return null;
  const faqs = await listFaqs();
  return (
    <>
      <SectionHeader title="Frequently asked questions" description="Answers to what clients ask before booking. Use the arrows to set the order they appear in." />
      <FaqManager faqs={faqs} />
    </>
  );
}
