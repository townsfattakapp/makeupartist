import { notFound } from 'next/navigation';
import { requirePageUser } from '@/lib/server/auth/guard';
import { getProject } from '@/lib/server/domain/projects';
import { isUuid } from '@/lib/format';
import { QuotationWorkspace } from '../../../quotations/QuotationWorkspace';
import { conversationBack } from '../../../quotations/links';

export const metadata = { title: 'Quotation' };

export default async function ProjectQuotationPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requirePageUser();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!isUuid(id)) notFound();
  const p = await getProject(id);
  if (!p) notFound();
  const chat = conversationBack(sp);
  return (
    <QuotationWorkspace
      user={user}
      target={{ kind: 'PROJECT', id: p.id }}
      back={chat ?? { href: `/admin/projects/${p.id}`, label: `${p.reference} · ${p.title}` }}
      recordHref={chat ? `/admin/projects/${p.id}` : undefined}
      guide={sp.send === '1'}
      customerId={p.customerId}
      reference={p.reference}
      customerName={p.customerName}
    />
  );
}
