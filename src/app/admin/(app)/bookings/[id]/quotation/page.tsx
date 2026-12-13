import { notFound, redirect } from 'next/navigation';
import { requirePageUser } from '@/lib/server/auth/guard';
import { getBooking } from '@/lib/server/domain/bookings';
import { isUuid } from '@/lib/format';
import { QuotationWorkspace } from '../../../quotations/QuotationWorkspace';
import { conversationBack, quotationQuery } from '../../../quotations/links';

export const metadata = { title: 'Quotation' };

export default async function BookingQuotationPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requirePageUser();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!isUuid(id)) notFound();
  const b = await getBooking(id);
  if (!b) notFound();
  // A project session is priced on its project, so the quotation is the project's.
  if (b.projectId) redirect(`/admin/projects/${b.projectId}/quotation${quotationQuery(sp)}`);
  const chat = conversationBack(sp);
  return (
    <QuotationWorkspace
      user={user}
      target={{ kind: 'BOOKING', id: b.id }}
      back={chat ?? { href: `/admin/bookings/${b.id}`, label: `${b.reference} · ${b.title}` }}
      recordHref={chat ? `/admin/bookings/${b.id}` : undefined}
      guide={sp.send === '1'}
      customerId={b.customerId}
      reference={b.reference}
      customerName={b.customerName}
    />
  );
}
