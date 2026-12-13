import 'server-only';
import type { PoolClient } from 'pg';
import { exec, many, one, tx, type Queryable } from '../db';
import { UserError } from '../errors';
import { audit } from '../security';
import type { SessionUser } from '../auth/session';
import { can } from '@/lib/permissions';
import {
  BLOCKING_BOOKING_STATUSES,
  BOOKING_STATUS_LABELS,
  CANCELLED_BY,
  type BookingStatus,
  type CancelledBy,
  type ChargeKind,
  type PaymentMethod,
} from '@/lib/constants';
import { checkConflicts, type Block, type CheckResult, type HeldBooking, type MemberRule } from '@/lib/availability';
import { formatDate, formatTimeRange, minutesOf, money, roundMoney, timeFromMinutes, todayISO } from '@/lib/format';
import { rescheduleOutcome, type CancellationOutcome, type RescheduleOutcome } from '@/lib/policies';
import { cancellationFor } from '@/lib/charges';

export { cancellationFor };
import { loadSettings, nextReference } from './settings';
import { addActivity } from './activities';
import { policiesForBooking, snapshotBookingPolicies } from './charges';
import { recordPaymentInTx } from './finance';
import { enqueueClientMessage } from './outbox';
import { createTask } from './tasks';

export const isBlocking = (s: BookingStatus) => BLOCKING_BOOKING_STATUSES.includes(s);

export interface BookingListRow {
  id: string;
  reference: string;
  title: string;
  eventType: string | null;
  eventDate: string;
  startTime: string | null;
  endTime: string | null;
  location: string | null;
  status: BookingStatus;
  customerId: string;
  customerName: string;
  customerPhone: string | null;
  serviceTitle: string | null;
  projectId: string | null;
  projectReference: string | null;
  projectTitle: string | null;
  assignees: { id: string; name: string; color: string }[];
  value: number | null; // null for project sessions (value lives on the project)
  received: number | null;
  createdAt: string;
}

export interface BookingItem {
  id: string;
  kind: ChargeKind;
  description: string;
  quantity: number;
  unitPrice: number;
  addonId: string | null;
  /** Overtime: minutes beyond the booked finish. */
  minutes: number | null;
  createdAt: string;
}

/** Lines the booking form edits; other kinds are added from the booking page and kept as they are. */
export const FORM_ITEM_KINDS: ChargeKind[] = ['ADDON', 'OTHER'];

export interface BookingDetail extends BookingListRow {
  leadId: string | null;
  serviceId: string | null;
  packageId: string | null;
  packageName: string | null;
  venue: string | null;
  peopleCount: number;
  quotedAmount: number;
  discountAmount: number;
  requirements: string | null;
  internalNotes: string | null;
  travelBufferMinutes: number | null;
  confirmedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  cancelledBy: CancelledBy | null;
  /** What the client owes for a cancelled booking (replaces the value while cancelled). */
  cancellationCharge: number | null;
  rescheduleCount: number;
  /** Policies stored when the booking was confirmed; null before that. */
  policySnapshot: unknown;
  items: BookingItem[];
  assignments: { teamMemberId: string; name: string; role: string | null; fee: number | null; color: string }[];
}

/* eslint-disable @typescript-eslint/no-explicit-any */
const SELECT_LIST = `
  SELECT b.*, c.name AS customer_name, c.phone AS customer_phone, s.title AS service_title,
         p.reference AS project_reference, p.title AS project_title, sp.name AS package_name,
         vc.value, vc.received,
         COALESCE((SELECT json_agg(json_build_object('id', t.id, 'name', t.name, 'color', t.color) ORDER BY t.name)
                     FROM booking_assignments ba JOIN team_members t ON t.id = ba.team_member_id
                    WHERE ba.booking_id = b.id), '[]') AS assignees
    FROM bookings b
    JOIN customers c ON c.id = b.customer_id
    LEFT JOIN services s ON s.id = b.service_id
    LEFT JOIN service_packages sp ON sp.id = b.package_id
    LEFT JOIN projects p ON p.id = b.project_id
    LEFT JOIN v_contracts vc ON vc.kind = 'BOOKING' AND vc.id = b.id`;

function mapRow(r: any): BookingListRow {
  return {
    id: r.id,
    reference: r.reference,
    title: r.title,
    eventType: r.event_type,
    eventDate: r.event_date,
    startTime: r.start_time?.slice(0, 5) ?? null,
    endTime: r.end_time?.slice(0, 5) ?? null,
    location: r.location,
    status: r.status,
    customerId: r.customer_id,
    customerName: r.customer_name,
    customerPhone: r.customer_phone,
    serviceTitle: r.service_title,
    projectId: r.project_id,
    projectReference: r.project_reference,
    projectTitle: r.project_title,
    assignees: r.assignees ?? [],
    value: r.project_id ? null : r.value,
    received: r.project_id ? null : r.received,
    createdAt: new Date(r.created_at).toISOString(),
  };
}

