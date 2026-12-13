import 'server-only';
import { exec, many, one } from '../db';
import { enqueueClientMessage } from '../domain/outbox';
import { notifyStaff } from '../domain/notifications';
import { loadPolicies } from '../domain/settings';
import { formatDate } from '@/lib/format';
import type { BookingStatus } from '@/lib/constants';
import { dispatchOutbox } from './dispatch';
import { logIntegrationEvent } from './events';

// Timed client messages. Runs whenever the team opens the admin (catch-up.ts: free, at most every
// 10 minutes) and, optionally, every 15 minutes from a scheduled job (/api/cron/messages). Each
// run enqueues what has become due since the last one; dedupe keys make repeated runs harmless,
// and the dispatcher re-checks every message just before it goes out. Dates follow the studio's
// time zone (the database session runs in it).

const ACTIVE: BookingStatus[] = ['CONFIRMED', 'IN_PREPARATION', 'RESCHEDULED'];
/** Default offsets (hours) when an automation has none. */
export const DEFAULT_OFFSETS = { EVENT_REMINDER: -24, ADVANCE_REMINDER: 24, THANK_YOU: 24, BALANCE_REMINDER: -24 } as const;
/** Allowed offset ranges (hours), enforced when the automation is saved. */
export const OFFSET_RANGES = {
  EVENT_REMINDER: { min: -168, max: -1 },
  ADVANCE_REMINDER: { min: 1, max: 168 },
  THANK_YOU: { min: 1, max: 336 },
  BALANCE_REMINDER: { min: -168, max: 0 },
} as const;
/** Thank-you messages are only sent for appointments in the last week, never for old history. */
const THANK_YOU_LOOKBACK_DAYS = 7;

export interface ScheduleResult {
  eventReminders: number;
  balanceReminders: number;
  advanceReminders: number;
  thankYous: number;
  expiredHolds: number;
}

