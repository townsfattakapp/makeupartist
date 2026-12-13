import Link from 'next/link';
import { requirePageUser, userCan } from '@/lib/server/auth/guard';
import { listProjects } from '@/lib/server/domain/projects';
import { Badge, EmptyState, LinkButton, NoAccess, PageHeader, Tabs } from '@/components/admin/primitives';
import { PROJECT_STATUSES, PROJECT_STATUS_TONES, PROJECT_TYPES } from '@/lib/constants';
import { formatDate, money } from '@/lib/format';

export const metadata = { title: 'Projects' };

const VIEWS = { active: 'Active', completed: 'Completed', cancelled: 'Cancelled', all: 'All' } as const;
type View = keyof typeof VIEWS;

export default async function ProjectsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requirePageUser();
  if (!userCan(user, 'projects.view')) return <NoAccess what="projects" />;
  const sp = await searchParams;
  const view = (sp.view && sp.view in VIEWS ? sp.view : 'active') as View;
  const rows = await listProjects({
    q: sp.q,
    upcoming: view === 'active',
    status: view === 'completed' ? 'COMPLETED' : view === 'cancelled' ? 'CANCELLED' : undefined,
  });
  const showMoney = userCan(user, 'finance.view');
  const canEdit = userCan(user, 'projects.edit');

  return (
    <>
      <PageHeader
        title="Projects"
        description="Weddings and other jobs with several sessions under one agreed amount."
        actions={canEdit && <LinkButton href="/admin/projects/new" variant="primary">New project</LinkButton>}
      />
      <Tabs active={view} items={(Object.keys(VIEWS) as View[]).map((v) => ({ key: v, label: VIEWS[v], href: `/admin/projects?view=${v}${sp.q ? `&q=${encodeURIComponent(sp.q)}` : ''}` }))} />
      <form className="mb-4 flex gap-2" action="/admin/projects">
        <input type="hidden" name="view" value={view} />
        <input name="q" defaultValue={sp.q} placeholder="Search title, client, venue or reference" className="h-9 w-full rounded-lg border border-line bg-surface px-3 text-sm sm:w-80" aria-label="Search projects" />
        <button className="h-9 rounded-lg bg-ink px-4 text-sm font-medium text-bg">Search</button>
      </form>

      {rows.length === 0 ? (
        <EmptyState
          title={sp.q ? 'No projects match' : view === 'active' ? 'No active projects' : 'Nothing here'}
          description="Create a project when a client books several sessions, such as a wedding with haldi, sangeet and reception. Converting a lead can also create one."
          action={canEdit && !sp.q ? <LinkButton href="/admin/projects/new" variant="primary">New project</LinkButton> : undefined}
        />
      ) : (
        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {rows.map((p) => {
            const pct = p.value > 0 ? Math.min(100, Math.round((p.received / p.value) * 100)) : 0;
            return (
              <li key={p.id}>
                <Link href={`/admin/projects/${p.id}`} className="block h-full rounded-[var(--radius-card)] border border-line bg-surface p-4 transition-colors hover:border-line-strong">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-ink">{p.title}</p>
                      <p className="text-[13px] text-muted">
                        {p.customerName} · {PROJECT_TYPES[p.type]} · {p.reference}
                      </p>
                    </div>
                    <Badge tone={PROJECT_STATUS_TONES[p.status]}>{PROJECT_STATUSES[p.status]}</Badge>
                  </div>
                  <p className="mt-3 text-sm text-ink-2">
                    {p.startDate ? (p.endDate && p.endDate !== p.startDate ? `${formatDate(p.startDate)} – ${formatDate(p.endDate)}` : formatDate(p.startDate)) : 'No sessions yet'}
                    <span className="text-muted"> · {p.sessionCount} session{p.sessionCount === 1 ? '' : 's'}</span>
                  </p>
                  {(p.venue || p.location) && <p className="truncate text-[13px] text-muted">{[p.venue, p.location].filter(Boolean).join(', ')}</p>}
                  {showMoney && (
                    <div className="mt-3">
                      <div className="flex justify-between text-[13px]">
                        <span className="text-muted">
                          <span className="tabular text-ink">{money(p.received)}</span> received
                        </span>
                        <span className="tabular text-muted">of {money(p.value)}</span>
                      </div>
                      <div className="mt-1 h-1 overflow-hidden rounded-full bg-surface-2" aria-hidden>
                        <div className="h-full rounded-full bg-ok" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
