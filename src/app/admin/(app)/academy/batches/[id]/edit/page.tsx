import { notFound } from 'next/navigation';
import { requirePageUser, userCan } from '@/lib/server/auth/guard';
import { getBatch, listCourses } from '@/lib/server/domain/academy';
import { listTeam } from '@/lib/server/domain/team';
import { NoAccess, PageHeader } from '@/components/admin/primitives';
import { BatchForm } from '../../BatchForm';

export const metadata = { title: 'Edit batch · Academy' };

export default async function EditBatchPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePageUser();
  if (!userCan(user, 'academy.manage')) return <NoAccess what="editing batches" />;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const showMoney = userCan(user, 'finance.view');
  const [b, courses, team] = await Promise.all([getBatch(id), listCourses(), listTeam({ activeOnly: true })]);
  if (!b) notFound();
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Edit batch" description={b.courseTitle} back={{ href: `/admin/academy/batches/${b.id}`, label: 'Batch' }} />
      <BatchForm
        batchId={b.id}
        initial={{
          courseId: b.courseId,
          label: b.label,
          startDate: b.startDate,
          endDate: b.endDate,
          classDays: b.classDays,
          startTime: b.startTime,
          endTime: b.endTime,
          seats: b.seats,
          feeOverride: showMoney ? b.feeOverride : null,
          teacherId: b.teacherId,
          reserveCalendar: b.reserveCalendar,
          notes: b.notes,
        }}
        courses={courses.map((c) => ({ id: c.id, title: c.title, fee: showMoney ? c.fee : null }))}
        team={team.map((t) => ({ id: t.id, name: t.name }))}
        showMoney={showMoney}
        takenSeats={b.taken}
      />
    </div>
  );
}
