import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requirePageUser, userCan } from '@/lib/server/auth/guard';
import { getCourse, listBatches } from '@/lib/server/domain/academy';
import { Badge, LinkButton, NoAccess, PageHeader, Panel } from '@/components/admin/primitives';
import { BATCH_STATUSES, BATCH_STATUS_TONES, batchScheduleLabel } from '@/lib/academy';
import { CourseForm } from '../CourseForm';
import { loadSettings } from '@/lib/server/domain/settings';
import { ArchiveCourseButton } from './ArchiveCourseButton';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const c = /^[0-9a-f-]{36}$/i.test(id) ? await getCourse(id) : null;
  return { title: c ? `${c.title} · Academy` : 'Course' };
}

export default async function CoursePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePageUser();
  if (!userCan(user, 'academy.view')) return <NoAccess what="the academy" />;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [course, batches] = await Promise.all([getCourse(id), listBatches({ courseId: id })]);
  if (!course) notFound();
  const canEdit = userCan(user, 'academy.manage');
  const showMoney = userCan(user, 'finance.view');

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title={course.title}
        back={{ href: '/admin/academy/courses', label: 'Courses & batches' }}
        meta={
          <>
            <Badge tone={course.isPublished ? 'success' : 'neutral'}>{course.isPublished ? 'On the website' : 'Hidden'}</Badge>
            {course.isPublished && (
              <Link href={`/academy?course=${course.slug}`} target="_blank" className="text-[13px] text-accent-ink hover:underline">
                View on the website ↗
              </Link>
            )}
          </>
        }
        actions={
          canEdit && (
            <>
              <LinkButton href={`/admin/academy/batches/new?course=${course.id}`}>New batch</LinkButton>
              <ArchiveCourseButton id={course.id} title={course.title} />
            </>
          )
        }
      />

      <Panel title="Batches" className="mb-5" bodyClassName="p-0">
        {batches.length === 0 ? (
          <p className="px-4 py-4 text-sm text-muted sm:px-5">No batches yet. Add one with dates, class days and seats.</p>
        ) : (
          <ul className="divide-y divide-line">
            {batches.map((b) => (
              <li key={b.id}>
                <Link href={`/admin/academy/batches/${b.id}`} className="flex flex-col gap-1 px-4 py-3 hover:bg-surface-2/50 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                  <div className="min-w-0">
                    <p className="font-medium text-ink">{b.label ?? batchScheduleLabel(b)}</p>
                    {b.label && <p className="text-[13px] text-muted">{batchScheduleLabel(b)}</p>}
                  </div>
                  <div className="flex items-center gap-3 text-[13px] text-muted">
                    <span className="tabular">
                      {b.taken} / {b.seats} seats
                    </span>
                    <Badge tone={BATCH_STATUS_TONES[b.status]}>{BATCH_STATUSES[b.status]}</Badge>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {canEdit ? (
        <CourseForm courseId={course.id} initial={{ ...course, fee: showMoney ? course.fee : null }} showMoney={showMoney} pricesHidden={!(await loadSettings()).showPrices} />
      ) : (
        <Panel title="About the course">
          <p className="text-sm whitespace-pre-line text-ink-2">{course.summary}</p>
        </Panel>
      )}
    </div>
  );
}