export interface BookingFilters {
  q?: string;
  status?: string[];
  from?: string;
  to?: string;
  serviceId?: string;
  customerId?: string;
  projectId?: string;
  teamMemberId?: string;
  payment?: 'due' | 'paid';
  sort?: 'date_asc' | 'date_desc' | 'created_desc';
  page?: number;
  pageSize?: number;
}

/** Artists with only `bookings.view_own` are limited to their own assignments. */
export function scopeForUser(user: SessionUser, filters: BookingFilters): BookingFilters {
  if (can(user.role, 'bookings.view')) return filters;
  return { ...filters, teamMemberId: user.teamMemberId ?? '00000000-0000-0000-0000-000000000000' };
}

export async function listBookings(f: BookingFilters): Promise<{ rows: BookingListRow[]; total: number }> {
  const params: unknown[] = [];
  const where: string[] = ['b.deleted_at IS NULL'];
  const add = (v: unknown) => {
    params.push(v);
    return `$${params.length}`;
  };
  if (f.q?.trim()) {
    const like = add(`%${f.q.trim().toLowerCase()}%`);
    const digits = f.q.replace(/\D/g, '');
    where.push(`(lower(b.reference) LIKE ${like} OR lower(c.name) LIKE ${like} OR lower(coalesce(b.location,'')) LIKE ${like}
                 OR lower(b.title) LIKE ${like}${digits.length >= 4 ? ` OR c.phone_normalized LIKE '%' || ${add(digits)} || '%'` : ''})`);
  }
  if (f.status?.length) where.push(`b.status = ANY(${add(f.status)}::text[])`);
  if (f.from) where.push(`b.event_date >= ${add(f.from)}`);
  if (f.to) where.push(`b.event_date <= ${add(f.to)}`);
  if (f.serviceId) where.push(`b.service_id = ${add(f.serviceId)}`);
  if (f.customerId) where.push(`b.customer_id = ${add(f.customerId)}`);
  if (f.projectId) where.push(`b.project_id = ${add(f.projectId)}`);
  if (f.teamMemberId) {
    where.push(`EXISTS (SELECT 1 FROM booking_assignments ba WHERE ba.booking_id = b.id AND ba.team_member_id = ${add(f.teamMemberId)})`);
  }
  if (f.payment === 'due') where.push(`b.project_id IS NULL AND vc.value - vc.received > 0 AND b.status <> 'CANCELLED'`);
  if (f.payment === 'paid') where.push(`b.project_id IS NULL AND vc.value > 0 AND vc.value - vc.received <= 0`);

  const order =
    f.sort === 'date_desc'
      ? 'b.event_date DESC, b.start_time DESC NULLS LAST'
      : f.sort === 'created_desc'
        ? 'b.created_at DESC'
        : 'b.event_date ASC, b.start_time ASC NULLS LAST';
  const pageSize = Math.min(f.pageSize ?? 25, 500);
  const offset = ((f.page ?? 1) - 1) * pageSize;
  const whereSql = where.join(' AND ');
  const countParams = [...params];
  const rows = await many(`${SELECT_LIST} WHERE ${whereSql} ORDER BY ${order} LIMIT ${add(pageSize)} OFFSET ${add(offset)}`, params);
  const total = await one<{ n: number }>(
    `SELECT count(*) AS n FROM bookings b JOIN customers c ON c.id = b.customer_id
       LEFT JOIN v_contracts vc ON vc.kind = 'BOOKING' AND vc.id = b.id WHERE ${whereSql}`,
    countParams,
  );
  return { rows: rows.map(mapRow), total: total?.n ?? 0 };
}

export async function getBooking(id: string, db?: Queryable): Promise<BookingDetail | null> {
  const r = await one(`${SELECT_LIST} WHERE b.id = $1 AND b.deleted_at IS NULL`, [id], db);
  if (!r) return null;
  // Sequential: `db` may be a transaction client, which runs one query at a time.
  const items = await many(`SELECT * FROM booking_items WHERE booking_id = $1 ORDER BY created_at`, [id], db);
  const assignments = await many(
    `SELECT ba.*, t.name, t.color FROM booking_assignments ba JOIN team_members t ON t.id = ba.team_member_id
      WHERE ba.booking_id = $1 ORDER BY t.name`,
    [id],
    db,
  );
  return {
    ...mapRow(r),
    leadId: r.lead_id,
    serviceId: r.service_id,
    packageId: r.package_id,
    packageName: r.package_name,
    venue: r.venue,
    peopleCount: r.people_count,
    quotedAmount: r.quoted_amount,
    discountAmount: r.discount_amount,
    requirements: r.requirements,
    internalNotes: r.internal_notes,
    travelBufferMinutes: r.travel_buffer_minutes,
    confirmedAt: r.confirmed_at,
    cancelledAt: r.cancelled_at,
    cancelReason: r.cancel_reason,
    cancelledBy: r.cancelled_by ?? null,
    cancellationCharge: r.cancellation_charge ?? null,
    rescheduleCount: r.reschedule_count ?? 0,
    policySnapshot: r.policy_snapshot ?? null,
    items: items.map((i) => ({
      id: i.id,
      kind: i.kind,
      description: i.description,
      quantity: i.quantity,
      unitPrice: i.unit_price,
      addonId: i.addon_id,
      minutes: i.minutes ?? null,
      createdAt: new Date(i.created_at).toISOString(),
    })),
    assignments: assignments.map((a) => ({ teamMemberId: a.team_member_id, name: a.name, role: a.role, fee: a.fee, color: a.color })),
  };
}

