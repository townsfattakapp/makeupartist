import Link from 'next/link';
import { requirePageUser, userCan } from '@/lib/server/auth/guard';
import { academyFeeSummary, listCourses, listEnrolments } from '@/lib/server/domain/academy';
import { Badge, EmptyState, MobileList, Money, NoAccess, PageHeader, Stat, Table, Td, Th } from '@/components/admin/primitives';
import { ENROLMENT_STATUSES, ENROLMENT_STATUS_TONES, type EnrolmentStatus } from '@/lib/academy';
import { formatDate, money } from '@/lib/format';
import { AcademyNav } from '../_components/AcademyNav';

export const metadata = { title: 'Students · Academy' };

type SP = Record<string, string | undefined>;

export default async function StudentsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePageUser();
  if (!userCan(user, 'academy.view')) return <NoAccess what="the academy" />;
  const sp = await searchParams;
  const showMoney = userCan(user, 'finance.view');
  const status = (Object.keys(ENROLMENT_STATUSES) as EnrolmentStatus[]).find((s) => s === sp.status);
  const [rows, courses, summary] = await Promise.all([
    listEnrolments({ statuses: sp.status === 'all' ? undefined : status ? [status] : ['ENROLLED'], courseId: sp.course || undefined, q: sp.q }),
    listCourses(),
    showMoney ? academyFeeSummary() : Promise.resolve(null),
  ]);
  const list = showMoney && sp.due === '1' ? rows.filter((r) => (r.money.balance ?? 0) > 0) : rows;
  const hasFilters = !!(sp.q || sp.course || sp.status || sp.due);

  return (
    <>
      <PageHeader title="Academy" description="Students enrolled in a batch. Each enrolment holds one seat and its own fee and payments." />
      <AcademyNav active="students" />

      {summary && (
        <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Current students" value={String(summary.students)} hint="Enrolled or completed" />
          <Stat label="Fees agreed" value={money(summary.agreed)} hint={summary.feeNotSet ? `${summary.feeNotSet} without a fee yet` : undefined} />
          <Stat label="Received" value={money(summary.received)} />
          <Stat label="Still due" value={money(summary.due)} tone={summary.due > 0 ? 'warning' : 'default'} href={summary.due > 0 ? '/admin/academy/students?status=all&due=1' : undefined} />
        </div>
      )}

      <form className="mb-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-end" action="/admin/academy/students">
        <input name="q" defaultValue={sp.q} placeholder="Search name or phone" className="col-span-2 h-9 rounded-lg border border-line bg-surface px-3 text-sm sm:w-64" aria-label="Search students" />
        <select name="status" defaultValue={sp.status ?? ''} className="h-9 rounded-lg border border-line bg-surface px-2 text-sm" aria-label="Status">
          <option value="">Enrolled</option>
          <option value="COMPLETED">Completed</option>
          <option value="DROPPED">Dropped out</option>
          <option value="all">All</option>
        </select>
        <select name="course" defaultValue={sp.course ?? ''} className="h-9 rounded-lg border border-line bg-surface px-2 text-sm" aria-label="Course">
          <option value="">All courses</option>
          {courses.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title}
            </option>
          ))}
        </select>
        {showMoney && (
          <label className="flex h-9 items-center gap-2 px-1 text-sm text-ink-2">
            <input type="checkbox" name="due" value="1" defaultChecked={sp.due === '1'} className="h-4 w-4 accent-[var(--ink)]" />
            Fees due
          </label>
        )}
        <button className="h-9 rounded-lg bg-ink px-4 text-sm font-medium text-bg">Apply</button>
        {hasFilters && (
          <Link href="/admin/academy/students" className="flex h-9 items-center px-2 text-sm text-muted hover:text-ink">
            Clear
          </Link>
        )}
      </form>

      {list.length === 0 ? (
        <EmptyState
          title={hasFilters ? 'No students match' : 'No students yet'}
          description={hasFilters ? 'Try another filter.' : 'Students appear here when you enrol an applicant in a batch.'}
        />
      ) : (
        <>
          <div className="hidden md:block">
            <Table>
              <thead>
                <tr>
                  <Th>Student</Th>
                  <Th>Course</Th>
                  <Th>Status</Th>
                  {showMoney && <Th align="right">Fee</Th>}
                  {showMoney && <Th align="right">Received</Th>}
                  {showMoney && <Th align="right">Balance</Th>}
                </tr>
              </thead>
              <tbody>
                {list.map((e) => (
                  <tr key={e.id} className="hover:bg-surface-2/50">
                    <Td>
                      <Link href={`/admin/academy/enrolments/${e.id}`} className="font-medium text-ink hover:underline">
                        {e.studentName}
                      </Link>
                      <div className="text-[13px] text-muted">{e.phone ?? e.email}</div>
                    </Td>
                    <Td>
                      <div>{e.courseTitle}</div>
                      <div className="text-[13px] text-muted">{e.batchLabel ?? `Starts ${formatDate(e.batchStartDate)}`}</div>
                    </Td>
                    <Td>
                      <Badge tone={ENROLMENT_STATUS_TONES[e.status]}>{ENROLMENT_STATUSES[e.status]}</Badge>
                    </Td>
                    {showMoney && <Td align="right">{e.money.value === null ? <span className="text-muted">Not set</span> : <Money value={e.money.value} />}</Td>}
                    {showMoney && (
                      <Td align="right">
                        <Money value={e.money.received} />
                      </Td>
                    )}
                    {showMoney && (
                      <Td align="right">{e.money.balance === null ? <span className="text-muted">—</span> : <span className={e.money.balance > 0 ? 'font-medium' : 'text-muted'}>{money(e.money.balance)}</span>}</Td>
                    )}
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
          <div className="md:hidden">
            <MobileList>
              {list.map((e) => (
                <li key={e.id}>
                  <Link href={`/admin/academy/enrolments/${e.id}`} className="block px-4 py-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-medium text-ink">{e.studentName}</p>
                        <p className="text-[13px] text-muted">{e.courseTitle}</p>
                      </div>
                      <Badge tone={ENROLMENT_STATUS_TONES[e.status]}>{ENROLMENT_STATUSES[e.status]}</Badge>
                    </div>
                    {showMoney && e.money.balance !== null && <p className="tabular mt-1 text-[13px] text-ink-2">{e.money.balance > 0 ? `${money(e.money.balance)} due` : 'Paid'}</p>}
                  </Link>
                </li>
              ))}
            </MobileList>
          </div>
        </>
      )}
    </>
  );
}
