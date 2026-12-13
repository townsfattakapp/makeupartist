import 'server-only';
import { randomBytes } from 'node:crypto';
import { getPool, many, one, tx, type Queryable } from '../db';
import { ForbiddenError, UserError } from '../errors';
import { audit } from '../security';
import type { SessionUser } from '../auth/session';
import { can } from '@/lib/permissions';
import { BLOCKING_BOOKING_STATUSES, PROJECT_TYPES, type BookingStatus, type ProjectType } from '@/lib/constants';
import { formatDate, money, roundMoney, todayISO } from '@/lib/format';
import type { StudioPolicies } from '@/lib/policies';
import { SITE_URL } from '@/components/site/lib';
import {
  LIVE_STATES,
  SENT_VIA_LABELS,
  defaultAdvance,
  defaultValidUntil,
  priceFingerprint,
  quotationNumber,
  quotationState,
  quotationTerms,
  type QuotationDoc,
  type QuotationLine,
  type QuotationSentVia,
  type QuotationSession,
  type QuotationState,
} from '@/lib/quotation';
import { loadSettings } from './settings';
import { policiesForBooking, policiesForProject } from './charges';
import { addActivity } from './activities';
import { setBookingStatus } from './bookings';

// Quotations for standalone bookings and for projects (a project's price lives on the project,
// so its sessions never get a quotation of their own). See migrations/011_quotations.sql.

export type QuotationTarget = { kind: 'BOOKING'; id: string } | { kind: 'PROJECT'; id: string };

/** Statuses that move to "Quotation sent" once a quotation goes to the client. */
const BEFORE_QUOTATION: BookingStatus[] = ['INQUIRY', 'CONTACTED', 'CONSULTATION_SCHEDULED'];
const COMMITTED_PROJECT = ['CONFIRMED', 'IN_PROGRESS', 'COMPLETED'];