// ---------------------------------------------------------------------------
// Availability context & locking
// ---------------------------------------------------------------------------

/** Serialise every change that could make a date over-booked. Dates locked in sorted order. */
export async function lockDates(dates: string[], db: Queryable): Promise<void> {
  for (const d of [...new Set(dates)].sort()) {
    await db.query(`SELECT pg_advisory_xact_lock(hashtext('booking-date:' || $1))`, [d]);
  }
}

export async function loadHeld(from: string, to: string, db?: Queryable): Promise<HeldBooking[]> {
  const rows = await many(
    `SELECT b.id, b.reference, b.event_date, b.start_time, b.end_time, b.travel_buffer_minutes,
            COALESCE(array_agg(ba.team_member_id) FILTER (WHERE ba.team_member_id IS NOT NULL), '{}') AS assignees
       FROM bookings b LEFT JOIN booking_assignments ba ON ba.booking_id = b.id
      WHERE b.deleted_at IS NULL AND b.event_date BETWEEN $1 AND $2 AND b.status = ANY($3::text[])
      GROUP BY b.id`,
    [from, to, BLOCKING_BOOKING_STATUSES],
    db,
  );
  return rows.map((r) => ({
    id: r.id,
    reference: r.reference,
    date: r.event_date,
    start: r.start_time?.slice(0, 5) ?? null,
    end: r.end_time?.slice(0, 5) ?? null,
    assignees: r.assignees,
    bufferMinutes: r.travel_buffer_minutes,
  }));
}

export async function loadBlocks(from: string, to: string, db?: Queryable): Promise<Block[]> {
  const rows = await many(
    `SELECT * FROM calendar_blocks WHERE start_date <= $2 AND end_date >= $1 ORDER BY start_date`,
    [from, to],
    db,
  );
  return rows.map((r) => ({
    id: r.id,
    teamMemberId: r.team_member_id,
    startDate: r.start_date,
    endDate: r.end_date,
    startTime: r.start_time?.slice(0, 5) ?? null,
    endTime: r.end_time?.slice(0, 5) ?? null,
    reason: r.reason,
    kind: r.kind,
  }));
}

export async function loadMemberRules(db?: Queryable): Promise<MemberRule[]> {
  const rows = await many(`SELECT * FROM team_members WHERE deleted_at IS NULL`, [], db);
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    dailyCapacity: r.daily_capacity,
    workingDays: r.working_days,
    workStart: r.work_start.slice(0, 5),
    workEnd: r.work_end.slice(0, 5),
  }));
}

export async function checkCandidate(
  candidate: { id?: string; date: string; start: string | null; end: string | null; assignees: string[]; bufferMinutes?: number | null },
  db?: Queryable,
): Promise<CheckResult> {
  // Sequential on purpose: inside a transaction these share one connection, which runs one query at a time.
  const settings = await loadSettings(db);
  const held = await loadHeld(candidate.date, candidate.date, db);
  const blocks = await loadBlocks(candidate.date, candidate.date, db);
  const members = await loadMemberRules(db);
  return checkConflicts(candidate, { rules: settings, members, held, blocks });
}

async function assertCanHold(candidate: Parameters<typeof checkCandidate>[0], db: Queryable): Promise<string[]> {
  const result = await checkCandidate(candidate, db);
  if (result.conflicts.length) {
    throw new UserError(`This booking cannot hold the date: ${result.conflicts.map((c) => c.message).join(' ')}`);
  }
  return result.warnings;
}

// ---------------------------------------------------------------------------
// Create / update
// ---------------------------------------------------------------------------

export interface BookingInput {
  customerId: string;
  projectId?: string | null;
  leadId?: string | null;
  serviceId?: string | null;
  packageId?: string | null;
  title: string;
  eventType?: string | null;
  eventDate: string;
  startTime?: string | null;
  endTime?: string | null;
  location?: string | null;
  venue?: string | null;
  peopleCount: number;
  quotedAmount: number;
  discountAmount: number;
  status: BookingStatus;
  requirements?: string | null;
  internalNotes?: string | null;
  travelBufferMinutes?: number | null;
  assignees: string[];
  /**
   * Quote lines edited in the booking form (add-ons and other charges). Lines with an id are
   * updated, new ones added, form lines left out removed. Overtime, travel and other charges
   * added from the booking page are never touched here.
   */
  items?: { id?: string | null; description: string; quantity: number; unitPrice: number; addonId?: string | null }[];
}

