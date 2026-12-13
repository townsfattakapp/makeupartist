import { notFound } from 'next/navigation';
import { requirePageUser } from '@/lib/server/auth/guard';
import { getProject } from '@/lib/server/domain/projects';
import { isUuid } from '@/lib/format';
import { QuotationWorkspace } from '../../../quotations/QuotationWorkspace';

export const metadata = { title: 'Quotation' };

export default async function ProjectQuotationPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePageUser();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const p = await getProject(id);
  if (!p) notFound();
  return (
    <QuotationWorkspace
      user={user}
      target={{ kind: 'PROJECT', id: p.id }}
      back={{ href: `/admin/projects/${p.id}`, label: `${p.reference} · ${p.title}` }}
      customerId={p.customerId}
      reference={p.reference}
      customerName={p.customerName}
    />
  );
}
