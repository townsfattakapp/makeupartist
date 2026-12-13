import Link from 'next/link';
import { AlertTriangle, ArrowRight, CalendarDays, Clock, Plus } from 'lucide-react';
import { requirePageUser, userCan } from '@/lib/server/auth/guard';
import { calendarData, type CalendarItem } from '@/lib/server/domain/calendar';
import { listTasks } from '@/lib/server/domain/tasks';
import { leadPipelineCounts, listLeads } from '@/lib/server/domain/leads';
import { financeSummary, leadConversion, receivableTotals, timeSeries } from '@/lib/server/domain/reports';
import { listBookings } from '@/lib/server/domain/bookings';
import { inventorySummary } from '@/lib/server/domain/inventory';
import { getSettings } from '@/lib/server/domain/settings';
import { messageCounts } from '@/lib/server/whatsapp/inbox';
import { catchUpMessages } from '@/lib/server/whatsapp/catch-up';
import { BOOKING_STATUS_LABELS, BOOKING_STATUS_TONES, LEAD_STATUS_LABELS, OPEN_LEAD_STATUSES, TASK_TYPES } from '@/lib/constants';
import { addDays, addMonths, formatDate, formatTime, formatTimeRange, money, monthLabel, relativeTime, STUDIO_TIMEZONE, todayISO } from '@/lib/format';
import { cn } from '@/lib/cn';
import { Badge, EmptyState, LinkButton, NoAccess, PageHeader, Panel, Stat } from '@/components/admin/primitives';
import { BarList, ColumnChart, Sparkline } from '@/components/admin/charts';
import { SERIES } from '@/components/admin/chart-series';

export const metadata = { title: 'Today' };

function greeting(): string {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: STUDIO_TIMEZONE }).format(new Date()));
  return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
}

