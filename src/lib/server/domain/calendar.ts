import 'server-only';
import { exec, many, one, tx } from '../db';
import { UserError } from '../errors';
import { audit } from '../security';
import type { SessionUser } from '../auth/session';
import {
  BLOCKING_BOOKING_STATUSES,
  TENTATIVE_BOOKING_STATUSES,
  type BlockKind,
  type BookingStatus,
  type TaskType,
} from '@/lib/constants';
import { formatDate } from '@/lib/format';
import { listBookings, lockDates } from './bookings';

export type CalendarItem =
  | {
      kind: 'BOOKING';
      id: string;
      date: string;
      start: string | null;
      end: string | null;
      title: string;
      subtitle: string;
      status: BookingStatus;
      hold: 'HELD' | 'TENTATIVE' | 'REQUEST' | 'CANCELLED';
      href: string;
      members: { id: string; name: string; color: string }[];
      projectReference: string | null;
    }
  | {
      kind: 'TASK';
      id: string;
      date: string;
      start: string | null;
      end: string | null;
      title: string;
      subtitle: string;
      taskType: TaskType;
      href: string | null;
      members: { id: string; name: string; color: string }[];
    };

export interface CalendarBlock {
  id: string;
  teamMemberId: string | null;
  memberName: string | null;
  memberColor: string | null;
  startDate: string;
  endDate: string;
  startTime: string | null;
  endTime: string | null;
  kind: BlockKind;
  reason: string | null;
}

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * Everything to draw between two dates: bookings (with how strongly each holds its date),
 * consultations/trials scheduled as tasks, and blocked time.
 */
export async function calendarData(
  from: string,
  to: string,
  opts: { memberId?: string; includeCancelled?: boolean; onlyMemberId?: string } = {},
): Promise<{ items: CalendarItem[]; blocks: CalendarBlock[] }> {
  const memberId = opts.onlyMemberId ?? opts.memberId;
  const [bookings, tasks, blocks] = await Promise.all([
    listBookings({
      from,
      to,
      teamMemberId: memberId,
      status: opts.includeCancelled ? undefined : (['INQUIRY', 'CONTACTED', 'CONSULTATION_SCHEDULED', 'QUOTATION_SENT', 'AWAITING_ADVANCE', ...BLOCKING_BOOKING_STATUSES] as string[]),
      sort: 'date_asc',
      pageSize: 500,
    }),
    many(
      `SELECT t.id, t.type, t.title, t.duration_minutes, t.lead_id, t.booking_id, t.project_id, t.customer_id,
              to_char(t.due_at AT TIME ZONE current_setting('TimeZone'), 'YYYY-MM-DD') AS d,
              to_char(t.due_at AT TIME ZONE current_setting('TimeZone'), 'HH24:MI') AS tm,
              to_char((t.due_at + make_interval(mins => coalesce(t.duration_minutes, 60))) AT TIME ZONE current_setting('TimeZone'), 'HH24:MI') AS te,
              coalesce(l.name, c.name, bc.name, pc.name) AS who,
              tm.id AS member_id, tm.name AS member_name, tm.color AS member_color
         FROM tasks t
         LEFT JOIN leads l ON l.id = t.lead_id
         LEFT JOIN customers c ON c.id = t.customer_id
         LEFT JOIN bookings b ON b.id = t.booking_id
         LEFT JOIN customers bc ON bc.id = b.customer_id
         LEFT JOIN projects p ON p.id = t.project_id
         LEFT JOIN customers pc ON pc.id = p.customer_id
         LEFT JOIN team_members tm ON tm.id = t.assigned_to
        WHERE t.status = 'OPEN' AND t.type IN ('CONSULTATION','TRIAL')
          AND (t.due_at AT TIME ZONE current_setting('TimeZone'))::date BETWEEN $1 AND $2
          AND ($3::uuid IS NULL OR t.assigned_to = $3)
        ORDER BY t.due_at`,
      [from, to, memberId ?? null],
    ),
    many(
      `SELECT cb.*, tm.name AS member_name, tm.color AS member_color
         FROM calendar_blocks cb LEFT JOIN team_members tm ON tm.id = cb.team_member_id
        WHERE cb.start_date <= $2 AND cb.end_date >= $1 AND ($3::uuid IS NULL OR cb.team_member_id IS NULL OR cb.team_member_id = $3)
        ORDER BY cb.start_date, cb.start_time NULLS FIRST`,
      [from, to, memberId ?? null],
    ),
  ]);

  const items: CalendarItem[] = bookings.rows.map((b) => ({
    kind: 'BOOKING',
    id: b.id,
    date: b.eventDate,
    start: b.startTime,
    end: b.endTime,
    title: b.title,
    subtitle: [b.customerName, b.location].filter(Boolean).join(' · '),
    status: b.status,
    hold:
      b.status === 'CANCELLED'
        ? 'CANCELLED'
        : BLOCKING_BOOKING_STATUSES.includes(b.status)
          ? 'HELD'
          : TENTATIVE_BOOKING_STATUSES.includes(b.status)
            ? 'TENTATIVE'
            : 'REQUEST',
    href: `/admin/bookings/${b.id}`,
    members: b.assignees,
    projectReference: b.projectReference,
  }));
  for (const t of tasks) {
    items.push({
      kind: 'TASK',
      id: t.id,
      date: t.d,
      start: t.tm,
      end: t.te,
      title: t.title,
      subtitle: t.who ?? '',
      taskType: t.type,
      href: t.lead_id ? `/admin/leads/${t.lead_id}` : t.booking_id ? `/admin/bookings/${t.booking_id}` : t.project_id ? `/admin/projects/${t.project_id}` : t.customer_id ? `/admin/customers/${t.customer_id}` : null,
      members: t.member_id ? [{ id: t.member_id, name: t.member_name, color: t.member_color }] : [],
    });
  }
  items.sort((a, b) => a.date.localeCompare(b.date) || (a.start ?? '').localeCompare(b.start ?? ''));

  return {
    items,
    blocks: blocks.map((r: any) => ({
      id: r.id,
      teamMemberId: r.team_member_id,
      memberName: r.member_name,
      memberColor: r.member_color,
      startDate: r.start_date,
      endDate: r.end_date,
      startTime: r.start_time?.slice(0, 5) ?? null,
      endTime: r.end_time?.slice(0, 5) ?? null,
      kind: r.kind,
      reason: r.reason,
    })),
  };
}

