import { requirePageUser, userCan } from '@/lib/server/auth/guard';
import { NoAccess, PageHeader } from '@/components/admin/primitives';
import { CourseForm } from '../CourseForm';
import { loadSettings } from '@/lib/server/domain/settings';

export const metadata = { title: 'New course · Academy' };

export default async function NewCoursePage() {
  const user = await requirePageUser();
  if (!userCan(user, 'academy.manage')) return <NoAccess what="adding courses" />;
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="New course"
        description="Describe only what the course really includes. Kit, certificate and fee stay hidden on the website until you fill them in."
        back={{ href: '/admin/academy/courses', label: 'Courses & batches' }}
      />
      <CourseForm initial={{}} showMoney={userCan(user, 'finance.view')} pricesHidden={!(await loadSettings()).showPrices} />
    </div>
  );
}
