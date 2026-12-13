import 'server-only';
import { exec, getPool, one, tx, type Queryable } from '../db';
import { logIntegrationEvent } from './events';
import { recordWhatsappConsent } from '../domain/consent';
import { createLead } from '../domain/leads';
import { notifyStaff } from '../domain/notifications';
import { loadSettings } from '../domain/settings';
import { normalizePhone } from '@/lib/format';
import { consentKeyword, statusMayAdvance } from '@/lib/whatsapp';
import { describeMetaError, sendText, WhatsAppApiError } from './cloud';
import { whatsappConfig } from './config';
import { skipQueuedForPhone } from './dispatch';
import { recordOutbound, systemActivity } from './send';
import { safeEqual, verifyWebhookSignature } from './signature';

// WhatsApp Cloud API webhook: client messages in, delivery updates for messages out.
// https://developers.facebook.com/docs/whatsapp/cloud-api/webhooks/components

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = Record<string, any>;

/** GET handshake when the webhook is registered in Meta's app dashboard. */
export function handleVerification(params: URLSearchParams): { status: number; body: string } {
  const cfg = whatsappConfig();
  if (!cfg.verifyToken) return { status: 503, body: 'WHATSAPP_VERIFY_TOKEN is not set on the server.' };
  if (params.get('hub.mode') === 'subscribe' && safeEqual(params.get('hub.verify_token'), cfg.verifyToken)) {
    return { status: 200, body: params.get('hub.challenge') ?? '' };
  }
  return { status: 403, body: 'Verification failed.' };
}

export interface WebhookOptions {
  /** Run follow-up work (confirmation replies) after the response; inline when omitted. */
  defer?: (fn: () => Promise<void>) => void;
}

/** POST from Meta: verify the signature on the raw body, then process it. */
export async function handleWebhookPost(raw: string, signature: string | null, opts: WebhookOptions = {}): Promise<{ status: number; body: Json }> {
  const cfg = whatsappConfig();
  if (!cfg.appSecret) return { status: 503, body: { ok: false, error: 'WHATSAPP_APP_SECRET is not set on the server.' } };
  if (!verifyWebhookSignature(raw, signature, cfg.appSecret)) {
    await logIntegrationEvent('rejected', 'Webhook call with a missing or wrong signature.').catch(() => {});
    return { status: 401, body: { ok: false, error: 'Invalid signature.' } };
  }
  let payload: Json;
  try {
    payload = JSON.parse(raw);
  } catch {
    return { status: 400, body: { ok: false, error: 'Invalid JSON.' } };
  }
  const result = await processWebhookPayload(payload, opts);
  return { status: 200, body: { ok: true, ...result } };
}

export async function processWebhookPayload(payload: Json, opts: WebhookOptions = {}): Promise<{ messages: number; statuses: number; ignored: number; errors: number }> {
  const out = { messages: 0, statuses: 0, ignored: 0, errors: 0 };
  if (payload?.object !== 'whatsapp_business_account') {
    out.ignored++;
    return out;
  }
  const cfg = whatsappConfig();
  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const value = change.value ?? {};
      if (change.field !== 'messages') {
        out.ignored++;
        continue;
      }
      // Updates for another number on the same Meta account are not ours.
      if (cfg.phoneNumberId && value.metadata?.phone_number_id && String(value.metadata.phone_number_id) !== cfg.phoneNumberId) {
        out.ignored++;
        continue;
      }
      const names = new Map<string, string>();
      for (const c of value.contacts ?? []) if (c?.wa_id) names.set(String(c.wa_id), c.profile?.name ?? '');
      for (const msg of value.messages ?? []) {
        try {
          if (await handleInbound(msg, names.get(String(msg.from)) ?? '', opts)) out.messages++;
          else out.ignored++;
        } catch (err) {
          out.errors++;
          await logIntegrationEvent('error', `Inbound message: ${err instanceof Error ? err.message : String(err)}`).catch(() => {});
        }
      }
      for (const st of value.statuses ?? []) {
        try {
          if (await handleStatus(st)) out.statuses++;
          else out.ignored++;
        } catch (err) {
          out.errors++;
          await logIntegrationEvent('error', `Status update: ${err instanceof Error ? err.message : String(err)}`).catch(() => {});
        }
      }
    }
  }
  await logIntegrationEvent('webhook', `${out.messages} message(s), ${out.statuses} status update(s)${out.errors ? `, ${out.errors} error(s)` : ''}.`).catch(() => {});
  return out;
}

