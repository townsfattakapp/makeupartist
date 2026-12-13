import Link from 'next/link';
import { requirePageUser, userCan } from '@/lib/server/auth/guard';
import { listBookings, scopeForUser, type BookingFilters } from '@/lib/server/domain/bookings';
import { listServices } from '@/lib/server/domain/content';
import { listTeam } from '@/lib/server/domain/team';
import {
  Avatar, Badge, EmptyState, LinkButton, MobileList, Money, NoAccess, PageHeader, Pagination, Table, Tabs, Td, Th,
} from '@/components/admin/primitives';
import { BOOKING_STATUS_LABELS, BOOKING_STATUS_TONES, PRE_CONFIRMATION_STATUSES, options } from '@/lib/constants';
import { formatDate, formatTimeRange, todayISO } from '@/lib/format';
import { cn } from '@/lib/cn';

export const metadata = { title: 'Bookings' };

type SP = Record<string, string | undefined>;

const VIEWS = {
  upcoming: 'Upcoming',
  unconfirmed: 'Awaiting confirmation',
  due: 'Balance due',
  past: 'Past',
  cancelled: 'Cancelled',
  all: 'All',
} as const;
type View = keyof typeof VIEWS;

export default async function BookingsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePageUser();
  if (!userCan(user, 'bookings.view') && !userCan(user, 'bookings.view_own')) return <NoAccess what="bookings" />;
  const sp = await searchParams;
  const view = (sp.view && sp.view in VIEWS ? sp.view : 'upcoming') as View;
  const page = Math.max(1, Number(sp.page) || 1);
  const today = todayISO();
  const showMoney = userCan(user, 'finance.view');

  const base: BookingFilters = {
    q: sp.q,
    serviceId: sp.service || undefined,
    teamMemberId: sp.artist || undefined,
    from: sp.from || undefined,
    to: sp.to || undefined,
    status: sp.status ? [sp.status] : undefined,
    page,
    pageSize: 25,
  };
  const byView: Record<View, BookingFilters> = {
    upcoming: { from: base.from ?? today, status: base.status ?? ['INQUIRY', 'CONTACTED', 'CONSULTATION_SCHEDULED', 'QUOTATION_SENT', 'AWAITING_ADVANCE', 'CONFIRMED', 'IN_PREPARATION', 'IN_PROGRESS', 'RESCHEDULED'], sort: 'date_asc' },
    unconfirmed: { status: base.status ?? PRE_CONFIRMATION_STATUSES, from: base.from ?? today, sort: 'date_asc' },
    due: { payment: 'due', status: base.status ?? ['CONFIRMED', 'IN_PREPARATION', 'IN_PROGRESS', 'COMPLETED', 'RESCHEDULED'], sort: 'date_asc' },
    past: { to: base.to ?? today, status: base.status ?? ['CONFIRMED', 'IN_PREPARATION', 'IN_PROGRESS', 'COMPLETED', 'RESCHEDULED'], sort: 'date_desc' },
    cancelled: { status: ['CANCELLED'], sort: 'date_desc' },
    all: { sort: (sp.sort as BookingFilters['sort']) || 'date_desc' },
  };
  const filters = scopeForUser(user, { ...base, ...byView[view], ...(sp.from ? { from: sp.from } : {}), ...(sp.to ? { to: sp.to } : {}) });
  const [{ rows, total }, services, team] = await Promise.all([listBookings(filters), listServices({ includeInactive: true }), listTeam()]);

  const qs = (patch: SP) => {
    const next = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...sp, ...patch })) if (v) next.set(k, v);
    return `/admin/bookings?${next.toString()}`;
  };
  const hasFilters = !!(sp.q || sp.service || sp.artist || sp.from || sp.to || sp.status);

  return (
    <>
      <PageHeader
        title="Bookings"
        description="Every dated appointment. A date is only held once the booking is confirmed."
        actions={userCan(user, 'bookings.edit') && <LinkButton href="/admin/bookings/new" variant="primary">New booking</LinkButton>}
      />
      <Tabs active={view} items={(Object.keys(VIEWS) as View[]).filter((v) => showMoney || v !== 'due').map((v) => ({ key: v, label: VIEWS[v], href: qs({ view: v, page: undefined }) }))} />

      <form className="mb-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-end" action="/admin/bookings">
        <input type="hidden" name="view" value={view} />
        <input name="q" defaultValue={sp.q} placeholder="Search customer, phone, reference, venue" className="col-span-2 h-9 rounded-lg border border-line bg-surface px-3 text-sm sm:w-72" aria-label="Search bookings" />
        <select name="service" defaultValue={sp.service ?? ''} className="h-9 rounded-lg border border-line bg-surface px-2 text-sm" aria-label="Service">
          <option value="">All services</option>
          {services.map((s) => (
            <option key={s.id} value={s.id}>{s.title}</option>
          ))}
        </select>
        <select name="artist" defaultValue={sp.artist ?? ''} className="h-9 rounded-lg border border-line bg-surface px-2 text-sm" aria-label="Artist">
          <option value="">Whole team</option>
          {team.map((t) => (
            <option key={t.id} value={t.id}>{t.name}</option>
          ))}
        </select>
        <select name="status" defaultValue={sp.status ?? ''} className="h-9 rounded-lg border border-line bg-surface px-2 text-sm" aria-label="Status">
          <option value="">Any status</option>
          {options.bookingStatus.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
        <label className="flex items-center gap-1.5 text-[13px] text-muted">
          From <input type="date" name="from" defaultValue={sp.from} className="h-9 rounded-lg border border-line bg-surface px-2 text-sm text-ink" />
        </label>
        <label className="flex items-center gap-1.5 text-[13px] text-muted">
          To <input type="date" name="to" defaultValue={sp.to} className="h-9 rounded-lg border border-line bg-surface px-2 text-sm text-ink" />
        </label>
        <button className="h-9 rounded-lg bg-ink px-4 text-sm font-medium text-bg">Apply</button>
        {hasFilters && (
          <Link href={`/admin/bookings?view=${view}`} className="flex h-9 items-center px-2 text-sm text-muted hover:text-ink">
            Clear
          </Link>
        )}
      </form>

      {rows.length === 0 ? (
        <EmptyState
          title={hasFilters ? 'No bookings match these filters' : view === 'upcoming' ? 'No upcoming bookings' : 'Nothing here yet'}
          description={hasFilters ? 'Try clearing a filter or widening the dates.' : 'Bookings created from leads or added by hand will appear here.'}
          action={userCan(user, 'bookings.edit') && !hasFilters ? <LinkButton href="/admin/bookings/new" variant="primary">New booking</LinkButton> : undefined}
        />
      ) : (
        <>
          <div className="hidden md:block">
            <Table>
              <thead>
                <tr>
                  <Th>Date</Th>
                  <Th>Customer &amp; event</Th>
                  <Th>Team</Th>
                  <Th>Status</Th>
                  {showMoney && <Th align="right">Balance</Th>}
                </tr>
              </thead>
              <tbody>
                {rows.map((b) => (
                  <tr key={b.id} className="group hover:bg-surface-2/50">
                    <Td className="w-40">
                      <Link href={`/admin/bookings/${b.id}`} className="block">
                        <span className={cn('block font-medium', b.eventDate === today && 'text-accent-ink')}>{b.eventDate === today ? 'Today' : formatDate(b.eventDate, 'weekday')}</span>
                        <span className="tabular text-[13px] text-muted">{formatTimeRange(b.startTime, b.endTime)}</span>
                      </Link>
                    </Td>
                    <Td>
                      <Link href={`/admin/bookings/${b.id}`} className="block">
                        <span className="block font-medium text-ink group-hover:underline">{b.customerName}</span>
                        <span className="block text-[13px] text-muted">
                          {b.title}
                          {b.location ? ` · ${b.location}` : ''}
                          {b.projectReference ? ` · Project ${b.projectReference}` : ''}
                        </span>
                        <span className="tabular block text-[12px] text-muted">{b.reference}</span>
                      </Link>
                    </Td>
                    <Td>
                      <div className="flex -space-x-1.5">
                        {b.assignees.length ? b.assignees.map((a) => <Avatar key={a.id} name={a.name} color={a.color} size={24} />) : <span className="text-[13px] text-muted">Unassigned</span>}
                      </div>
                    </Td>
                    <Td>
                      <Badge tone={BOOKING_STATUS_TONES[b.status]}>{BOOKING_STATUS_LABELS[b.status]}</Badge>
                    </Td>
                    {showMoney && (
                      <Td align="right">
                        {b.value === null ? (
                          <span className="text-[13px] text-muted">On project</span>
                        ) : (
                          <>
                            <Money value={Math.max(0, b.value - (b.received ?? 0))} className={b.value - (b.received ?? 0) > 0 ? 'font-medium' : 'text-muted'} />
                            <span className="block text-[12px] text-muted">of <Money value={b.value} /></span>
                          </>
                        )}
                      </Td>
                    )}
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
          <div className="md:hidden">
            <MobileList>
              {rows.map((b) => (
                <li key={b.id}>
                  <Link href={`/admin/bookings/${b.id}`} className="flex items-start justify-between gap-3 px-4 py-3 active:bg-surface-2">
                    <div className="min-w-0">
                      <div className="text-[13px] text-muted">
                        {b.eventDate === today ? 'Today' : formatDate(b.eventDate, 'weekday')} · {formatTimeRange(b.startTime, b.endTime)}
                      </div>
                      <div className="truncate font-medium">{b.customerName}</div>
                      <div className="truncate text-[13px] text-muted">{b.title}{b.location ? ` · ${b.location}` : ''}</div>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <Badge tone={BOOKING_STATUS_TONES[b.status]}>{BOOKING_STATUS_LABELS[b.status]}</Badge>
                      {showMoney && b.value !== null && b.value - (b.received ?? 0) > 0 && (
                        <span className="tabular text-[13px] text-warn">
                          Due <Money value={b.value - (b.received ?? 0)} />
                        </span>
                      )}
                    </div>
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