async function defaultEndTime(input: BookingInput, db: Queryable): Promise<string | null> {
  if (!input.startTime || input.endTime) return input.endTime ?? null;
  let minutes: number | null = null;
  if (input.packageId) minutes = (await one<{ d: number }>(`SELECT duration_minutes AS d FROM service_packages WHERE id = $1`, [input.packageId], db))?.d ?? null;
  if (!minutes && input.serviceId) minutes = (await one<{ d: number }>(`SELECT duration_minutes AS d FROM services WHERE id = $1`, [input.serviceId], db))?.d ?? null;
  if (!minutes) minutes = (await loadSettings(db)).defaultSessionMinutes;
  return timeFromMinutes(minutesOf(input.startTime) + minutes);
}

async function writeAssignmentsAndItems(client: PoolClient, bookingId: string, input: BookingInput, userId: string) {
  await client.query(`DELETE FROM booking_assignments WHERE booking_id = $1 AND NOT (team_member_id = ANY($2::uuid[]))`, [bookingId, input.assignees]);
  for (const memberId of input.assignees) {
    await client.query(
      `INSERT INTO booking_assignments (booking_id, team_member_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [bookingId, memberId],
    );
  }
  if (input.items) {
    const keep = input.items.map((i) => i.id).filter((id): id is string => !!id);
    await client.query(
      `DELETE FROM booking_items WHERE booking_id = $1 AND kind = ANY($2::text[]) AND NOT (id = ANY($3::uuid[]))`,
      [bookingId, FORM_ITEM_KINDS, keep],
    );
    for (const item of input.items) {
      const kind: ChargeKind = item.addonId ? 'ADDON' : 'OTHER';
      if (item.id) {
        // Only form lines can be edited here; an id for any other kind of line is ignored.
        await client.query(
          `UPDATE booking_items SET addon_id = $3, kind = $4, description = $5, quantity = $6, unit_price = $7
            WHERE id = $1 AND booking_id = $2 AND kind = ANY($8::text[])`,
          [item.id, bookingId, item.addonId ?? null, kind, item.description, item.quantity, item.unitPrice, FORM_ITEM_KINDS],
        );
      } else {
        await client.query(
          `INSERT INTO booking_items (booking_id, addon_id, kind, description, quantity, unit_price, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [bookingId, item.addonId ?? null, kind, item.description, item.quantity, item.unitPrice, userId],
        );
      }
    }
  }
}

/**
 * A booking has just started holding its date: keep the policies it was confirmed under and
 * tell the client (once per booking, or once per project for project sessions). Past events,
 * e.g. completed work entered afterwards, get no message.
 */
async function onStartsHolding(client: PoolClient, bookingId: string, status: BookingStatus): Promise<void> {
  await snapshotBookingPolicies(bookingId, client);
  if (status !== 'CONFIRMED' && status !== 'IN_PREPARATION' && status !== 'RESCHEDULED') return;
  const b = await one<{ customer_id: string; project_id: string | null; event_date: string }>(
    `SELECT customer_id, project_id, event_date FROM bookings WHERE id = $1`,
    [bookingId],
    client,
  );
  if (!b || b.event_date < todayISO()) return;
  await enqueueClientMessage(
    b.project_id
      ? { event: 'BOOKING_CONFIRMED', dedupeKey: `BOOKING_CONFIRMED:project:${b.project_id}`, links: { projectId: b.project_id, customerId: b.customer_id } }
      : { event: 'BOOKING_CONFIRMED', dedupeKey: `BOOKING_CONFIRMED:${bookingId}`, links: { bookingId, customerId: b.customer_id } },
    client,
  );
}

export async function createBooking(
  input: BookingInput,
  user: SessionUser,
  existingClient?: PoolClient,
): Promise<{ id: string; reference: string; warnings: string[] }> {
  const run = async (client: PoolClient) => {
    if (isBlocking(input.status) && !can(user.role, 'bookings.confirm')) {
      throw new UserError('Your role can create bookings but not confirm them. Save it as “Awaiting advance” instead.');
    }
    const endTime = await defaultEndTime(input, client);
    const quoted = input.projectId ? 0 : input.quotedAmount;
    const discount = input.projectId ? 0 : input.discountAmount;
    let warnings: string[] = [];
    if (isBlocking(input.status)) {
      await lockDates([input.eventDate], client);
      warnings = await assertCanHold(
        { date: input.eventDate, start: input.startTime ?? null, end: endTime, assignees: input.assignees, bufferMinutes: input.travelBufferMinutes },
        client,
      );
    }
    const reference = await nextReference('B', client);
    const row = await one<{ id: string }>(
      `INSERT INTO bookings (reference, customer_id, project_id, lead_id, service_id, package_id, title, event_type, event_date,
                             start_time, end_time, location, venue, people_count, quoted_amount, discount_amount, status,
                             requirements, internal_notes, travel_buffer_minutes, confirmed_at, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,
               CASE WHEN $17 = ANY($22::text[]) THEN now() END, $21)
       RETURNING id`,
      [
        reference, input.customerId, input.projectId ?? null, input.leadId ?? null, input.serviceId ?? null,
        input.packageId ?? null, input.title, input.eventType ?? null, input.eventDate, input.startTime ?? null, endTime,
        input.location ?? null, input.venue ?? null, input.peopleCount, quoted, discount, input.status,
        input.requirements ?? null, input.internalNotes ?? null, input.travelBufferMinutes ?? null, user.id,
        BLOCKING_BOOKING_STATUSES,
      ],
      client,
    );
    const id = row!.id;
    await writeAssignmentsAndItems(client, id, input, user.id);
    if (isBlocking(input.status)) await onStartsHolding(client, id, input.status);
    await addActivity(
      'SYSTEM',
      `Booking ${reference} created for ${formatDate(input.eventDate)} (${BOOKING_STATUS_LABELS[input.status]}).`,
      { bookingId: id, customerId: input.customerId, projectId: input.projectId, leadId: input.leadId },
      user,
      client,
    );
    await audit(user, 'create', 'booking', id, `Created booking ${reference}`, { status: input.status, date: input.eventDate }, client);
    return { id, reference, warnings };
  };
  return existingClient ? run(existingClient) : tx(run);
}

