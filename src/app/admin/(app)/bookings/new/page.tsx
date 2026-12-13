import { requirePageUser, userCan } from '@/lib/server/auth/guard';
import { getCustomer } from '@/lib/server/domain/customers';
import { getProject } from '@/lib/server/domain/projects';
import { getSettings } from '@/lib/server/domain/settings';
import { NoAccess, PageHeader } from '@/components/admin/primitives';
import { formatPhone, isUuid, normalizePhone } from '@/lib/format';
import { BookingForm } from '../BookingForm';
import { bookingFormOptions } from '../form-data';
import { chatPhone, conversationBack } from '../../quotations/links';

export const metadata = { title: 'New booking' };

export default async function NewBookingPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requirePageUser();
  if (!userCan(user, 'bookings.edit')) return <NoAccess what="creating bookings" />;
  const sp = await searchParams;
  const [opts, settings, customer, project] = await Promise.all([
    bookingFormOptions(),
    getSettings(),
    isUuid(sp.customer) ? getCustomer(sp.customer) : null,
    isUuid(sp.project) ? getProject(sp.project) : null,
  ]);
  const projectCustomer = project ? await getCustomer(project.customerId) : null;
  const c = customer ?? projectCustomer;
  // Opened from a conversation to quote: back to the chat, a new customer from its number, then the quotation.
  const quoteNext = !project && sp.then === 'quotation' && userCan(user, 'finance.view') ? { chat: chatPhone(sp) } : null;
  const back = quoteNext ? conversationBack(sp) : null;
  const newPhone = !c ? normalizePhone(sp.phone) : null;
  const newCustomer = newPhone ? { name: (sp.name ?? '').trim().slice(0, 120), phone: formatPhone(newPhone) } : null;
  const defaultArtist = user.teamMemberId && opts.team.some((t) => t.id === user.teamMemberId) ? user.teamMemberId : opts.team.find((t) => t.roleTitle === 'LEAD_ARTIST')?.id;

  return (
    <>
      <PageHeader
        title={project ? `Add a session to ${project.title}` : quoteNext ? 'New booking to quote' : 'New booking'}
        description={
          project
            ? 'Sessions are individual dated appointments within the project.'
            : quoteNext
              ? 'Enter the date and the price you are quoting. After saving, you check the quotation and send it on WhatsApp. The date is not held until the client confirms.'
              : 'Record a booking request or a confirmed appointment.'
        }
        back={project ? { href: `/admin/projects/${project.id}`, label: project.reference } : (back ?? { href: '/admin/bookings', label: 'Bookings' })}
      />
      <BookingForm
        mode="create"
        initial={{
          customer: c ? { id: c.id, name: c.name, phone: c.phone, email: c.email } : null,
          projectId: project?.id ?? null,
          eventDate: /^\d{4}-\d{2}-\d{2}$/.test(sp.date ?? '') ? sp.date : undefined,
          startTime: /^\d{2}:\d{2}$/.test(sp.time ?? '') ? sp.time : null,
          location: project?.location ?? null,
          venue: project?.venue ?? null,
          // Quoting from a conversation: "Contacted" until the quotation goes out, which moves it to "Quotation sent".
          status: project?.status === 'CONFIRMED' && userCan(user, 'bookings.confirm') ? 'CONFIRMED' : quoteNext ? 'CONTACTED' : 'QUOTATION_SENT',
          assignees: project ? project.members.map((m) => m.teamMemberId) : defaultArtist ? [defaultArtist] : [],
        }}
        services={opts.services}
        team={opts.team}
        canConfirm={userCan(user, 'bookings.confirm')}
        showMoney={userCan(user, 'finance.view')}
        project={project ? { id: project.id, reference: project.reference, title: project.title } : null}
        defaultBufferMinutes={settings.travelBufferMinutes}
        newCustomer={newCustomer}
        quoteNext={quoteNext}
        canEditServices={userCan(user, 'content.manage')}
      />
    </>
  );
}
