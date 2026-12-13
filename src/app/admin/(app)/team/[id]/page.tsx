import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Mail, Phone } from 'lucide-react';
import { requirePageUser, userCan } from '@/lib/server/auth/guard';
import { getTeamMember, listAssignments, listMemberBlocks, payoutSummary } from '@/lib/server/domain/team';
import { BLOCK_KINDS, BOOKING_STATUS_LABELS, BOOKING_STATUS_TONES, PAY_TYPES, TEAM_ROLE_TITLES, type BlockKind, type BookingStatus } from '@/lib/constants';
import { addDays, addMonths, formatDate, formatTime, formatTimeRange, money, roundMoney, todayISO } from '@/lib/format';
import { cn } from '@/lib/cn';
import { Avatar, Badge, KeyValue, LinkButton, NoAccess, PageHeader, Panel, Stat, Table, Td, Th } from '@/components/admin/primitives';
import { TeamMemberDialog } from '../TeamMemberForm';
import { ArchiveMember, RecordPayout } from './MemberActions';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const isDate = (v?: string) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const m = /^[0-9a-f-]{36}$/i.test(id) ? await getTeamMember(id) : null;
  return { title: m?.name ?? 'Team member' };
}

export default async function TeamMemberPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requirePageUser();
  if (!userCan(user, 'team.view')) return <NoAccess what="the team" />;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const m = await getTeamMember(id);
  if (!m) notFound();

  const sp = await searchParams;
  const today = todayISO();
  const monthStart = `${today.slice(0, 7)}-01`;
  const monthEnd = addDays(addMonths(monthStart, 1), -1);
  const from = isDate(sp.from) ? sp.from! : monthStart;
  const to = isDate(sp.to) && sp.to! >= from ? sp.to! : isDate(sp.from) ? addDays(addMonths(from, 1), -1) : monthEnd;

  const showMoney = userCan(user, 'finance.view');
  const canManage = userCan(user, 'team.manage');
  const seesBookings = userCan(user, 'bookings.view') || user.teamMemberId === m.id;

  const [upcoming, past, blocks, payout] = await Promise.all([
    seesBookings ? listAssignments(m.id, { from: today, limit: 50 }) : Promise.resolve([]),
    seesBookings ? listAssignments(m.id, { from, to, limit: 200, newestFirst: true }) : Promise.resolve([]),
    listMemberBlocks(m.id, today),
    showMoney ? payoutSummary(m.id, from, to) : Promise.resolve(null),
  ]);
  const outstanding = payout ? roundMoney(payout.feesEarned - payout.paid) : 0;
  const upcomingLive = upcoming.filter((a) => a.status !== 'CANCELLED' && a.status !== 'COMPLETED');

  const presets = [
    { label: 'This month', from: monthStart, to: monthEnd },
    { label: 'Last month', from: addMonths(monthStart, -1), to: addDays(monthStart, -1) },
    { label: 'This year', from: `${today.slice(0, 4)}-01-01`, to: `${today.slice(0, 4)}-12-31` },
  ];
  const defaultCategory = m.payType === 'SALARY' ? 'STAFF_SALARIES' : m.roleTitle === 'ASSISTANT' ? 'ASSISTANT_PAYMENTS' : 'FREELANCE_ARTISTS';

  return (
    <>
      <PageHeader
        back={{ href: '/admin/team', label: 'Team' }}
        title={
          <span className="flex items-center gap-3">
            <Avatar name={m.name} color={m.color} size={36} /> {m.name}
          </span>
        }
        meta={
          <>
            <span className="text-[13px] text-muted">{TEAM_ROLE_TITLES[m.roleTitle]}</span>
            {!m.isActive && <Badge>Inactive</Badge>}
          </>
        }
        actions={
          canManage && (
            <>
              <TeamMemberDialog showPay={showMoney} member={m} />
              <ArchiveMember id={m.id} name={m.name} />
            </>
          )
        }
      />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(300px,360px)]">
        <div className="min-w-0 space-y-5">
          {seesBookings && (
            <Panel title="Upcoming bookings" description={upcomingLive.length ? `${upcomingLive.length} scheduled` : undefined}>
              {upcomingLive.length === 0 ? (
                <p className="text-sm text-muted">Nothing scheduled.</p>
              ) : (
                <ul className="divide-y divide-line">
                  {upcomingLive.map((a) => (
                    <li key={a.bookingId}>
                      <Link href={`/admin/bookings/${a.bookingId}`} className="flex items-start justify-between gap-3 py-2.5 hover:bg-surface-2/40">
                        <div className="min-w-0">
                          <p className={cn('text-[13px]', a.eventDate === today ? 'font-medium text-accent-ink' : 'text-muted')}>
                            {a.eventDate === today ? 'Today' : formatDate(a.eventDate, 'weekday')} · {formatTimeRange(a.startTime, a.endTime)}
                          </p>
                          <p className="truncate text-sm font-medium text-ink">{a.customerName}</p>
                          <p className="truncate text-[13px] text-muted">
                            {a.title}
                            {a.location ? ` · ${a.location}` : ''}
                          </p>
                        </div>
                        <Badge tone={BOOKING_STATUS_TONES[a.status as BookingStatus]}>{BOOKING_STATUS_LABELS[a.status as BookingStatus]}</Badge>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          )}

          {(showMoney || seesBookings) && (
            <Panel
              title={showMoney ? 'Work and payouts' : 'Bookings in period'}
              description={`${formatDate(from)} – ${formatDate(to)}`}
              actions={showMoney && userCan(user, 'expenses.manage') ? <RecordPayout member={{ id: m.id, name: m.name }} defaultCategory={defaultCategory} outstanding={Math.max(0, outstanding)} today={today} /> : undefined}
            >
              <form className="mb-4 flex flex-wrap items-end gap-2" action={`/admin/team/${m.id}`}>
                {presets.map((p) => (
                  <Link
                    key={p.label}
                    href={`/admin/team/${m.id}?from=${p.from}&to=${p.to}`}
                    className={cn(
                      'rounded-full border px-3 py-1 text-[13px]',
                      p.from === from && p.to === to ? 'border-ink bg-ink text-bg' : 'border-line text-muted hover:border-line-strong hover:text-ink',
                    )}
                  >
                    {p.label}
                  </Link>
                ))}
                <span className="flex w-full items-center gap-1.5 sm:ml-auto sm:w-auto">
                  <input type="date" name="from" defaultValue={from} aria-label="From" className="h-8 min-w-0 flex-1 rounded-lg border border-line bg-surface px-2 text-[13px] sm:flex-none" />
                  <span className="text-muted">–</span>
                  <input type="date" name="to" defaultValue={to} aria-label="To" className="h-8 min-w-0 flex-1 rounded-lg border border-line bg-surface px-2 text-[13px] sm:flex-none" />
                  <button className="h-8 shrink-0 rounded-lg border border-line px-3 text-[13px] hover:bg-surface-2">Show</button>
                </span>
              </form>

              {payout && (
                <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <Stat label="Sessions" value={payout.sessions} hint="Confirmed or completed" />
                  <Stat label="Fees earned" value={money(payout.feesEarned)} />
                  <Stat label="Paid" value={money(payout.paid)} hint="Expenses linked to them" />
                  <Stat label={outstanding < 0 ? 'Paid ahead' : 'Still to pay'} value={money(Math.abs(outstanding))} tone={outstanding > 0 ? 'warning' : 'default'} />
                </div>
              )}

              {!seesBookings ? null : past.length === 0 ? (
                <p className="text-sm text-muted">No bookings in this period.</p>
              ) : (
                <>
                  <div className="hidden sm:block">
                    <Table className="border-0">
                      <thead>
                        <tr>
                          <Th>Date</Th>
                          <Th>Booking</Th>
                          <Th>Status</Th>
                          {showMoney && <Th align="right">Fee</Th>}
                        </tr>
                      </thead>
                      <tbody>
                        {past.map((a) => (
                          <tr key={a.bookingId} className={a.status === 'CANCELLED' ? 'text-muted' : undefined}>
                            <Td className="whitespace-nowrap">{formatDate(a.eventDate)}</Td>
                            <Td>
                              <Link href={`/admin/bookings/${a.bookingId}`} className="hover:underline">
                                {a.customerName}
                              </Link>
                              <span className="block text-[13px] text-muted">
                                {a.title} · {a.reference}
                              </span>
                            </Td>
                            <Td>
                              <Badge tone={BOOKING_STATUS_TONES[a.status as BookingStatus]}>{BOOKING_STATUS_LABELS[a.status as BookingStatus]}</Badge>
                            </Td>
                            {showMoney && <Td align="right">{a.fee !== null ? money(a.fee) : <span className="text-muted">—</span>}</Td>}
                          </tr>
                        ))}
                      </tbody>
                    </Table>
                  </div>
                  <ul className="divide-y divide-line sm:hidden">
                    {past.map((a) => (
                      <li key={a.bookingId}>
                        <Link href={`/admin/bookings/${a.bookingId}`} className="flex items-start justify-between gap-3 py-2.5">
                          <div className="min-w-0">
                            <p className="text-[13px] text-muted">{formatDate(a.eventDate)}</p>
                            <p className="truncate text-sm text-ink">{a.customerName}</p>
                            <p className="truncate text-[13px] text-muted">{a.title}</p>
                          </div>
                          <div className="flex shrink-0 flex-col items-end gap-1">
                            <Badge tone={BOOKING_STATUS_TONES[a.status as BookingStatus]}>{BOOKING_STATUS_LABELS[a.status as BookingStatus]}</Badge>
                            {showMoney && a.fee !== null && <span className="tabular text-[13px]">{money(a.fee)}</span>}
                          </div>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {showMoney && <p className="mt-3 text-[13px] text-muted">Fees are set per booking on the booking page. Payouts are recorded as expenses, so they are counted once, in Finance.</p>}
            </Panel>
          )}
        </div>

        <div className="min-w-0 space-y-5">
          <Panel title="Details">
            <ul className="mb-4 space-y-2 text-sm">
              {m.phone && (
                <li className="flex items-center gap-2">
                  <Phone className="h-3.5 w-3.5 text-muted" />
                  <a href={`tel:${m.phone}`} className="hover:underline">
                    {m.phone}
                  </a>
                </li>
              )}
              {m.email && (
                <li className="flex items-center gap-2">
                  <Mail className="h-3.5 w-3.5 text-muted" />
                  <a href={`mailto:${m.email}`} className="truncate hover:underline">
                    {m.email}
                  </a>
                </li>
              )}
            </ul>
            <KeyValue
              className="sm:grid-cols-1"
              items={[
                { label: 'Works', value: m.workingDays.length === 7 ? 'Every day' : m.workingDays.map((d) => DAYS[d]).join(', ') },
                { label: 'Hours', value: `${formatTime(m.workStart)} – ${formatTime(m.workEnd)}` },
                { label: 'Bookings per day', value: `Up to ${m.dailyCapacity}` },
                ...(showMoney
                  ? [
                      {
                        label: 'Pay',
                        value: `${PAY_TYPES[m.payType]}${m.payType === 'COMMISSION' && m.commissionPercent !== null ? ` · ${m.commissionPercent}%` : ''}${
                          (m.payType === 'PER_SESSION' || m.payType === 'SALARY') && m.payRate !== null ? ` · ${money(m.payRate)}` : ''
                        }`,
                      },
                    ]
                  : []),
                { label: 'Admin login', value: m.userEmail ? `Signs in as ${m.userEmail}` : 'No login linked' },
                ...(m.notes ? [{ label: 'Notes', value: <span className="whitespace-pre-line">{m.notes}</span> }] : []),
              ]}
            />
          </Panel>

          <Panel
            title="Time off"
            actions={userCan(user, 'calendar.manage') ? <LinkButton size="sm" href={`/admin/calendar?block=1&member=${m.id}`}>Add time off</LinkButton> : undefined}
          >
            {blocks.length === 0 ? (
              <p className="text-sm text-muted">No time off coming up.</p>
            ) : (
              <ul className="space-y-2.5">
                {blocks.map((b) => (
                  <li key={b.id} className="text-sm">
                    <p className="text-ink">
                      {b.startDate === b.endDate ? formatDate(b.startDate, 'weekday') : `${formatDate(b.startDate, 'weekday')} – ${formatDate(b.endDate, 'weekday')}`}
                      {b.startTime && <span className="text-muted"> · {formatTimeRange(b.startTime, b.endTime)}</span>}
                    </p>
                    <p className="text-[13px] text-muted">
                      {BLOCK_KINDS[b.kind as BlockKind] ?? b.kind}
                      {b.reason ? ` · ${b.reason}` : ''}
                    </p>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-3 text-[13px] text-muted">Time off blocks new bookings for {m.name.split(' ')[0]} on those dates.</p>
          </Panel>
        </div>
      </div>
    </>
  );
}