export async function updateBooking(id: string, input: BookingInput, user: SessionUser): Promise<{ warnings: string[] }> {
  return tx(async (client) => {
    const before = await one(`SELECT * FROM bookings WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, [id], client);
    if (!before) throw new UserError('Booking not found.');
    const wasBlocking = isBlocking(before.status);
    const willBlock = isBlocking(input.status);
    if (willBlock !== wasBlocking || (willBlock && input.status !== before.status)) {
      if (!can(user.role, 'bookings.confirm')) throw new UserError('Your role cannot confirm, cancel or reschedule bookings.');
    }
    if (before.status === 'CANCELLED' && input.status !== 'CANCELLED' && !can(user.role, 'bookings.confirm')) {
      throw new UserError('Your role cannot reopen cancelled bookings.');
    }
    if (input.status === 'CANCELLED' && before.status !== 'CANCELLED') {
      throw new UserError('Use “Cancel booking” so the reason, any charge and any refund are recorded.');
    }
    const endTime = await defaultEndTime(input, client);
    let warnings: string[] = [];
    if (willBlock) {
      await lockDates([before.event_date, input.eventDate], client);
      warnings = await assertCanHold(
        { id, date: input.eventDate, start: input.startTime ?? null, end: endTime, assignees: input.assignees, bufferMinutes: input.travelBufferMinutes },
        client,
      );
    }
    const quoted = input.projectId ? 0 : input.quotedAmount;
    const discount = input.projectId ? 0 : input.discountAmount;
    await client.query(
      `UPDATE bookings SET customer_id=$2, project_id=$3, service_id=$4, package_id=$5, title=$6, event_type=$7, event_date=$8,
              start_time=$9, end_time=$10, location=$11, venue=$12, people_count=$13, quoted_amount=$14, discount_amount=$15,
              status=$16, requirements=$17, internal_notes=$18, travel_buffer_minutes=$19,
              confirmed_at = CASE WHEN $20 AND confirmed_at IS NULL THEN now() ELSE confirmed_at END,
              cancelled_at = CASE WHEN $16 = 'CANCELLED' THEN COALESCE(cancelled_at, now()) ELSE NULL END,
              cancelled_by = CASE WHEN $16 = 'CANCELLED' THEN cancelled_by END,
              cancellation_charge = CASE WHEN $16 = 'CANCELLED' THEN cancellation_charge END,
              updated_at = now()
        WHERE id = $1`,
      [
        id, input.customerId, input.projectId ?? null, input.serviceId ?? null, input.packageId ?? null, input.title,
        input.eventType ?? null, input.eventDate, input.startTime ?? null, endTime, input.location ?? null, input.venue ?? null,
        input.peopleCount, quoted, discount, input.status, input.requirements ?? null, input.internalNotes ?? null,
        input.travelBufferMinutes ?? null, willBlock,
      ],
    );
    await writeAssignmentsAndItems(client, id, input, user.id);
    if (willBlock && !wasBlocking) await onStartsHolding(client, id, input.status);
    const links = { bookingId: id, customerId: input.customerId, projectId: input.projectId };
    if (before.status !== input.status) {
      await addActivity('STATUS_CHANGE', `Status changed from ${BOOKING_STATUS_LABELS[before.status as BookingStatus]} to ${BOOKING_STATUS_LABELS[input.status]}.`, links, user, client, { from: before.status, to: input.status });
    }
    if (before.event_date !== input.eventDate) {
      await addActivity('SYSTEM', `Date changed from ${formatDate(before.event_date)} to ${formatDate(input.eventDate)}.`, links, user, client);
    }
    await audit(user, 'update', 'booking', id, `Updated booking ${before.reference}`, { status: [before.status, input.status], date: [before.event_date, input.eventDate] }, client);
    return { warnings };
  });
}

/** Status-only change (pipeline moves, confirm, start, complete). */
export async function setBookingStatus(
  id: string,
  status: BookingStatus,
  note: string | null,
  user: SessionUser,
): Promise<{ warnings: string[] }> {
  return tx(async (client) => {
    const b = await one(`SELECT * FROM bookings WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, [id], client);
    if (!b) throw new UserError('Booking not found.');
    if (b.status === status) return { warnings: [] };
    const sensitive = isBlocking(status) !== isBlocking(b.status) || status === 'CANCELLED' || b.status === 'CANCELLED';
    if (sensitive && !can(user.role, 'bookings.confirm')) throw new UserError('Your role cannot confirm, cancel or reopen bookings.');
    if (status === 'CANCELLED') throw new UserError('Use “Cancel booking” so the reason is recorded.');
    let warnings: string[] = [];
    if (isBlocking(status) && !isBlocking(b.status)) {
      await lockDates([b.event_date], client);
      const assignees = (await many<{ team_member_id: string }>(`SELECT team_member_id FROM booking_assignments WHERE booking_id = $1`, [id], client)).map((r) => r.team_member_id);
      warnings = await assertCanHold(
        { id, date: b.event_date, start: b.start_time?.slice(0, 5) ?? null, end: b.end_time?.slice(0, 5) ?? null, assignees, bufferMinutes: b.travel_buffer_minutes },
        client,
      );
    }
    await client.query(
      `UPDATE bookings SET status = $2, updated_at = now(),
              confirmed_at = CASE WHEN $3 AND confirmed_at IS NULL THEN now() ELSE confirmed_at END,
              cancelled_at = NULL, cancelled_by = NULL, cancellation_charge = NULL
        WHERE id = $1`,
      [id, status, isBlocking(status)],
    );
    if (isBlocking(status) && !isBlocking(b.status)) await onStartsHolding(client, id, status);
    await addActivity(
      'STATUS_CHANGE',
      `Status changed from ${BOOKING_STATUS_LABELS[b.status as BookingStatus]} to ${BOOKING_STATUS_LABELS[status]}.${note ? ` ${note}` : ''}`,
      { bookingId: id, customerId: b.customer_id, projectId: b.project_id },
      user,
      client,
      { from: b.status, to: status },
    );
    await audit(user, 'status', 'booking', id, `${b.reference}: ${b.status} → ${status}`, null, client);
    return { warnings };
  });
}

