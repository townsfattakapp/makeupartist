import { notFound } from 'next/navigation';
import { requirePageUser, userCan } from '@/lib/server/auth/guard';
import { getApplication } from '@/lib/server/domain/academy';
import { NoAccess, PageHeader } from '@/components/admin/primitives';
import { todayISO } from '@/lib/format';
import { ApplicationForm } from '../../ApplicationForm';
import { academyFormOptions } from '../../../_components/form-data';

export const metadata = { title: 'Edit academy application' };

export default async function EditApplicationPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePageUser();
  if (!userCan(user, 'academy.manage')) return <NoAccess what="editing academy applications" />;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [a, opts] = await Promise.all([getApplication(id), academyFormOptions(userCan(user, 'finance.view'))]);
  if (!a) notFound();
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title={`Edit ${a.name}`} back={{ href: `/admin/academy/applications/${a.id}`, label: a.reference }} />
      <ApplicationForm
        mode="edit"
        applicationId={a.id}
        initial={{
          ...a,
          guardianConsent: !!a.guardianConsentAt,
          termsAccepted: !!a.termsAcceptedAt,
          whatsappOptIn: a.whatsappConsent === 'OPTED_IN',
        }}
        courses={opts.courses}
        team={opts.team}
        today={todayISO()}
      />
    </div>
  );
}
