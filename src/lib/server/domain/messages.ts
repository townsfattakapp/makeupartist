import 'server-only';
import { exec, getPool, many, one, type Queryable } from '../db';
import { audit } from '../security';
import type { SessionUser } from '../auth/session';
import { addActivity } from './activities';
import { loadSettings } from './settings';
import { addDays, formatDate, formatTimeRange, money, normalizePhone } from '@/lib/format';
import { policiesOf } from '@/lib/policies';
import { whatsappConfig } from '../whatsapp/config';
import { quotationUrl } from '@/lib/quotation';
import { OPTIONAL_VARIABLES } from '@/lib/whatsapp';

export interface MessageTemplate {
  id: string;
  key: string;
  name: string;
  channel: 'WHATSAPP' | 'SMS' | 'EMAIL';
  subject: string | null;
  body: string;
  isActive: boolean;
  /** Name of the matching template approved by Meta, needed to message a client outside the 24-hour window. */
  waTemplateName: string | null;
  waLanguage: string;
}

export interface MessageLog {
  id: string;
  channel: string;
  provider: string;
  direction: 'IN' | 'OUT';
  status: 'PREPARED' | 'QUEUED' | 'SENT' | 'DELIVERED' | 'READ' | 'FAILED' | 'RECEIVED';
  toAddress: string;
  phone: string | null;
  body: string;
  messageType: string;
  templateKey: string | null;
  leadId: string | null;
  customerId: string | null;
  bookingId: string | null;
  projectId: string | null;
  customerName: string | null;
  leadName: string | null;
  bookingReference: string | null;
  leadReference: string | null;
  projectReference: string | null;
  createdByName: string | null;
  error: string | null;
  createdAt: string;
}

function mapTemplate(r: Record<string, unknown>): MessageTemplate {
  return {
    id: r.id as string,
    key: r.key as string,
    name: r.name as string,
    channel: r.channel as MessageTemplate['channel'],
    subject: (r.subject as string | null) ?? null,
    body: r.body as string,
    isActive: r.is_active as boolean,
    waTemplateName: (r.wa_template_name as string | null) ?? null,
    waLanguage: (r.wa_language as string | null) || 'en',
  };
}

export async function listTemplates(activeOnly = false): Promise<MessageTemplate[]> {
  const rows = await many(`SELECT * FROM message_templates ${activeOnly ? 'WHERE is_active' : ''} ORDER BY name`);
  return rows.map(mapTemplate);
}

export async function getTemplateByKey(key: string, db?: Queryable): Promise<MessageTemplate | null> {
  const r = await one(`SELECT * FROM message_templates WHERE key = $1`, [key], db);
  return r ? mapTemplate(r) : null;
}