// ---------------------------------------------------------------------------
// Cancellation & date changes (policy-driven)
// ---------------------------------------------------------------------------

export interface RefundInput {
  method: PaymentMethod;
  paidOn: string;
  transactionRef?: string | null;
}

export interface CancelInput {
  reason: string;
  by: CancelledBy;
  /** The amount to keep, when the team decides differently from the policy. Needs overrideNote. */
  charge?: number | null;
  overrideNote?: string | null;
  /** Record the refund now. Without it, a refund due becomes a task. */
  refund?: RefundInput | null;
}

export interface CancelResult {
  outcome: CancellationOutcome;
  /** The amount actually kept (the policy result or the team's override). */
  charge: number;
  refundDue: number;
  stillOwed: number;
  refundReceipt: string | null;
  refundTaskId: string | null;
}

/** Shared by bookings and projects: decide the charge, then record the refund or a refund task. */
export async function settleCancellation(
  client: PoolClient,
  args: {
    target: { bookingId?: string; projectId?: string };
    customerId: string;
    customerName: string;
    value: number;
    received: number;
    outcome: CancellationOutcome;
    input: CancelInput;
    user: SessionUser;
  },
): Promise<Omit<CancelResult, 'outcome'>> {
  const { outcome, input, user } = args;
  let charge = outcome.charge;
  if (input.charge !== null && input.charge !== undefined) {
    const typed = roundMoney(input.charge);
    if (typed < 0) throw new UserError('The amount kept cannot be negative.', { charge: 'Cannot be negative.' });
    if (typed > roundMoney(Math.max(0, args.value))) throw new UserError(`The amount kept cannot be more than the booking value (${money(args.value)}).`, { charge: 'Too high.' });
    if (typed !== outcome.charge && !input.overrideNote?.trim()) {
      throw new UserError(`The policy amount is ${money(outcome.charge)}. Add a note to explain a different amount.`, { overrideNote: 'Explain the change.' });
    }
    charge = typed;
  }
  const refundDue = roundMoney(Math.max(0, args.received - charge));
  const stillOwed = roundMoney(Math.max(0, charge - args.received));
  let refundReceipt: string | null = null;
  let refundTaskId: string | null = null;
  if (input.refund) {
    if (!(refundDue > 0)) throw new UserError('Nothing is due back to the client, so there is no refund to record.');
    if (!can(user.role, 'payments.record')) throw new UserError('Your role cannot record payments or refunds.');
    const r = await recordPaymentInTx(
      {
        ...args.target,
        kind: 'REFUND',
        amount: refundDue,
        method: input.refund.method,
        paidOn: input.refund.paidOn,
        transactionRef: input.refund.transactionRef ?? null,
        notes: 'Refund on cancellation',
      },
      user,
      client,
    );
    refundReceipt = r.receiptNumber;
  } else if (refundDue > 0) {
    refundTaskId = await createTask(
      {
        type: 'OTHER',
        title: `Refund ${money(refundDue)} to ${args.customerName}`,
        notes: 'Due back after cancellation. Record it as a refund payment; this task closes when the refund is recorded.',
        dueAt: new Date(Date.now() + 3 * 86_400_000).toISOString(),
        customerId: args.customerId,
        ...args.target,
      },
      user,
      client,
    );
  }
  return { charge, refundDue, stillOwed, refundReceipt, refundTaskId };
}

