import 'server-only';
import { exec, getPool, one, type Queryable } from '../db';
import type { SessionUser } from '../auth/session';
import type { ActivityLinks } from '../domain/activities';
import { addActivity, addAcademyApplicationEvent } from '../domain/activities';
import { whatsappConsentFor } from '../domain/consent';
import { getTemplateByKey, messageContext, renderTemplate, type ContextLinks } from '../domain/messages';
import { UserError } from '../errors';
import { normalizePhone } from '@/lib/format';
import { insideServiceWindow, missingVariables, templateVariablesInOrder } from '@/lib/whatsapp';
import type { ActivityType } from '@/lib/constants';
import { sendTemplate, sendText, WhatsAppApiError } from './cloud';
import { whatsappConfig } from './config';

export const AUTOMATION_NAME = 'WhatsApp automation';

/** When the client last wrote to the studio on WhatsApp. */
export async function lastInboundAt(phone: string | null, db: Queryable = getPool()): Promise<Date | null> {
  if (!phone) return null;
  const r = await one<{ at: Date | null }>(
    `SELECT max(created_at) AS at FROM messages WHERE direction = 'IN' AND channel = 'WHATSAPP' AND phone_normalized = $1`,
    [phone],
    db,
  );
  return r?.at ? new Date(r.at) : null;
}

/** Timeline entry written by the system rather than a signed-in person. */
export async function systemActivity(type: ActivityType, body: string, links: ActivityLinks, byName: string, db: Queryable = getPool()): Promise<void> {
  if (links.academyApplicationId) await addAcademyApplicationEvent(links.academyApplicationId, type, body, { id: null, name: byName }, db);
  if (!links.leadId && !links.customerId && !links.bookingId && !links.projectId) return;
  await exec(
    `INSERT INTO activities (type, body, lead_id, customer_id, booking_id, project_id, created_by, created_by_name)
     VALUES ($1, $2, $3, $4, $5, $6, NULL, $7)`,
    [type, body, links.leadId ?? null, links.customerId ?? null, links.bookingId ?? null, links.projectId ?? null, byName],
    db,
  );
}

export interface OutboundRecord {
  to: string;
  body: string;
  templateKey: string | null;
  messageType: 'text' | 'template';
  status: 'SENT' | 'FAILED';
  providerMessageId?: string | null;
  error?: string | null;
  errorCode?: string | null;
  links: ContextLinks;
  userId?: string | null;
}

/** Log a message sent (or refused) through the WhatsApp Business API. */
export async function recordOutbound(m: OutboundRecord, db: Queryable = getPool()): Promise<string> {
  const row = await one<{ id: string }>(
    `INSERT INTO messages (channel, provider, status, direction, to_address, phone_normalized, body, template_key, message_type,
                           provider_message_id, error, error_code, sent_at, failed_at, lead_id, customer_id, booking_id, project_id, created_by,
                           academy_application_id)
     VALUES ('WHATSAPP','WHATSAPP_API',$1,'OUT',$2,$3,$4,$5,$6,$7,$8,$9,
             CASE WHEN $1 = 'SENT' THEN now() END, CASE WHEN $1 = 'FAILED' THEN now() END, $10,$11,$12,$13,$14,$15)
     RETURNING id`,
    [
      m.status, m.to, normalizePhone(m.to), m.body, m.templateKey, m.messageType, m.providerMessageId ?? null, m.error ?? null, m.errorCode ?? null,
      m.links.leadId ?? null, m.links.customerId ?? null, m.links.bookingId ?? null, m.links.projectId ?? null, m.userId ?? null,
      m.links.academyApplicationId ?? null,
    ],
    db,
  );
  return row!.id;
}

const quote = (body: string) => `“${body.slice(0, 280)}${body.length > 280 ? '…' : ''}”`;

/** What the API can do for this client right now. */
export async function whatsappReach(phone: string | null, links: { customerId?: string | null; leadId?: string | null }, db: Queryable = getPool()) {
  const cfg = whatsappConfig();
  const phoneN = normalizePhone(phone);
  const [last, consent] = await Promise.all([lastInboundAt(phoneN, db), whatsappConsentFor({ ...links, phoneNormalized: phoneN }, db)]);
  return {
    apiConnected: cfg.canSend,
    phone: phoneN,
    lastInboundAt: last ? last.toISOString() : null,
    inWindow: insideServiceWindow(last),
    consent,
  };
}

/**
 * A team member sends a message through the API. Inside the 24-hour window the text goes as
 * written; outside it only an approved template can be sent, filled from the client's record.
 */
export async function sendManual(
  input: {
    to: string;
    body: string;
    templateKey?: string | null;
    links: ContextLinks;
    /** Details known only to the queued message (e.g. the charge description), over the record's. */
    vars?: Record<string, string>;
  },
  user: SessionUser,
): Promise<{ messageId: string; mode: 'text' | 'template' }> {
  const cfg = whatsappConfig();
  if (!cfg.canSend) throw new UserError('The WhatsApp Business API is not connected. Use “Open in WhatsApp” instead.');
  const phone = normalizePhone(input.to);
  if (!phone) throw new UserError('That phone number cannot be used for WhatsApp.');
  const reach = await whatsappReach(phone, input.links);
  if (reach.consent === 'OPTED_OUT') throw new UserError('This client opted out of WhatsApp messages. Contact them another way, or ask them to reply START.');

  let mode: 'text' | 'template';
  let body = input.body.trim();
  let send: () => Promise<{ id: string }>;
  if (reach.inWindow) {
    if (!body) throw new UserError('Write a message first.');
    mode = 'text';
    send = () => sendText(phone, body);
  } else {
    // Business-initiated messages need the client's recorded agreement (WhatsApp Business policy).
    if (reach.consent !== 'OPTED_IN') {
      throw new UserError(
        'The client has not messaged in the last 24 hours and has not agreed to WhatsApp updates. Record their agreement in the conversation (Messages → Inbox) first, or open the message in WhatsApp instead.',
      );
    }
    const tpl = input.templateKey ? await getTemplateByKey(input.templateKey) : null;
    if (!tpl?.waTemplateName) {
      throw new UserError(
        'The client has not messaged in the last 24 hours, so WhatsApp only allows a Meta-approved template. Choose one marked “Approved”, or open the message in WhatsApp instead.',
      );
    }
    const ctx = await messageContext(input.links);
    const vars = { ...ctx.vars, ...(input.vars ?? {}) };
    const missing = missingVariables(tpl.body, vars);
    if (missing.length) throw new UserError(`This template needs details the record does not have: ${missing.map((m) => m.replace(/_/g, ' ')).join(', ')}.`);
    body = renderTemplate(tpl.body, vars);
    mode = 'template';
    const params = templateVariablesInOrder(tpl.body).map((k) => vars[k]);
    send = () => sendTemplate(phone, tpl.waTemplateName!, tpl.waLanguage, params);
  }

  try {
    const res = await send();
    const messageId = await recordOutbound({ to: phone, body, templateKey: input.templateKey ?? null, messageType: mode, status: 'SENT', providerMessageId: res.id, links: input.links, userId: user.id });
    await addActivity('WHATSAPP', `WhatsApp sent: ${quote(body)}`, input.links, user);
    return { messageId, mode };
  } catch (err) {
    if (err instanceof WhatsAppApiError) {
      await recordOutbound({ to: phone, body, templateKey: input.templateKey ?? null, messageType: mode, status: 'FAILED', error: err.message, errorCode: err.code, links: input.links, userId: user.id });
      throw new UserError(err.message);
    }
    throw err;
  }
}
