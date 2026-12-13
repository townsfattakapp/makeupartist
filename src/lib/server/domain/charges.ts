import 'server-only';
import { one, tx, type Queryable } from '../db';
import { ForbiddenError, UserError } from '../errors';
import { audit } from '../security';
import type { SessionUser } from '../auth/session';
import { can } from '@/lib/permissions';
import { CHARGE_KINDS, type ChargeKind } from '@/lib/constants';
import { money, roundMoney } from '@/lib/format';
import { describeOvertime, durationText } from '@/lib/charges';
import { earlyStartCharge, minutesOver, overtimeCharge, policyFor, snapshotOf, type StudioPolicies } from '@/lib/policies';
import { loadPolicies } from './settings';
import { addActivity } from './activities';
import { enqueueClientMessage } from './outbox';

// Extra charges on a booking after the quote: overtime, early-morning starts, travel, extra people.
// Each is a booking_items line, so it adds to the contract value (v_contracts) and never to the
// cash received. A project session's charges add to the project's value.

/**
 * The policies that govern a booking: its own snapshot from confirmation, else its project's,
 * else the studio's current policies (the booking has not been confirmed yet).
 */
export async function policiesForBooking(bookingId: string, db?: Queryable): Promise<StudioPolicies> {
  const r = await one<{ snapshot: unknown; project_snapshot: unknown }>(
    `SELECT b.policy_snapshot AS snapshot, p.policy_snapshot AS project_snapshot
       FROM bookings b LEFT JOIN projects p ON p.id = b.project_id WHERE b.id = $1`,
    [bookingId],
    db,
  );
  const current = await loadPolicies(db);
  return policyFor(r?.snapshot ?? r?.project_snapshot ?? null, current);
}

export async function policiesForProject(projectId: string, db?: Queryable): Promise<StudioPolicies> {
  const r = await one<{ snapshot: unknown }>(`SELECT policy_snapshot AS snapshot FROM projects WHERE id = $1`, [projectId], db);
  return policyFor(r?.snapshot ?? null, await loadPolicies(db));
}

/** Store the current policies on a project the first time it is confirmed. */
export async function snapshotProjectPolicies(projectId: string, db: Queryable): Promise<void> {
  const r = await one<{ snapshot: unknown }>(`SELECT policy_snapshot AS snapshot FROM projects WHERE id = $1`, [projectId], db);
  if (r && !r.snapshot) {
    await db.query(`UPDATE projects SET policy_snapshot = $2::jsonb WHERE id = $1`, [projectId, JSON.stringify(snapshotOf(await loadPolicies(db)))]);
  }
}

/**
 * Store the policies on a booking the first time it holds its date. A project session takes its
 * project's snapshot (creating it if needed) so every session of a wedding follows the same terms.
 */
export async function snapshotBookingPolicies(bookingId: string, db: Queryable): Promise<void> {
  const b = await one<{ snapshot: unknown; project_id: string | null }>(
    `SELECT policy_snapshot AS snapshot, project_id FROM bookings WHERE id = $1`,
    [bookingId],
    db,
  );
  if (!b || b.snapshot) return;
  let snap: unknown;
  if (b.project_id) {
    await snapshotProjectPolicies(b.project_id, db);
    snap = (await one<{ snapshot: unknown }>(`SELECT policy_snapshot AS snapshot FROM projects WHERE id = $1`, [b.project_id], db))?.snapshot;
  }
  snap ??= snapshotOf(await loadPolicies(db));
  await db.query(`UPDATE bookings SET policy_snapshot = $2::jsonb WHERE id = $1`, [bookingId, JSON.stringify(snap)]);
}

function assertCanCharge(user: SessionUser) {
  if (!can(user.role, 'bookings.edit') || !can(user.role, 'finance.view')) {
    throw new ForbiddenError('Your role cannot add or remove charges.');
  }
}

export interface ChargeInput {
  kind: ChargeKind;
  description: string;
  quantity: number;
  unitPrice: number;
  minutes?: number | null;
  /** Shown in the timeline, e.g. why a calculated amount was changed. */
  note?: string | null;
}

interface BookingForCharge {
  id: string;
  reference: string;
  status: string;
  customer_id: string;
  project_id: string | null;
  start_time: string | null;
  end_time: string | null;
}

