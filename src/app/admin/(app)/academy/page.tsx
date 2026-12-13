import Link from 'next/link';
import { AlertTriangle } from 'lucide-react';
import { requirePageUser, userCan } from '@/lib/server/auth/guard';
import { applicationCounts, listApplications, listCourses } from '@/lib/server/domain/academy';
import { Badge, EmptyState, LinkButton, MobileList, NoAccess, PageHeader, Pagination, Table, Td, Th } from '@/components/admin/primitives';
import { APPLICATION_SOURCES, APPLICATION_STATUSES, APPLICATION_STATUS_TONES, OPEN_APPLICATION_STATUSES, type ApplicationStatus } from '@/lib/academy';
import { formatDate, formatShortDateTime } from '@/lib/format';
import { cn } from '@/lib/cn';
import { AcademyNav } from './_components/AcademyNav';

export const metadata = { title: 'Academy' };

type SP = Record<string, string | undefined>;

const isPast = (iso: string) => new Date(iso).getTime() < Date.now();

export default async function AcademyApplicationsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePageUser();
  if (!userCan(user, 'academy.view')) return <NoAccess what="the academy" />;
  const sp = await searchParams;
  const canEdit = userCan(user, 'academy.manage');
  const status = sp.status === 'ALL' ? 'ALL' : (Object.keys(APPLICATION_STATUSES) as ApplicationStatus[]).find((s) => s === sp.status) ?? 'OPEN';
  const follow = (['overdue', 'today'] as const).find((f) => f === sp.follow);
  const page = Math.max(1, Number(sp.page) || 1);

  const [counts, courses, { rows, total }] = await Promise.all([
    applicationCounts(),
    listCourses(),
    listApplications({
      status: status === 'ALL' ? undefined : status === 'OPEN' ? OPEN_APPLICATION_STATUSES : [status],
      q: sp.q,
      courseId: sp.course || undefined,
      followUp: follow,
      page,
      pageSize: 25,
    }),
  ]);
  const openTotal = OPEN_APPLICATION_STATUSES.reduce((s, k) => s + counts[k], 0);
  const allTotal = (Object.keys(APPLICATION_STATUSES) as ApplicationStatus[]).reduce((s, k) => s + counts[k], 0);

  const qs = (patch: SP) => {
    const next = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...sp, ...patch })) if (v) next.set(k, v);
    const q = next.toString();
    return `/admin/academy${q ? `?${q}` : ''}`;
  };
  const hasFilters = !!(sp.q || sp.course || sp.follow);
  const chips: { key: string; label: string; count: number }[] = [
    { key: 'OPEN', label: 'Open', count: openTotal },
    ...(Object.keys(APPLICATION_STATUSES) as ApplicationStatus[]).map((k) => ({ key: k, label: APPLICATION_STATUSES[k], count: counts[k] })),
    { key: 'ALL', label: 'All', count: allTotal },
  ];

  return (
    <>
      <PageHeader
        title="Academy"
        description="Applications to the makeup academy. An application never takes a seat: enrol the student in a batch once the course, dates and fee are agreed."
        actions={canEdit && <LinkButton href="/admin/academy/applications/new" variant="primary">New application</LinkButton>}
        meta={
          counts.overdue > 0 ? (
            <Link href={qs({ follow: 'overdue', status: undefined, page: undefined })} className="inline-flex items-center gap-1 text-[13px] font-medium text-bad hover:underline">
              <AlertTriangle className="h-3.5 w-3.5" /> {counts.overdue} follow-up{counts.overdue === 1 ? '' : 's'} overdue
            </Link>
          ) : undefined
        }
      />
      <AcademyNav active="applications" />

      <nav aria-label="Application status" className="mb-4 flex flex-wrap gap-1.5">
        {chips.map((c) => (
          <Link
            key={c.key}
            href={qs({ status: c.key === 'OPEN' ? undefined : c.key, page: undefined })}
            aria-current={status === c.key ? 'page' : undefined}
            className={cn(
              'inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px] transition-colors',
              status === c.key ? 'border-ink bg-ink text-bg' : 'border-line bg-surface text-ink-2 hover:border-line-strong hover:text-ink',
            )}
          >
            {c.label}
            <span className={cn('tabular', status === c.key ? 'text-bg/70' : 'text-muted')}>{c.count}</span>
          </Link>
        ))}
      </nav>

      <form className="mb-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-end" action="/admin/academy">
        {sp.status && <input type="hidden" name="status" value={sp.status} />}
        <input name="q" defaultValue={sp.q} placeholder="Search name, phone, email, reference" className="col-span-2 h-9 rounded-lg border border-line bg-surface px-3 text-sm sm:w-72" aria-label="Search applications" />
        <select name="course" defaultValue={sp.course ?? ''} className="h-9 rounded-lg border border-line bg-surface px-2 text-sm" aria-label="Course">
          <option value="">All courses</option>
          {courses.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title}
            </option>
          ))}
        </select>
        <select name="follow" defaultValue={sp.follow ?? ''} className="h-9 rounded-lg border border-line bg-surface px-2 text-sm" aria-label="Follow-up">
          <option value="">Any follow-up</option>
          <option value="overdue">Overdue</option>
          <option value="today">Due today</option>
        </select>
        <button className="h-9 rounded-lg bg-ink px-4 text-sm font-medium text-bg">Apply</button>
        {hasFilters && (
          <Link href={qs({ q: undefined, course: undefined, follow: undefined, page: undefined })} className="flex h-9 items-center px-2 text-sm text-muted hover:text-ink">
            Clear
          </Link>
        )}
      </form>

      {rows.length === 0 ? (
        <EmptyState
          title={hasFilters || status !== 'OPEN' ? 'No applications match' : 'No open applications'}
          description={
            hasFilters || status !== 'OPEN'
              ? 'Try another status or clear the filters.'
              : 'Applications and interest registrations from the website academy page arrive here. You can also add walk-in and phone enquiries.'
          }
          action={canEdit && !hasFilters ? <LinkButton href="/admin/academy/applications/new">Add an application</LinkButton> : undefined}
        />
      ) : (
        <>
          <div className="hidden md:block">
            <Table>
              <thead>
                <tr>
                  <Th>Applicant</Th>
                  <Th>Course</Th>
                  <Th>Status</Th>
                  <Th>Next follow-up</Th>
                  <Th>Owner</Th>
                  <Th>Received</Th>
                </tr>
              </thead>
              <tbody>
                {rows.map((a) => (
                  <tr key={a.id} className="hover:bg-surface-2/50">
                    <Td>
                      <Link href={`/admin/academy/applications/${a.id}`} className="font-medium text-ink hover:underline">
                        {a.name}
                      </Link>
                      <div className="tabular text-[13px] text-muted">
                        {a.reference}
                        {a.isMinor && <span className="ml-2 text-warn">Under 18</span>}
                        {a.possibleDuplicate && <span className="ml-2 text-warn">Possible duplicate</span>}
                      </div>
                    </Td>
                    <Td>
                      <div>{a.courseTitle ?? <span className="text-muted">Not sure yet</span>}</div>
                      {(a.batchLabel || a.batchStartDate) && <div className="text-[13px] text-muted">{a.batchLabel ?? `Starts ${formatDate(a.batchStartDate)}`}</div>}
                    </Td>
                    <Td>
                      <Badge tone={APPLICATION_STATUS_TONES[a.status]}>{APPLICATION_STATUSES[a.status]}</Badge>
                      {a.notJoiningReason && <div className="mt-1 text-[13px] text-muted">{a.notJoiningReason}</div>}
                    </Td>
                    <Td>
                      {a.nextFollowUpAt && OPEN_APPLICATION_STATUSES.includes(a.status) ? (
                        <span className={cn(isPast(a.nextFollowUpAt) ? 'font-medium text-bad' : 'text-ink-2')}>{formatShortDateTime(a.nextFollowUpAt)}</span>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </Td>
                    <Td>{a.assignedName ?? <span className="text-muted">Unassigned</span>}</Td>
                    <Td className="text-[13px] text-muted">
                      {formatShortDateTime(a.createdAt)}
                      <div>{APPLICATION_SOURCES[a.source]}</div>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
          <div className="md:hidden">
            <MobileList>
              {rows.map((a) => (
                <li key={a.id}>
                  <Link href={`/admin/academy/applications/${a.id}`} className="block px-4 py-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-medium text-ink">{a.name}</p>
                        <p className="text-[13px] text-muted">{[a.courseTitle ?? 'Not sure yet', APPLICATION_SOURCES[a.source], a.isMinor ? 'Under 18' : null].filter(Boolean).join(' · ')}</p>
                      </div>
                      <Badge tone={APPLICATION_STATUS_TONES[a.status]}>{APPLICATION_STATUSES[a.status]}</Badge>
                    </div>
                    {a.nextFollowUpAt && OPEN_APPLICATION_STATUSES.includes(a.status) && (
                      <p className={cn('mt-1 text-[13px]', isPast(a.nextFollowUpAt) ? 'font-medium text-bad' : 'text-ink-2')}>Follow up {formatShortDateTime(a.nextFollowUpAt)}</p>
                    )}
                  </Link>
                </li>
              ))}
            </MobileList>
          </div>
          <Pagination page={page} pageSize={25} total={total} hrefFor={(p) => qs({ page: String(p) })} />
        </>
      )}
    </>
  );
}