export async function saveTemplate(id: string | null, t: Omit<MessageTemplate, 'id'>, user: SessionUser): Promise<void> {
  const waName = t.waTemplateName?.trim() || null;
  const waLang = t.waLanguage?.trim() || 'en';
  if (id) {
    await exec(
      `UPDATE message_templates SET name=$2, channel=$3, subject=$4, body=$5, is_active=$6, wa_template_name=$7, wa_language=$8, updated_at=now() WHERE id=$1`,
      [id, t.name, t.channel, t.subject, t.body, t.isActive, waName, waLang],
    );
  } else {
    await exec(
      `INSERT INTO message_templates (key, name, channel, subject, body, is_active, wa_template_name, wa_language) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [t.key, t.name, t.channel, t.subject, t.body, t.isActive, waName, waLang],
    );
  }
  await audit(user, id ? 'update' : 'create', 'message_template', id, `Saved template ${t.name}`, waName ? { waTemplateName: waName, waLanguage: waLang } : null);
}

export const TEMPLATE_VARIABLES = [
  'customer_name', 'studio_name', 'studio_phone', 'reference', 'service', 'event_date', 'event_time', 'location', 'amount', 'balance',
  'advance_amount', 'balance_due_date', 'receipt_number', 'payment_amount', 'charge_description', 'charge_amount', 'previous_date',
  'cancellation_charge', 'refund_amount', 'reschedule_fee', 'task_date', 'course', 'quotation_number', 'quotation_link', 'valid_until',
] as const;

export function renderTemplate(body: string, vars: Record<string, string | null | undefined>): string {
  return body.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (_, k: string) => (vars[k] ?? '').toString() || `[${k.replace(/_/g, ' ')}]`);
}

export interface ContextLinks {
  bookingId?: string | null;
  projectId?: string | null;
  leadId?: string | null;
  customerId?: string | null;
  paymentId?: string | null;
  academyApplicationId?: string | null;
  /** A quotation: its link, number, total, advance and end date fill the quotation message. */
  quotationId?: string | null;
}

/** Variables for a booking, project, lead or payment, used to fill templates. */
export async function messageContext(
  links: ContextLinks,
  db: Queryable = getPool(),
): Promise<{
  vars: Record<string, string>;
  to: string | null;
  customerId: string | null;
  leadId: string | null;
  bookingId: string | null;
  projectId: string | null;
  academyApplicationId: string | null;
  /** Variables whose sentence is left out of an editable message when they are empty. */
  optional: string[];
}> {
  const settings = await loadSettings(db);
  const policies = policiesOf(settings);
  const vars: Record<string, string> = { studio_name: settings.studioName ?? '', studio_phone: settings.whatsapp || settings.phone || '' };
  let to: string | null = null;
  let customerId: string | null = links.customerId ?? null;
  let bookingId: string | null = links.bookingId ?? null;
  let projectId: string | null = links.projectId ?? null;
  const leadId: string | null = links.leadId ?? null;
  const advancePct = settings.advancePercent ?? 30;
  const dueDate = (eventDate: string | null) =>
    eventDate && policies.balanceDueDaysBefore !== null ? formatDate(addDays(eventDate, -policies.balanceDueDaysBefore), 'long') : '';

  // A quotation belongs to its booking or project; its own amounts are filled in after theirs.
  const quotation = links.quotationId
    ? await one(`SELECT number, token, total, advance_amount, valid_until, booking_id, project_id, customer_id FROM quotations WHERE id = $1`, [links.quotationId], db)
    : null;
  if (quotation) {
    bookingId = bookingId ?? quotation.booking_id;
    projectId = projectId ?? quotation.project_id;
    customerId = customerId ?? quotation.customer_id;
  }

  if (links.paymentId) {
    const p = await one(`SELECT * FROM payments WHERE id = $1`, [links.paymentId], db);
    if (p) {
      bookingId = bookingId ?? p.booking_id;
      projectId = projectId ?? p.project_id;
      customerId = customerId ?? p.customer_id;
      Object.assign(vars, { receipt_number: p.receipt_number, payment_amount: money(p.amount) });
    }
  }

  if (bookingId) {
    const b = await one(
      `SELECT b.*, c.name AS customer_name, c.phone, c.whatsapp, s.title AS service_title, vc.value, vc.received
         FROM bookings b JOIN customers c ON c.id = b.customer_id LEFT JOIN services s ON s.id = b.service_id
         LEFT JOIN v_contracts vc ON vc.kind = 'BOOKING' AND vc.id = b.id WHERE b.id = $1`,
      [bookingId],
      db,
    );
    if (b) {
      customerId = b.customer_id;
      projectId = projectId ?? b.project_id;
      to = b.whatsapp || b.phone;
      Object.assign(vars, {
        customer_name: b.customer_name.split(' ')[0],
        reference: b.reference,
        service: b.service_title ?? b.title,
        event_date: formatDate(b.event_date, 'long'),
        event_time: formatTimeRange(b.start_time, b.end_time),
        location: [b.venue, b.location].filter(Boolean).join(', '),
        balance_due_date: dueDate(b.event_date),
      });
      if (!b.project_id && b.value != null) {
        Object.assign(vars, {
          amount: money(b.value),
          balance: money(Math.max(0, b.value - b.received)),
          advance_amount: money(Math.round((b.value * advancePct) / 100)),
        });
      }
    }
  }
  if (projectId) {
    const p = await one(
      `SELECT p.*, c.name AS customer_name, c.phone, c.whatsapp, vc.value, vc.received, vc.start_date
         FROM projects p JOIN customers c ON c.id = p.customer_id JOIN v_contracts vc ON vc.kind = 'PROJECT' AND vc.id = p.id WHERE p.id = $1`,
      [projectId],
      db,
    );
    if (p) {
      customerId = p.customer_id;
      to = to ?? (p.whatsapp || p.phone);
      // A session of a project keeps its own date, time and reference; money is the project's.
      Object.assign(vars, {
        customer_name: vars.customer_name || p.customer_name.split(' ')[0],
        reference: vars.reference || p.reference,
        service: vars.service || p.title,
        event_date: vars.event_date || (p.start_date ? formatDate(p.start_date, 'long') : ''),
        location: vars.location || [p.venue, p.location].filter(Boolean).join(', '),
        balance_due_date: vars.balance_due_date || dueDate(p.start_date),
        amount: money(p.value),
        balance: money(Math.max(0, p.value - p.received)),
        advance_amount: money(Math.round((p.value * advancePct) / 100)),
      });
    }
  }
  if (leadId) {
    const l = await one(`SELECT l.*, s.title AS service_title FROM leads l LEFT JOIN services s ON s.id = l.service_id WHERE l.id = $1`, [leadId], db);
    if (l) {
      to = to ?? (l.whatsapp || l.phone);
      customerId = customerId ?? l.customer_id;
      Object.assign(vars, {
        customer_name: vars.customer_name || l.name.split(' ')[0],
        reference: vars.reference || l.reference,
        service: vars.service || l.service_title || l.event_type || '',
        event_date: vars.event_date || (l.event_date ? formatDate(l.event_date, 'long') : 'your event'),
        location: vars.location || l.location || '',
        amount: vars.amount || (l.quoted_amount ? money(l.quoted_amount) : ''),
        advance_amount: vars.advance_amount || (l.quoted_amount ? money(Math.round((l.quoted_amount * advancePct) / 100)) : ''),
      });
    }
  }
  if (!to && customerId) {
    const c = await one(`SELECT name, phone, whatsapp FROM customers WHERE id = $1`, [customerId], db);
    if (c) {
      to = c.whatsapp || c.phone;
      vars.customer_name = vars.customer_name || c.name.split(' ')[0];
    }
  }
  const academyApplicationId = links.academyApplicationId ?? null;
  if (academyApplicationId) {
    const a = await one(
      `SELECT a.name, a.reference, a.phone, a.whatsapp, c.title AS course_title
         FROM academy_applications a LEFT JOIN academy_courses c ON c.id = a.course_id WHERE a.id = $1`,
      [academyApplicationId],
      db,
    );
    if (a) {
      to = to ?? (a.whatsapp || a.phone);
      Object.assign(vars, {
        customer_name: vars.customer_name || a.name.split(' ')[0],
        reference: vars.reference || a.reference,
        course: a.course_title || 'our makeup courses',
      });
    }
  }
  // A payment receipt talks about the payment, not the whole booking value.
  if (vars.payment_amount) vars.amount = vars.payment_amount;
  // A quotation states its own price, which stays as sent even if the booking changes later.
  if (quotation) {
    Object.assign(vars, {
      quotation_number: quotation.number,
      quotation_link: quotationUrl(quotation.token),
      amount: money(quotation.total),
      advance_amount: quotation.advance_amount > 0 ? money(quotation.advance_amount) : '',
      valid_until: quotation.valid_until ? formatDate(quotation.valid_until, 'long') : '',
    });
  }
  const optional: string[] = [...OPTIONAL_VARIABLES];
  // A quotation that asks for no advance: the advance sentence is left out instead of "[advance amount]".
  if (quotation && !vars.advance_amount) optional.push('advance_amount');
  return { vars, to, customerId, leadId, bookingId, projectId, academyApplicationId, optional };
}

/**
 * Record a WhatsApp message opened through a click-to-chat link. We cannot know whether it
 * was actually sent, so it is logged as PREPARED, never SENT.
 */
export async function logPreparedMessage(
  input: {
    to: string;
    body: string;
    templateKey?: string | null;
    leadId?: string | null;
    customerId?: string | null;
    bookingId?: string | null;
    projectId?: string | null;
    academyApplicationId?: string | null;
  },
  user: SessionUser,
  db: Queryable = getPool(),
): Promise<string> {
  const row = await one<{ id: string }>(
    `INSERT INTO messages (channel, provider, status, direction, to_address, phone_normalized, body, template_key, lead_id, customer_id, booking_id, project_id, created_by,
                           academy_application_id)
     VALUES ('WHATSAPP','WA_LINK','PREPARED','OUT',$1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
    [
      input.to, normalizePhone(input.to), input.body, input.templateKey ?? null, input.leadId ?? null, input.customerId ?? null, input.bookingId ?? null,
      input.projectId ?? null, user.id, input.academyApplicationId ?? null,
    ],
    db,
  );
  await addActivity('WHATSAPP', `WhatsApp message prepared: “${input.body.slice(0, 280)}${input.body.length > 280 ? '…' : ''}”`, input, user, db);
  return row!.id;
}

export async function listMessages(f: { customerId?: string; leadId?: string; q?: string; limit?: number } = {}): Promise<MessageLog[]> {
  const q = f.q?.trim() ? `%${f.q.trim().toLowerCase()}%` : null;
  const rows = await many(
    `SELECT m.*, c.name AS customer_name, u.name AS created_by_name, l.name AS lead_name, l.reference AS lead_reference,
            b.reference AS booking_reference, p.reference AS project_reference
       FROM messages m
       LEFT JOIN customers c ON c.id = m.customer_id LEFT JOIN users u ON u.id = m.created_by
       LEFT JOIN leads l ON l.id = m.lead_id LEFT JOIN bookings b ON b.id = m.booking_id LEFT JOIN projects p ON p.id = m.project_id
      WHERE ($1::uuid IS NULL OR m.customer_id = $1) AND ($2::uuid IS NULL OR m.lead_id = $2)
        AND ($4::text IS NULL OR lower(coalesce(c.name, l.name, '')) LIKE $4 OR m.to_address LIKE $4 OR lower(m.body) LIKE $4
             OR lower(coalesce(b.reference, l.reference, p.reference, '')) LIKE $4)
      ORDER BY m.created_at DESC LIMIT $3`,
    [f.customerId ?? null, f.leadId ?? null, f.limit ?? 100, q],
  );
  return rows.map(mapMessage);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function mapMessage(r: Record<string, any>): MessageLog {
  return {
    id: r.id,
    channel: r.channel,
    provider: r.provider,
    direction: r.direction ?? 'OUT',
    status: r.status,
    toAddress: r.to_address,
    phone: r.phone_normalized ?? null,
    body: r.body,
    messageType: r.message_type ?? 'text',
    templateKey: r.template_key,
    leadId: r.lead_id,
    customerId: r.customer_id,
    bookingId: r.booking_id,
    projectId: r.project_id,
    customerName: r.customer_name ?? null,
    leadName: r.lead_name ?? null,
    bookingReference: r.booking_reference ?? null,
    leadReference: r.lead_reference ?? null,
    projectReference: r.project_reference ?? null,
    createdByName: r.created_by_name ?? null,
    error: r.error ?? null,
    createdAt: new Date(r.created_at).toISOString(),
  };
}

/** Which outbound providers are configured. Credentials live in environment variables only. */
export function integrationStatus() {
  const wa = whatsappConfig();
  return {
    whatsappLinks: { configured: true, label: 'WhatsApp click-to-chat', detail: 'Opens WhatsApp with the message filled in. Works without any account setup.' },
    whatsappApi: {
      configured: wa.canSend,
      receiving: wa.canReceive,
      label: 'WhatsApp Business Cloud API',
      detail: wa.canSend
        ? 'Sends booking messages automatically to clients who agreed to WhatsApp updates, and lets the team reply from Messages.'
        : 'Sends booking messages automatically and receives client replies. Needs WHATSAPP_CLOUD_TOKEN and WHATSAPP_PHONE_NUMBER_ID, plus WHATSAPP_APP_SECRET and WHATSAPP_VERIFY_TOKEN for replies.',
    },
    sms: {
      configured: !!(process.env.SMS_PROVIDER && process.env.SMS_API_KEY),
      label: 'SMS gateway',
      detail: 'For SMS reminders through a provider such as MSG91 or Twilio. Needs SMS_PROVIDER and SMS_API_KEY.',
    },
    email: {
      configured: !!(process.env.SMTP_HOST && process.env.SMTP_USER),
      label: 'Email (SMTP)',
      detail: 'For emailed confirmations and receipts. Needs SMTP_HOST, SMTP_PORT, SMTP_USER and SMTP_PASSWORD.',
    },
  };
}