interface Contract {
  kind: 'BOOKING' | 'PROJECT';
  id: string;
  reference: string;
  customerId: string;
  customerName: string;
  title: string;
  committed: boolean;
  cancelled: boolean;
  sessions: QuotationSession[];
  /** Sessions (or the booking itself) with their status, for moving them to "Quotation sent". */
  bookings: { id: string; status: BookingStatus }[];
  lines: QuotationLine[];
  discount: number;
  subtotal: number;
  total: number;
  received: number;
  policy: StudioPolicies;
  /** Why a quotation cannot be made now, or null. */
  blocked: string | null;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
const place = (r: any) => [r.venue, r.location].filter(Boolean).join(', ') || null;
const session = (r: any): QuotationSession => ({
  date: r.event_date,
  start: r.start_time?.slice(0, 5) ?? null,
  end: r.end_time?.slice(0, 5) ?? null,
  title: r.title,
  place: place(r),
  people: r.people_count ?? 1,
});
const line = (description: string, detail: string | null, quantity: number, unitPrice: number): QuotationLine => ({
  description,
  detail,
  quantity,
  unitPrice,
  amount: roundMoney(quantity * unitPrice),
});

async function loadContract(target: QuotationTarget, db: Queryable): Promise<Contract | null> {
  if (target.kind === 'BOOKING') {
    const b = await one(
      `SELECT b.*, c.name AS customer_name, s.title AS service_title, sp.name AS package_name, pr.reference AS project_reference,
              vc.value, vc.received
         FROM bookings b JOIN customers c ON c.id = b.customer_id
         LEFT JOIN services s ON s.id = b.service_id LEFT JOIN service_packages sp ON sp.id = b.package_id
         LEFT JOIN projects pr ON pr.id = b.project_id
         LEFT JOIN v_contracts vc ON vc.kind = 'BOOKING' AND vc.id = b.id
        WHERE b.id = $1 AND b.deleted_at IS NULL`,
      [target.id],
      db,
    );
    if (!b) return null;
    const items = await many(`SELECT * FROM booking_items WHERE booking_id = $1 ORDER BY created_at`, [target.id], db);
    const lines: QuotationLine[] = [];
    if (b.quoted_amount > 0) {
      const what = [b.service_title, b.package_name].filter(Boolean).join(' · ') || b.title;
      lines.push(line(what, b.people_count > 1 ? `For ${b.people_count} people` : null, 1, b.quoted_amount));
    }
    for (const i of items) lines.push(line(i.description, null, i.quantity, i.unit_price));
    const subtotal = roundMoney(lines.reduce((s, l) => s + l.amount, 0));
    const total = roundMoney(subtotal - b.discount_amount);
    const blocked = b.project_id
      ? `This session is part of project ${b.project_reference}, which carries the price. Make the quotation on the project.`
      : b.status === 'CANCELLED'
        ? 'This booking is cancelled.'
        : b.status === 'COMPLETED'
          ? 'This booking is completed.'
          : !(total > 0)
            ? 'Add a price to the booking first.'
            : null;
    if (!b.project_id && b.status !== 'CANCELLED' && Math.abs(total - (b.value ?? 0)) > 0.005) {
      throw new Error(`Quotation lines for ${b.reference} add up to ${total}, the booking value is ${b.value}.`);
    }
    return {
      kind: 'BOOKING',
      id: b.id,
      reference: b.reference,
      customerId: b.customer_id,
      customerName: b.customer_name,
      title: b.title,
      committed: BLOCKING_BOOKING_STATUSES.includes(b.status),
      cancelled: b.status === 'CANCELLED',
      sessions: [session(b)],
      bookings: [{ id: b.id, status: b.status }],
      lines,
      discount: b.discount_amount,
      subtotal,
      total,
      received: b.received ?? 0,
      policy: await policiesForBooking(b.id, db),
      blocked,
    };
  }

  const p = await one(
    `SELECT p.*, c.name AS customer_name, vc.value, vc.received
       FROM projects p JOIN customers c ON c.id = p.customer_id
       JOIN v_contracts vc ON vc.kind = 'PROJECT' AND vc.id = p.id
      WHERE p.id = $1 AND p.deleted_at IS NULL`,
    [target.id],
    db,
  );
  if (!p) return null;
  const sessions = await many(
    `SELECT id, title, event_date, start_time, end_time, venue, location, people_count, status
       FROM bookings WHERE project_id = $1 AND deleted_at IS NULL ORDER BY event_date, start_time NULLS LAST`,
    [target.id],
    db,
  );
  // Every session's charges count in the project value, a cancelled session's too (see 010_receivables.sql).
  const items = await many(
    `SELECT i.*, b.title AS session_title, b.event_date FROM booking_items i JOIN bookings b ON b.id = i.booking_id
      WHERE b.project_id = $1 AND b.deleted_at IS NULL ORDER BY b.event_date, b.start_time NULLS LAST, i.created_at`,
    [target.id],
    db,
  );
  const live = sessions.filter((s) => s.status !== 'CANCELLED');
  const lines: QuotationLine[] = [];
  if (p.agreed_amount > 0) {
    const n = live.length;
    lines.push(line(p.title, `${PROJECT_TYPES[p.type as ProjectType]} · ${n} ${n === 1 ? 'session' : 'sessions'}`, 1, p.agreed_amount));
  }
  for (const i of items) lines.push(line(i.description, `${i.session_title}, ${formatDate(i.event_date)}`, i.quantity, i.unit_price));
  const subtotal = roundMoney(lines.reduce((s, l) => s + l.amount, 0));
  const total = roundMoney(subtotal - p.discount_amount);
  const blocked =
    p.status === 'CANCELLED'
      ? 'This project is cancelled.'
      : p.status === 'COMPLETED'
        ? 'This project is completed.'
        : !live.length
          ? 'Add a session with its date to the project first.'
          : !(total > 0)
            ? 'Add the agreed amount to the project first.'
            : null;
  if (p.status !== 'CANCELLED' && Math.abs(total - (p.value ?? 0)) > 0.005) {
    throw new Error(`Quotation lines for ${p.reference} add up to ${total}, the project value is ${p.value}.`);
  }
  return {
    kind: 'PROJECT',
    id: p.id,
    reference: p.reference,
    customerId: p.customer_id,
    customerName: p.customer_name,
    title: p.title,
    committed: COMMITTED_PROJECT.includes(p.status),
    cancelled: p.status === 'CANCELLED',
    sessions: live.map(session),
    bookings: live.map((s) => ({ id: s.id, status: s.status })),
    lines,
    discount: p.discount_amount,
    subtotal,
    total,
    received: p.received ?? 0,
    policy: await policiesForProject(p.id, db),
    blocked,
  };
}

async function nextRevision(target: QuotationTarget, db: Queryable): Promise<number> {
  const col = target.kind === 'BOOKING' ? 'booking_id' : 'project_id';
  const r = await one<{ n: number | null }>(`SELECT max(revision) AS n FROM quotations WHERE ${col} = $1`, [target.id], db);
  return (r?.n ?? 0) + 1;
}

export interface QuotationOptions {
  /** undefined: the default from the policies; null: no end date. */
  validUntil?: string | null;
  /** undefined or null: the default advance from the policies. */
  advance?: number | null;
  note?: string | null;
}

export interface QuotationDraft {
  doc: QuotationDoc;
  /** The revision this quotation would be (1 for the first). */
  revision: number;
  blocked: string | null;
  defaults: { validUntil: string | null; advance: number; advancePercent: number; validityDays: number | null };
}

/** The quotation as it would be made now, from the booking or project as it stands. */
export async function quotationDraft(target: QuotationTarget, opts: QuotationOptions = {}, db: Queryable = getPool()): Promise<QuotationDraft | null> {
  const c = await loadContract(target, db);
  if (!c) return null;
  const settings = await loadSettings(db);
  const today = todayISO();
  const firstDate = c.sessions[0]?.date ?? null;
  const defaults = {
    validUntil: defaultValidUntil(today, c.policy.quoteValidityDays, firstDate),
    advance: defaultAdvance(c.total, c.policy.advancePercent),
    advancePercent: c.policy.advancePercent,
    validityDays: c.policy.quoteValidityDays,
  };
  const validUntil = opts.validUntil === undefined ? defaults.validUntil : opts.validUntil;
  const advance = opts.advance === undefined || opts.advance === null ? defaults.advance : roundMoney(opts.advance);
  const revision = await nextRevision(target, db);
  const doc: QuotationDoc = {
    version: 1,
    number: quotationNumber(c.reference, revision),
    kind: c.kind,
    reference: c.reference,
    issuedOn: today,
    validUntil,
    studio: {
      name: settings.studioName,
      legalName: settings.legalName,
      address: [settings.address, settings.city].filter(Boolean).join(', ') || null,
      phone: settings.whatsapp || settings.phone || null,
      email: settings.contactEmail || null,
      gstNumber: settings.gstNumber,
      website: SITE_URL.replace(/^https?:\/\//, ''),
    },
    client: { name: c.customerName },
    title: c.title,
    sessions: c.sessions,
    lines: c.lines,
    subtotal: c.subtotal,
    discount: c.discount,
    total: c.total,
    advance,
    receivedSoFar: c.received > 0 ? c.received : 0,
    note: opts.note?.trim() || null,
    terms: quotationTerms({ total: c.total, advance, validUntil, firstDate, issuedOn: today, policy: c.policy }),
    policiesUrl: `${SITE_URL}/policies`,
    fingerprint: priceFingerprint(c),
  };
  return { doc, revision, blocked: c.blocked, defaults };
}

function assertCanQuote(user: SessionUser, target: QuotationTarget) {
  if (!can(user.role, 'finance.view')) throw new ForbiddenError('Your role cannot see prices, so it cannot make or change quotations.');
  if (!can(user.role, target.kind === 'BOOKING' ? 'bookings.edit' : 'projects.edit')) throw new ForbiddenError();
}

const linksOf = (q: { booking_id: string | null; project_id: string | null; customer_id: string }) =>
  q.booking_id ? { bookingId: q.booking_id, customerId: q.customer_id } : { projectId: q.project_id, customerId: q.customer_id };

/** Make a quotation from the booking or project as it stands. The copy stored never changes. */
export async function createQuotation(
  target: QuotationTarget,
  input: QuotationOptions,
  user: SessionUser,
): Promise<{ id: string; number: string; token: string }> {
  assertCanQuote(user, target);
  const today = todayISO();
  if (input.validUntil && input.validUntil < today) {
    throw new UserError('The price cannot hold until a date that has passed.', { validUntil: 'Choose today or a later date.' });
  }
  return tx(async (client) => {
    // One quotation at a time per booking or project, so revisions never collide.
    const table = target.kind === 'BOOKING' ? 'bookings' : 'projects';
    const locked = await one(`SELECT id FROM ${table} WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, [target.id], client);
    if (!locked) throw new UserError(target.kind === 'BOOKING' ? 'Booking not found.' : 'Project not found.');
    const draft = await quotationDraft(target, input, client);
    if (!draft) throw new UserError('Not found.');
    if (draft.blocked) throw new UserError(draft.blocked);
    const { doc, revision } = draft;
    if (doc.advance < 0 || doc.advance > doc.total) {
      throw new UserError(`The advance must be between ₹0 and the total (${money(doc.total)}).`, { advance: 'Too high.' });
    }
    const token = randomBytes(24).toString('base64url');
    const customer = await one<{ customer_id: string }>(`SELECT customer_id FROM ${table} WHERE id = $1`, [target.id], client);
    const row = await one<{ id: string }>(
      `INSERT INTO quotations (booking_id, project_id, customer_id, revision, number, token, total, advance_amount, valid_until, doc, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
      [
        target.kind === 'BOOKING' ? target.id : null, target.kind === 'PROJECT' ? target.id : null, customer!.customer_id, revision, doc.number,
        token, doc.total, doc.advance, doc.validUntil, JSON.stringify(doc), user.id,
      ],
      client,
    );
    const id = row!.id;
    const links = target.kind === 'BOOKING' ? { bookingId: target.id, customerId: customer!.customer_id } : { projectId: target.id, customerId: customer!.customer_id };
    await addActivity(
      'QUOTATION',
      `Quotation ${doc.number} made: ${money(doc.total)}${doc.advance > 0 ? `, advance ${money(doc.advance)}` : ''}${doc.validUntil ? `, price holds until ${formatDate(doc.validUntil)}` : ''}.`,
      links,
      user,
      client,
      { quotationId: id, number: doc.number, total: doc.total },
    );
    await audit(user, 'create', 'quotation', id, `Made quotation ${doc.number}`, { total: doc.total, advance: doc.advance, validUntil: doc.validUntil }, client);
    return { id, number: doc.number, token };
  });
}

export interface QuotationRow {
  id: string;
  number: string;
  revision: number;
  token: string;
  total: number;
  advance: number;
  validUntil: string | null;
  sentAt: string | null;
  sentVia: QuotationSentVia | null;
  withdrawnAt: string | null;
  withdrawnReason: string | null;
  createdAt: string;
  createdByName: string | null;
  state: QuotationState;
  doc: QuotationDoc;
}

const SELECT_Q = `
  SELECT q.*, u.name AS created_by_name,
         b.status AS booking_status, b.deleted_at AS booking_deleted, p.status AS project_status, p.deleted_at AS project_deleted,
         -- Every quotation older than the newest is replaced, even when the newest was withdrawn.
         (SELECT max(q2.revision) FROM quotations q2 WHERE q2.booking_id = q.booking_id OR q2.project_id = q.project_id) AS latest_revision
    FROM quotations q
    LEFT JOIN users u ON u.id = q.created_by
    LEFT JOIN bookings b ON b.id = q.booking_id
    LEFT JOIN projects p ON p.id = q.project_id`;

function stateOf(r: any, today: string): QuotationState {
  const committed = r.booking_id ? BLOCKING_BOOKING_STATUSES.includes(r.booking_status) : COMMITTED_PROJECT.includes(r.project_status);
  const cancelled = (r.booking_status ?? r.project_status) === 'CANCELLED';
  const gone = !!(r.booking_deleted ?? r.project_deleted);
  return quotationState(
    { validUntil: r.valid_until, withdrawnAt: r.withdrawn_at, isLatest: r.revision === r.latest_revision },
    { committed, cancelled, gone },
    today,
  );
}

function mapRow(r: any, today: string): QuotationRow {
  return {
    id: r.id,
    number: r.number,
    revision: r.revision,
    token: r.token,
    total: r.total,
    advance: r.advance_amount,
    validUntil: r.valid_until,
    sentAt: r.sent_at ? new Date(r.sent_at).toISOString() : null,
    sentVia: r.sent_via ?? null,
    withdrawnAt: r.withdrawn_at ? new Date(r.withdrawn_at).toISOString() : null,
    withdrawnReason: r.withdrawn_reason ?? null,
    createdAt: new Date(r.created_at).toISOString(),
    createdByName: r.created_by_name ?? null,
    state: stateOf(r, today),
    doc: r.doc,
  };
}

/** Every quotation for a booking or project, newest first. */
export async function listQuotations(target: QuotationTarget, db: Queryable = getPool()): Promise<QuotationRow[]> {
  const col = target.kind === 'BOOKING' ? 'q.booking_id' : 'q.project_id';
  const rows = await many(`${SELECT_Q} WHERE ${col} = $1 ORDER BY q.revision DESC`, [target.id], db);
  const today = todayISO();
  return rows.map((r) => mapRow(r, today));
}

export interface QuotationSummary {
  /** The newest quotation (it may have been withdrawn). */
  latest: QuotationRow | null;
  /** The client still has to decide on it, and the price, dates or lines changed since it was made. */
  stale: boolean;
}

/** Before confirmation, a quotation that no longer matches the booking needs replacing. */
export function isStale(latest: QuotationRow | null, draft: QuotationDraft | null): boolean {
  return !!latest && !!draft && !draft.blocked && (latest.state === 'CURRENT' || latest.state === 'EXPIRED') && latest.doc.fingerprint !== draft.doc.fingerprint;
}

/** The newest quotation and whether the booking changed since. */
export async function quotationSummary(target: QuotationTarget): Promise<QuotationSummary> {
  const [rows, draft] = await Promise.all([listQuotations(target), quotationDraft(target)]);
  const latest = rows[0] ?? null;
  return { latest, stale: isStale(latest, draft) };
}

/** What the client sees at /quote/[token]. Null when there is no such quotation. */
export async function quotationForClient(token: string): Promise<{ row: QuotationRow; latestToken: string | null } | null> {
  const r = await one(`${SELECT_Q} WHERE q.token = $1`, [token]);
  if (!r) return null;
  const row = mapRow(r, todayISO());
  let latestToken: string | null = null;
  if (row.state === 'REPLACED') {
    const l = await one<{ token: string }>(
      `SELECT token FROM quotations WHERE revision = $3 AND withdrawn_at IS NULL AND (booking_id = $1 OR project_id = $2)`,
      [r.booking_id, r.project_id, r.latest_revision],
    );
    latestToken = l?.token ?? null;
  }
  return { row, latestToken };
}

async function lockQuotation(id: string, db: Queryable): Promise<{ raw: any; row: QuotationRow }> {
  const raw = await one(`${SELECT_Q} WHERE q.id = $1 FOR UPDATE OF q`, [id], db);
  if (!raw) throw new UserError('Quotation not found.');
  return { raw, row: mapRow(raw, todayISO()) };
}

/** Refuse to send a quotation the client should no longer act on. */
export async function assertQuotationSendable(id: string, db: Queryable = getPool()): Promise<void> {
  const raw = await one(`${SELECT_Q} WHERE q.id = $1`, [id], db);
  if (!raw) throw new UserError('Quotation not found.');
  const state = stateOf(raw, todayISO());
  if (!LIVE_STATES.includes(state)) {
    throw new UserError(
      state === 'REPLACED'
        ? `A newer quotation replaces ${raw.number}. Send the newer one.`
        : state === 'WITHDRAWN'
          ? `${raw.number} was withdrawn.`
          : 'The booking is cancelled, so this quotation no longer applies.',
    );
  }
}

/**
 * The quotation has gone to the client: record when and how, and move the booking (or the
 * project's sessions) from the early stages to "Quotation sent". Nothing else changes: the date
 * is still not held, and no money is recorded.
 */
export async function markQuotationSent(id: string, via: QuotationSentVia, user: SessionUser): Promise<{ moved: number }> {
  const result = await tx(async (client) => {
    const { raw, row } = await lockQuotation(id, client);
    if (!LIVE_STATES.includes(row.state)) await assertQuotationSendable(id, client);
    await client.query(`UPDATE quotations SET sent_at = COALESCE(sent_at, now()), sent_via = $2 WHERE id = $1`, [id, via]);
    const label = SENT_VIA_LABELS[via].toLowerCase();
    await addActivity('QUOTATION', `Quotation ${row.number} (${money(row.total)}): ${label}.`, linksOf(raw), user, client, { quotationId: id, via });
    await audit(user, 'send', 'quotation', id, `Quotation ${row.number}: ${label}`, { via }, client);
    const target: QuotationTarget = raw.booking_id ? { kind: 'BOOKING', id: raw.booking_id } : { kind: 'PROJECT', id: raw.project_id };
    const contract = await loadContract(target, client);
    return { number: row.number, toMove: (contract?.bookings ?? []).filter((b) => BEFORE_QUOTATION.includes(b.status)).map((b) => b.id) };
  });
  // Ordinary status moves (no date is held), each through the same path as a manual change.
  for (const bookingId of result.toMove) await setBookingStatus(bookingId, 'QUOTATION_SENT', `Quotation ${result.number} sent.`, user);
  return { moved: result.toMove.length };
}

/**
 * A WhatsApp message went out from the quotation's composer. It counts as sending the quotation
 * when it is the quotation message or carries the quotation's link.
 */
export async function noteQuotationMessage(
  id: string,
  m: { body: string; templateKey: string | null; via: 'WHATSAPP_API' | 'WHATSAPP_LINK' },
  user: SessionUser,
): Promise<boolean> {
  const q = await one<{ token: string }>(`SELECT token FROM quotations WHERE id = $1`, [id]);
  if (!q || !(m.templateKey === 'quotation' || m.body.includes(q.token))) return false;
  await markQuotationSent(id, m.via, user);
  return true;
}

/** Withdraw a quotation: the client's link then says it no longer applies. */
export async function withdrawQuotation(id: string, reason: string | null, user: SessionUser): Promise<void> {
  await tx(async (client) => {
    const { raw, row } = await lockQuotation(id, client);
    assertCanQuote(user, raw.booking_id ? { kind: 'BOOKING', id: raw.booking_id } : { kind: 'PROJECT', id: raw.project_id });
    if (row.withdrawnAt) return;
    await client.query(`UPDATE quotations SET withdrawn_at = now(), withdrawn_reason = $2 WHERE id = $1`, [id, reason?.trim() || null]);
    await addActivity('QUOTATION', `Quotation ${row.number} withdrawn.${reason?.trim() ? ` Reason: ${reason.trim().replace(/[.\s]+$/, '')}.` : ''}`, linksOf(raw), user, client, { quotationId: id });
    await audit(user, 'withdraw', 'quotation', id, `Withdrew quotation ${row.number}`, reason ? { reason } : null, client);
  });
}

/** Booking or project for a quotation id (for page links and permission checks). */
export async function quotationTargetOf(id: string): Promise<QuotationTarget | null> {
  const r = await one<{ booking_id: string | null; project_id: string | null }>(`SELECT booking_id, project_id FROM quotations WHERE id = $1`, [id]);
  if (!r) return null;
  return r.booking_id ? { kind: 'BOOKING', id: r.booking_id } : { kind: 'PROJECT', id: r.project_id! };
}

export { assertCanQuote };

export interface QuoteTarget {
  kind: 'BOOKING' | 'PROJECT';
  id: string;
  reference: string;
  title: string;
  /** The booking's date, or a project's first session (null before it has one). */
  date: string | null;
  status: string;
  /** The newest quotation, if any. */
  latest: { number: string; state: QuotationState; sentAt: string | null } | null;
}

/**
 * A client's bookings and projects that can still be quoted (not cancelled or completed),
 * soonest first. Sessions of a project are left out: the project carries their price.
 */
export async function openQuoteTargets(customerId: string, db: Queryable = getPool()): Promise<QuoteTarget[]> {
  const rows = await many<{ kind: 'BOOKING' | 'PROJECT'; id: string; reference: string; title: string; date: string | null; status: string }>(
    `SELECT * FROM (
       SELECT 'BOOKING' AS kind, b.id, b.reference, b.title, b.event_date AS date, b.status
         FROM bookings b
        WHERE b.customer_id = $1 AND b.project_id IS NULL AND b.deleted_at IS NULL AND b.status NOT IN ('CANCELLED','COMPLETED')
       UNION ALL
       SELECT 'PROJECT', p.id, p.reference, p.title,
              (SELECT min(s.event_date) FROM bookings s WHERE s.project_id = p.id AND s.deleted_at IS NULL AND s.status <> 'CANCELLED'),
              p.status
         FROM projects p
        WHERE p.customer_id = $1 AND p.deleted_at IS NULL AND p.status NOT IN ('CANCELLED','COMPLETED')
     ) t
     ORDER BY t.date NULLS LAST, t.reference
     LIMIT 12`,
    [customerId],
    db,
  );
  return Promise.all(
    rows.map(async (r) => {
      const [latest] = await listQuotations({ kind: r.kind, id: r.id }, db);
      return { ...r, latest: latest ? { number: latest.number, state: latest.state, sentAt: latest.sentAt } : null };
    }),
  );
}