export function cancellationSummary(by: CancelledBy, reason: string, explanation: string, r: Omit<CancelResult, 'outcome'>, overrideNote?: string | null): string {
  return [
    `Cancelled (${CANCELLED_BY[by].toLowerCase()}). Reason: ${reason}.`,
    explanation,
    `Amount kept: ${money(r.charge)}.`,
    overrideNote?.trim() ? `Changed from the policy amount: ${overrideNote.trim()}` : null,
    r.refundReceipt ? `Refund of ${money(r.refundDue)} recorded (${r.refundReceipt}).` : r.refundDue > 0 ? `Refund due: ${money(r.refundDue)}.` : null,
    r.stillOwed > 0 ? `Still owed by the client: ${money(r.stillOwed)}.` : null,
  ]
    .filter(Boolean)
    .join(' ');
}

export async function cancelBooking(id: string, input: CancelInput, user: SessionUser): Promise<CancelResult | null> {
  if (!can(user.role, 'bookings.confirm')) throw new UserError('Your role cannot cancel bookings.');
  if (!input.reason.trim()) throw new UserError('Give a reason for the cancellation.', { reason: 'Required.' });
  return tx(async (client) => {
    const b = await one(
      `SELECT b.*, c.name AS customer_name FROM bookings b JOIN customers c ON c.id = b.customer_id
        WHERE b.id = $1 AND b.deleted_at IS NULL FOR UPDATE OF b`,
      [id],
      client,
    );
    if (!b) throw new UserError('Booking not found.');
    if (b.status === 'CANCELLED') return null;
    const links = { bookingId: id, customerId: b.customer_id, projectId: b.project_id };

    // A project session's money lives on the project: cancelling one session only releases its date.
    let result: CancelResult | null = null;
    if (!b.project_id) {
      const vc = await one<{ value: number; received: number }>(`SELECT value, received FROM v_contracts WHERE kind = 'BOOKING' AND id = $1`, [id], client);
      const policy = await policiesForBooking(id, client);
      const outcome = cancellationFor({
        value: vc?.value ?? 0,
        received: vc?.received ?? 0,
        eventDate: b.event_date,
        by: input.by,
        wasConfirmed: !!b.confirmed_at || !!b.policy_snapshot,
        policy,
      });
      await client.query(`UPDATE tasks SET status = 'CANCELLED' WHERE booking_id = $1 AND status = 'OPEN'`, [id]);
      const settled = await settleCancellation(client, {
        target: { bookingId: id },
        customerId: b.customer_id,
        customerName: b.customer_name,
        value: vc?.value ?? 0,
        received: vc?.received ?? 0,
        outcome,
        input,
        user,
      });
      result = { outcome, ...settled };
    } else {
      await client.query(`UPDATE tasks SET status = 'CANCELLED' WHERE booking_id = $1 AND status = 'OPEN'`, [id]);
    }

    await client.query(
      `UPDATE bookings SET status = 'CANCELLED', cancelled_at = now(), cancel_reason = $2, cancelled_by = $3,
              cancellation_charge = $4, updated_at = now() WHERE id = $1`,
      [id, input.reason.trim(), input.by, result ? result.charge : null],
    );
    const text = result
      ? cancellationSummary(input.by, input.reason.trim(), result.outcome.explanation, result, input.overrideNote)
      : `Session cancelled (${CANCELLED_BY[input.by].toLowerCase()}). Reason: ${input.reason.trim()}. Money for this session is handled on the project.`;
    await addActivity('STATUS_CHANGE', text, links, user, client, { from: b.status, to: 'CANCELLED', by: input.by, charge: result?.charge ?? null });
    await audit(user, 'cancel', 'booking', id, `Cancelled ${b.reference}: ${input.reason.trim()}`, result ? { by: input.by, charge: result.charge, refundDue: result.refundDue } : { by: input.by }, client);
    await enqueueClientMessage(
      {
        event: 'BOOKING_CANCELLED',
        dedupeKey: `BOOKING_CANCELLED:${id}`,
        links,
        vars: {
          cancellation_charge: result ? money(result.charge) : '',
          refund_amount: result && result.refundDue > 0 ? money(result.refundDue) : '',
        },
      },
      client,
    );
    return result;
  });
}

export interface RescheduleInput {
  eventDate: string;
  startTime: string | null;
  endTime: string | null;
  reason: string;
  /** Add the policy's date-change fee as a charge on the booking. */
  addFee?: boolean;
}

