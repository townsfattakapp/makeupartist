import 'server-only';
import { exec, many, one } from '../db';
import { UserError } from '../errors';
import { audit } from '../security';
import type { SessionUser } from '../auth/session';
import type { PayType, TeamRoleTitle } from '@/lib/constants';

export interface TeamMember {
  id: string;
  name: string;
  roleTitle: TeamRoleTitle;
  phone: string | null;
  email: string | null;
  payType: PayType;
  payRate: number | null;
  commissionPercent: number | null;
  color: string;
  workingDays: number[];
  workStart: string;
  workEnd: string;
  dailyCapacity: number;
  isActive: boolean;
  notes: string | null;
  userId: string | null;
  userEmail: string | null;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function map(r: any): TeamMember {
  return {
    id: r.id,
    name: r.name,
    roleTitle: r.role_title,
    phone: r.phone,
    email: r.email,
    payType: r.pay_type,
    payRate: r.pay_rate,
    commissionPercent: r.commission_percent,
    color: r.color,
    workingDays: r.working_days,
    workStart: r.work_start.slice(0, 5),
    workEnd: r.work_end.slice(0, 5),
    dailyCapacity: r.daily_capacity,
    isActive: r.is_active,
    notes: r.notes,
    userId: r.user_id ?? null,
    userEmail: r.user_email ?? null,
  };
}

const SELECT = `SELECT t.*, u.id AS user_id, u.email AS user_email FROM team_members t LEFT JOIN users u ON u.team_member_id = t.id`;

export async function listTeam(opts: { activeOnly?: boolean } = {}): Promise<TeamMember[]> {
  const rows = await many(
    `${SELECT} WHERE t.deleted_at IS NULL ${opts.activeOnly ? 'AND t.is_active' : ''}
      ORDER BY (t.role_title = 'LEAD_ARTIST') DESC, t.is_active DESC, t.name`,
  );
  return rows.map(map);
}

export async function getTeamMember(id: string): Promise<TeamMember | null> {
  const r = await one(`${SELECT} WHERE t.id = $1 AND t.deleted_at IS NULL`, [id]);
  return r ? map(r) : null;
}

export type TeamMemberInput = Omit<TeamMember, 'id' | 'userId' | 'userEmail'>;

export async function saveTeamMember(id: string | null, m: TeamMemberInput, user: SessionUser): Promise<string> {
  if (m.workEnd <= m.workStart) throw new UserError('Working hours must end after they start.', { workEnd: 'Must be after start' });
  const values = [
    m.name, m.roleTitle, m.phone, m.email, m.payType, m.payRate, m.commissionPercent, m.color, m.workingDays, m.workStart,
    m.workEnd, m.dailyCapacity, m.isActive, m.notes,
  ];
  if (id) {
    await exec(
      `UPDATE team_members SET name=$2, role_title=$3, phone=$4, email=$5, pay_type=$6, pay_rate=$7, commission_percent=$8, color=$9,
              working_days=$10, work_start=$11, work_end=$12, daily_capacity=$13, is_active=$14, notes=$15, updated_at=now() WHERE id=$1`,
      [id, ...values],
    );
    await audit(user, 'update', 'team_member', id, `Updated team member ${m.name}`);
    return id;
  }
  const row = await one<{ id: string }>(
    `INSERT INTO team_members (name, role_title, phone, email, pay_type, pay_rate, commission_percent, color, working_days, work_start,
       work_end, daily_capacity, is_active, notes) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
    values,
  );
  await audit(user, 'create', 'team_member', row!.id, `Added team member ${m.name}`);
  return row!.id;
}

export async function archiveTeamMember(id: string, user: SessionUser): Promise<void> {
  const upcoming = await one<{ n: number }>(
    `SELECT count(*) AS n FROM booking_assignments ba JOIN bookings b ON b.id = ba.booking_id
      WHERE ba.team_member_id = $1 AND b.deleted_at IS NULL AND b.event_date >= CURRENT_DATE AND b.status NOT IN ('CANCELLED','COMPLETED')`,
    [id],
  );
  if ((upcoming?.n ?? 0) > 0) throw new UserError(`Reassign their ${upcoming!.n} upcoming booking(s) before removing this team member.`);
  await exec(`UPDATE team_members SET deleted_at = now(), is_active = false WHERE id = $1`, [id]);
  await audit(user, 'archive', 'team_member', id, 'Removed team member');
}

export interface MemberAssignment {
  bookingId: string;
  reference: string;
  title: string;
  eventDate: string;
  startTime: string | null;
  endTime: string | null;
  status: string;
  customerName: string;
  location: string | null;
  fee: number | null;
  projectId: string | null;
}

export async function listAssignments(memberId: string, opts: { from?: string; to?: string; limit?: number; newestFirst?: boolean } = {}): Promise<MemberAssignment[]> {
  const rows = await many(
    `SELECT b.id, b.reference, b.title, b.event_date, b.start_time, b.end_time, b.status, b.location, b.project_id, c.name AS customer_name, ba.fee
       FROM booking_assignments ba JOIN bookings b ON b.id = ba.booking_id JOIN customers c ON c.id = b.customer_id
      WHERE ba.team_member_id = $1 AND b.deleted_at IS NULL
        AND ($2::date IS NULL OR b.event_date >= $2) AND ($3::date IS NULL OR b.event_date <= $3)
      ORDER BY b.event_date ${opts.newestFirst ? 'DESC' : 'ASC'}, b.start_time NULLS LAST LIMIT $4`,
    [memberId, opts.from ?? null, opts.to ?? null, opts.limit ?? 200],
  );
  return rows.map((r) => ({
    bookingId: r.id,
    reference: r.reference,
    title: r.title,
    eventDate: r.event_date,
    startTime: r.start_time?.slice(0, 5) ?? null,
    endTime: r.end_time?.slice(0, 5) ?? null,
    status: r.status,
    customerName: r.customer_name,
    location: r.location,
    fee: r.fee,
    projectId: r.project_id,
  }));
}

/** Fees earned on completed/confirmed sessions vs. what was paid out (expenses linked to the member). */
export async function payoutSummary(memberId: string, from: string, to: string): Promise<{ sessions: number; feesEarned: number; paid: number }> {
  const r = await one<{ sessions: number; fees: number; paid: number }>(
    `SELECT
       (SELECT count(*) FROM booking_assignments ba JOIN bookings b ON b.id = ba.booking_id
         WHERE ba.team_member_id = $1 AND b.deleted_at IS NULL AND b.status IN ('CONFIRMED','IN_PREPARATION','IN_PROGRESS','COMPLETED','RESCHEDULED')
           AND b.event_date BETWEEN $2 AND $3) AS sessions,
       (SELECT coalesce(sum(ba.fee),0) FROM booking_assignments ba JOIN bookings b ON b.id = ba.booking_id
         WHERE ba.team_member_id = $1 AND b.deleted_at IS NULL AND b.status IN ('CONFIRMED','IN_PREPARATION','IN_PROGRESS','COMPLETED','RESCHEDULED')
           AND b.event_date BETWEEN $2 AND $3) AS fees,
       (SELECT coalesce(sum(e.amount),0) FROM expenses e WHERE e.team_member_id = $1 AND e.deleted_at IS NULL AND e.expense_date BETWEEN $2 AND $3) AS paid`,
    [memberId, from, to],
  );
  return { sessions: r?.sessions ?? 0, feesEarned: r?.fees ?? 0, paid: r?.paid ?? 0 };
}

export async function setAssignmentFee(bookingId: string, memberId: string, fee: number | null, role: string | null): Promise<void> {
  await exec(`UPDATE booking_assignments SET fee = $3, role = $4 WHERE booking_id = $1 AND team_member_id = $2`, [bookingId, memberId, fee, role]);
}

// ---- Overview & time off -------------------------------------------------------

export interface MemberWorkload {
  upcoming: number;
  nextDate: string | null;
}

/** Upcoming (not cancelled/completed) assignments per member, for the team list. */
export async function teamWorkload(): Promise<Record<string, MemberWorkload>> {
  const rows = await many<{ team_member_id: string; upcoming: number; next_date: string | null }>(
    `SELECT ba.team_member_id, count(*) AS upcoming, min(b.event_date) AS next_date
       FROM booking_assignments ba JOIN bookings b ON b.id = ba.booking_id
      WHERE b.deleted_at IS NULL AND b.event_date >= CURRENT_DATE AND b.status NOT IN ('CANCELLED','COMPLETED')
      GROUP BY ba.team_member_id`,
  );
  return Object.fromEntries(rows.map((r) => [r.team_member_id, { upcoming: r.upcoming, nextDate: r.next_date }]));
}

export interface MemberBlock {
  id: string;
  startDate: string;
  endDate: string;
  startTime: string | null;
  endTime: string | null;
  kind: string;
  reason: string | null;
}

/** Time off for one member (blocks with team_member_id set), ending on or after `from`. */
export async function listMemberBlocks(memberId: string, from: string): Promise<MemberBlock[]> {
  const rows = await many(
    `SELECT * FROM calendar_blocks WHERE team_member_id = $1 AND end_date >= $2 ORDER BY start_date, start_time NULLS FIRST LIMIT 50`,
    [memberId, from],
  );
  return rows.map((r) => ({
    id: r.id,
    startDate: r.start_date,
    endDate: r.end_date,
    startTime: r.start_time?.slice(0, 5) ?? null,
    endTime: r.end_time?.slice(0, 5) ?? null,
    kind: r.kind,
    reason: r.reason,
  }));
}