export interface BlockInput {
  teamMemberId: string | null;
  startDate: string;
  endDate: string;
  startTime: string | null;
  endTime: string | null;
  kind: BlockKind;
  reason: string | null;
}

/**
 * Block time for the whole studio or one artist. Existing confirmed bookings are not moved;
 * they are returned so the person can decide what to do with them.
 */
export async function createBlock(input: BlockInput, user: SessionUser): Promise<{ id: string; affected: { id: string; reference: string; date: string }[] }> {
  if (input.endDate < input.startDate) throw new UserError('The end date must be on or after the start date.');
  if ((input.startTime === null) !== (input.endTime === null)) throw new UserError('Give both a start and end time, or neither for the whole day.');
  if (input.startTime && input.endTime && input.endTime <= input.startTime) throw new UserError('The end time must be after the start time.');
  return tx(async (client) => {
    // Hold the same locks bookings use, so a booking cannot be confirmed into this block concurrently.
    const dates: string[] = [];
    for (let d = input.startDate; d <= input.endDate && dates.length < 370; ) {
      dates.push(d);
      const next = new Date(`${d}T00:00:00Z`);
      next.setUTCDate(next.getUTCDate() + 1);
      d = next.toISOString().slice(0, 10);
    }
    await lockDates(dates, client);
    const row = await one<{ id: string }>(
      `INSERT INTO calendar_blocks (team_member_id, start_date, end_date, start_time, end_time, kind, reason, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [input.teamMemberId, input.startDate, input.endDate, input.startTime, input.endTime, input.kind, input.reason, user.id],
      client,
    );
    const affected = await many<{ id: string; reference: string; event_date: string }>(
      `SELECT DISTINCT b.id, b.reference, b.event_date FROM bookings b
         LEFT JOIN booking_assignments ba ON ba.booking_id = b.id
        WHERE b.deleted_at IS NULL AND b.status = ANY($1::text[]) AND b.event_date BETWEEN $2 AND $3
          AND ($4::uuid IS NULL OR ba.team_member_id = $4)
          AND ($5::time IS NULL OR b.start_time IS NULL OR (b.start_time < $6::time AND coalesce(b.end_time, b.start_time) > $5::time))
        ORDER BY b.event_date`,
      [BLOCKING_BOOKING_STATUSES, input.startDate, input.endDate, input.teamMemberId, input.startTime, input.endTime],
      client,
    );
    await audit(
      user,
      'create',
      'calendar_block',
      row!.id,
      `Blocked ${input.startDate === input.endDate ? formatDate(input.startDate) : `${formatDate(input.startDate)} – ${formatDate(input.endDate)}`}${input.teamMemberId ? ' for one artist' : ' for the studio'}`,
      null,
      client,
    );
    return { id: row!.id, affected: affected.map((a) => ({ id: a.id, reference: a.reference, date: a.event_date })) };
  });
}

export async function deleteBlock(id: string, user: SessionUser): Promise<void> {
  const n = await exec(`DELETE FROM calendar_blocks WHERE id = $1`, [id]);
  if (!n) throw new UserError('That block no longer exists.');
  await audit(user, 'delete', 'calendar_block', id, 'Removed blocked time');
}
