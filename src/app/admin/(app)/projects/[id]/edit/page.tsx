import { notFound } from 'next/navigation';
import { requirePageUser, userCan } from '@/lib/server/auth/guard';
import { getProject } from '@/lib/server/domain/projects';
import { getCustomer } from '@/lib/server/domain/customers';
import { NoAccess, PageHeader } from '@/components/admin/primitives';
import { isUuid } from '@/lib/format';
import { ProjectForm } from '../../ProjectForm';
import { bookingFormOptions } from '../../../bookings/form-data';

export const metadata = { title: 'Edit project' };

export default async function EditProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePageUser();
  if (!userCan(user, 'projects.edit')) return <NoAccess what="editing projects" />;
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const p = await getProject(id);
  if (!p) notFound();
  const [opts, customer] = await Promise.all([bookingFormOptions(), getCustomer(p.customerId)]);
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title={`Edit ${p.reference}`} back={{ href: `/admin/projects/${p.id}`, label: p.title }} />
      <ProjectForm
        mode="edit"
        projectId={p.id}
        initial={{
          customer: customer ? { id: customer.id, name: customer.name, phone: customer.phone, email: customer.email } : null,
          title: p.title,
          type: p.type,
          venue: p.venue,
          location: p.location,
          agreedAmount: p.agreedAmount,
          discountAmount: p.discountAmount,
          status: p.status,
          instructions: p.instructions,
          members: p.members,
        }}
        team={opts.team}
        showMoney={userCan(user, 'finance.view')}
      />
    </div>
  );
}
