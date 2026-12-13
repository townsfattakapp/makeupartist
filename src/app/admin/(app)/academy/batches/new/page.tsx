import { requirePageUser, userCan } from '@/lib/server/auth/guard';
import { listCourses } from '@/lib/server/domain/academy';
import { listTeam } from '@/lib/server/domain/team';
import { EmptyState, LinkButton, NoAccess, PageHeader } from '@/components/admin/primitives';
import { BatchForm } from '../BatchForm';

export const metadata = { title: 'New batch · Academy' };

export default async function NewBatchPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requirePageUser();
  if (!userCan(user, 'academy.manage')) return <NoAccess what="adding batches" />;
  const showMoney = userCan(user, 'finance.view');
  const [courses, team, sp] = await Promise.all([listCourses(), listTeam({ activeOnly: true }), searchParams]);
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="New batch" description="A dated group of students for one course." back={{ href: '/admin/academy/courses', label: 'Courses & batches' }} />
      {courses.length === 0 ? (
        <EmptyState title="Add a course first" description="Batches belong to a course." action={<LinkButton href="/admin/academy/courses/new" variant="primary">Add a course</LinkButton>} />
      ) : (
        <BatchForm
          initial={{ courseId: courses.find((c) => c.id === sp.course)?.id ?? courses[0].id }}
          courses={courses.map((c) => ({ id: c.id, title: c.title, fee: showMoney ? c.fee : null }))}
          team={team.map((t) => ({ id: t.id, name: t.name }))}
          showMoney={showMoney}
        />
      )}
    </div>
  );
}