async function lockBooking(bookingId: string, db: Queryable): Promise<BookingForCharge> {
  const b = await one<BookingForCharge>(
    `SELECT id, reference, status, customer_id, project_id, start_time, end_time FROM bookings WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
    [bookingId],
    db,
  );
  if (!b) throw new UserError('Booking not found.');
  if (b.status === 'CANCELLED') throw new UserError('This booking is cancelled. Charges cannot be added to it.');
  return b;
}

async function insertCharge(b: BookingForCharge, input: ChargeInput, user: SessionUser, db: Queryable, detail?: string): Promise<{ id: string; amount: number }> {
  const description = input.description.trim();
  if (!description) throw new UserError('Describe the charge.', { description: 'Describe the charge.' });
  if (!Number.isInteger(input.quantity) || input.quantity < 1 || input.quantity > 100) throw new UserError('Quantity must be between 1 and 100.', { quantity: 'Between 1 and 100.' });
  if (!(input.unitPrice > 0)) throw new UserError('Enter an amount greater than zero.', { unitPrice: 'Enter an amount greater than zero.' });
  if (input.kind === 'EARLY_START') {
    const dup = await one(`SELECT 1 FROM booking_items WHERE booking_id = $1 AND kind = 'EARLY_START'`, [b.id], db);
    if (dup) throw new UserError('An early-morning charge is already on this booking.');
  }
  const unitPrice = roundMoney(input.unitPrice);
  const amount = roundMoney(unitPrice * input.quantity);
  const row = await one<{ id: string }>(
    `INSERT INTO booking_items (booking_id, kind, description, quantity, unit_price, minutes, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [b.id, input.kind, description, input.quantity, unitPrice, input.minutes ?? null, user.id],
    db,
  );
  const id = row!.id;
  const links = { bookingId: b.id, customerId: b.customer_id, projectId: b.project_id };
  const text = [
    `${CHARGE_KINDS[input.kind]} added: ${description}${input.quantity > 1 ? ` × ${input.quantity}` : ''} — ${money(amount)}.`,
    detail,
    input.note?.trim() ? `Note: ${input.note.trim()}` : null,
  ]
    .filter(Boolean)
    .join(' ');
  await addActivity('SYSTEM', text, links, user, db, { itemId: id, kind: input.kind, amount });
  await audit(user, 'create', 'booking_item', id, `${b.reference}: ${CHARGE_KINDS[input.kind]} ${money(amount)}`, { kind: input.kind, amount, minutes: input.minutes ?? null }, db);
  await enqueueClientMessage(
    {
      event: 'CHARGE_ADDED',
      dedupeKey: `CHARGE_ADDED:${id}`,
      links,
      vars: { charge_description: description + (input.quantity > 1 ? ` × ${input.quantity}` : ''), charge_amount: money(amount) },
    },
    db,
  );
  return { id, amount };
}

/** Add an extra charge to a booking (travel, extra person, early start, other). */
export async function addBookingCharge(bookingId: string, input: ChargeInput, user: SessionUser): Promise<{ id: string; amount: number }> {
  assertCanCharge(user);
  if (input.kind === 'OVERTIME') throw new UserError('Use the overtime option so the time is recorded.');
  return tx(async (client) => {
    const b = await lockBooking(bookingId, client);
    if (input.kind === 'EARLY_START') {
      const policy = await policiesForBooking(bookingId, client);
      const suggested = earlyStartCharge(b.start_time, policy, input.quantity);
      if (suggested !== null && roundMoney(input.unitPrice * input.quantity) !== suggested && !input.note?.trim()) {
        throw new UserError(`The policy amount is ${money(suggested)}. Add a note to explain a different amount.`, { note: 'Explain the change.' });
      }
    }
    return insertCharge(b, input, user, client);
  });
}

export interface OvertimeInput {
  /** Actual finish time (HH:MM); the booked finish time is used as the start of overtime. */
  actualEnd?: string | null;
  /** Or the extra minutes directly. */
  extraMinutes?: number | null;
  artists: number;
  /** The amount to charge when it differs from the calculation, or when no overtime rate is set. */
  amount?: number | null;
  note?: string | null;
}

export interface OvertimeQuote {
  minutes: number;
  /** null when the studio has no overtime rate; the team then enters the amount. */
  calculated: ReturnType<typeof overtimeCharge>;
  explanation: string;
}

/** Work out overtime for a booking without saving anything (used by the dialog and the save). */
export function quoteOvertime(bookedEnd: string | null, input: OvertimeInput, policy: StudioPolicies): OvertimeQuote {
  let minutes: number;
  if (input.actualEnd) {
    if (!bookedEnd) throw new UserError('This booking has no finish time. Enter the extra minutes instead.');
    minutes = minutesOver(bookedEnd, input.actualEnd);
  } else {
    minutes = Math.round(input.extraMinutes ?? 0);
  }
  if (!(minutes > 0)) throw new UserError('There is no time beyond the booked finish to charge for.', { extraMinutes: 'Enter the extra time.' });
  if (minutes > 24 * 60) throw new UserError('Overtime cannot be more than 24 hours.');
  const artists = Math.max(1, Math.round(input.artists || 1));
  const calc = overtimeCharge(minutes, policy, artists);
  return { minutes, calculated: calc, explanation: describeOvertime(minutes, calc, policy) };
}

/** Record overtime on a booking, calculated from the booking's own policies. */
export async function addOvertimeCharge(bookingId: string, input: OvertimeInput, user: SessionUser): Promise<{ id: string; amount: number }> {
  assertCanCharge(user);
  return tx(async (client) => {
    const b = await lockBooking(bookingId, client);
    const policy = await policiesForBooking(bookingId, client);
    const q = quoteOvertime(b.end_time?.slice(0, 5) ?? null, input, policy);
    const typed = input.amount === null || input.amount === undefined || Number.isNaN(input.amount) ? null : roundMoney(input.amount);
    let amount: number;
    if (!q.calculated) {
      if (typed === null || !(typed > 0)) throw new UserError('No overtime rate is set. Enter the amount to charge.', { amount: 'Enter the amount.' });
      amount = typed;
    } else if (typed !== null && typed !== q.calculated.amount) {
      if (!input.note?.trim()) throw new UserError(`The calculated amount is ${money(q.calculated.amount)}. Add a note to explain a different amount.`, { note: 'Explain the change.' });
      if (!(typed > 0)) throw new UserError('Enter an amount greater than zero.', { amount: 'Greater than zero.' });
      amount = typed;
    } else {
      if (q.calculated.amount === 0) throw new UserError(q.explanation);
      amount = q.calculated.amount;
    }
    const artists = Math.max(1, Math.round(input.artists || 1));
    const description = `Overtime ${durationText(q.minutes)}${artists > 1 ? `, ${artists} artists` : ''}${input.actualEnd ? ` (finished ${input.actualEnd})` : ''}`;
    return insertCharge(b, { kind: 'OVERTIME', description, quantity: 1, unitPrice: amount, minutes: q.minutes, note: input.note }, user, client, q.explanation);
  });
}

/** Remove a charge entered by mistake. The timeline and audit log keep a record. */
export async function removeBookingCharge(itemId: string, reason: string, user: SessionUser): Promise<void> {
  assertCanCharge(user);
  if (!reason.trim()) throw new UserError('Give a reason for removing the charge.', { reason: 'Required.' });
  await tx(async (client) => {
    const item = await one(
      `SELECT i.*, b.reference, b.status, b.customer_id, b.project_id FROM booking_items i JOIN bookings b ON b.id = i.booking_id
        WHERE i.id = $1 AND b.deleted_at IS NULL FOR UPDATE OF i`,
      [itemId],
      client,
    );
    if (!item) throw new UserError('Charge not found.');
    if (item.status === 'CANCELLED') throw new UserError('This booking is cancelled; its charges can no longer change.');
    await client.query(`DELETE FROM booking_items WHERE id = $1`, [itemId]);
    const amount = roundMoney(item.quantity * item.unit_price);
    const label = CHARGE_KINDS[item.kind as ChargeKind] ?? 'Charge';
    await addActivity(
      'SYSTEM',
      `${label} removed: ${item.description} — ${money(amount)}. Reason: ${reason.trim()}`,
      { bookingId: item.booking_id, customerId: item.customer_id, projectId: item.project_id },
      user,
      client,
      { itemId, kind: item.kind, amount },
    );
    await audit(user, 'delete', 'booking_item', itemId, `${item.reference}: removed ${label} ${money(amount)}: ${reason.trim()}`, null, client);
  });
}
