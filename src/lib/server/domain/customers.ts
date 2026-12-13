import 'server-only';
import { many, one, exec, tx, type Queryable } from '../db';
import { formatDate, normalizeEmail, normalizePhone, todayISO } from '@/lib/format';
import type { WhatsappConsent, WhatsappConsentSource } from '@/lib/constants';
import type { SessionUser } from '../auth/session';
import { audit } from '../security';
import { ForbiddenError, UserError } from '../errors';
import { addActivity } from './activities';
import { recordWhatsappConsent } from './consent';

export interface Customer {
  id: string;
  name: string;
  phone: string | null;
  whatsapp: string | null;
  email: string | null;
  city: string | null;
  address: string | null;
  source: string | null;
  skinType: string | null;
  allergies: string | null;
  preferences: string | null;
  notes: string | null;
  /** NULL = never asked. */
  whatsappConsent: WhatsappConsent | null;
  whatsappConsentAt: string | null;
  whatsappConsentSource: WhatsappConsentSource | null;
  /** NULL = never asked; false = said no or withdrew. */
  photoConsent: boolean | null;
  photoConsentAt: string | null;
  /** Set when the personal data was erased on request; the record stays for the accounts. */
  anonymisedAt: string | null;
  createdAt: string;
}

export interface CustomerListRow extends Customer {
  bookingCount: number;
  upcomingCount: number;
  totalPaid: number;
  lastEventDate: string | null;
  nextEventDate: string | null;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export function mapCustomer(r: any): Customer {
  return {
    id: r.id,
    name: r.name,
    phone: r.phone,
    whatsapp: r.whatsapp,
    email: r.email,
    city: r.city,
    address: r.address,
    source: r.source,
    skinType: r.skin_type,
    allergies: r.allergies,
    preferences: r.preferences,
    notes: r.notes,
    whatsappConsent: r.whatsapp_consent ?? null,
    whatsappConsentAt: r.whatsapp_consent_at ? new Date(r.whatsapp_consent_at).toISOString() : null,
    whatsappConsentSource: r.whatsapp_consent_source ?? null,
    photoConsent: r.photo_consent ?? null,
    photoConsentAt: r.photo_consent_at ? new Date(r.photo_consent_at).toISOString() : null,
    anonymisedAt: r.anonymised_at ? new Date(r.anonymised_at).toISOString() : null,
    createdAt: new Date(r.created_at).toISOString(),
  };
}

export interface CustomerInput {
  name: string;
  phone?: string | null;
  whatsapp?: string | null;
  email?: string | null;
  city?: string | null;
  address?: string | null;
  source?: string | null;
  skinType?: string | null;
  allergies?: string | null;
  preferences?: string | null;
  notes?: string | null;
}

/** Existing customers sharing a phone number or email address. */
export async function findCustomerMatches(
  contact: { phone?: string | null; whatsapp?: string | null; email?: string | null },
  db?: Queryable,
): Promise<Customer[]> {
  const phones = [normalizePhone(contact.phone), normalizePhone(contact.whatsapp)].filter(Boolean);
  const email = normalizeEmail(contact.email);
  if (!phones.length && !email) return [];
  const rows = await many(
    `SELECT * FROM customers
      WHERE deleted_at IS NULL
        AND ((phone_normalized = ANY($1::text[])) OR (whatsapp IS NOT NULL AND regexp_replace(whatsapp, '\\D', '', 'g') = ANY($1::text[]))
             OR ($2::text IS NOT NULL AND email_normalized = $2))
      ORDER BY created_at LIMIT 5`,
    [phones, email],
    db,
  );
  return rows.map(mapCustomer);
}

export async function createCustomer(input: CustomerInput, user: SessionUser | null, db?: Queryable): Promise<Customer> {
  const row = await one(
    `INSERT INTO customers (name, phone, phone_normalized, whatsapp, email, email_normalized, city, address, source,
                            skin_type, allergies, preferences, notes, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
    [
      input.name.trim(),
      input.phone || null,
      normalizePhone(input.phone),
      input.whatsapp || null,
      input.email || null,
      normalizeEmail(input.email),
      input.city || null,
      input.address || null,
      input.source || null,
      input.skinType || null,
      input.allergies || null,
      input.preferences || null,
      input.notes || null,
      user?.id ?? null,
    ],
    db,
  );
  const customer = mapCustomer(row);
  if (user) await audit(user, 'create', 'customer', customer.id, `Created customer ${customer.name}`, null, db);
  return customer;
}

/** Reuse a customer with the same phone/email, otherwise create one. Never duplicates. */
export async function findOrCreateCustomer(
  input: CustomerInput,
  user: SessionUser | null,
  db?: Queryable,
): Promise<{ customer: Customer; created: boolean }> {
  const [match] = await findCustomerMatches(input, db);
  if (match) {
    // Fill gaps without overwriting what staff already recorded.
    await exec(
      `UPDATE customers SET email = COALESCE(email, $2), email_normalized = COALESCE(email_normalized, $3),
              whatsapp = COALESCE(whatsapp, $4), phone = COALESCE(phone, $5), phone_normalized = COALESCE(phone_normalized, $6),
              updated_at = now()
        WHERE id = $1`,
      [match.id, input.email || null, normalizeEmail(input.email), input.whatsapp || null, input.phone || null, normalizePhone(input.phone)],
      db,
    );
    return { customer: match, created: false };
  }
  return { customer: await createCustomer(input, user, db), created: true };
}

export async function updateCustomer(id: string, input: CustomerInput, user: SessionUser): Promise<void> {
  await exec(
    `UPDATE customers SET name=$2, phone=$3, phone_normalized=$4, whatsapp=$5, email=$6, email_normalized=$7, city=$8,
            address=$9, source=$10, skin_type=$11, allergies=$12, preferences=$13, notes=$14, updated_at=now()
      WHERE id=$1 AND deleted_at IS NULL`,
    [
      id, input.name.trim(), input.phone || null, normalizePhone(input.phone), input.whatsapp || null, input.email || null,
      normalizeEmail(input.email), input.city || null, input.address || null, input.source || null, input.skinType || null,
      input.allergies || null, input.preferences || null, input.notes || null,
    ],
  );
  await audit(user, 'update', 'customer', id, `Updated customer ${input.name}`);
}

export async function archiveCustomer(id: string, user: SessionUser): Promise<void> {
  const active = await one<{ n: number }>(
    `SELECT count(*) AS n FROM bookings WHERE customer_id = $1 AND deleted_at IS NULL
        AND status NOT IN ('COMPLETED','CANCELLED')`,
    [id],
  );
  if ((active?.n ?? 0) > 0) {
    throw new UserError('This customer has active bookings. Complete or cancel them before archiving.');
  }
  await exec(`UPDATE customers SET deleted_at = now() WHERE id = $1`, [id]);
  await audit(user, 'archive', 'customer', id, 'Archived customer');
}

export async function getCustomer(id: string): Promise<Customer | null> {
  const row = await one(`SELECT * FROM customers WHERE id = $1 AND deleted_at IS NULL`, [id]);
  return row ? mapCustomer(row) : null;
}

export async function listCustomers(opts: { q?: string; page?: number; pageSize?: number }): Promise<{
  rows: CustomerListRow[];
  total: number;
}> {
  const pageSize = opts.pageSize ?? 25;
  const offset = ((opts.page ?? 1) - 1) * pageSize;
  const q = opts.q?.trim() ? `%${opts.q.trim().toLowerCase()}%` : null;
  const digits = opts.q?.replace(/\D/g, '') || null;
  const where = `c.deleted_at IS NULL AND ($1::text IS NULL OR lower(c.name) LIKE $1 OR c.email_normalized LIKE $1
                 OR lower(coalesce(c.city,'')) LIKE $1 OR ($2::text IS NOT NULL AND length($2) >= 4 AND c.phone_normalized LIKE '%' || $2 || '%'))`;
  const [rows, count] = await Promise.all([
    many(
      `SELECT c.*,
              (SELECT count(*) FROM bookings b WHERE b.customer_id = c.id AND b.deleted_at IS NULL) AS booking_count,
              (SELECT count(*) FROM bookings b WHERE b.customer_id = c.id AND b.deleted_at IS NULL
                  AND b.status NOT IN ('CANCELLED','COMPLETED') AND b.event_date >= CURRENT_DATE) AS upcoming_count,
              (SELECT coalesce(sum(n.net_amount),0) FROM v_payment_net n WHERE n.customer_id = c.id) AS total_paid,
              (SELECT max(b.event_date) FROM bookings b WHERE b.customer_id = c.id AND b.deleted_at IS NULL
                  AND b.status <> 'CANCELLED' AND b.event_date < CURRENT_DATE) AS last_event_date,
              (SELECT min(b.event_date) FROM bookings b WHERE b.customer_id = c.id AND b.deleted_at IS NULL
                  AND b.status <> 'CANCELLED' AND b.event_date >= CURRENT_DATE) AS next_event_date
         FROM customers c WHERE ${where}
        ORDER BY c.created_at DESC LIMIT $3 OFFSET $4`,
      [q, digits, pageSize, offset],
    ),
    one<{ n: number }>(`SELECT count(*) AS n FROM customers c WHERE ${where}`, [q, digits]),
  ]);
  return {
    total: count?.n ?? 0,
    rows: rows.map((r) => ({
      ...mapCustomer(r),
      bookingCount: r.booking_count,
      upcomingCount: r.upcoming_count,
      totalPaid: r.total_paid,
      lastEventDate: r.last_event_date,
      nextEventDate: r.next_event_date,
    })),
  };
}

export async function searchCustomers(q: string, limit = 8): Promise<Customer[]> {
  const like = `%${q.trim().toLowerCase()}%`;
  const digits = q.replace(/\D/g, '');
  const rows = await many(
    `SELECT * FROM customers WHERE deleted_at IS NULL AND (lower(name) LIKE $1 OR email_normalized LIKE $1
        OR (length($2) >= 4 AND phone_normalized LIKE '%' || $2 || '%'))
      ORDER BY lower(name) LIMIT $3`,
    [like, digits, limit],
  );
  return rows.map(mapCustomer);
}

/**
 * Lifetime money for one customer. Committed value and cash received are reported separately.
 * received: every payment from them, net of refunds (course fees included); outstanding:
 * everything they still owe (v_receivables: balances, cancellation charges, course fees).
 */
export async function customerMoney(id: string): Promise<{ committedValue: number; received: number; outstanding: number; contracts: number }> {
  const r = await one<{ committed: number; received: number; outstanding: number; contracts: number }>(
    `SELECT coalesce((SELECT sum(value) FROM v_contracts WHERE customer_id = $1 AND is_committed), 0) AS committed,
            coalesce((SELECT sum(net_amount) FROM v_payment_net WHERE customer_id = $1), 0) AS received,
            coalesce((SELECT sum(value - received) FROM v_receivables WHERE customer_id = $1 AND value - received > 0), 0) AS outstanding,
            (SELECT count(*) FROM v_contracts WHERE customer_id = $1 AND NOT is_cancelled) AS contracts`,
    [id],
  );
  return { committedValue: r?.committed ?? 0, received: r?.received ?? 0, outstanding: r?.outstanding ?? 0, contracts: r?.contracts ?? 0 };
}


// ---------------------------------------------------------------------------
// Consent, data copies and erasure (privacy requests)
// ---------------------------------------------------------------------------

/** The terms each of the customer's booking requests was sent under. */
export async function customerTermsAccepted(id: string): Promise<{ leadId: string; reference: string; version: number; acceptedAt: string }[]> {
  const rows = await many(
    `SELECT id, reference, terms_version, terms_accepted_at FROM leads
      WHERE customer_id = $1 AND deleted_at IS NULL AND terms_version IS NOT NULL
      ORDER BY terms_accepted_at DESC NULLS LAST`,
    [id],
  );
  return rows.map((r) => ({
    leadId: r.id,
    reference: r.reference,
    version: r.terms_version,
    acceptedAt: new Date(r.terms_accepted_at ?? Date.now()).toISOString(),
  }));
}

/** A WhatsApp decision the client told the team about (by phone, in person…). Covers every record with their number. */
export async function setWhatsappConsentByStaff(id: string, consent: WhatsappConsent, user: SessionUser): Promise<void> {
  await tx(async (c) => {
    const row = await one(`SELECT * FROM customers WHERE id = $1 AND deleted_at IS NULL AND anonymised_at IS NULL FOR UPDATE`, [id], c);
    if (!row) throw new UserError('Customer not found.');
    if (row.whatsapp_consent === consent) return;
    await recordWhatsappConsent({ consent, source: 'STAFF', customerId: id, phoneNormalized: normalizePhone(row.whatsapp) ?? row.phone_normalized }, user, c);
    await audit(
      user,
      'update',
      'customer',
      id,
      `Recorded that ${row.name} ${consent === 'OPTED_IN' ? 'agreed to WhatsApp updates' : 'opted out of WhatsApp messages'}`,
      { whatsappConsent: { from: row.whatsapp_consent, to: consent } },
      c,
    );
  });
}

/** Record that the client agreed to, or withdrew, permission to share photos of their look. */
export async function setPhotoConsent(id: string, consent: boolean, user: SessionUser): Promise<void> {
  await tx(async (c) => {
    const row = await one<{ name: string; photo_consent: boolean | null }>(
      `SELECT name, photo_consent FROM customers WHERE id = $1 AND deleted_at IS NULL AND anonymised_at IS NULL FOR UPDATE`,
      [id],
      c,
    );
    if (!row) throw new UserError('Customer not found.');
    if (row.photo_consent === consent) return;
    await c.query(`UPDATE customers SET photo_consent = $2, photo_consent_at = now(), updated_at = now() WHERE id = $1`, [id, consent]);
    await addActivity(
      'SYSTEM',
      consent ? 'Client agreed that photos of their look may be shared (recorded by the team).' : 'Client does not want photos of their look shared (recorded by the team).',
      { customerId: id },
      user,
      c,
    );
    await audit(user, 'update', 'customer', id, `${consent ? 'Recorded' : 'Withdrew'} photo consent for ${row.name}`, { photoConsent: { from: row.photo_consent, to: consent } }, c);
  });
}

/** Bookings that stop an erasure: anything still to happen that holds or is about to hold a date. */
const ERASE_BLOCKING_STATUSES = ['AWAITING_ADVANCE', 'CONFIRMED', 'IN_PREPARATION', 'IN_PROGRESS', 'RESCHEDULED'];

export async function upcomingBookingsBlockingErasure(id: string, db?: Queryable): Promise<{ reference: string; eventDate: string }[]> {
  const rows = await many(
    `SELECT reference, event_date FROM bookings
      WHERE customer_id = $1 AND deleted_at IS NULL AND status = ANY($2::text[]) AND event_date >= $3::date
      ORDER BY event_date`,
    [id, ERASE_BLOCKING_STATUSES, todayISO()],
    db,
  );
  return rows.map((r) => ({ reference: r.reference, eventDate: r.event_date }));
}

/** Everything held about one customer, as a JSON-ready copy for a data-access request. */
export async function exportCustomerData(id: string): Promise<Record<string, unknown> | null> {
  const customer = await one(`SELECT * FROM customers WHERE id = $1 AND deleted_at IS NULL`, [id]);
  if (!customer) return null;
  const leads = await many(
    `SELECT reference, created_at, source, name, phone, whatsapp, email, event_type, event_date, preferred_time, location,
            people_count, message, status, terms_version, terms_accepted_at, whatsapp_consent, photo_consent
       FROM leads WHERE customer_id = $1 AND deleted_at IS NULL ORDER BY created_at`,
    [id],
  );
  const bookings = await many(
    `SELECT b.reference, b.title, b.event_type, b.event_date, b.start_time, b.end_time, b.location, b.venue, b.people_count,
            b.quoted_amount, b.discount_amount, b.status, b.requirements, b.cancelled_at, b.cancelled_by, b.cancellation_charge,
            b.policy_snapshot, s.title AS service
       FROM bookings b LEFT JOIN services s ON s.id = b.service_id
      WHERE b.customer_id = $1 AND b.deleted_at IS NULL ORDER BY b.event_date`,
    [id],
  );
  const projects = await many(
    `SELECT reference, title, type, venue, location, agreed_amount, discount_amount, status, instructions, cancelled_at, cancellation_charge, policy_snapshot
       FROM projects WHERE customer_id = $1 AND deleted_at IS NULL ORDER BY created_at`,
    [id],
  );
  const payments = await many(
    `SELECT p.receipt_number, p.kind, p.amount, p.method, p.paid_on, p.transaction_ref, p.voided_at,
            b.reference AS booking_reference, pr.reference AS project_reference
       FROM payments p LEFT JOIN bookings b ON b.id = p.booking_id LEFT JOIN projects pr ON pr.id = p.project_id
      WHERE p.customer_id = $1 ORDER BY p.paid_on, p.created_at`,
    [id],
  );
  const messages = await many(
    `SELECT m.created_at, m.direction, m.channel, m.to_address, m.subject, m.body, m.status
       FROM messages m
      WHERE m.customer_id = $1 OR m.lead_id IN (SELECT id FROM leads WHERE customer_id = $1)
         OR m.booking_id IN (SELECT id FROM bookings WHERE customer_id = $1)
      ORDER BY m.created_at`,
    [id],
  );
  const quotations = await many(
    `SELECT number, created_at, total, advance_amount, valid_until, sent_at, withdrawn_at, doc
       FROM quotations WHERE customer_id = $1 ORDER BY created_at`,
    [id],
  );
  const files = await many(
    `SELECT a.label, f.filename, f.mime_type, f.size_bytes, a.created_at
       FROM attachments a JOIN files f ON f.id = a.file_id
      WHERE a.customer_id = $1 OR a.lead_id IN (SELECT id FROM leads WHERE customer_id = $1)
         OR a.booking_id IN (SELECT id FROM bookings WHERE customer_id = $1)
      ORDER BY a.created_at`,
    [id],
  );
  const c = mapCustomer(customer);
  return {
    exportedAt: new Date().toISOString(),
    about:
      'A copy of the personal data the studio holds about this client: contact details, booking requests, bookings, quotations, payments, messages and the names of stored files. Staff-only notes are included.',
    customer: {
      name: c.name,
      phone: c.phone,
      whatsapp: c.whatsapp,
      email: c.email,
      city: c.city,
      address: c.address,
      howTheyFoundUs: c.source,
      skinType: c.skinType,
      allergies: c.allergies,
      preferences: c.preferences,
      notes: c.notes,
      whatsappUpdates: c.whatsappConsent,
      whatsappUpdatesRecordedAt: c.whatsappConsentAt,
      whatsappUpdatesSource: c.whatsappConsentSource,
      photosMayBeShared: c.photoConsent,
      photosRecordedAt: c.photoConsentAt,
      firstRecordedAt: c.createdAt,
      erasedAt: c.anonymisedAt,
    },
    bookingRequests: leads,
    bookings,
    projects,
    quotations,
    payments,
    messages,
    files,
  };
}

const ERASED_NAME = 'Erased customer';
const ERASED_TEXT = '[erased]';
/** Activity types written by people, which may hold anything the client said. */
const FREE_TEXT_ACTIVITIES = ['NOTE', 'CALL', 'WHATSAPP', 'EMAIL', 'SMS', 'MEETING'];

/**
 * Erase a customer's personal data on request. The customer row stays (as "Erased customer") so
 * bookings, payments and receipts keep their amounts, dates and references and the accounts
 * still add up. Contact details, notes, message contents, linked enquiries and stored files are
 * removed. Refused while a booking is still to happen.
 */
export async function eraseCustomer(
  id: string,
  user: SessionUser,
): Promise<{ leads: number; messages: number; files: number; activities: number }> {
  if (user.role !== 'OWNER') throw new ForbiddenError('Only the owner can erase a customer’s personal data.');
  return tx(async (c) => {
    const cust = await one(`SELECT * FROM customers WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, [id], c);
    if (!cust) throw new UserError('Customer not found.');
    if (cust.anonymised_at) throw new UserError('This customer’s personal data has already been erased.');
    const upcoming = await upcomingBookingsBlockingErasure(id, c);
    if (upcoming.length) {
      const list = upcoming.map((b) => `${b.reference} on ${formatDate(b.eventDate)}`).join(', ');
      throw new UserError(`This customer has ${upcoming.length === 1 ? 'a booking' : 'bookings'} still to come (${list}). Complete or cancel ${upcoming.length === 1 ? 'it' : 'them'} before erasing their data.`);
    }

    const phones = [cust.phone_normalized, normalizePhone(cust.whatsapp)].filter(Boolean) as string[];
    const email: string | null = cust.email_normalized;
    // Their enquiries: linked ones, and unlinked ones from the same number or email.
    const leadRows = await many<{ id: string; name: string }>(
      `SELECT id, name FROM leads
        WHERE customer_id = $1
           OR (customer_id IS NULL AND (phone_normalized = ANY($2::text[]) OR ($3::text IS NOT NULL AND email_normalized = $3)))
        FOR UPDATE`,
      [id, phones, email],
      c,
    );
    const leadIds = leadRows.map((l) => l.id);
    const bookingIds = (await many<{ id: string }>(`SELECT id FROM bookings WHERE customer_id = $1`, [id], c)).map((r) => r.id);
    const projectIds = (await many<{ id: string }>(`SELECT id FROM projects WHERE customer_id = $1`, [id], c)).map((r) => r.id);
    const names = [...new Set([cust.name, ...leadRows.map((l) => l.name)].map((n: string) => n?.trim()).filter((n): n is string => !!n && n.length >= 2))];
    // Links on activities, messages, attachments, tasks and the outbox.
    const linked = `(customer_id = $1 OR lead_id = ANY($2::uuid[]) OR booking_id = ANY($3::uuid[]) OR project_id = ANY($4::uuid[]))`;
    const linkParams = [id, leadIds, bookingIds, projectIds];

    await c.query(
      `UPDATE customers SET name = $2, phone = NULL, phone_normalized = NULL, whatsapp = NULL, email = NULL, email_normalized = NULL,
              city = NULL, address = NULL, source = NULL, skin_type = NULL, allergies = NULL, preferences = NULL, notes = NULL,
              whatsapp_consent = NULL, whatsapp_consent_at = NULL, whatsapp_consent_source = NULL,
              photo_consent = false, photo_consent_at = now(), anonymised_at = now(), updated_at = now()
        WHERE id = $1`,
      [id, ERASED_NAME],
    );
    if (leadIds.length) {
      await c.query(
        `UPDATE leads SET name = $2, phone = NULL, phone_normalized = NULL, whatsapp = NULL, email = NULL, email_normalized = NULL,
                location = NULL, message = NULL, lost_reason = NULL, whatsapp_consent = NULL, photo_consent = false, updated_at = now()
          WHERE id = ANY($1::uuid[])`,
        [leadIds, ERASED_NAME],
      );
    }
    // Message contents and addresses, including unlinked WhatsApp messages from their number.
    const msg = await c.query(
      `UPDATE messages SET body = $6, subject = NULL, to_address = 'erased', phone_normalized = NULL, media = NULL, error = NULL
        WHERE ${linked} OR (phone_normalized IS NOT NULL AND phone_normalized = ANY($5::text[]))`,
      [...linkParams, phones, ERASED_TEXT],
    );
    await c.query(
      `UPDATE message_outbox SET status = CASE WHEN status IN ('PENDING','READY') THEN 'SKIPPED' ELSE status END,
              skip_reason = CASE WHEN status IN ('PENDING','READY') THEN 'Personal data erased' ELSE skip_reason END,
              processed_at = CASE WHEN status IN ('PENDING','READY') THEN now() ELSE processed_at END,
              vars = '{}'::jsonb, last_error = NULL
        WHERE ${linked}`,
      linkParams,
    );
    // Stored files (reference photos, documents). Receipts kept for expenses and website media are never touched.
    const fileRows = await many<{ file_id: string }>(`SELECT DISTINCT file_id FROM attachments WHERE ${linked}`, linkParams, c);
    const fileIds = fileRows.map((f) => f.file_id);
    await c.query(`DELETE FROM attachments WHERE ${linked}`, linkParams);
    let files = 0;
    if (fileIds.length) {
      const del = await c.query(
        `DELETE FROM files f WHERE f.id = ANY($1::uuid[])
            AND NOT EXISTS (SELECT 1 FROM attachments a WHERE a.file_id = f.id)
            AND NOT EXISTS (SELECT 1 FROM expenses e WHERE e.receipt_file_id = f.id)
            AND NOT EXISTS (SELECT 1 FROM media_assets m WHERE m.file_id = f.id)`,
        [fileIds],
      );
      files = del.rowCount ?? 0;
    }
    const act = await c.query(
      `UPDATE activities SET body = $5, meta = NULL WHERE ${linked} AND type = ANY($6::text[])`,
      [...linkParams, ERASED_TEXT, FREE_TEXT_ACTIVITIES],
    );
    await c.query(`UPDATE tasks SET notes = NULL WHERE ${linked}`, linkParams);
    await c.query(
      `UPDATE bookings SET location = NULL, venue = NULL, requirements = NULL, internal_notes = NULL, cancel_reason = NULL, updated_at = now()
        WHERE id = ANY($1::uuid[])`,
      [bookingIds],
    );
    await c.query(
      `UPDATE projects SET venue = NULL, location = NULL, instructions = NULL, cancel_reason = NULL, updated_at = now() WHERE id = ANY($1::uuid[])`,
      [projectIds],
    );
    await c.query(`UPDATE payments SET notes = NULL WHERE customer_id = $1`, [id]);
    // Quotations hold the client's name and event details and are not accounting records: removed, links stop working.
    await c.query(`DELETE FROM quotations WHERE customer_id = $1 OR booking_id = ANY($2::uuid[]) OR project_id = ANY($3::uuid[])`, [id, bookingIds, projectIds]);
    // Names typed into titles ("First contact with …", "… wedding") become "erased customer".
    for (const name of names) {
      await c.query(`UPDATE tasks SET title = replace(title, $5, 'erased customer') WHERE ${linked}`, [...linkParams, name]);
      await c.query(`UPDATE bookings SET title = replace(title, $2, 'erased customer') WHERE id = ANY($1::uuid[])`, [bookingIds, name]);
      await c.query(`UPDATE projects SET title = replace(title, $2, 'erased customer') WHERE id = ANY($1::uuid[])`, [projectIds, name]);
      await c.query(`UPDATE notifications SET title = replace(title, $1, 'erased customer'), body = NULL WHERE strpos(title, $1) > 0`, [name]);
    }
    // Rate-limit counters keyed by their number.
    for (const p of phones) await c.query(`DELETE FROM rate_limits WHERE key = $1`, [`book:phone:${p.slice(-10)}`]);

    const counts = { leads: leadIds.length, messages: msg.rowCount ?? 0, files, activities: act.rowCount ?? 0 };
    await addActivity('SYSTEM', 'Personal data erased on request. Bookings, payments and receipts were kept with their amounts, dates and references.', { customerId: id }, user, c);
    await audit(user, 'erase', 'customer', id, `Erased the personal data of customer ${id.slice(0, 8)} on request`, counts, c);
    return counts;
  });
}
