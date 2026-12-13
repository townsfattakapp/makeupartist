import Link from 'next/link';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';
import { requirePageUser, userCan } from '@/lib/server/auth/guard';
import { calendarData, type CalendarBlock, type CalendarItem } from '@/lib/server/domain/calendar';
import { getSettings } from '@/lib/server/domain/settings';
import { listTeam } from '@/lib/server/domain/team';
import { layoutLanes, monthGrid, weekStart } from '@/lib/calendar-layout';
import { BLOCK_KINDS, BOOKING_STATUS_LABELS, TASK_TYPES } from '@/lib/constants';
import { addDays, addMonths, formatDate, formatTime, formatTimeRange, isUuid, minutesOf, monthLabel, todayISO } from '@/lib/format';
import { cn } from '@/lib/cn';
import { LinkButton, NoAccess, PageHeader, Panel } from '@/components/admin/primitives';
import { BlockTimeButton, RemoveBlock } from './BlockTime';

export const metadata = { title: 'Calendar' };

type View = 'month' | 'week' | 'day' | 'agenda';
const VIEWS: { key: View; label: string }[] = [
  { key: 'month', label: 'Month' },
  { key: 'week', label: 'Week' },
  { key: 'day', label: 'Day' },
  { key: 'agenda', label: 'Agenda' },
];
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const PX_PER_MIN = 0.8;
const NEUTRAL = '#8a7f75';