export async function scheduleTimedMessages(): Promise<ScheduleResult> {
  const result: ScheduleResult = { eventReminders: 0, balanceReminders: 0, advanceReminders: 0, thankYous: 0, expiredHolds: 0 };
  const automations = await many<{ event: string; enabled: boolean; offset_hours: number | null }>(`SELECT event, enabled, offset_hours FROM message_automations`);
  const on = (e: keyof typeof DEFAULT_OFFSETS) => {
    const a = automations.find((x) => x.event === e);
    return a?.enabled ? (a.offset_hours ?? DEFAULT_OFFSETS[e]) : null;
  };
  const policies = await loadPolicies();

  // Appointment reminder: `offset` hours before the start (09:00 when no start time is set).
  const reminder = on('EVENT_REMINDER');
  if (reminder !== null) {
    const rows = await many<{ id: string; customer_id: string; project_id: string | null; event_date: string }>(
      `SELECT b.id, b.customer_id, b.project_id, b.event_date
         FROM bookings b
        WHERE b.deleted_at IS NULL AND b.status = ANY($1::text[])
          AND b.event_date BETWEEN CURRENT_DATE AND CURRENT_DATE + $2::int
          AND (b.event_date + COALESCE(b.start_time, time '09:00'))::timestamptz + make_interval(hours => $3) <= now()
          AND (b.event_date + COALESCE(b.start_time, time '09:00'))::timestamptz > now()`,
      [ACTIVE, Math.ceil(Math.abs(reminder) / 24) + 2, reminder],
    );
    for (const b of rows) {
      if (await enqueueClientMessage({ event: 'EVENT_REMINDER', dedupeKey: `EVENT_REMINDER:${b.id}:${b.event_date}`, links: { bookingId: b.id, customerId: b.customer_id, projectId: b.project_id } })) {
        result.eventReminders++;
      }
    }
  }

  // Balance reminder: before the balance due date set in Policies (10:00 on that day + offset).
  const balance = on('BALANCE_REMINDER');
  if (balance !== null && policies.balanceDueDaysBefore !== null) {
    const rows = await many<{ kind: 'BOOKING' | 'PROJECT'; id: string; customer_id: string; start_date: string }>(
      `SELECT kind, id, customer_id, start_date FROM v_contracts
        WHERE is_committed AND NOT is_cancelled AND status <> 'COMPLETED' AND value - received > 0
          AND start_date >= CURRENT_DATE
          AND ((start_date - $1::int) + time '10:00')::timestamptz + make_interval(hours => $2) <= now()`,
      [policies.balanceDueDaysBefore, balance],
    );
    for (const c of rows) {
      const links = c.kind === 'BOOKING' ? { bookingId: c.id, customerId: c.customer_id } : { projectId: c.id, customerId: c.customer_id };
      if (await enqueueClientMessage({ event: 'BALANCE_REMINDER', dedupeKey: `BALANCE_REMINDER:${c.kind}:${c.id}:${c.start_date}`, links })) result.balanceReminders++;
    }
  }

  // Dates held waiting for the advance: a reminder to the client, and a note to the team once
  // the hold has run past the policy's hold period.
  const holds = await many<{ id: string; reference: string; customer_id: string; project_id: string | null; held_at: Date; held_on: string; client_name: string }>(
    `SELECT b.id, b.reference, b.customer_id, b.project_id, h.held_at, (h.held_at)::date::text AS held_on, c.name AS client_name
       FROM bookings b
       JOIN customers c ON c.id = b.customer_id
       CROSS JOIN LATERAL (
         SELECT COALESCE((SELECT max(a.created_at) FROM activities a
                           WHERE a.booking_id = b.id AND a.type = 'STATUS_CHANGE' AND a.meta->>'to' = 'AWAITING_ADVANCE'), b.created_at) AS held_at
       ) h
      WHERE b.deleted_at IS NULL AND b.status = 'AWAITING_ADVANCE' AND b.event_date >= CURRENT_DATE`,
  );
  const advance = on('ADVANCE_REMINDER');
  for (const h of holds) {
    if (advance !== null && new Date(h.held_at).getTime() + advance * 3600_000 <= Date.now()) {
      if (await enqueueClientMessage({ event: 'ADVANCE_REMINDER', dedupeKey: `ADVANCE_REMINDER:${h.id}:${h.held_on}`, links: { bookingId: h.id, customerId: h.customer_id, projectId: h.project_id } })) {
        result.advanceReminders++;
      }
    }
    if (policies.holdDays !== null) {
      const expired = await one<{ expired: boolean }>(`SELECT ($1::date + $2::int) < CURRENT_DATE AS expired`, [h.held_on, policies.holdDays]);
      if (expired?.expired) {
        const link = `/admin/bookings/${h.id}`;
        const told = await one(`SELECT 1 FROM notifications WHERE type = 'HOLD_EXPIRED' AND link = $1 AND created_at >= $2 LIMIT 1`, [link, h.held_at]);
        if (!told) {
          await notifyStaff('bookings.confirm', {
            type: 'HOLD_EXPIRED',
            title: `Hold expired: ${h.reference} (${h.client_name})`,
            body: `Held since ${formatDate(h.held_on)} without the advance. The policy holds dates for ${policies.holdDays} day${policies.holdDays === 1 ? '' : 's'}: follow up or release the date.`,
            link,
          });
          result.expiredHolds++;
        }
      }
    }
  }

  // Thank-you after the appointment (one per project, after its last session).
  const thanks = on('THANK_YOU');
  if (thanks !== null) {
    const rows = await many<{ kind: 'BOOKING' | 'PROJECT'; id: string; customer_id: string }>(
      `SELECT 'BOOKING' AS kind, b.id, b.customer_id FROM bookings b
        WHERE b.deleted_at IS NULL AND b.project_id IS NULL AND b.status = 'COMPLETED'
          AND b.event_date >= CURRENT_DATE - $1::int
          AND (b.event_date + COALESCE(b.end_time, b.start_time, time '18:00'))::timestamptz + make_interval(hours => $2) <= now()
       UNION ALL
       SELECT 'PROJECT', p.id, p.customer_id FROM projects p
         JOIN v_contracts vc ON vc.kind = 'PROJECT' AND vc.id = p.id
        WHERE p.deleted_at IS NULL AND p.status = 'COMPLETED' AND vc.end_date >= CURRENT_DATE - $1::int
          AND (vc.end_date + time '18:00')::timestamptz + make_interval(hours => $2) <= now()`,
      [THANK_YOU_LOOKBACK_DAYS, thanks],
    );
    for (const r of rows) {
      const links = r.kind === 'BOOKING' ? { bookingId: r.id, customerId: r.customer_id } : { projectId: r.id, customerId: r.customer_id };
      if (await enqueueClientMessage({ event: 'THANK_YOU', dedupeKey: `THANK_YOU:${r.kind}:${r.id}`, links })) result.thankYous++;
    }
  }
  return result;
}

/** One scheduler run: enqueue what is due, send what can be sent, tidy old health records. */
export async function runMessageScheduler(source: 'cron' | 'admin' = 'cron'): Promise<ScheduleResult & { dispatched: number }> {
  const scheduled = await scheduleTimedMessages();
  const { processed } = await dispatchOutbox({ limit: 100 });
  await exec(`DELETE FROM integration_events WHERE created_at < now() - interval '60 days'`);
  const total = scheduled.eventReminders + scheduled.balanceReminders + scheduled.advanceReminders + scheduled.thankYous;
  const by = source === 'admin' ? ' (run when the admin was opened)' : ' (scheduled job)';
  await logIntegrationEvent('cron', `${total} timed message(s) queued, ${processed} processed, ${scheduled.expiredHolds} expired hold(s) flagged${by}.`);
  return { ...scheduled, dispatched: processed };
}
