import { requirePageUser, userCan } from '@/lib/server/auth/guard';
import { NoAccess, PageHeader } from '@/components/admin/primitives';
import { todayISO } from '@/lib/format';
import { ApplicationForm } from '../ApplicationForm';
import { academyFormOptions } from '../../_components/form-data';

export const metadata = { title: 'New academy application' };

export default async function NewApplicationPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requirePageUser();
  if (!userCan(user, 'academy.manage')) return <NoAccess what="adding academy applications" />;
  const [opts, sp] = await Promise.all([academyFormOptions(userCan(user, 'finance.view')), searchParams]);
  const course = opts.courses.find((c) => c.id === sp.course);
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="New application"
        description="For walk-ins, phone calls and messages. An application does not take a seat until you enrol the student in a batch."
        back={{ href: '/admin/academy', label: 'Academy' }}
      />
      <ApplicationForm mode="create" initial={{ assignedTo: user.teamMemberId, courseId: course?.id ?? null }} courses={opts.courses} team={opts.team} today={todayISO()} />
    </div>
  );
}