export default async function CalendarPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requirePageUser();
  if (!userCan(user, 'calendar.view')) return <NoAccess what="the calendar" />;
  const sp = await searchParams;
  const view: View = (['month', 'week', 'day', 'agenda'] as const).find((v) => v === sp.view) ?? 'month';
  const today = todayISO();
  const date = /^\d{4}-\d{2}-\d{2}$/.test(sp.date ?? '') ? sp.date! : today;
  const seeAll = userCan(user, 'bookings.view');
  const onlyMemberId = seeAll ? undefined : user.teamMemberId ?? '00000000-0000-0000-0000-000000000000';
  const memberId = seeAll && isUuid(sp.member) ? sp.member : undefined;
  const canBook = userCan(user, 'bookings.edit');
  const canManage = userCan(user, 'calendar.manage');

  const grid = view === 'month' ? monthGrid(date) : [];
  const from = view === 'month' ? grid[0] : view === 'week' ? weekStart(date) : date;
  const to = view === 'month' ? grid[grid.length - 1] : view === 'week' ? addDays(from, 6) : view === 'day' ? date : addDays(date, 59);

  const [settings, team, data] = await Promise.all([getSettings(), listTeam({ activeOnly: true }), calendarData(from, to, { memberId, onlyMemberId })]);
  const member = memberId ? team.find((t) => t.id === memberId) : undefined;
  const capacity = member ? member.dailyCapacity : settings.dailyCapacity;

  const href = (patch: Record<string, string | undefined>) => {
    const next = new URLSearchParams();
    for (const [k, v] of Object.entries({ view, date, member: memberId, ...patch })) if (v) next.set(k, v);
    return `/admin/calendar?${next.toString()}`;
  };
  const shift = (n: number) =>
    view === 'month' ? addMonths(date, n) : view === 'week' ? addDays(date, 7 * n) : view === 'day' ? addDays(date, n) : addDays(date, 30 * n);
  const title =
    view === 'month'
      ? monthLabel(date)
      : view === 'week'
        ? `${formatDate(from)} – ${formatDate(to)}`
        : view === 'day'
          ? formatDate(date, 'long')
          : `From ${formatDate(date, 'long')}`;

  const itemsOn = (d: string) => data.items.filter((i) => i.date === d);
  const blocksOn = (d: string) => data.blocks.filter((b) => b.startDate <= d && b.endDate >= d);
  const heldOn = (d: string) => itemsOn(d).filter((i) => i.kind === 'BOOKING' && i.hold === 'HELD').length;
  const closedOn = (d: string) => blocksOn(d).some((b) => !b.startTime && (b.teamMemberId === null || b.teamMemberId === memberId));
  const working = (d: string) => (member ? member.workingDays : settings.workingDays).includes(new Date(`${d}T00:00:00Z`).getUTCDay());

  return (
    <>
      <PageHeader
        title="Calendar"
        description="Only confirmed bookings hold a date. Tentative holds and requests are shown so nothing is double-promised."
        actions={
          <>
            {canManage && <BlockTimeButton team={team.map((t) => ({ id: t.id, name: t.name }))} defaultDate={date < today ? today : date} />}
            {canBook && (
              <LinkButton href={`/admin/bookings/new?date=${date < today ? today : date}`} variant="primary">
                <Plus className="h-4 w-4" /> New booking
              </LinkButton>
            )}
          </>
        }
      />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <div className="flex items-center rounded-lg border border-line bg-surface">
            <Link href={href({ date: shift(-1) })} className="flex h-9 w-9 items-center justify-center text-muted hover:text-ink" aria-label="Previous">
              <ChevronLeft className="h-4 w-4" />
            </Link>
            <Link href={href({ date: today })} className="flex h-9 items-center border-x border-line px-3 text-sm hover:bg-surface-2">
              Today
            </Link>
            <Link href={href({ date: shift(1) })} className="flex h-9 w-9 items-center justify-center text-muted hover:text-ink" aria-label="Next">
              <ChevronRight className="h-4 w-4" />
            </Link>
          </div>
          <h2 className="text-base font-semibold text-ink sm:text-lg">{title}</h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {seeAll && team.length > 1 && (
            <form action="/admin/calendar" className="flex items-center gap-2">
              <input type="hidden" name="view" value={view} />
              <input type="hidden" name="date" value={date} />
              <select name="member" defaultValue={memberId ?? ''} className="h-9 rounded-lg border border-line bg-surface px-2 text-sm" aria-label="Show artist">
                <option value="">Whole team</option>
                {team.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
              <button className="h-9 rounded-lg border border-line bg-surface px-3 text-sm hover:bg-surface-2">Show</button>
            </form>
          )}
          <nav className="inline-flex rounded-lg border border-line bg-surface-2 p-0.5" aria-label="Calendar view">
            {VIEWS.map((v) => (
              <Link
                key={v.key}
                href={href({ view: v.key })}
                aria-current={v.key === view ? 'page' : undefined}
                className={cn('rounded-md px-3 py-1.5 text-[13px]', v.key === view ? 'bg-surface font-medium text-ink shadow-sm' : 'text-muted hover:text-ink')}
              >
                {v.label}
              </Link>
            ))}
          </nav>
        </div>
      </div>

      <Legend />

      {view === 'month' && (
        <>
          <div className="overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface">
            <div className="grid grid-cols-7 border-b border-line bg-surface-2/60">
              {WEEKDAYS.map((d) => (
                <div key={d} className="px-2 py-2 text-center text-[12px] font-medium tracking-wide text-muted uppercase">
                  {d}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7">
              {grid.map((d) => {
                const inMonth = d.slice(0, 7) === date.slice(0, 7);
                const items = itemsOn(d);
                const held = heldOn(d);
                const closed = closedOn(d);
                const full = held >= capacity;
                return (
                  <div
                    key={d}
                    className={cn(
                      'group relative min-h-16 border-r border-b border-line p-1 last:border-r-0 sm:min-h-28 sm:p-1.5 [&:nth-child(7n)]:border-r-0',
                      !inMonth && 'bg-surface-2/40',
                      (closed || !working(d)) && 'cal-blocked',
                      d === date && 'ring-2 ring-accent ring-inset',
                    )}
                  >
                    <div className="flex items-center justify-between">
                      <Link
                        href={href({ date: d })}
                        className={cn(
                          'tabular flex h-6 w-6 items-center justify-center rounded-full text-[13px]',
                          d === today ? 'bg-ink font-semibold text-bg' : inMonth ? 'text-ink hover:bg-surface-2' : 'text-muted',
                        )}
                        aria-label={`${formatDate(d, 'long')}: ${items.length} item${items.length === 1 ? '' : 's'}`}
                      >
                        {Number(d.slice(8))}
                      </Link>
                      {held > 0 && (
                        <span className={cn('tabular hidden rounded px-1 text-[11px] sm:inline', full ? 'bg-bad-bg font-medium text-bad' : 'text-muted')} title={`${held} of ${capacity} bookings`}>
                          {full ? 'Full' : `${held}/${capacity}`}
                        </span>
                      )}
                    </div>
                    {closed ? (
                      <p className="mt-0.5 hidden truncate text-[11px] text-muted sm:block">Closed</p>
                    ) : (
                      blocksOn(d)
                        .filter((b) => b.startTime)
                        .slice(0, 1)
                        .map((b) => (
                          <p key={b.id} className="cal-blocked mt-0.5 hidden truncate rounded px-1 text-[11px] text-muted sm:block">
                            Blocked {formatTimeRange(b.startTime, b.endTime)}
                          </p>
                        ))
                    )}
                    {/* Phones: dots */}
                    <div className="mt-1 flex flex-wrap gap-0.5 sm:hidden">
                      {items.slice(0, 4).map((i) => (
                        <span key={i.id} className="h-1.5 w-1.5 rounded-full" style={{ background: i.kind === 'TASK' ? 'var(--info)' : i.hold === 'HELD' ? color(i) : 'var(--line-strong)' }} />
                      ))}
                    </div>
                    {/* Desktop: chips */}
                    <ul className="mt-1 hidden space-y-0.5 sm:block">
                      {items.slice(0, 3).map((i) => (
                        <li key={i.id}>
                          <Chip item={i} compact />
                        </li>
                      ))}
                      {items.length > 3 && (
                        <li>
                          <Link href={href({ view: 'day', date: d })} className="block px-1 text-[12px] text-muted hover:text-ink">
                            +{items.length - 3} more
                          </Link>
                        </li>
                      )}
                    </ul>
                    {canBook && inMonth && d >= today && !closed && (
                      <Link
                        href={`/admin/bookings/new?date=${d}`}
                        className="absolute right-1 bottom-1 hidden h-6 w-6 items-center justify-center rounded-md text-muted opacity-0 group-hover:opacity-100 hover:bg-surface-2 hover:text-ink sm:flex"
                        aria-label={`New booking on ${formatDate(d)}`}
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </Link>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
          <DayList date={date} items={itemsOn(date)} blocks={blocksOn(date)} held={heldOn(date)} capacity={capacity} canBook={canBook && date >= today} dayHref={href({ view: 'day', date })} />
        </>
      )}

      {view === 'week' && (
        <>
          <div className="hidden md:block">
            <TimeGrid
              columns={Array.from({ length: 7 }, (_, i) => {
                const d = addDays(from, i);
                return {
                  key: d,
                  date: d,
                  label: (
                    <Link href={href({ view: 'day', date: d })} className={cn('block text-center hover:text-ink', d === today ? 'font-semibold text-ink' : 'text-ink-2')}>
                      <span className="block text-[12px] tracking-wide text-muted uppercase">{WEEKDAYS[i]}</span>
                      <span className="tabular text-base">{Number(d.slice(8))}</span>
                      {heldOn(d) > 0 && <span className={cn('block text-[11px]', heldOn(d) >= capacity ? 'text-bad' : 'text-muted')}>{heldOn(d) >= capacity ? 'Full' : `${heldOn(d)}/${capacity}`}</span>}
                    </Link>
                  ),
                  items: itemsOn(d),
                  blocks: blocksOn(d),
                  dimmed: !working(d) || closedOn(d),
                };
              })}
              earliest={settings.earliestStart}
              latest={settings.latestStart}
              canBook={canBook}
              today={today}
            />
          </div>
          <div className="space-y-3 md:hidden">
            {Array.from({ length: 7 }, (_, i) => addDays(from, i)).map((d) => (
              <DayList key={d} date={d} items={itemsOn(d)} blocks={blocksOn(d)} held={heldOn(d)} capacity={capacity} canBook={canBook && d >= today} dayHref={href({ view: 'day', date: d })} compact />
            ))}
          </div>
        </>
      )}

      {view === 'day' && (
        <DayView
          date={date}
          items={itemsOn(date)}
          blocks={blocksOn(date)}
          team={memberId ? [] : team}
          earliest={settings.earliestStart}
          latest={settings.latestStart}
          canBook={canBook}
          today={today}
          held={heldOn(date)}
          capacity={capacity}
        />
      )}

      {view === 'agenda' && <Agenda from={from} to={to} itemsOn={itemsOn} blocksOn={blocksOn} today={today} />}

      {canManage && data.blocks.length > 0 && (
        <Panel title="Blocked time in this view" className="mt-5">
          <ul className="divide-y divide-line">
            {data.blocks.map((b) => (
              <li key={b.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span>
                  <span className="font-medium text-ink">{blockLabel(b)}</span>
                  <span className="text-muted">
                    {' '}
                    · {b.memberName ?? 'Whole studio'} · {BLOCK_KINDS[b.kind]}
                    {b.reason ? ` · ${b.reason}` : ''}
                  </span>
                </span>
                <RemoveBlock id={b.id} label={blockLabel(b)} />
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------

const blockLabel = (b: Pick<CalendarBlock, 'startDate' | 'endDate' | 'startTime' | 'endTime'>) =>
  `${b.startDate === b.endDate ? formatDate(b.startDate) : `${formatDate(b.startDate)} – ${formatDate(b.endDate)}`}${b.startTime ? `, ${formatTimeRange(b.startTime, b.endTime)}` : ''}`;

function color(i: CalendarItem): string {
  return i.members[0]?.color ?? NEUTRAL;
}

function chipStyle(i: CalendarItem): { className: string; style: CSSProperties } {
  if (i.kind === 'TASK') return { className: 'border-l-2 border-info bg-info-bg text-info', style: {} };
  const c = color(i);
  switch (i.hold) {
    case 'HELD':
      return { className: 'border-l-[3px] text-ink', style: { borderLeftColor: c, background: `color-mix(in srgb, ${c} 16%, var(--surface))` } };
    case 'TENTATIVE':
      return { className: 'border border-dashed text-ink', style: { borderColor: c, background: 'var(--surface)' } };
    case 'CANCELLED':
      return { className: 'border border-line text-muted line-through', style: {} };
    default:
      return { className: 'border border-dotted border-line-strong text-muted', style: { background: 'var(--surface)' } };
  }
}

function itemLabel(i: CalendarItem): string {
  if (i.kind === 'TASK') return TASK_TYPES[i.taskType];
  if (i.hold === 'HELD') return BOOKING_STATUS_LABELS[i.status];
  if (i.hold === 'TENTATIVE') return 'Tentative hold';
  if (i.hold === 'CANCELLED') return 'Cancelled';
  return `Request · ${BOOKING_STATUS_LABELS[i.status]}`;
}

function Chip({ item, compact }: { item: CalendarItem; compact?: boolean }) {
  const s = chipStyle(item);
  const body = (
    <>
      <span className="truncate font-medium">
        {item.start ? <span className="tabular mr-1 font-normal opacity-80">{formatTime(item.start).replace(':00', '')}</span> : null}
        {item.title}
      </span>
      {!compact && <span className="block truncate text-[12px] opacity-80">{[itemLabel(item), item.subtitle].filter(Boolean).join(' · ')}</span>}
    </>
  );
  const cls = cn('block truncate rounded-[5px] px-1.5 py-0.5 text-[12px] leading-snug', s.className);
  return item.href ? (
    <Link href={item.href} className={cn(cls, 'hover:brightness-95')} style={s.style} title={`${item.title}: ${itemLabel(item)}`}>
      {body}
    </Link>
  ) : (
    <span className={cls} style={s.style}>
      {body}
    </span>
  );
}

function Legend() {
  const sw = (className: string, style: CSSProperties = {}) => <span className={cn('inline-block h-3 w-4 rounded-[3px]', className)} style={style} aria-hidden />;
  return (
    <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-muted">
      <li className="flex items-center gap-1.5">{sw('border-l-[3px]', { borderLeftColor: '#7A4E3A', background: 'color-mix(in srgb, #7A4E3A 16%, var(--surface))' })} Confirmed (holds the date)</li>
      <li className="flex items-center gap-1.5">{sw('border border-dashed', { borderColor: '#7A4E3A' })} Awaiting advance (tentative)</li>
      <li className="flex items-center gap-1.5">{sw('border border-dotted border-line-strong')} Request, not holding</li>
      <li className="flex items-center gap-1.5">{sw('border-l-2 border-info bg-info-bg')} Consultation / trial</li>
      <li className="flex items-center gap-1.5">{sw('cal-blocked border border-line')} Blocked or day off</li>
    </ul>
  );
}

function DayList({
  date,
  items,
  blocks,
  held,
  capacity,
  canBook,
  dayHref,
  compact,
}: {
  date: string;
  items: CalendarItem[];
  blocks: CalendarBlock[];
  held: number;
  capacity: number;
  canBook: boolean;
  dayHref: string;
  compact?: boolean;
}) {
  return (
    <section className={cn('rounded-[var(--radius-card)] border border-line bg-surface', compact ? 'p-3' : 'mt-4 p-4 sm:p-5')}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <Link href={dayHref} className="text-sm font-semibold text-ink hover:underline">
          {formatDate(date, 'long')}
        </Link>
        <span className={cn('tabular text-[13px]', held >= capacity ? 'font-medium text-bad' : 'text-muted')}>
          {held >= capacity ? 'Fully booked' : `${held} of ${capacity} booked`}
        </span>
      </div>
      {blocks.map((b) => (
        <p key={b.id} className="cal-blocked mb-1.5 rounded-md border border-line px-2 py-1 text-[13px] text-ink-2">
          Blocked{b.startTime ? ` ${formatTimeRange(b.startTime, b.endTime)}` : ' all day'} · {b.memberName ?? 'Whole studio'}
          {b.reason ? ` · ${b.reason}` : ''}
        </p>
      ))}
      {items.length === 0 ? (
        <p className="text-[13px] text-muted">
          Nothing scheduled.
          {canBook && (
            <>
              {' '}
              <Link href={`/admin/bookings/new?date=${date}`} className="text-accent-ink hover:underline">
                Add a booking
              </Link>
            </>
          )}
        </p>
      ) : (
        <ul className="space-y-1.5">
          {items.map((i) => (
            <li key={i.id}>
              <Chip item={i} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

interface Column {
  key: string;
  date: string;
  label: ReactNode;
  items: CalendarItem[];
  blocks: CalendarBlock[];
  dimmed?: boolean;
  bookingQuery?: string;
}

function hourRange(columns: Column[], earliest: string, latest: string): [number, number] {
  let start = Math.max(0, Math.floor(minutesOf(earliest) / 60) - 1);
  let end = Math.min(24, Math.ceil(minutesOf(latest) / 60) + 2);
  for (const c of columns)
    for (const i of c.items) {
      if (i.start) start = Math.min(start, Math.floor(minutesOf(i.start) / 60));
      if (i.end) end = Math.max(end, Math.ceil(minutesOf(i.end) / 60));
    }
  return [start, Math.max(end, start + 4)];
}

function TimeGrid({ columns, earliest, latest, canBook, today, minColWidth = 0 }: { columns: Column[]; earliest: string; latest: string; canBook: boolean; today: string; minColWidth?: number }) {
  const [h0, h1] = hourRange(columns, earliest, latest);
  const hours = Array.from({ length: h1 - h0 }, (_, i) => h0 + i);
  const height = (h1 - h0) * 60 * PX_PER_MIN;
  const allDay = columns.some((c) => c.items.some((i) => !i.start) || c.blocks.some((b) => !b.startTime));
  const template = `56px repeat(${columns.length}, minmax(${minColWidth}px, 1fr))`;

  return (
    <div className="overflow-x-auto rounded-[var(--radius-card)] border border-line bg-surface">
      <div style={{ minWidth: minColWidth ? 56 + columns.length * minColWidth : undefined }}>
        <div className="grid border-b border-line bg-surface-2/60 py-2" style={{ gridTemplateColumns: template }}>
          <div />
          {columns.map((c) => (
            <div key={c.key} className="px-1">
              {c.label}
            </div>
          ))}
        </div>
        {allDay && (
          <div className="grid border-b border-line" style={{ gridTemplateColumns: template }}>
            <div className="px-2 py-1.5 text-right text-[11px] text-muted">All day</div>
            {columns.map((c) => (
              <div key={c.key} className="space-y-0.5 border-l border-line p-1">
                {c.blocks
                  .filter((b) => !b.startTime)
                  .map((b) => (
                    <p key={b.id} className="cal-blocked truncate rounded-[5px] border border-line px-1.5 py-0.5 text-[12px] text-ink-2">
                      Blocked · {b.memberName ?? 'Studio'}
                    </p>
                  ))}
                {c.items
                  .filter((i) => !i.start)
                  .map((i) => (
                    <Chip key={i.id} item={i} compact />
                  ))}
              </div>
            ))}
          </div>
        )}
        <div className="grid" style={{ gridTemplateColumns: template }}>
          <div className="relative" style={{ height }}>
            {hours.map((h) => (
              <span key={h} className="tabular absolute right-2 -translate-y-1/2 text-[11px] text-muted" style={{ top: (h - h0) * 60 * PX_PER_MIN }}>
                {h === h0 ? '' : formatTime(`${String(h).padStart(2, '0')}:00`).replace(':00', '')}
              </span>
            ))}
          </div>
          {columns.map((c) => {
            const timed = c.items.filter((i) => i.start);
            const placed = layoutLanes(
              timed.map((i) => {
                const s = minutesOf(i.start!);
                return { id: i.id, startMin: s, endMin: i.end ? Math.max(minutesOf(i.end), s + 30) : s + 60 };
              }),
            );
            return (
              <div key={c.key} className={cn('relative border-l border-line', c.dimmed && 'cal-blocked')} style={{ height }}>
                {hours.map((h) => (
                  <div key={h} className="absolute inset-x-0 border-t border-line/70" style={{ top: (h - h0) * 60 * PX_PER_MIN, height: 60 * PX_PER_MIN }}>
                    {canBook && c.date >= today && (
                      <Link
                        href={`/admin/bookings/new?date=${c.date}&time=${String(h).padStart(2, '0')}:00${c.bookingQuery ?? ''}`}
                        className="block h-full w-full hover:bg-accent-soft/40"
                        aria-label={`New booking ${formatDate(c.date)} at ${h}:00`}
                        tabIndex={-1}
                      />
                    )}
                  </div>
                ))}
                {c.blocks
                  .filter((b) => b.startTime)
                  .map((b) => (
                    <div
                      key={b.id}
                      className="cal-blocked pointer-events-none absolute inset-x-0.5 rounded-md border border-line px-1.5 py-0.5 text-[11px] text-ink-2"
                      style={{ top: (minutesOf(b.startTime!) - h0 * 60) * PX_PER_MIN, height: (minutesOf(b.endTime!) - minutesOf(b.startTime!)) * PX_PER_MIN }}
                    >
                      Blocked{b.reason ? ` · ${b.reason}` : ''}
                    </div>
                  ))}
                {placed.map((p) => {
                  const item = timed.find((i) => i.id === p.id)!;
                  const s = chipStyle(item);
                  const style: CSSProperties = {
                    ...s.style,
                    top: (p.startMin - h0 * 60) * PX_PER_MIN,
                    height: Math.max(22, (p.endMin - p.startMin) * PX_PER_MIN - 2),
                    left: `calc(${(p.lane / p.lanes) * 100}% + 2px)`,
                    width: `calc(${100 / p.lanes}% - 4px)`,
                  };
                  const inner = (
                    <>
                      <span className="tabular block text-[11px] opacity-80">{formatTimeRange(item.start, item.end)}</span>
                      <span className="block truncate font-medium">{item.title}</span>
                      <span className="block truncate text-[11px] opacity-80">{item.subtitle}</span>
                    </>
                  );
                  const cls = cn('absolute overflow-hidden rounded-md px-1.5 py-0.5 text-[12px] leading-tight shadow-[0_1px_2px_rgba(0,0,0,0.06)]', s.className);
                  return item.href ? (
                    <Link key={p.id} href={item.href} className={cn(cls, 'hover:z-10 hover:brightness-95')} style={style} title={`${item.title}: ${itemLabel(item)}`}>
                      {inner}
                    </Link>
                  ) : (
                    <div key={p.id} className={cls} style={style}>
                      {inner}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function DayView({
  date,
  items,
  blocks,
  team,
  earliest,
  latest,
  canBook,
  today,
  held,
  capacity,
}: {
  date: string;
  items: CalendarItem[];
  blocks: CalendarBlock[];
  team: { id: string; name: string; color: string }[];
  earliest: string;
  latest: string;
  canBook: boolean;
  today: string;
  held: number;
  capacity: number;
}) {
  // One column per artist when looking at the whole team, so double-assignments are obvious.
  const columns: Column[] =
    team.length > 1
      ? [
          ...team.map((m) => ({
            key: m.id,
            date,
            label: (
              <span className="flex items-center justify-center gap-1.5 text-[13px] text-ink">
                <span className="h-2 w-2 rounded-full" style={{ background: m.color }} /> {m.name}
              </span>
            ),
            items: items.filter((i) => i.members.some((x) => x.id === m.id)),
            blocks: blocks.filter((b) => b.teamMemberId === null || b.teamMemberId === m.id),
            dimmed: blocks.some((b) => !b.startTime && (b.teamMemberId === null || b.teamMemberId === m.id)),
          })),
          ...(items.some((i) => i.members.length === 0)
            ? [{ key: 'unassigned', date, label: <span className="block text-center text-[13px] text-muted">Unassigned</span>, items: items.filter((i) => i.members.length === 0), blocks: blocks.filter((b) => b.teamMemberId === null) }]
            : []),
        ]
      : [{ key: date, date, label: <span className="block text-center text-[13px] text-ink">{formatDate(date, 'weekday')}</span>, items, blocks, dimmed: blocks.some((b) => !b.startTime) }];

  return (
    <div className="space-y-3">
      <p className={cn('text-[13px]', held >= capacity ? 'font-medium text-bad' : 'text-muted')}>
        {held >= capacity ? `Fully booked (${held} of ${capacity}).` : `${held} of ${capacity} bookings held for this day.`}
      </p>
      <TimeGrid columns={columns} earliest={earliest} latest={latest} canBook={canBook} today={today} minColWidth={columns.length > 2 ? 150 : 0} />
    </div>
  );
}

function Agenda({
  from,
  to,
  itemsOn,
  blocksOn,
  today,
}: {
  from: string;
  to: string;
  itemsOn: (d: string) => CalendarItem[];
  blocksOn: (d: string) => CalendarBlock[];
  today: string;
}) {
  const days: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) if (itemsOn(d).length || blocksOn(d).length) days.push(d);
  if (days.length === 0) return <p className="rounded-xl border border-dashed border-line-strong px-4 py-10 text-center text-sm text-muted">Nothing scheduled in the next 60 days.</p>;
  return (
    <ol className="space-y-4">
      {days.map((d) => (
        <li key={d} className="grid gap-2 sm:grid-cols-[140px_1fr]">
          <div className={cn('text-sm', d === today ? 'font-semibold text-ink' : 'text-ink-2')}>
            {formatDate(d, 'weekday')}
            <span className="block text-[13px] text-muted">{d === today ? 'Today' : formatDate(d).split(' ').slice(-1)[0]}</span>
          </div>
          <ul className="space-y-1.5">
            {blocksOn(d).map((b) => (
              <li key={b.id} className="cal-blocked rounded-md border border-line px-2 py-1 text-[13px] text-ink-2">
                Blocked{b.startTime ? ` ${formatTimeRange(b.startTime, b.endTime)}` : ' all day'} · {b.memberName ?? 'Whole studio'}
                {b.reason ? ` · ${b.reason}` : ''}
              </li>
            ))}
            {itemsOn(d).map((i) => (
              <li key={i.id}>
                <Chip item={i} />
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ol>
  );
}
