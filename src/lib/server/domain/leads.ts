import 'server-only';
import { exec, many, one, tx, type Queryable } from '../db';
import { UserError } from '../errors';
import { audit } from '../security';
import type { SessionUser } from '../auth/session';
import {
  LEAD_STATUS_LABELS,
  LEAD_SOURCE_LABELS,
  WHATSAPP_CONSENT_SOURCES,
  type BookingStatus,
  type LeadSource,
  type LeadStatus,
  type ProjectType,
  type WhatsappConsent,
  type WhatsappConsentSource,
} from '@/lib/constants';
import { formatDate, normalizeEmail, normalizePhone } from '@/lib/format';
import { nextReference } from './settings';
import { recordWhatsappConsent } from './consent';
import { addActivity } from './activities';
import { findOrCreateCustomer, mapCustomer, type Customer } from './customers';
import { createBooking } from './bookings';
import { createProjectInTx } from './projects';
import { notifyStaff } from './notifications';
import { createTask } from './tasks';

export interface Lead {
  id: string;
  reference: string;
  customerId: string | null;
  name: string;
  phone: string | null;
  whatsapp: string | null;
  email: string | null;
  source: LeadSource;
  serviceId: string | null;
  serviceTitle: string | null;
  packageId: string | null;
  packageName: string | null;
  eventType: string | null;
  eventDate: string | null;
  preferredTime: string | null;
  location: string | null;
  peopleCount: number;
  estimatedBudget: number | null;
  quotedAmount: number | null;
  message: string | null;
  status: LeadStatus;
  lostReason: string | null;
  nextFollowUpAt: string | null;
  assignedTo: string | null;
  assignedName: string | null;
  convertedAt: string | null;
  convertedBookingId: string | null;
  convertedProjectId: string | null;
  possibleDuplicate: boolean;
  /** Booking-policy version the client agreed to on the website form (null for leads added by staff). */
  termsVersion: number | null;
  termsAcceptedAt: string | null;
  whatsappConsent: WhatsappConsent | null;
  /** NULL = not asked (e.g. added by staff); false = left unticked. */
  photoConsent: boolean | null;
  createdAt: string;
  updatedAt: string;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
const SELECT = `
  SELECT l.*, s.title AS service_title, sp.name AS package_name, tm.name AS assigned_name,
         EXISTS (SELECT 1 FROM leads d WHERE d.id <> l.id AND d.deleted_at IS NULL
                   AND ((l.phone_normalized IS NOT NULL AND d.phone_normalized = l.phone_normalized)
                     OR (l.email_normalized IS NOT NULL AND d.email_normalized = l.email_normalized))) AS possible_duplicate
    FROM leads l
    LEFT JOIN services s ON s.id = l.service_id
    LEFT JOIN service_packages sp ON sp.id = l.package_id
    LEFT JOIN team_members tm ON tm.id = l.assigned_to`;

function map(r: any): Lead {
  return {
    id: r.id,
    reference: r.reference,
    customerId: r.customer_id,
    name: r.name,
    phone: r.phone,
    whatsapp: r.whatsapp,
    email: r.email,
    source: r.source,
    serviceId: r.service_id,
    serviceTitle: r.service_title,
    packageId: r.package_id,
    packageName: r.package_name,
    eventType: r.event_type,
    eventDate: r.event_date,
    preferredTime: r.preferred_time,
    location: r.location,
    peopleCount: r.people_count,
    estimatedBudget: r.estimated_budget,
    quotedAmount: r.quoted_amount,
    message: r.message,
    status: r.status,
    lostReason: r.lost_reason,
    nextFollowUpAt: r.next_follow_up_at ? new Date(r.next_follow_up_at).toISOString() : null,
    assignedTo: r.assigned_to,
    assignedName: r.assigned_name,
    convertedAt: r.converted_at ? new Date(r.converted_at).toISOString() : null,
    convertedBookingId: r.converted_booking_id,
    convertedProjectId: r.converted_project_id,
    possibleDuplicate: r.possible_duplicate,
    termsVersion: r.terms_version ?? null,
    termsAcceptedAt: r.terms_accepted_at ? new Date(r.terms_accepted_at).toISOString() : null,
    whatsappConsent: r.whatsapp_consent ?? null,
    photoConsent: r.photo_consent ?? null,
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
  };
}

export interface LeadInput {
  name: string;
  phone?: string | null;
  whatsapp?: string | null;
  email?: string | null;
  source: LeadSource;
  serviceId?: string | null;
  packageId?: string | null;
  eventType?: string | null;
  eventDate?: string | null;
  preferredTime?: string | null;
  location?: string | null;
  peopleCount?: number;
  estimatedBudget?: number | null;
  quotedAmount?: number | null;
  message?: string | null;
  assignedTo?: string | null;
}

export interface LeadFilters {
  q?: string;
  status?: string[];
  source?: string;
  assignedTo?: string;
  customerId?: string;
  followUp?: 'overdue' | 'today' | 'none';
  eventFrom?: string;
  eventTo?: string;
  sort?: 'created_desc' | 'event_asc' | 'follow_up';
  page?: number;
  pageSize?: number;
}

export async function listLeads(f: LeadFilters): Promise<{ rows: Lead[]; total: number }> {
  const params: unknown[] = [];
  const where = ['l.deleted_at IS NULL'];
  const add = (v: unknown) => {
    params.push(v);
    return `$${params.length}`;
  };
  if (f.q?.trim()) {
    const like = add(`%${f.q.trim().toLowerCase()}%`);
    const digits = f.q.replace(/\D/g, '');
    where.push(`(lower(l.name) LIKE ${like} OR lower(l.reference) LIKE ${like} OR coalesce(l.email_normalized,'') LIKE ${like}
                 OR lower(coalesce(l.location,'')) LIKE ${like}${digits.length >= 4 ? ` OR l.phone_normalized LIKE '%' || ${add(digits)} || '%'` : ''})`);
  }
  if (f.status?.length) where.push(`l.status = ANY(${add(f.status)}::text[])`);
  if (f.source) where.push(`l.source = ${add(f.source)}`);
  if (f.customerId) where.push(`l.customer_id = ${add(f.customerId)}`);
  if (f.assignedTo) where.push(f.assignedTo === 'none' ? 'l.assigned_to IS NULL' : `l.assigned_to = ${add(f.assignedTo)}`);
  if (f.followUp === 'overdue') where.push(`l.next_follow_up_at < now()`);
  if (f.followUp === 'today') where.push(`l.next_follow_up_at::date = CURRENT_DATE`);
  if (f.followUp === 'none') where.push(`l.next_follow_up_at IS NULL AND l.status NOT IN ('CONVERTED','LOST')`);
  if (f.eventFrom) where.push(`l.event_date >= ${add(f.eventFrom)}`);
  if (f.eventTo) where.push(`l.event_date <= ${add(f.eventTo)}`);
  const order =
    f.sort === 'event_asc' ? 'l.event_date ASC NULLS LAST' : f.sort === 'follow_up' ? 'l.next_follow_up_at ASC NULLS LAST' : 'l.created_at DESC';
  const whereSql = where.join(' AND ');
  const countParams = [...params];
  const pageSize = Math.min(f.pageSize ?? 50, 500);
  const rows = await many(`${SELECT} WHERE ${whereSql} ORDER BY ${order} LIMIT ${add(pageSize)} OFFSET ${add(((f.page ?? 1) - 1) * pageSize)}`, params);
  const total = await one<{ n: number }>(`SELECT count(*) AS n FROM leads l WHERE ${whereSql}`, countParams);
  return { rows: rows.map(map), total: total?.n ?? 0 };
}

export async function getLead(id: string, db?: Queryable): Promise<Lead | null> {
  const r = await one(`${SELECT} WHERE l.id = $1 AND l.deleted_at IS NULL`, [id], db);
  return r ? map(r) : null;
}

/** Other leads and customers that share this lead's phone number or email. */
export async function findLeadDuplicates(lead: Pick<Lead, 'id' | 'phone' | 'whatsapp' | 'email'>): Promise<{
  leads: Pick<Lead, 'id' | 'reference' | 'name' | 'status' | 'createdAt'>[];
  customers: Customer[];
}> {
  const phones = [normalizePhone(lead.phone), normalizePhone(lead.whatsapp)].filter(Boolean);
  const email = normalizeEmail(lead.email);
  if (!phones.length && !email) return { leads: [], customers: [] };
  const [leads, customers] = await Promise.all([
    many(
      `SELECT id, reference, name, status, created_at FROM leads
        WHERE id <> $1 AND deleted_at IS NULL AND (phone_normalized = ANY($2::text[]) OR ($3::text IS NOT NULL AND email_normalized = $3))
        ORDER BY created_at DESC LIMIT 10`,
      [lead.id, phones, email],
    ),
    many(
      `SELECT * FROM customers WHERE deleted_at IS NULL AND (phone_normalized = ANY($1::text[]) OR ($2::text IS NOT NULL AND email_normalized = $2)) LIMIT 5`,
      [phones, email],
    ),
  ]);
  return {
    leads: leads.map((r) => ({ id: r.id, reference: r.reference, name: r.name, status: r.status, createdAt: new Date(r.created_at).toISOString() })),
    customers: customers.map(mapCustomer),
  };
}

export async function createLead(
  input: LeadInput,
  user: SessionUser | null,
  opts: {
    followUpInHours?: number;
    /** What the client agreed to on the booking form (terms version, WhatsApp updates, photos). */
    consent?: { termsVersion: number | null; whatsapp: boolean; photos: boolean | null };
  } = {},
): Promise<{ id: string; reference: string; duplicate: boolean }> {
  return tx(async (client) => {
    const reference = await nextReference('L', client);
    const phoneN = normalizePhone(input.phone ?? input.whatsapp);
    const emailN = normalizeEmail(input.email);
    // Link to an existing customer immediately when the contact is already known.
    const existing = await one<{ id: string }>(
      `SELECT id FROM customers WHERE deleted_at IS NULL AND ((phone_normalized IS NOT NULL AND phone_normalized = $1) OR ($2::text IS NOT NULL AND email_normalized = $2)) LIMIT 1`,
      [phoneN, emailN],
      client,
    );
    const dup = await one<{ n: number }>(
      `SELECT count(*) AS n FROM leads WHERE deleted_at IS NULL AND ((phone_normalized IS NOT NULL AND phone_normalized = $1) OR ($2::text IS NOT NULL AND email_normalized = $2))`,
      [phoneN, emailN],
      client,
    );
    const row = await one<{ id: string }>(
      `INSERT INTO leads (reference, customer_id, name, phone, phone_normalized, whatsapp, email, email_normalized, source,
                          service_id, package_id, event_type, event_date, preferred_time, location, people_count,
                          estimated_budget, quoted_amount, message, assigned_to, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21) RETURNING id`,
      [
        reference, existing?.id ?? null, input.name.trim(), input.phone || null, phoneN, input.whatsapp || null,
        input.email || null, emailN, input.source, input.serviceId || null, input.packageId || null, input.eventType || null,
        input.eventDate || null, input.preferredTime || null, input.location || null, input.peopleCount ?? 1,
        input.estimatedBudget ?? null, input.quotedAmount ?? null, input.message || null, input.assignedTo || null,
        user?.id ?? null,
      ],
      client,
    );
    const id = row!.id;
    if (opts.consent) {
      await client.query(
        `UPDATE leads SET terms_version = $2, terms_accepted_at = CASE WHEN $2::int IS NULL THEN NULL ELSE now() END,
                photo_consent = $3 WHERE id = $1`,
        [id, opts.consent.termsVersion, opts.consent.photos],
      );
      if (opts.consent.whatsapp) {
        await recordWhatsappConsent({ consent: 'OPTED_IN', source: 'WEBSITE_FORM', leadId: id, customerId: existing?.id ?? null, phoneNormalized: normalizePhone(input.whatsapp || input.phone) }, user, client);
      }
    }
    await addActivity(
      'SYSTEM',
      user
        ? `Lead added from ${LEAD_SOURCE_LABELS[input.source]}.`
        : input.source === 'WHATSAPP'
          ? 'New enquiry received on WhatsApp.'
          : `Booking request received through the website${input.eventDate ? ` for ${formatDate(input.eventDate)}` : ''}.`,
      { leadId: id, customerId: existing?.id },
      user,
      client,
    );
    // Every new lead gets a first follow-up so it cannot be forgotten.
    const hours = opts.followUpInHours ?? 4;
    await createTask(
      { type: 'FOLLOW_UP', title: `First contact with ${input.name.trim()}`, dueAt: new Date(Date.now() + hours * 3600_000).toISOString(), leadId: id, assignedTo: input.assignedTo ?? null },
      user,
      client,
    );
    if (!user) {
      await notifyStaff(
        'leads.view',
        {
          type: 'NEW_LEAD',
          title: input.source === 'WHATSAPP' ? `New WhatsApp enquiry from ${input.name.trim()}` : `New booking request from ${input.name.trim()}`,
          body: [input.eventType, input.eventDate ? formatDate(input.eventDate) : null, input.location].filter(Boolean).join(' · '),
          link: `/admin/leads/${id}`,
        },
        client,
      );
    } else {
      await audit(user, 'create', 'lead', id, `Created lead ${reference}`, null, client);
    }
    return { id, reference, duplicate: (dup?.n ?? 0) > 0 };
  });
}

export async function updateLead(id: string, input: LeadInput, user: SessionUser): Promise<void> {
  const n = await exec(
    `UPDATE leads SET name=$2, phone=$3, phone_normalized=$4, whatsapp=$5, email=$6, email_normalized=$7, source=$8,
            service_id=$9, package_id=$10, event_type=$11, event_date=$12, preferred_time=$13, location=$14,
            people_count=$15, estimated_budget=$16, quoted_amount=$17, message=$18, assigned_to=$19, updated_at=now()
      WHERE id=$1 AND deleted_at IS NULL`,
    [
      id, input.name.trim(), input.phone || null, normalizePhone(input.phone ?? input.whatsapp), input.whatsapp || null,
      input.email || null, normalizeEmail(input.email), input.source, input.serviceId || null, input.packageId || null,
      input.eventType || null, input.eventDate || null, input.preferredTime || null, input.location || null,
      input.peopleCount ?? 1, input.estimatedBudget ?? null, input.quotedAmount ?? null, input.message || null,
      input.assignedTo || null,
    ],
  );
  if (!n) throw new UserError('Lead not found.');
  await audit(user, 'update', 'lead', id, `Updated lead ${input.name}`);
}

export async function setLeadStatus(
  id: string,
  status: LeadStatus,
  opts: { lostReason?: string | null; note?: string | null },
  user: SessionUser,
): Promise<void> {
  if (status === 'CONVERTED') throw new UserError('Use “Convert to booking” so the booking is created with the lead’s details.');
  if (status === 'LOST' && !opts.lostReason) throw new UserError('Choose a reason before marking a lead as lost.');
  await tx(async (client) => {
    const before = await one<{ status: LeadStatus; customer_id: string | null }>(`SELECT status, customer_id FROM leads WHERE id = $1 FOR UPDATE`, [id], client);
    if (!before) throw new UserError('Lead not found.');
    if (before.status === status) return;
    if (before.status === 'CONVERTED') throw new UserError('This lead is already converted. Manage it from its booking.');
    await client.query(
      `UPDATE leads SET status = $2, lost_reason = CASE WHEN $2 = 'LOST' THEN $3 ELSE NULL END, updated_at = now() WHERE id = $1`,
      [id, status, opts.lostReason ?? null],
    );
    if (status === 'LOST') await client.query(`UPDATE tasks SET status = 'CANCELLED' WHERE lead_id = $1 AND status = 'OPEN'`, [id]);
    await client.query(
      `UPDATE leads SET next_follow_up_at = (SELECT min(due_at) FROM tasks WHERE lead_id = $1 AND status = 'OPEN') WHERE id = $1`,
      [id],
    );
    await addActivity(
      'STATUS_CHANGE',
      `Moved from ${LEAD_STATUS_LABELS[before.status]} to ${LEAD_STATUS_LABELS[status]}.${status === 'LOST' ? ` Reason: ${opts.lostReason}.` : ''}${opts.note ? ` ${opts.note}` : ''}`,
      { leadId: id, customerId: before.customer_id },
      user,
      client,
      { from: before.status, to: status },
    );
  });
}

/** Log a call/WhatsApp/email/meeting. A first contact moves NEW leads to CONTACTED. */
export async function logLeadContact(
  id: string,
  entry: { type: 'CALL' | 'WHATSAPP' | 'EMAIL' | 'SMS' | 'MEETING' | 'NOTE'; body: string; completeFollowUps?: boolean },
  user: SessionUser,
): Promise<void> {
  await tx(async (client) => {
    const lead = await one<{ status: LeadStatus; customer_id: string | null }>(`SELECT status, customer_id FROM leads WHERE id = $1 FOR UPDATE`, [id], client);
    if (!lead) throw new UserError('Lead not found.');
    await addActivity(entry.type, entry.body, { leadId: id, customerId: lead.customer_id }, user, client);
    if (entry.type !== 'NOTE' && lead.status === 'NEW') {
      await client.query(`UPDATE leads SET status = 'CONTACTED', updated_at = now() WHERE id = $1`, [id]);
      await addActivity('STATUS_CHANGE', 'Moved from New lead to Contacted.', { leadId: id }, user, client, { from: 'NEW', to: 'CONTACTED' });
    }
    if (entry.completeFollowUps) {
      await client.query(`UPDATE tasks SET status = 'DONE', completed_at = now() WHERE lead_id = $1 AND status = 'OPEN' AND type = 'FOLLOW_UP' AND due_at <= now() + interval '1 day'`, [id]);
      await client.query(`UPDATE leads SET next_follow_up_at = (SELECT min(due_at) FROM tasks WHERE lead_id = $1 AND status = 'OPEN') WHERE id = $1`, [id]);
    }
  });
}

export interface ConvertInput {
  mode: 'BOOKING' | 'PROJECT';
  customerId?: string | null; // use an existing customer instead of creating one
  title: string;
  eventDate: string;
  startTime?: string | null;
  endTime?: string | null;
  location?: string | null;
  venue?: string | null;
  serviceId?: string | null;
  packageId?: string | null;
  peopleCount: number;
  amount: number; // booking quote or project agreed amount
  status: BookingStatus; // for BOOKING mode
  assignees: string[];
  projectType?: ProjectType;
  requirements?: string | null;
}

/** Turn a lead into a customer + booking (or project) without re-typing anything. */
export async function convertLead(id: string, input: ConvertInput, user: SessionUser): Promise<{ bookingId?: string; projectId?: string; customerId: string; warnings: string[] }> {
  return tx(async (client) => {
    const lead = await getLead(id, client);
    if (!lead) throw new UserError('Lead not found.');
    if (lead.status === 'CONVERTED') throw new UserError('This lead has already been converted.');
    await client.query(`SELECT 1 FROM leads WHERE id = $1 FOR UPDATE`, [id]);

    let customerId = input.customerId || lead.customerId;
    if (!customerId) {
      const { customer } = await findOrCreateCustomer(
        { name: lead.name, phone: lead.phone, whatsapp: lead.whatsapp, email: lead.email, source: LEAD_SOURCE_LABELS[lead.source] },
        user,
        client,
      );
      customerId = customer.id;
    }
    await carryConsentToCustomer(lead, customerId, user, client);

    let bookingId: string | undefined;
    let projectId: string | undefined;
    let warnings: string[] = [];
    if (input.mode === 'BOOKING') {
      const res = await createBooking(
        {
          customerId,
          leadId: id,
          serviceId: input.serviceId ?? lead.serviceId,
          packageId: input.packageId ?? lead.packageId,
          title: input.title,
          eventType: lead.eventType,
          eventDate: input.eventDate,
          startTime: input.startTime ?? null,
          endTime: input.endTime ?? null,
          location: input.location ?? lead.location,
          venue: input.venue ?? null,
          peopleCount: input.peopleCount,
          quotedAmount: input.amount,
          discountAmount: 0,
          status: input.status,
          requirements: input.requirements ?? lead.message,
          assignees: input.assignees,
        },
        user,
        client,
      );
      bookingId = res.id;
      warnings = res.warnings;
    } else {
      projectId = await createProjectInTx(
        {
          title: input.title,
          customerId,
          leadId: id,
          type: input.projectType ?? 'WEDDING',
          venue: input.venue ?? null,
          location: input.location ?? lead.location,
          agreedAmount: input.amount,
          discountAmount: 0,
          status: 'PLANNING',
          instructions: input.requirements ?? lead.message,
          members: input.assignees.map((m) => ({ teamMemberId: m })),
        },
        user,
        client,
      );
      // Keep the date the client asked for: it becomes the project's first session (not yet holding the date).
      const session = await createBooking(
        {
          customerId,
          projectId,
          leadId: id,
          serviceId: input.serviceId ?? lead.serviceId,
          packageId: input.packageId ?? lead.packageId,
          title: lead.eventType ?? 'Main event',
          eventType: lead.eventType,
          eventDate: input.eventDate,
          startTime: input.startTime ?? null,
          endTime: input.endTime ?? null,
          location: input.location ?? lead.location,
          venue: input.venue ?? null,
          peopleCount: input.peopleCount,
          quotedAmount: 0,
          discountAmount: 0,
          status: 'QUOTATION_SENT',
          requirements: null,
          assignees: input.assignees,
        },
        user,
        client,
      );
      warnings = session.warnings;
    }

    await client.query(
      `UPDATE leads SET status = 'CONVERTED', customer_id = $2, converted_at = now(), converted_booking_id = $3,
              converted_project_id = $4, next_follow_up_at = NULL, updated_at = now() WHERE id = $1`,
      [id, customerId, bookingId ?? null, projectId ?? null],
    );
    await client.query(`UPDATE tasks SET status = 'DONE', completed_at = now() WHERE lead_id = $1 AND status = 'OPEN'`, [id]);
    await client.query(`UPDATE activities SET customer_id = $2 WHERE lead_id = $1 AND customer_id IS NULL`, [id, customerId]);
    await client.query(`UPDATE attachments SET customer_id = $2, booking_id = COALESCE(booking_id, $3) WHERE lead_id = $1`, [id, customerId, bookingId ?? null]);
    await addActivity(
      'STATUS_CHANGE',
      input.mode === 'BOOKING' ? 'Converted into a booking.' : 'Converted into a project.',
      { leadId: id, customerId, bookingId, projectId },
      user,
      client,
      { from: lead.status, to: 'CONVERTED' },
    );
    await audit(user, 'convert', 'lead', id, `Converted ${lead.reference}`, { bookingId, projectId }, client);
    return { bookingId, projectId, customerId, warnings };
  });
}

/**
 * Copy what the client decided on their request (WhatsApp updates, photos) onto the customer.
 * The later decision wins, as everywhere else: an older choice never overwrites a newer one.
 */
async function carryConsentToCustomer(lead: Lead, customerId: string, user: SessionUser, db: Queryable): Promise<void> {
  if (lead.whatsappConsent === null && lead.photoConsent === null) return;
  const cust = await one<{ whatsapp_consent: WhatsappConsent | null; whatsapp_consent_at: Date | null; photo_consent: boolean | null; photo_consent_at: Date | null }>(
    `SELECT whatsapp_consent, whatsapp_consent_at, photo_consent, photo_consent_at FROM customers WHERE id = $1 FOR UPDATE`,
    [customerId],
    db,
  );
  if (!cust) return;
  const decidedAt = new Date(lead.termsAcceptedAt ?? lead.createdAt);
  const changes: Record<string, unknown> = {};

  if (lead.whatsappConsent) {
    // When and how it was recorded on the lead: from its consent activity, else the request itself.
    const act = await one<{ body: string; created_at: Date }>(
      `SELECT body, created_at FROM activities WHERE lead_id = $1 AND type = 'SYSTEM'
          AND (body LIKE 'Client agreed to booking updates on WhatsApp (%' OR body LIKE 'Client opted out of WhatsApp messages (%')
        ORDER BY created_at DESC LIMIT 1`,
      [lead.id],
      db,
    );
    const source =
      (Object.entries(WHATSAPP_CONSENT_SOURCES).find(([, label]) => act?.body.includes(`(${label.toLowerCase()})`))?.[0] as WhatsappConsentSource | undefined) ??
      (lead.termsVersion !== null ? 'WEBSITE_FORM' : 'STAFF');
    const at = act ? new Date(act.created_at) : decidedAt;
    const newer = !cust.whatsapp_consent_at || at > new Date(cust.whatsapp_consent_at);
    if (cust.whatsapp_consent === null || (newer && cust.whatsapp_consent !== lead.whatsappConsent)) {
      await db.query(
        `UPDATE customers SET whatsapp_consent = $2, whatsapp_consent_at = $3, whatsapp_consent_source = $4, updated_at = now() WHERE id = $1`,
        [customerId, lead.whatsappConsent, at.toISOString(), source],
      );
      changes.whatsappConsent = { from: cust.whatsapp_consent, to: lead.whatsappConsent };
    }
  }
  if (lead.photoConsent !== null) {
    const newer = !cust.photo_consent_at || decidedAt > new Date(cust.photo_consent_at);
    if (cust.photo_consent === null || (newer && cust.photo_consent !== lead.photoConsent)) {
      await db.query(`UPDATE customers SET photo_consent = $2, photo_consent_at = $3, updated_at = now() WHERE id = $1`, [
        customerId,
        lead.photoConsent,
        decidedAt.toISOString(),
      ]);
      changes.photoConsent = { from: cust.photo_consent, to: lead.photoConsent };
    }
  }
  if (Object.keys(changes).length) {
    await addActivity('SYSTEM', `Client’s choices on WhatsApp updates and photos carried over from request ${lead.reference}.`, { customerId, leadId: lead.id }, user, db, changes);
  }
}

export async function archiveLead(id: string, user: SessionUser): Promise<void> {
  await exec(`UPDATE leads SET deleted_at = now() WHERE id = $1`, [id]);
  await exec(`UPDATE tasks SET status = 'CANCELLED' WHERE lead_id = $1 AND status = 'OPEN'`, [id]);
  await audit(user, 'archive', 'lead', id, 'Archived lead');
}

/** Counts per pipeline stage for the kanban header and dashboard. */
export async function leadPipelineCounts(): Promise<Record<LeadStatus, number>> {
  const rows = await many<{ status: LeadStatus; n: number }>(
    `SELECT status, count(*) AS n FROM leads WHERE deleted_at IS NULL GROUP BY status`,
  );
  const out = Object.fromEntries(Object.keys(LEAD_STATUS_LABELS).map((k) => [k, 0])) as Record<LeadStatus, number>;
  for (const r of rows) out[r.status] = r.n;
  return out;
}
