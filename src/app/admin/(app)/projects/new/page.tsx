import { requirePageUser, userCan } from '@/lib/server/auth/guard';
import { getCustomer } from '@/lib/server/domain/customers';
import { NoAccess, PageHeader } from '@/components/admin/primitives';
import { formatPhone, isUuid, normalizePhone } from '@/lib/format';
import { ProjectForm } from '../ProjectForm';
import { bookingFormOptions } from '../../bookings/form-data';
import { conversationBack } from '../../quotations/links';

export const metadata = { title: 'New project' };

export default async function NewProjectPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requirePageUser();
  if (!userCan(user, 'projects.edit')) return <NoAccess what="creating projects" />;
  const sp = await searchParams;
  const [opts, customer] = await Promise.all([bookingFormOptions(), isUuid(sp.customer) ? getCustomer(sp.customer) : null]);
  // Opened from a conversation: back to the chat, and a new customer from its number.
  const newPhone = !customer ? normalizePhone(sp.phone) : null;
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="New project"
        description="Use a project for weddings and other jobs with several sessions (haldi, mehendi, sangeet, wedding, reception). You add each session after creating it."
        back={conversationBack(sp) ?? { href: '/admin/projects', label: 'Projects' }}
      />
      <ProjectForm
        mode="create"
        initial={{ customer: customer ? { id: customer.id, name: customer.name, phone: customer.phone, email: customer.email } : null }}
        team={opts.team}
        showMoney={userCan(user, 'finance.view')}
        newCustomer={newPhone ? { name: (sp.name ?? '').trim().slice(0, 120), phone: formatPhone(newPhone) } : null}
      />
    </div>
  );
}