const MEDIA_LABELS: Record<string, string> = {
  image: 'Photo',
  video: 'Video',
  audio: 'Voice note',
  document: 'Document',
  sticker: 'Sticker',
};

/** Text and type for any kind of WhatsApp message. Media is described, not downloaded. */
export function describeInbound(msg: Json): { type: string; text: string; media: Json | null } {
  const type = String(msg.type ?? 'unknown');
  switch (type) {
    case 'text':
      return { type, text: String(msg.text?.body ?? ''), media: null };
    case 'button':
      return { type, text: String(msg.button?.text ?? msg.button?.payload ?? ''), media: null };
    case 'interactive': {
      const r = msg.interactive?.button_reply ?? msg.interactive?.list_reply ?? {};
      return { type, text: String(r.title ?? ''), media: null };
    }
    case 'image':
    case 'video':
    case 'audio':
    case 'document':
    case 'sticker': {
      const m = msg[type] ?? {};
      const label = MEDIA_LABELS[type];
      const caption = m.caption ? String(m.caption) : '';
      const name = m.filename ? ` “${m.filename}”` : '';
      return {
        type,
        text: caption ? `[${label}${name}] ${caption}` : `[${label}${name}]`,
        media: { id: m.id ?? null, mimeType: m.mime_type ?? null, filename: m.filename ?? null, caption: caption || null },
      };
    }
    case 'location': {
      const l = msg.location ?? {};
      const where = [l.name, l.address].filter(Boolean).join(', ');
      return { type, text: `[Location] ${where || `${l.latitude}, ${l.longitude}`}`.trim(), media: { latitude: l.latitude ?? null, longitude: l.longitude ?? null } };
    }
    case 'contacts':
      return { type, text: `[Contact card] ${(msg.contacts ?? []).map((c: Json) => c?.name?.formatted_name).filter(Boolean).join(', ')}`.trim(), media: null };
    case 'reaction':
      return { type, text: msg.reaction?.emoji ? `Reacted ${msg.reaction.emoji}` : 'Removed a reaction', media: null };
    default:
      return { type, text: `[${type === 'unsupported' ? 'Message type not supported by WhatsApp’s API' : type}]`, media: null };
  }
}

interface Who {
  customerId: string | null;
  leadId: string | null;
  /** An academy applicant with no booking enquiry: their messages belong to the application. */
  academyApplicationId: string | null;
  name: string | null;
}

async function findClient(phone: string, db: Queryable = getPool()): Promise<Who> {
  const c = await one<{ id: string; name: string }>(
    `SELECT id, name FROM customers
      WHERE deleted_at IS NULL AND anonymised_at IS NULL
        AND (phone_normalized = $1 OR regexp_replace(coalesce(whatsapp, ''), '\\D', '', 'g') IN ($1, right($1, 10)))
      ORDER BY updated_at DESC LIMIT 1`,
    [phone],
    db,
  );
  const l = await one<{ id: string; name: string; customer_id: string | null }>(
    `SELECT id, name, customer_id FROM leads WHERE deleted_at IS NULL AND phone_normalized = $1
      ORDER BY (status NOT IN ('CONVERTED', 'LOST')) DESC, created_at DESC LIMIT 1`,
    [phone],
    db,
  );
  const a = await one<{ id: string; name: string }>(
    `SELECT id, name FROM academy_applications WHERE deleted_at IS NULL AND whatsapp_normalized = $1
      ORDER BY (status NOT IN ('ENROLLED', 'NOT_JOINING')) DESC, created_at DESC LIMIT 1`,
    [phone],
    db,
  );
  return {
    customerId: c?.id ?? l?.customer_id ?? null,
    leadId: l?.id ?? null,
    academyApplicationId: a?.id ?? null,
    name: c?.name ?? l?.name ?? a?.name ?? null,
  };
}

/**
 * Store one client message. Returns false for duplicates and messages that are not ours.
 * A client often sends two messages in quick succession, and Meta may deliver one twice: both
 * webhooks then race to create the same new lead. Messages from one number are therefore
 * handled one at a time, under a database lock keyed on the number.
 */
