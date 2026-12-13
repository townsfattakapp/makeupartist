import Link from 'next/link';
import { Phone } from 'lucide-react';
import { requirePageUser, userCan } from '@/lib/server/auth/guard';
import { listTeam, teamWorkload, type TeamMember } from '@/lib/server/domain/team';
import { PAY_TYPES, TEAM_ROLE_TITLES } from '@/lib/constants';
import { formatDate, formatTime, money } from '@/lib/format';
import { Avatar, Badge, EmptyState, NoAccess, PageHeader } from '@/components/admin/primitives';
import { TeamMemberDialog } from './TeamMemberForm';

export const metadata = { title: 'Team' };

const DAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

export default async function TeamPage() {
  const user = await requirePageUser();
  if (!userCan(user, 'team.view')) return <NoAccess what="the team" />;
  const [team, workload] = await Promise.all([listTeam(), teamWorkload()]);
  const showPay = userCan(user, 'finance.view');
  const canManage = userCan(user, 'team.manage');
  const active = team.filter((m) => m.isActive);
  const inactive = team.filter((m) => !m.isActive);

  return (
    <>
      <PageHeader
        title="Team"
        description="Artists and assistants you assign to bookings. Their days, hours and daily limit are checked before a booking is confirmed."
        actions={canManage && <TeamMemberDialog showPay={showPay} />}
      />

      {team.length === 0 ? (
        <EmptyState title="No team members yet" description="Add yourself and anyone who works bookings with you." action={canManage ? <TeamMemberDialog showPay={showPay} /> : undefined} />
      ) : (
        <>
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {active.map((m) => (
              <MemberCard key={m.id} m={m} upcoming={workload[m.id]?.upcoming ?? 0} nextDate={workload[m.id]?.nextDate ?? null} showPay={showPay} />
            ))}
          </ul>
          {inactive.length > 0 && (
            <>
              <h2 className="mt-8 mb-3 text-[13px] font-medium tracking-wide text-muted uppercase">Inactive</h2>
              <ul className="grid gap-3 opacity-80 sm:grid-cols-2 xl:grid-cols-3">
                {inactive.map((m) => (
                  <MemberCard key={m.id} m={m} upcoming={workload[m.id]?.upcoming ?? 0} nextDate={workload[m.id]?.nextDate ?? null} showPay={showPay} />
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </>
  );
}

function MemberCard({ m, upcoming, nextDate, showPay }: { m: TeamMember; upcoming: number; nextDate: string | null; showPay: boolean }) {
  return (
    <li className="relative rounded-[var(--radius-card)] border border-line bg-surface p-4 transition-colors hover:border-line-strong">
      <div className="flex items-start gap-3">
        <Avatar name={m.name} color={m.color} size={40} />
        <div className="min-w-0 flex-1">
          <Link href={`/admin/team/${m.id}`} className="block truncate font-medium text-ink after:absolute after:inset-0">
            {m.name}
          </Link>
          <p className="text-[13px] text-muted">{TEAM_ROLE_TITLES[m.roleTitle]}</p>
        </div>
        {!m.isActive && <Badge>Inactive</Badge>}
      </div>
      <div className="mt-4 flex items-center justify-between gap-3">
        <div className="flex gap-1" aria-label="Working days">
          {DAY_LETTERS.map((d, i) => (
            <span
              key={i}
              className={`flex h-6 w-6 items-center justify-center rounded-full text-[12px] ${m.workingDays.includes(i) ? 'bg-surface-3 font-medium text-ink' : 'text-muted/60'}`}
              title={m.workingDays.includes(i) ? 'Works' : 'Off'}
            >
              {d}
            </span>
          ))}
        </div>
        <span className="tabular text-[13px] text-muted">
          {formatTime(m.workStart)}–{formatTime(m.workEnd)}
        </span>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-2 border-t border-line pt-3 text-[13px]">
        <div>
          <dt className="text-[13px] text-muted">Upcoming</dt>
          <dd className="tabular text-ink">
            {upcoming === 0 ? 'None' : `${upcoming} booking${upcoming === 1 ? '' : 's'}`}
            {nextDate && <span className="block text-[13px] text-muted">Next {formatDate(nextDate, 'weekday')}</span>}
          </dd>
        </div>
        <div>
          <dt className="text-[13px] text-muted">{showPay ? 'Pay' : 'Per day'}</dt>
          <dd className="text-ink">
            {showPay ? (
              <>
                {PAY_TYPES[m.payType]}
                {m.payType === 'COMMISSION' && m.commissionPercent !== null && <span className="block text-[13px] text-muted">{m.commissionPercent}%</span>}
                {(m.payType === 'PER_SESSION' || m.payType === 'SALARY') && m.payRate !== null && (
                  <span className="tabular block text-[13px] text-muted">{money(m.payRate)}</span>
                )}
              </>
            ) : (
              `Up to ${m.dailyCapacity}`
            )}
          </dd>
        </div>
      </dl>
      {m.phone && (
        <a href={`tel:${m.phone}`} className="relative z-10 mt-3 inline-flex items-center gap-1.5 text-[13px] text-muted hover:text-ink">
          <Phone className="h-3 w-3" /> {m.phone}
        </a>
      )}
    </li>
  );
}