export default async function TodayPage() {
  const user = await requirePageUser();
  if (!userCan(user, 'dashboard.view')) return <NoAccess what="the overview" />;

  const today = todayISO();
  const seeAllBookings = userCan(user, 'bookings.view');
  const onlyMemberId = seeAllBookings ? undefined : (user.teamMemberId ?? '00000000-0000-0000-0000-000000000000');
  const canLeads = userCan(user, 'leads.view');
  const canFinance = userCan(user, 'finance.view');
  const canInventory = userCan(user, 'inventory.view');
  const canBook = userCan(user, 'bookings.edit');
  const canMessage = userCan(user, 'messages.send');
  if (canMessage) await catchUpMessages();

  const monthStart = `${today.slice(0, 7)}-01`;
  const monthEnd = addDays(addMonths(monthStart, 1), -1);
  const chartFrom = addMonths(monthStart, -5);

  const [settings, schedule, tasks, leadCounts, newLeads, overdueLeads, conversion, awaiting, requestsSoon, finance, trend, receivables, stock, messages] =
    await Promise.all([
      getSettings(),
      calendarData(today, addDays(today, 7), { onlyMemberId }),
      listTasks({ status: 'OPEN', to: today, limit: 100 }),
      canLeads ? leadPipelineCounts() : null,
      canLeads ? listLeads({ status: ['NEW'], sort: 'created_desc', pageSize: 5 }) : null,
      canLeads ? listLeads({ status: OPEN_LEAD_STATUSES, followUp: 'overdue', pageSize: 1 }) : null,
      canLeads ? leadConversion(addDays(today, -89), today) : null,
      seeAllBookings ? listBookings({ status: ['AWAITING_ADVANCE'], from: today, pageSize: 1 }) : null,
      seeAllBookings
        ? listBookings({ status: ['INQUIRY', 'CONTACTED', 'CONSULTATION_SCHEDULED', 'QUOTATION_SENT'], from: today, to: addDays(today, 30), pageSize: 1 })
        : null,
      canFinance ? financeSummary(monthStart, monthEnd) : null,
      canFinance ? timeSeries(chartFrom, monthEnd, 'month') : null,
      canFinance ? receivableTotals() : null,
      canInventory ? inventorySummary() : null,
      canMessage ? messageCounts() : null,
    ]);

  // Artists and others without lead access only see tasks assigned to them.
  const myTasks = canLeads ? tasks : tasks.filter((t) => t.assignedTo && t.assignedTo === user.teamMemberId);
  const overdueTasks = myTasks.filter((t) => t.dueAt.slice(0, 10) < today || new Date(t.dueAt) < new Date());

  const todays = schedule.items.filter((i) => i.date === today && (i.kind === 'TASK' || i.hold !== 'CANCELLED'));
  const upcoming = schedule.items.filter((i) => i.date > today && (i.kind === 'TASK' || i.hold === 'HELD' || i.hold === 'TENTATIVE'));
  const blockedToday = schedule.blocks.filter((b) => b.startDate <= today && b.endDate >= today);
  const heldToday = todays.filter((i) => i.kind === 'BOOKING' && i.hold === 'HELD').length;

  const attention = [
    messages && messages.ready > 0 && { href: '/admin/messages?tab=ready', text: `${messages.ready} WhatsApp message${messages.ready === 1 ? '' : 's'} ready to send`, tone: 'warning' as const },
    messages && messages.unread > 0 && { href: '/admin/messages?tab=inbox', text: `${messages.unread} unread WhatsApp conversation${messages.unread === 1 ? '' : 's'}`, tone: 'warning' as const },
    overdueLeads && overdueLeads.total > 0 && { href: '/admin/leads?view=list&follow=overdue', text: `${overdueLeads.total} overdue lead follow-up${overdueLeads.total === 1 ? '' : 's'}`, tone: 'danger' as const },
    leadCounts && leadCounts.NEW > 0 && { href: '/admin/leads?view=list&status=NEW', text: `${leadCounts.NEW} new enquir${leadCounts.NEW === 1 ? 'y' : 'ies'} not yet contacted`, tone: 'warning' as const },
    awaiting && awaiting.total > 0 && { href: '/admin/bookings?view=unconfirmed&status=AWAITING_ADVANCE', text: `${awaiting.total} booking${awaiting.total === 1 ? '' : 's'} awaiting advance (date not held yet)`, tone: 'warning' as const },
    requestsSoon && requestsSoon.total > 0 && { href: `/admin/bookings?view=unconfirmed&to=${addDays(today, 30)}`, text: `${requestsSoon.total} unconfirmed request${requestsSoon.total === 1 ? '' : 's'} for the next 30 days`, tone: 'warning' as const },
    receivables && receivables.pastCount > 0 && { href: '/admin/finance/receivables', text: `${receivables.pastCount} finished event${receivables.pastCount === 1 ? '' : 's'} with ${money(receivables.pastTotal)} still due`, tone: 'danger' as const },
    receivables && receivables.cancellationCount > 0 && { href: '/admin/finance/receivables', text: `${receivables.cancellationCount} cancellation charge${receivables.cancellationCount === 1 ? '' : 's'} with ${money(receivables.cancellationTotal)} unpaid`, tone: 'warning' as const },
    stock && stock.lowStock > 0 && { href: '/admin/inventory?view=low', text: `${stock.lowStock} product${stock.lowStock === 1 ? '' : 's'} low on stock`, tone: 'warning' as const },
    stock && stock.expired > 0 && { href: '/admin/inventory?view=expiring', text: `${stock.expired} product${stock.expired === 1 ? '' : 's'} past expiry`, tone: 'danger' as const },
  ].filter(Boolean) as { href: string; text: string; tone: 'danger' | 'warning' }[];

  const firstName = user.name.split(' ')[0];
  const cashTrend = trend?.map((r) => r.cashIn) ?? [];

  return (
    <>
      <PageHeader
        title={`${greeting()}, ${firstName}`}
        description={formatDate(today, 'long')}
        actions={
          <>
            {canLeads && userCan(user, 'leads.edit') && <LinkButton href="/admin/leads/new">New lead</LinkButton>}
            {canBook && (
              <LinkButton href="/admin/bookings/new" variant="primary">
                <Plus className="h-4 w-4" /> New booking
              </LinkButton>
            )}
          </>
        }
      />

      {attention.length > 0 && (
        <ul className="mb-5 flex flex-wrap gap-2" aria-label="Needs attention">
          {attention.map((a) => (
            <li key={a.href + a.text}>
              <Link
                href={a.href}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] hover:brightness-95',
                  a.tone === 'danger' ? 'border-bad/30 bg-bad-bg text-bad' : 'border-warn/30 bg-warn-bg text-warn',
                )}
              >
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
                {a.text}
                <ArrowRight className="h-3.5 w-3.5" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <Panel
            title="Today"
            description={
              seeAllBookings
                ? `${heldToday} of ${settings.dailyCapacity} bookings held${blockedToday.length ? ' · some time is blocked' : ''}`
                : 'Your assignments for today'
            }
            actions={
              <Link href={`/admin/calendar?view=day&date=${today}`} className="text-[13px] text-accent-ink hover:underline">
                Open day
              </Link>
            }
            bodyClassName="p-0 sm:p-0"
          >
            {blockedToday.map((b) => (
              <p key={b.id} className="cal-blocked border-b border-line px-4 py-2 text-[13px] text-ink-2 sm:px-5">
                Blocked {b.startTime ? formatTimeRange(b.startTime, b.endTime) : 'all day'} · {b.memberName ?? 'Whole studio'}
                {b.reason ? ` · ${b.reason}` : ''}
              </p>
            ))}
            {todays.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-muted sm:px-5">Nothing scheduled today.</p>
            ) : (
              <ul className="divide-y divide-line">
                {todays.map((i) => (
                  <ScheduleRow key={i.id} item={i} />
                ))}
              </ul>
            )}
          </Panel>

          <Panel
            title="Next 7 days"
            actions={
              <Link href={`/admin/calendar?view=week&date=${addDays(today, 1)}`} className="text-[13px] text-accent-ink hover:underline">
                Calendar
              </Link>
            }
            bodyClassName="p-0 sm:p-0"
          >
            {upcoming.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-muted sm:px-5">No confirmed work, holds or appointments in the next week.</p>
            ) : (
              <ul className="divide-y divide-line">
                {upcoming.slice(0, 12).map((i) => (
                  <ScheduleRow key={i.id} item={i} showDate />
                ))}
              </ul>
            )}
          </Panel>
        </div>

        <div className="space-y-5">
          <Panel
            title="Follow-ups and tasks"
            description={overdueTasks.length ? `${overdueTasks.length} overdue` : myTasks.length ? 'Due today' : undefined}
            bodyClassName="p-0 sm:p-0"
          >
            {myTasks.length === 0 ? (
              <p className="px-4 py-6 text-center text-sm text-muted sm:px-5">Nothing due. Nice.</p>
            ) : (
              <ul className="divide-y divide-line">
                {myTasks.slice(0, 8).map((t) => {
                  const overdue = new Date(t.dueAt) < new Date();
                  const href = t.leadId ? `/admin/leads/${t.leadId}` : t.bookingId ? `/admin/bookings/${t.bookingId}` : t.projectId ? `/admin/projects/${t.projectId}` : t.customerId ? `/admin/customers/${t.customerId}` : null;
                  const body = (
                    <>
                      <span className="block truncate text-sm font-medium text-ink">{t.title}</span>
                      <span className="block truncate text-[13px] text-muted">
                        {TASK_TYPES[t.type]}
                        {t.contextName ? ` · ${t.contextName}` : ''}
                        {' · '}
                        <span className={overdue ? 'font-medium text-bad' : undefined}>
                          {t.dueAt.slice(0, 10) === today ? formatTime(new Date(t.dueAt).toLocaleTimeString('en-GB', { timeZone: STUDIO_TIMEZONE, hour: '2-digit', minute: '2-digit' })) : relativeTime(t.dueAt)}
                          {overdue ? ' (overdue)' : ''}
                        </span>
                      </span>
                    </>
                  );
                  return (
                    <li key={t.id}>
                      {href ? (
                        <Link href={href} className="block px-4 py-2.5 hover:bg-surface-2/60 sm:px-5">
                          {body}
                        </Link>
                      ) : (
                        <div className="px-4 py-2.5 sm:px-5">{body}</div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            {myTasks.length > 8 && <p className="border-t border-line px-4 py-2 text-[13px] text-muted sm:px-5">and {myTasks.length - 8} more</p>}
          </Panel>

          {newLeads && (
            <Panel
              title="New enquiries"
              actions={
                <Link href="/admin/leads" className="text-[13px] text-accent-ink hover:underline">
                  Pipeline
                </Link>
              }
              bodyClassName="p-0 sm:p-0"
            >
              {newLeads.rows.length === 0 ? (
                <p className="px-4 py-6 text-center text-sm text-muted sm:px-5">No new enquiries waiting.</p>
              ) : (
                <ul className="divide-y divide-line">
                  {newLeads.rows.map((l) => (
                    <li key={l.id}>
                      <Link href={`/admin/leads/${l.id}`} className="block px-4 py-2.5 hover:bg-surface-2/60 sm:px-5">
                        <span className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-medium text-ink">{l.name}</span>
                          <span className="shrink-0 text-[13px] text-muted">{relativeTime(l.createdAt)}</span>
                        </span>
                        <span className="block truncate text-[13px] text-muted">
                          {[l.serviceTitle ?? l.eventType, l.eventDate ? formatDate(l.eventDate) : null].filter(Boolean).join(' · ') || 'No details yet'}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          )}
        </div>
      </div>

      {finance && trend && (
        <section className="mt-8" aria-labelledby="money-heading">
          <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 id="money-heading" className="text-base font-semibold text-ink">
                {monthLabel(today)}
              </h2>
              <p className="text-[13px] text-muted">Cash is counted when it is received. Booked value is the price of confirmed events this month, paid or not.</p>
            </div>
            <Link href="/admin/finance" className="text-[13px] text-accent-ink hover:underline">
              Finance
            </Link>
          </div>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat
              label="Cash received"
              value={money(finance.cashIn)}
              hint={
                <span className="flex items-center justify-between gap-2">
                  <span>
                    {finance.paymentCount} payment{finance.paymentCount === 1 ? '' : 's'}
                    {finance.refunds ? `, ${money(finance.refunds)} refunded` : ''}
                  </span>
                  {cashTrend.some((v) => v > 0) && <Sparkline values={cashTrend} slot={SERIES.cash.slot} width={64} height={20} label="Cash received, last 6 months" />}
                </span>
              }
              href="/admin/finance/payments"
            />
            <Stat label="Expenses" value={money(finance.expenses)} hint={`${finance.expenseCount} recorded`} href="/admin/finance/expenses" />
            <Stat
              label="Cash after expenses"
              value={finance.net < 0 ? `−${money(-finance.net)}` : money(finance.net)}
              tone={finance.net < 0 ? 'danger' : 'default'}
              hint="Cash received minus expenses"
              href="/admin/finance"
            />
            <Stat
              label="Booked value"
              value={money(finance.bookedValue)}
              hint={`${finance.bookedCount} confirmed event${finance.bookedCount === 1 ? '' : 's'} this month`}
              href={`/admin/bookings?view=all&from=${monthStart}&to=${monthEnd}`}
            />
          </div>
          <div className="mt-3 grid gap-5 lg:grid-cols-3">
            <div className="rounded-[var(--radius-card)] border border-line bg-surface p-4 sm:p-5 lg:col-span-2">
              <ColumnChart
                title="Cash received and expenses"
                description="Last 6 months"
                data={trend.map((r) => ({ label: r.label, cashIn: r.cashIn, expenses: r.expenses }))}
                series={[SERIES.cash, SERIES.expenses]}
                format="money"
                height={200}
              />
            </div>
            <div className="rounded-[var(--radius-card)] border border-line bg-surface p-4 sm:p-5">
              <h3 className="text-[15px] font-semibold text-ink">Balance still due</h3>
              <p className="mt-0.5 text-[13px] text-muted">Agreed amounts not yet received: confirmed work, cancellation charges and course fees.</p>
              <p className="mt-3 text-[28px] font-semibold tracking-tight text-ink">{money(finance.outstanding)}</p>
              <p className="text-[13px] text-muted">
                {finance.outstandingCount} to follow up
                {receivables && receivables.pastCount > 0 ? (
                  <>
                    {' · '}
                    <span className="font-medium text-bad">{money(receivables.pastTotal)} for events already done</span>
                  </>
                ) : null}
              </p>
              <LinkButton href="/admin/finance/receivables" size="sm" className="mt-4">
                See who owes
              </LinkButton>
            </div>
          </div>
        </section>
      )}

      {leadCounts && conversion && (
        <section className="mt-8 grid gap-5 lg:grid-cols-3" aria-label="Enquiries">
          <div className="rounded-[var(--radius-card)] border border-line bg-surface p-4 sm:p-5 lg:col-span-2">
            <BarList
              title="Open enquiries by stage"
              data={OPEN_LEAD_STATUSES.filter((s) => (leadCounts[s] ?? 0) > 0).map((s) => ({ label: LEAD_STATUS_LABELS[s], value: leadCounts[s], href: `/admin/leads?view=list&status=${s}` }))}
              format="number"
              emptyText="No open enquiries."
            />
          </div>
          <div className="rounded-[var(--radius-card)] border border-line bg-surface p-4 sm:p-5">
            <h3 className="text-[15px] font-semibold text-ink">Last 90 days</h3>
            <p className="mt-0.5 text-[13px] text-muted">Enquiries received and what happened to them.</p>
            <p className="mt-3 text-[28px] font-semibold tracking-tight text-ink">{conversion.rate === null ? '–' : `${Math.round(conversion.rate * 100)}%`}</p>
            <p className="text-[13px] text-muted">
              {conversion.rate === null ? 'No enquiries closed yet' : 'of closed enquiries became bookings'}
            </p>
            <dl className="mt-4 grid grid-cols-3 gap-2 text-center">
              {[
                ['Received', conversion.created],
                ['Won', conversion.converted],
                ['Lost', conversion.lost],
              ].map(([k, v]) => (
                <div key={k} className="rounded-lg bg-surface-2/60 py-2">
                  <dt className="text-[12px] text-muted">{k}</dt>
                  <dd className="text-base font-semibold text-ink">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>
      )}

      {!seeAllBookings && todays.length === 0 && upcoming.length === 0 && myTasks.length === 0 && (
        <EmptyState
          className="mt-6"
          title="You're all clear"
          description="Nothing is assigned to you this week. New assignments will appear here and on the calendar."
          action={
            <LinkButton href="/admin/calendar">
              <CalendarDays className="h-4 w-4" /> Open calendar
            </LinkButton>
          }
        />
      )}
    </>
  );
}

function ScheduleRow({ item, showDate }: { item: CalendarItem; showDate?: boolean }) {
  const tentative = item.kind === 'BOOKING' && item.hold !== 'HELD';
  const body = (
    <div className="flex gap-3">
      <div className="w-16 shrink-0 text-[13px] text-ink-2 sm:w-20">
        {showDate && <span className="block text-[13px] font-medium text-ink">{formatDate(item.date, 'weekday').split(',')[0]}</span>}
        <span className="tabular">{item.start ? formatTime(item.start) : 'All day'}</span>
      </div>
      <span className="mt-1 h-auto w-[3px] shrink-0 rounded-full" style={{ background: item.kind === 'TASK' ? 'var(--info)' : tentative ? 'var(--line-strong)' : (item.members[0]?.color ?? '#8a7f75') }} aria-hidden />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="truncate text-sm font-medium text-ink">{item.title}</span>
          {item.kind === 'TASK' ? (
            <Badge tone="info">{TASK_TYPES[item.taskType]}</Badge>
          ) : (
            <Badge tone={BOOKING_STATUS_TONES[item.status]}>{item.hold === 'TENTATIVE' ? 'Awaiting advance' : BOOKING_STATUS_LABELS[item.status]}</Badge>
          )}
        </div>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-[13px] text-muted">
          {item.subtitle && <span className="truncate">{item.subtitle}</span>}
          {item.end && item.start && (
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3 w-3" aria-hidden /> until {formatTime(item.end)}
            </span>
          )}
          {item.members.length > 0 && <span className="truncate">{item.members.map((m) => m.name).join(', ')}</span>}
        </p>
      </div>
    </div>
  );
  return (
    <li>
      {item.href ? (
        <Link href={item.href} className="block px-4 py-3 hover:bg-surface-2/60 sm:px-5">
          {body}
        </Link>
      ) : (
        <div className="px-4 py-3 sm:px-5">{body}</div>
      )}
    </li>
  );
}