async function handleInbound(msg: Json, profileName: string, opts: WebhookOptions): Promise<boolean> {
  const phone = normalizePhone(msg?.from ? String(msg.from) : null);
  if (!msg?.id || !phone) return false;
  return withPhoneLock(phone, () => storeInbound(msg, profileName, opts));
}

async function withPhoneLock<T>(phone: string, fn: () => Promise<T>): Promise<T> {
  const key = `whatsapp-inbound:${phone}`;
  // The lock belongs to an open transaction on a dedicated connection and ends with it. A session
  // lock would not hold through a transaction-mode pooler (Neon's pooled DATABASE_URL), which can
  // run each statement on a different server session; an open transaction stays on one.
  const lockClient = await getPool().connect();
  let broken: Error | undefined;
  try {
    await lockClient.query('BEGIN');
    await lockClient.query('SELECT pg_advisory_xact_lock(hashtext($1))', [key]);
    return await fn();
  } finally {
    await lockClient.query('ROLLBACK').catch((err: Error) => {
      broken = err;
    });
    lockClient.release(broken);
  }
}

async function storeInbound(msg: Json, profileName: string, opts: WebhookOptions): Promise<boolean> {
  const providerId = msg?.id ? String(msg.id) : null;
  const phone = normalizePhone(msg?.from ? String(msg.from) : null);
  if (!providerId || !phone) return false;
  // Meta retries deliveries: the provider ID makes this idempotent.
  if (await one(`SELECT 1 FROM messages WHERE provider_message_id = $1`, [providerId])) return false;

  const { type, text, media } = describeInbound(msg);
  const keyword = type === 'text' || type === 'button' ? consentKeyword(text) : null;
  const at = Number(msg.timestamp) > 0 ? new Date(Number(msg.timestamp) * 1000) : new Date();

  let who = await findClient(phone);
  let newLead = false;
  if (!who.customerId && !who.leadId && !who.academyApplicationId && !keyword && type !== 'reaction') {
    // Someone new writing to the studio is an enquiry: it goes to Leads like a website request.
    // (An academy applicant is not: their messages stay with the application.)
    const name = profileName.trim().slice(0, 120) || `WhatsApp +${phone}`;
    const lead = await createLead({ name, phone: `+${phone}`, whatsapp: `+${phone}`, source: 'WHATSAPP', message: text.slice(0, 2000) || null }, null);
    who = { customerId: null, leadId: lead.id, academyApplicationId: null, name };
    newLead = true;
  }
  // A known client's messages go on their timeline; an applicant's only when they are not also a client.
  const applicantOnly = !who.customerId && !who.leadId ? who.academyApplicationId : null;
  const links = { customerId: who.customerId, leadId: who.leadId, academyApplicationId: applicantOnly };
  const displayName = who.name ?? (profileName.trim() || `+${phone}`);

  const stored = await tx(async (client) => {
    const row = await one<{ id: string }>(
      `INSERT INTO messages (channel, provider, status, direction, to_address, phone_normalized, body, message_type, media,
                             provider_message_id, customer_id, lead_id, created_at, academy_application_id)
       VALUES ('WHATSAPP','WHATSAPP_API','RECEIVED','IN',$1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT (provider_message_id) WHERE provider_message_id IS NOT NULL DO NOTHING
       RETURNING id`,
      [
        `+${phone}`, phone, text || `[${type}]`, type, media ? JSON.stringify(media) : null, providerId, links.customerId, links.leadId, at.toISOString(),
        who.academyApplicationId,
      ],
      client,
    );
    if (!row) return false;
    if (type !== 'reaction') {
      await systemActivity('WHATSAPP', `WhatsApp from client: “${text.slice(0, 280)}${text.length > 280 ? '…' : ''}”`, links, displayName, client);
    }
    if (keyword === 'STOP') {
      await recordWhatsappConsent({ consent: 'OPTED_OUT', source: 'WHATSAPP_REPLY', phoneNormalized: phone, customerId: links.customerId, leadId: links.leadId }, null, client);
      await skipQueuedForPhone(phone, 'The client replied STOP.', client, links);
    } else if (keyword === 'START') {
      await recordWhatsappConsent({ consent: 'OPTED_IN', source: 'WHATSAPP_REPLY', phoneNormalized: phone, customerId: links.customerId, leadId: links.leadId }, null, client);
    }
    // One notification per unanswered conversation, not one per message. New leads already notify.
    if (!newLead && type !== 'reaction') {
      const earlier = await one(
        `SELECT 1 FROM messages WHERE direction = 'IN' AND phone_normalized = $1 AND seen_at IS NULL AND id <> $2 LIMIT 1`,
        [phone, row.id],
        client,
      );
      if (!earlier) {
        await notifyStaff(
          'messages.send',
          {
            type: 'WHATSAPP_MESSAGE',
            title: keyword === 'STOP'
              ? `${displayName} opted out of WhatsApp`
              : `WhatsApp from ${displayName}${applicantOnly ? ' (academy applicant)' : ''}`,
            body: text.slice(0, 140),
            link: `/admin/messages?tab=inbox&phone=${phone}`,
          },
          client,
        );
      }
    }
    return true;
  });

  if (stored && keyword && whatsappConfig().canSend) {
    const reply = async () => {
      const settings = await loadSettings();
      const body =
        keyword === 'STOP'
          ? `You will not receive further WhatsApp updates from ${settings.studioName}. Reply START at any time to receive them again.`
          : `Thank you. You will receive booking updates from ${settings.studioName} on WhatsApp. Reply STOP at any time to stop them.`;
      try {
        const res = await sendText(phone, body);
        await recordOutbound({ to: phone, body, templateKey: null, messageType: 'text', status: 'SENT', providerMessageId: res.id, links });
      } catch (err) {
        if (!(err instanceof WhatsAppApiError)) throw err;
        await recordOutbound({ to: phone, body, templateKey: null, messageType: 'text', status: 'FAILED', error: err.message, errorCode: err.code, links });
      }
    };
    if (opts.defer) opts.defer(reply);
    else await reply();
  }
  return stored;
}

