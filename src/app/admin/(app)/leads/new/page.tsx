import { requirePageUser, userCan } from '@/lib/server/auth/guard';
import { NoAccess, PageHeader } from '@/components/admin/primitives';
import { LeadForm } from '../LeadForm';
import { bookingFormOptions } from '../../bookings/form-data';

export const metadata = { title: 'New lead' };

export default async function NewLeadPage() {
  const user = await requirePageUser();
  if (!userCan(user, 'leads.edit')) return <NoAccess what="adding leads" />;
  const opts = await bookingFormOptions();
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="New lead" description="Someone asked about your services. A lead does not hold any date until it becomes a confirmed booking." back={{ href: '/admin/leads', label: 'Leads' }} />
      <LeadForm mode="create" initial={{ assignedTo: user.teamMemberId }} services={opts.services} team={opts.team} showMoney={userCan(user, 'finance.view')} canEditServices={userCan(user, 'content.manage')} />
    </div>
  );
}
