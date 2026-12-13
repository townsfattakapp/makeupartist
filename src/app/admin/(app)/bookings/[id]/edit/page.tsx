import { notFound } from 'next/navigation';
import { requirePageUser, userCan } from '@/lib/server/auth/guard';
import { getBooking } from '@/lib/server/domain/bookings';
import { getCustomer } from '@/lib/server/domain/customers';
import { getSettings } from '@/lib/server/domain/settings';
import { NoAccess, PageHeader } from '@/components/admin/primitives';
import { CHARGE_KINDS } from '@/lib/constants';
import { BookingForm } from '../../BookingForm';
import { bookingFormOptions } from '../../form-data';

export const metadata = { title: 'Edit booking' };

export default async function EditBookingPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePageUser();
  if (!userCan(user, 'bookings.edit')) return <NoAccess what="editing bookings" />;
  const { id } = await params;
  const b = await getBooking(id);
  if (!b) notFound();
  const [opts, settings, customer] = await Promise.all([bookingFormOptions(), getSettings(), getCustomer(b.customerId)]);

  return (
    <>
      <PageHeader title={`Edit ${b.reference}`} back={{ href: `/admin/bookings/${b.id}`, label: b.reference }} />
      <BookingForm
        mode="edit"
        bookingId={b.id}
        initial={{
          customer: customer ? { id: customer.id, name: customer.name, phone: customer.phone, email: customer.email } : null,
          projectId: b.projectId,
          leadId: b.leadId,
          serviceId: b.serviceId,
          packageId: b.packageId,
          title: b.title,
          eventType: b.eventType,
          eventDate: b.eventDate,
          startTime: b.startTime,
          endTime: b.endTime,
          location: b.location,
          venue: b.venue,
          peopleCount: b.peopleCount,
          quotedAmount: b.quotedAmount,
          discountAmount: b.discountAmount,
          status: b.status,
          requirements: b.requirements,
          internalNotes: b.internalNotes,
          travelBufferMinutes: b.travelBufferMinutes,
          assignees: b.assignments.map((a) => a.teamMemberId),
          // Add-ons and other lines are edited here; on-the-day charges keep their own record.
          items: b.items
            .filter((i) => i.kind === 'ADDON' || i.kind === 'OTHER')
            .map((i) => ({ id: i.id, description: i.description, quantity: i.quantity, unitPrice: i.unitPrice, addonId: i.addonId })),
          fixedItems: b.items
            .filter((i) => i.kind !== 'ADDON' && i.kind !== 'OTHER')
            .map((i) => ({ id: i.id, label: CHARGE_KINDS[i.kind], description: i.description, quantity: i.quantity, unitPrice: i.unitPrice })),
        }}
        services={opts.services}
        team={opts.team}
        canConfirm={userCan(user, 'bookings.confirm')}
        showMoney={userCan(user, 'finance.view')}
        project={b.projectId ? { id: b.projectId, reference: b.projectReference ?? '', title: b.projectTitle ?? '' } : null}
        defaultBufferMinutes={settings.travelBufferMinutes}
        canEditServices={userCan(user, 'content.manage')}
      />
    </>
  );
}