const STATUS_MAP: Record<string, string> = { sent: 'SENT', delivered: 'DELIVERED', read: 'READ', failed: 'FAILED' };

/** Delivery progress for a message we sent. Never moves backwards (read stays read). */
async function handleStatus(st: Json): Promise<boolean> {
  const providerId = st?.id ? String(st.id) : null;
  const next = STATUS_MAP[String(st?.status ?? '')];
  if (!providerId || !next) return false;
  const m = await one<{ id: string; status: string; phone_normalized: string | null; customer_id: string | null; lead_id: string | null; body: string }>(
    `SELECT id, status, phone_normalized, customer_id, lead_id, body FROM messages WHERE provider_message_id = $1`,
    [providerId],
  );
  if (!m || !statusMayAdvance(m.status, next)) return false;
  const at = Number(st.timestamp) > 0 ? new Date(Number(st.timestamp) * 1000).toISOString() : new Date().toISOString();
  const err = Array.isArray(st.errors) ? st.errors[0] : null;
  const errorText = err ? describeMetaError(err.code, err.error_data?.details ?? err.message ?? err.title) : null;
  const n = await exec(
    `UPDATE messages SET status = $2,
            sent_at = CASE WHEN $2 <> 'FAILED' THEN COALESCE(sent_at, $3::timestamptz) ELSE sent_at END,
            delivered_at = CASE WHEN $2 IN ('DELIVERED', 'READ') THEN COALESCE(delivered_at, $3::timestamptz) ELSE delivered_at END,
            read_at = CASE WHEN $2 = 'READ' THEN COALESCE(read_at, $3::timestamptz) ELSE read_at END,
            failed_at = CASE WHEN $2 = 'FAILED' THEN $3::timestamptz ELSE failed_at END,
            error = COALESCE($4, error), error_code = COALESCE($5, error_code)
      WHERE id = $1 AND status = $6`,
    [m.id, next, at, errorText, err?.code !== undefined ? String(err.code) : null, m.status],
  );
  if (n && next === 'FAILED') {
    const name = m.customer_id
      ? (await one<{ name: string }>(`SELECT name FROM customers WHERE id = $1`, [m.customer_id]))?.name
      : m.lead_id
        ? (await one<{ name: string }>(`SELECT name FROM leads WHERE id = $1`, [m.lead_id]))?.name
        : null;
    await notifyStaff('messages.send', {
      type: 'WHATSAPP_FAILED',
      title: `WhatsApp to ${name ?? `+${m.phone_normalized}`} was not delivered`,
      body: errorText ?? undefined,
      link: m.phone_normalized ? `/admin/messages?tab=inbox&phone=${m.phone_normalized}` : '/admin/messages',
    });
  }
  return n > 0;
}
