import { notFound, redirect } from 'next/navigation';
import { requirePageUser } from '@/lib/server/auth/guard';
import { getBooking } from '@/lib/server/domain/bookings';
import { isUuid } from '@/lib/format';
import { QuotationWorkspace } from '../../../quotations/QuotationWorkspace';

export const metadata = { title: 'Quotation' };

export default async function BookingQuotationPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePageUser();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const b = await getBooking(id);
  if (!b) notFound();
  // A project session is priced on its project, so the quotation is the project's.
  if (b.projectId) redirect(`/admin/projects/${b.projectId}/quotation`);
  return (
    <QuotationWorkspace
      user={user}
      target={{ kind: 'BOOKING', id: b.id }}
      back={{ href: `/admin/bookings/${b.id}`, label: `${b.reference} · ${b.title}` }}
      customerId={b.customerId}
      reference={b.reference}
      customerName={b.customerName}
    />
  );
}
