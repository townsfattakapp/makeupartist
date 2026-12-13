import Link from 'next/link';
import { requirePageUser, userCan } from '@/lib/server/auth/guard';
import { listBatches, listCourses } from '@/lib/server/domain/academy';
import { Badge, EmptyState, LinkButton, MobileList, NoAccess, PageHeader, Panel, Table, Td, Th } from '@/components/admin/primitives';
import { BATCH_STATUSES, BATCH_STATUS_TONES, COURSE_LEVELS, COURSE_MODES, batchScheduleLabel } from '@/lib/academy';
import { money } from '@/lib/format';
import { AcademyNav } from '../_components/AcademyNav';

export const metadata = { title: 'Courses & batches · Academy' };

export default async function CoursesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requirePageUser();
  if (!userCan(user, 'academy.view')) return <NoAccess what="the academy" />;
  const sp = await searchParams;
  const canEdit = userCan(user, 'academy.manage');
  const showMoney = userCan(user, 'finance.view');
  const past = sp.batches === 'past';
  const [courses, batches] = await Promise.all([
    listCourses(),
    listBatches(past ? { statuses: ['COMPLETED', 'CANCELLED'] } : { statuses: ['OPEN', 'CLOSED'] }),
  ]);

  return (
    <>
      <PageHeader
        title="Academy"
        description="Courses describe what you teach. Batches are the dated groups students enrol in, each with its own seats and timings."
        actions={
          canEdit && (
            <>
              {courses.length > 0 && <LinkButton href="/admin/academy/batches/new">New batch</LinkButton>}
              <LinkButton href="/admin/academy/courses/new" variant="primary">
                New course
              </LinkButton>
            </>
          )
        }
      />
      <AcademyNav active="courses" />

      {courses.length === 0 ? (
        <EmptyState
          title="No courses yet"
          description="Until you add and publish a course, the website academy page collects interest registrations, so nobody is turned away."
          action={canEdit ? <LinkButton href="/admin/academy/courses/new" variant="primary">Add the first course</LinkButton> : undefined}
        />
      ) : (
        <div className="space-y-6">
          <Panel title="Courses" bodyClassName="p-0">
            <ul className="divide-y divide-line">
              {courses.map((c) => (
                <li key={c.id}>
                  <Link href={`/admin/academy/courses/${c.id}`} className="flex flex-col gap-2 px-4 py-3 hover:bg-surface-2/50 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                    <div className="min-w-0">
                      <p className="font-medium text-ink">{c.title}</p>
                      <p className="text-[13px] text-muted">{[COURSE_LEVELS[c.level], COURSE_MODES[c.mode], c.durationText].filter(Boolean).join(' · ')}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted">
                      {showMoney && <span className="tabular">{c.fee !== null ? money(c.fee) : 'Fee on request'}</span>}
                      <span>
                        {c.openBatches} open batch{c.openBatches === 1 ? '' : 'es'} · {c.activeStudents} student{c.activeStudents === 1 ? '' : 's'}
                      </span>
                      <Badge tone={c.isPublished ? 'success' : 'neutral'}>{c.isPublished ? 'On the website' : 'Hidden'}</Badge>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          </Panel>

          <section>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[15px] font-semibold text-ink">{past ? 'Past batches' : 'Current and upcoming batches'}</h2>
              <Link href={past ? '/admin/academy/courses' : '/admin/academy/courses?batches=past'} className="text-[13px] text-accent-ink hover:underline">
                {past ? 'Show current batches' : 'Show completed and cancelled'}
              </Link>
            </div>
            {batches.length === 0 ? (
              <EmptyState
                title={past ? 'No past batches' : 'No batches yet'}
                description={past ? undefined : 'Add a batch with dates, class days and seats. Open batches appear on the website under their course.'}
                action={canEdit && !past ? <LinkButton href="/admin/academy/batches/new">Add a batch</LinkButton> : undefined}
              />
            ) : (
              <>
                <div className="hidden md:block">
                  <Table>
                    <thead>
                      <tr>
                        <Th>Batch</Th>
                        <Th>Schedule</Th>
                        <Th>Teacher</Th>
                        <Th align="right">Seats</Th>
                        <Th>Status</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {batches.map((b) => (
                        <tr key={b.id} className="hover:bg-surface-2/50">
                          <Td>
                            <Link href={`/admin/academy/batches/${b.id}`} className="font-medium text-ink hover:underline">
                              {b.courseTitle}
                            </Link>
                            {b.label && <div className="text-[13px] text-muted">{b.label}</div>}
                          </Td>
                          <Td className="text-ink-2">{batchScheduleLabel(b)}</Td>
                          <Td>{b.teacherName ?? <span className="text-muted">—</span>}</Td>
                          <Td align="right">
                            {b.taken} / {b.seats}
                          </Td>
                          <Td>
                            <Badge tone={BATCH_STATUS_TONES[b.status]}>{BATCH_STATUSES[b.status]}</Badge>
                          </Td>
                        </tr>
                      ))}
                    </tbody>
                  </Table>
                </div>
                <div className="md:hidden">
                  <MobileList>
                    {batches.map((b) => (
                      <li key={b.id}>
                        <Link href={`/admin/academy/batches/${b.id}`} className="block px-4 py-3">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="font-medium text-ink">{b.courseTitle}</p>
                              <p className="text-[13px] text-muted">{batchScheduleLabel(b)}</p>
                            </div>
                            <Badge tone={BATCH_STATUS_TONES[b.status]}>{BATCH_STATUSES[b.status]}</Badge>
                          </div>
                          <p className="tabular mt-1 text-[13px] text-ink-2">
                            {b.taken} of {b.seats} seats taken
                          </p>
                        </Link>
                      </li>
                    ))}
                  </MobileList>
                </div>
              </>
            )}
          </section>
        </div>
      )}
    </>
  );
}
