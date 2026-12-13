import { notFound } from 'next/navigation';
import { requirePageUser, userCan } from '@/lib/server/auth/guard';
import { getLead } from '@/lib/server/domain/leads';
import { NoAccess, PageHeader } from '@/components/admin/primitives';
import { LeadForm } from '../../LeadForm';
import { bookingFormOptions } from '../../../bookings/form-data';

export const metadata = { title: 'Edit lead' };

export default async function EditLeadPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePageUser();
  if (!userCan(user, 'leads.edit')) return <NoAccess what="editing leads" />;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [lead, opts] = await Promise.all([getLead(id), bookingFormOptions()]);
  if (!lead) notFound();
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title={`Edit ${lead.reference}`} back={{ href: `/admin/leads/${lead.id}`, label: lead.name }} />
      <LeadForm mode="edit" leadId={lead.id} initial={lead} services={opts.services} team={opts.team} showMoney={userCan(user, 'finance.view')} canEditServices={userCan(user, 'content.manage')} />
    </div>
  );
}
