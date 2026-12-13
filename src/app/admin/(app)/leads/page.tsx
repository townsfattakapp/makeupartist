import Link from 'next/link';
import { AlertTriangle } from 'lucide-react';
import { requirePageUser, userCan } from '@/lib/server/auth/guard';
import { leadPipelineCounts, listLeads, type LeadFilters } from '@/lib/server/domain/leads';
import { listTeam } from '@/lib/server/domain/team';
import {
  Avatar, Badge, EmptyState, LinkButton, MobileList, NoAccess, PageHeader, Pagination, Table, Tabs, Td, Th,
} from '@/components/admin/primitives';
import { LEAD_SOURCE_LABELS, LEAD_STATUS_LABELS, LEAD_STATUS_TONES, OPEN_LEAD_STATUSES, options } from '@/lib/constants';
import { formatDate, formatShortDateTime, moneyShort } from '@/lib/format';
import { cn } from '@/lib/cn';
import { LeadBoard } from './LeadBoard';

export const metadata = { title: 'Leads' };

type SP = Record<string, string | undefined>;

export default async function LeadsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePageUser();
  if (!userCan(user, 'leads.view')) return <NoAccess what="leads" />;
  const sp = await searchParams;
  const view = sp.view === 'list' ? 'list' : 'board';
  const canEdit = userCan(user, 'leads.edit');
  const showMoney = userCan(user, 'finance.view');
  const now = new Date().toISOString();

  const filters: LeadFilters = {
    q: sp.q,
    source: sp.source || undefined,
    assignedTo: sp.owner || undefined,
    followUp: (['overdue', 'today', 'none'] as const).find((f) => f === sp.follow),
  };

  const [counts, overdue, team] = await Promise.all([
    leadPipelineCounts(),
    listLeads({ followUp: 'overdue', status: OPEN_LEAD_STATUSES, pageSize: 1 }),
    listTeam(),
  ]);
  const openTotal = OPEN_LEAD_STATUSES.reduce((s, k) => s + counts[k], 0);
  const closed = counts.CONVERTED + counts.LOST;
  const conversion = closed > 0 ? Math.round((counts.CONVERTED / closed) * 100) : null;

  const qs = (patch: SP) => {
    const next = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...sp, ...patch })) if (v) next.set(k, v);
    return `/admin/leads?${next.toString()}`;
  };
  const hasFilters = !!(sp.q || sp.source || sp.owner || sp.follow || sp.status);

  return (
    <>
      <PageHeader
        title="Leads"
        description="Enquiries from the website, Instagram, WhatsApp and referrals. A lead never holds a date. Convert it to a booking first."
        actions={canEdit && <LinkButton href="/admin/leads/new" variant="primary">New lead</LinkButton>}
        meta={
          <>
            <span className="text-[13px] text-muted">
              <span className="tabular font-medium text-ink">{openTotal}</span> open
            </span>
            {overdue.total > 0 && (
              <Link href={qs({ view: 'list', follow: 'overdue', page: undefined })} className="inline-flex items-center gap-1 text-[13px] font-medium text-bad hover:underline">
                <AlertTriangle className="h-3.5 w-3.5" /> {overdue.total} follow-up{overdue.total === 1 ? '' : 's'} overdue
              </Link>
            )}
            {conversion !== null && (
              <span className="text-[13px] text-muted">
                <span className="tabular font-medium text-ink">{conversion}%</span> converted ({counts.CONVERTED} won, {counts.LOST} lost)
              </span>
            )}
          </>
        }
      />

      <Tabs
        active={view}
        items={[
          { key: 'board', label: 'Pipeline', href: qs({ view: undefined, page: undefined }) },
          { key: 'list', label: 'All leads', href: qs({ view: 'list' }) },
        ]}
      />

      <form className="mb-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-end" action="/admin/leads">
        {view === 'list' && <input type="hidden" name="view" value="list" />}
        <input name="q" defaultValue={sp.q} placeholder="Search name, phone, email, reference" className="col-span-2 h-9 rounded-lg border border-line bg-surface px-3 text-sm sm:w-72" aria-label="Search leads" />
        <select name="source" defaultValue={sp.source ?? ''} className="h-9 rounded-lg border border-line bg-surface px-2 text-sm" aria-label="Source">
          <option value="">All sources</option>
          {options.leadSource.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
        <select name="owner" defaultValue={sp.owner ?? ''} className="h-9 rounded-lg border border-line bg-surface px-2 text-sm" aria-label="Assigned to">
          <option value="">Anyone</option>
          <option value="none">Unassigned</option>
          {team.map((t) => (
            <option key={t.id} value={t.id}>{t.name}</option>
          ))}
        </select>
        <select name="follow" defaultValue={sp.follow ?? ''} className="h-9 rounded-lg border border-line bg-surface px-2 text-sm" aria-label="Follow-up">
          <option value="">Any follow-up</option>
          <option value="overdue">Overdue</option>
          <option value="today">Due today</option>
          <option value="none">No follow-up set</option>
        </select>
        {view === 'list' && (
          <select name="status" defaultValue={sp.status ?? ''} className="h-9 rounded-lg border border-line bg-surface px-2 text-sm" aria-label="Stage">
            <option value="">Any stage</option>
            {options.leadStatus.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        )}
        <button className="h-9 rounded-lg bg-ink px-4 text-sm font-medium text-bg">Apply</button>
        {hasFilters && (
          <Link href={view === 'list' ? '/admin/leads?view=list' : '/admin/leads'} className="flex h-9 items-center px-2 text-sm text-muted hover:text-ink">
            Clear
          </Link>
        )}
      </form>

      {view === 'board' ? <Board filters={filters} now={now} canEdit={canEdit} showMoney={showMoney} /> : <List filters={filters} sp={sp} qs={qs} showMoney={showMoney} canEdit={canEdit} hasFilters={hasFilters} now={now} />}
    </>
  );
}

async function Board({ filters, now, canEdit, showMoney }: { filters: LeadFilters; now: string; canEdit: boolean; showMoney: boolean }) {
  const { rows } = await listLeads({ ...filters, status: OPEN_LEAD_STATUSES, pageSize: 500, sort: 'follow_up' });
  if (rows.length === 0 && !filters.q && !filters.source && !filters.assignedTo && !filters.followUp) {
    return (
      <EmptyState
        title="No open leads"
        description="Requests from the website booking form arrive here automatically. You can also add enquiries from Instagram, WhatsApp or phone calls."
        action={canEdit ? <LinkButton href="/admin/leads/new" variant="primary">Add a lead</LinkButton> : undefined}
      />
    );
  }
  return (
    <LeadBoard
      now={now}
      canEdit={canEdit}
      showMoney={showMoney}
      leads={rows.map((l) => ({
        id: l.id,
        reference: l.reference,
        name: l.name,
        status: l.status,
        source: l.source,
        eventType: l.eventType,
        eventDate: l.eventDate,
        serviceTitle: l.serviceTitle,
        estimatedBudget: l.estimatedBudget,
        nextFollowUpAt: l.nextFollowUpAt,
        assignedName: l.assignedName,
        possibleDuplicate: l.possibleDuplicate,
      }))}
    />
  );
}

async function List({
  filters,
  sp,
  qs,
  showMoney,
  canEdit,
  hasFilters,
  now,
}: {
  filters: LeadFilters;
  sp: SP;
  qs: (p: SP) => string;
  showMoney: boolean;
  canEdit: boolean;
  hasFilters: boolean;
  now: string;
}) {
  const page = Math.max(1, Number(sp.page) || 1);
  const { rows, total } = await listLeads({ ...filters, status: sp.status ? [sp.status] : undefined, page, pageSize: 25, sort: sp.follow ? 'follow_up' : 'created_desc' });
  const nowMs = new Date(now).getTime();
  if (rows.length === 0) {
    return (
      <EmptyState
        title={hasFilters ? 'No leads match these filters' : 'No leads yet'}
        description={hasFilters ? 'Try clearing a filter.' : 'Requests from the website arrive here automatically.'}
        action={canEdit && !hasFilters ? <LinkButton href="/admin/leads/new" variant="primary">Add a lead</LinkButton> : undefined}
      />
    );
  }
  const followUp = (iso: string | null) => {
    if (!iso) return <span className="text-muted">—</span>;
    const overdue = new Date(iso).getTime() < nowMs;
    return <span className={cn(overdue ? 'font-medium text-bad' : 'text-ink-2')}>{formatShortDateTime(iso)}</span>;
  };
  return (
    <>
      <div className="hidden md:block">
        <Table>
          <thead>
            <tr>
              <Th>Lead</Th>
              <Th>Stage</Th>
              <Th>Event</Th>
              <Th>Source</Th>
              <Th>Next follow-up</Th>
              {showMoney && <Th align="right">Budget</Th>}
              <Th>Owner</Th>
              <Th>Received</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map((l) => (
              <tr key={l.id} className="hover:bg-surface-2/50">
                <Td>
                  <Link href={`/admin/leads/${l.id}`} className="font-medium text-ink hover:underline">
                    {l.name}
                  </Link>
                  <div className="tabular text-[13px] text-muted">
                    {l.reference}
                    {l.possibleDuplicate && <span className="ml-2 text-warn">Possible duplicate</span>}
                  </div>
                </Td>
                <Td>
                  <Badge tone={LEAD_STATUS_TONES[l.status]}>{LEAD_STATUS_LABELS[l.status]}</Badge>
                  {l.lostReason && <div className="mt-1 text-[13px] text-muted">{l.lostReason}</div>}
                </Td>
                <Td>
                  <div>{l.eventType ?? l.serviceTitle ?? <span className="text-muted">—</span>}</div>
                  {l.eventDate && <div className="text-[13px] text-muted">{formatDate(l.eventDate)}</div>}
                </Td>
                <Td>{LEAD_SOURCE_LABELS[l.source]}</Td>
                <Td>{l.status === 'CONVERTED' || l.status === 'LOST' ? <span className="text-muted">—</span> : followUp(l.nextFollowUpAt)}</Td>
                {showMoney && <Td align="right">{l.estimatedBudget ? moneyShort(l.estimatedBudget) : <span className="text-muted">—</span>}</Td>}
                <Td>{l.assignedName ? <span className="inline-flex items-center gap-2"><Avatar name={l.assignedName} size={22} />{l.assignedName}</span> : <span className="text-muted">Unassigned</span>}</Td>
                <Td className="text-[13px] text-muted">{formatShortDateTime(l.createdAt)}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </div>
      <div className="md:hidden">
        <MobileList>
          {rows.map((l) => (
            <li key={l.id}>
              <Link href={`/admin/leads/${l.id}`} className="block px-4 py-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium text-ink">{l.name}</p>
                    <p className="text-[13px] text-muted">
                      {[l.eventType, l.eventDate ? formatDate(l.eventDate) : null, LEAD_SOURCE_LABELS[l.source]].filter(Boolean).join(' · ')}
                    </p>
                  </div>
                  <Badge tone={LEAD_STATUS_TONES[l.status]}>{LEAD_STATUS_LABELS[l.status]}</Badge>
                </div>
                {l.nextFollowUpAt && l.status !== 'CONVERTED' && l.status !== 'LOST' && <p className="mt-1 text-[13px]">Follow up {followUp(l.nextFollowUpAt)}</p>}
              </Link>
            </li>
          ))}
        </MobileList>
      </div>
      <Pagination page={page} pageSize={25} total={total} hrefFor={(p) => qs({ page: String(p) })} />
    </>
  );
}