export async function rescheduleBooking(
  id: string,
  next: RescheduleInput,
  user: SessionUser,
): Promise<{ warnings: string[]; policy: RescheduleOutcome | null; feeAdded: number }> {
  return tx(async (client) => {
    const b = await one(`SELECT * FROM bookings WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, [id], client);
    if (!b) throw new UserError('Booking not found.');
    if (b.status === 'CANCELLED' || b.status === 'COMPLETED') throw new UserError('Completed or cancelled bookings cannot be rescheduled.');
    const holding = isBlocking(b.status);
    let warnings: string[] = [];
    if (holding) {
      await lockDates([b.event_date, next.eventDate], client);
      const assignees = (await many<{ team_member_id: string }>(`SELECT team_member_id FROM booking_assignments WHERE booking_id = $1`, [id], client)).map((r) => r.team_member_id);
      warnings = await assertCanHold(
        { id, date: next.eventDate, start: next.startTime, end: next.endTime, assignees, bufferMinutes: b.travel_buffer_minutes },
        client,
      );
    }
    const dateChanged = next.eventDate !== b.event_date;
    // Date-change rules apply to confirmed bookings: before that, moving the date is just editing the request.
    let policyResult: RescheduleOutcome | null = null;
    let feeAdded = 0;
    if (holding && dateChanged) {
      const policy = await policiesForBooking(id, client);
      policyResult = rescheduleOutcome({ eventDate: b.event_date, requestDate: todayISO(), newDate: next.eventDate, rescheduleCount: b.reschedule_count ?? 0, policy });
      warnings = [...warnings, ...policyResult.problems];
      if (next.addFee && policyResult.fee > 0) {
        await client.query(
          `INSERT INTO booking_items (booking_id, kind, description, quantity, unit_price, created_by) VALUES ($1, 'RESCHEDULE_FEE', $2, 1, $3, $4)`,
          [id, `Date change from ${formatDate(b.event_date)} to ${formatDate(next.eventDate)}`, policyResult.fee, user.id],
        );
        feeAdded = policyResult.fee;
      }
    }
    const newStatus = holding ? 'RESCHEDULED' : b.status;
    const count = (b.reschedule_count ?? 0) + (holding && dateChanged ? 1 : 0);
    await client.query(
      `UPDATE bookings SET event_date = $2, start_time = $3, end_time = $4, status = $5, reschedule_count = $6, updated_at = now() WHERE id = $1`,
      [id, next.eventDate, next.startTime, next.endTime, newStatus, count],
    );
    // Reminders and payment dates follow the new date; open tasks tied to the old one stay for the team to review.
    const text = [
      `Rescheduled from ${formatDate(b.event_date)} ${formatTimeRange(b.start_time, b.end_time)} to ${formatDate(next.eventDate)} ${formatTimeRange(next.startTime, next.endTime)}. Reason: ${next.reason}`,
      policyResult && !policyResult.free ? (feeAdded > 0 ? `Date-change fee of ${money(feeAdded)} added.` : `Date-change fee of ${money(policyResult.fee)} waived.`) : null,
      policyResult?.problems.length ? `Outside the policy: ${policyResult.problems.join(' ')}` : null,
    ]
      .filter(Boolean)
      .join(' ');
    await addActivity('SYSTEM', text, { bookingId: id, customerId: b.customer_id, projectId: b.project_id }, user, client, {
      fromDate: b.event_date,
      toDate: next.eventDate,
      fee: feeAdded,
    });
    await audit(user, 'reschedule', 'booking', id, `Rescheduled ${b.reference} to ${next.eventDate}`, { fee: feeAdded, problems: policyResult?.problems ?? [] }, client);
    if (holding && next.eventDate >= todayISO()) {
      const timeKey = `${next.eventDate}:${next.startTime ?? ''}-${next.endTime ?? ''}`;
      await enqueueClientMessage(
        {
          event: 'BOOKING_RESCHEDULED',
          dedupeKey: dateChanged ? `BOOKING_RESCHEDULED:${id}:${count}` : `BOOKING_RESCHEDULED:${id}:${count}:time:${timeKey}`,
          links: { bookingId: id, customerId: b.customer_id, projectId: b.project_id },
          vars: { previous_date: formatDate(b.event_date, 'long'), reschedule_fee: feeAdded > 0 ? money(feeAdded) : '' },
        },
        client,
      );
    }
    return { warnings, policy: policyResult, feeAdded };
  });
}

export async function deleteBooking(id: string, user: SessionUser): Promise<void> {
  const paid = await one<{ n: number }>(`SELECT count(*) AS n FROM payments WHERE booking_id = $1 AND voided_at IS NULL`, [id]);
  if ((paid?.n ?? 0) > 0) throw new UserError('This booking has payments recorded. Cancel it instead of deleting it.');
  await exec(`UPDATE bookings SET deleted_at = now() WHERE id = $1`, [id]);
  await audit(user, 'delete', 'booking', id, 'Deleted booking');
}
