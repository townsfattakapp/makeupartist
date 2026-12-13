import 'server-only';
import type { PoolClient } from 'pg';
import { exec, many, one, tx } from '../db';
import type { SessionUser } from '../auth/session';
import { whatsappConsentFor } from '../domain/consent';
import { logPreparedMessage, mapMessage, type MessageLog } from '../domain/messages';
import { UserError } from '../errors';
import { whatsappLink } from '@/lib/format';
import { insideServiceWindow, serviceWindowEnds } from '@/lib/whatsapp';
import type { ClientEvent, WhatsappConsent } from '@/lib/constants';
import { buildOutboxMessage } from './dispatch';
import { lastInboundAt, sendManual } from './send';

// Conversations (all WhatsApp messages with one phone number) and the "Ready to send" queue.

export interface Conversation {
  phone: string;
  name: string | null;
  customerId: string | null;
  leadId: string | null;
  academyApplicationId: string | null;
  lastBody: string;
  lastDirection: 'IN' | 'OUT';
  lastStatus: string;
  lastAt: string;
  unseen: number;
}

/** Conversations, newest first (as in WhatsApp). `unreadOnly` keeps those with client messages not yet seen. */
export async function listConversations(f: { q?: string; limit?: number; unreadOnly?: boolean } = {}): Promise<Conversation[]> {
  const q = f.q?.trim() ? `%${f.q.trim().toLowerCase()}%` : null;
  const digits = f.q?.replace(/\D/g, '') ?? '';
  const rows = await many(
    `WITH last AS (
       SELECT DISTINCT ON (phone_normalized) phone_normalized AS phone, body, direction, status, created_at
         FROM messages WHERE channel = 'WHATSAPP' AND phone_normalized IS NOT NULL
        ORDER BY phone_normalized, created_at DESC
     ), unseen AS (
       SELECT phone_normalized AS phone, count(*)::int AS n FROM messages
        WHERE direction = 'IN' AND seen_at IS NULL AND phone_normalized IS NOT NULL GROUP BY 1
     )
     SELECT last.*, COALESCE(u.n, 0) AS unseen, wc.id AS customer_id, wl.id AS lead_id, wa.id AS academy_application_id,
            COALESCE(wc.name, wl.name, wa.name) AS name
       FROM last
       LEFT JOIN unseen u ON u.phone = last.phone
       LEFT JOIN LATERAL (SELECT id, name FROM customers WHERE deleted_at IS NULL AND phone_normalized = last.phone ORDER BY updated_at DESC LIMIT 1) wc ON true
       LEFT JOIN LATERAL (SELECT id, name FROM leads WHERE deleted_at IS NULL AND phone_normalized = last.phone ORDER BY created_at DESC LIMIT 1) wl ON true
       LEFT JOIN LATERAL (SELECT id, name FROM academy_applications WHERE deleted_at IS NULL AND whatsapp_normalized = last.phone ORDER BY created_at DESC LIMIT 1) wa ON true
      WHERE ($1::text IS NULL OR lower(COALESCE(wc.name, wl.name, wa.name, '')) LIKE $1 OR ($3::text <> '' AND last.phone LIKE '%' || $3 || '%'))
        AND (NOT $4::boolean OR COALESCE(u.n, 0) > 0)
      ORDER BY last.created_at DESC
      LIMIT $2`,
    [q, f.limit ?? 80, digits.length >= 3 ? digits : '', !!f.unreadOnly],
  );
  return rows.map((r) => ({
    phone: r.phone,
    name: r.name,
    customerId: r.customer_id,
    leadId: r.lead_id,
    academyApplicationId: r.academy_application_id,
    lastBody: r.body,
    lastDirection: r.direction,
    lastStatus: r.status,
    lastAt: new Date(r.created_at).toISOString(),
    unseen: r.unseen,
  }));
}

export interface Thread {
  phone: string;
  name: string | null;
  customerId: string | null;
  leadId: string | null;
  academyApplicationId: string | null;
  consent: WhatsappConsent | null;
  lastInboundAt: string | null;
  inWindow: boolean;
  windowEndsAt: string | null;
  messages: MessageLog[];
}

export async function getThread(phone: string): Promise<Thread> {
  const [who, rows, last] = await Promise.all([
    one<{ customer_id: string | null; lead_id: string | null; academy_application_id: string | null; name: string | null }>(
      `SELECT (SELECT id FROM customers WHERE deleted_at IS NULL AND phone_normalized = $1 ORDER BY updated_at DESC LIMIT 1) AS customer_id,
              (SELECT id FROM leads WHERE deleted_at IS NULL AND phone_normalized = $1 ORDER BY created_at DESC LIMIT 1) AS lead_id,
              (SELECT id FROM academy_applications WHERE deleted_at IS NULL AND whatsapp_normalized = $1 ORDER BY created_at DESC LIMIT 1) AS academy_application_id,
              COALESCE((SELECT name FROM customers WHERE deleted_at IS NULL AND phone_normalized = $1 ORDER BY updated_at DESC LIMIT 1),
                       (SELECT name FROM leads WHERE deleted_at IS NULL AND phone_normalized = $1 ORDER BY created_at DESC LIMIT 1),
                       (SELECT name FROM academy_applications WHERE deleted_at IS NULL AND whatsapp_normalized = $1 ORDER BY created_at DESC LIMIT 1)) AS name`,
      [phone],
    ),
    many(
      `SELECT * FROM (
         SELECT m.*, u.name AS created_by_name, b.reference AS booking_reference, p.reference AS project_reference, l.reference AS lead_reference
           FROM messages m LEFT JOIN users u ON u.id = m.created_by
           LEFT JOIN bookings b ON b.id = m.booking_id LEFT JOIN projects p ON p.id = m.project_id LEFT JOIN leads l ON l.id = m.lead_id
          WHERE m.channel = 'WHATSAPP' AND m.phone_normalized = $1
          ORDER BY m.created_at DESC LIMIT 200) t
        ORDER BY created_at ASC`,
      [phone],
    ),
    lastInboundAt(phone),
  ]);
  const consent = await whatsappConsentFor({
    customerId: who?.customer_id,
    leadId: who?.lead_id,
    academyApplicationId: who?.academy_application_id,
    phoneNormalized: phone,
  });
  return {
    phone,
    name: who?.name ?? null,
    customerId: who?.customer_id ?? null,
    leadId: who?.lead_id ?? null,
    academyApplicationId: who?.academy_application_id ?? null,
    consent,
    lastInboundAt: last ? last.toISOString() : null,
    inWindow: insideServiceWindow(last),
    windowEndsAt: serviceWindowEnds(last)?.toISOString() ?? null,
    messages: rows.map(mapMessage),
  };
}

export async function markConversationSeen(phone: string): Promise<number> {
  return exec(`UPDATE messages SET seen_at = now() WHERE direction = 'IN' AND phone_normalized = $1 AND seen_at IS NULL`, [phone]);
}

/** For the navigation badge: conversations with unread client messages, and messages waiting to be sent. */
export async function messageCounts(): Promise<{ unread: number; ready: number }> {
  const r = await one<{ unread: number; ready: number }>(
    `SELECT (SELECT count(DISTINCT phone_normalized)::int FROM messages WHERE direction = 'IN' AND seen_at IS NULL) AS unread,
            (SELECT count(*)::int FROM message_outbox WHERE status = 'READY') AS ready`,
  );
  return { unread: r?.unread ?? 0, ready: r?.ready ?? 0 };
}

// ---- Ready to send ---------------------------------------------------------------------

export interface ReadyItem {
  id: string;
  event: ClientEvent;
  label: string;
  name: string | null;
  phone: string | null;
  body: string;
  reason: string | null;
  missing: string[];
  url: string | null;
  createdAt: string;
  links: { leadId: string | null; customerId: string | null; bookingId: string | null; projectId: string | null; academyApplicationId: string | null };
  reference: string | null;
  templateKey: string | null;
}

export async function listReady(limit = 50): Promise<ReadyItem[]> {
  const rows = await many(`SELECT * FROM message_outbox WHERE status = 'READY' ORDER BY created_at DESC LIMIT $1`, [limit]);
  const out: ReadyItem[] = [];
  for (const row of rows) {
    const m = await buildOutboxMessage(row);
    out.push({
      id: row.id,
      event: m.event,
      label: m.label,
      name: (await one<{ name: string }>(
        `SELECT COALESCE((SELECT name FROM customers WHERE id = $1), (SELECT name FROM leads WHERE id = $2),
                         (SELECT name FROM academy_applications WHERE id = $3)) AS name`,
        [m.links.customerId, m.links.leadId, m.links.academyApplicationId],
      ))?.name ?? null,
      phone: m.phone,
      body: m.body,
      reason: row.skip_reason,
      missing: m.missing,
      url: m.phone && m.body ? whatsappLink(m.phone, m.body) : null,
      createdAt: new Date(row.created_at).toISOString(),
      links: m.links,
      reference: m.vars.reference || null,
      templateKey: m.tpl?.key ?? null,
    });
  }
  return out;
}

async function claimReady(id: string, client: PoolClient) {
  const row = await one(`SELECT * FROM message_outbox WHERE id = $1 AND status = 'READY' FOR UPDATE`, [id], client);
  if (!row) throw new UserError('This message was already sent or skipped.');
  return row;
}

/** The team opened a ready message in WhatsApp: log it as prepared and take it off the queue. */
export async function markReadyOpened(id: string, body: string, user: SessionUser): Promise<void> {
  await tx(async (client) => {
    const row = await claimReady(id, client);
    const m = await buildOutboxMessage(row, client);
    if (!m.phone) throw new UserError('This client has no WhatsApp number on file.');
    const messageId = await logPreparedMessage({ to: m.phone, body: body.trim() || m.body, templateKey: m.tpl?.key ?? null, ...m.links }, user, client);
    await client.query(`UPDATE message_outbox SET status = 'SENT', message_id = $2, processed_at = now(), skip_reason = NULL WHERE id = $1`, [id, messageId]);
  });
}

/** Send a ready message through the WhatsApp API (same rules as a manual send). */
export async function sendReadyViaApi(id: string, user: SessionUser): Promise<void> {
  const row = await one(`SELECT * FROM message_outbox WHERE id = $1 AND status = 'READY'`, [id]);
  if (!row) throw new UserError('This message was already sent or skipped.');
  const m = await buildOutboxMessage(row);
  if (!m.phone) throw new UserError('This client has no WhatsApp number on file.');
  if (m.missing.length) throw new UserError(`Some details are missing (${m.missing.map((x) => x.replace(/_/g, ' ')).join(', ')}). Open it in WhatsApp and edit the text instead.`);
  const { messageId } = await sendManual({ to: m.phone, body: m.body, templateKey: m.tpl?.key ?? null, links: m.links, vars: m.vars }, user);
  await exec(`UPDATE message_outbox SET status = 'SENT', message_id = $2, processed_at = now(), skip_reason = NULL WHERE id = $1 AND status = 'READY'`, [id, messageId]);
}

export async function skipReady(id: string, user: SessionUser): Promise<void> {
  const n = await exec(`UPDATE message_outbox SET status = 'SKIPPED', skip_reason = $2, processed_at = now() WHERE id = $1 AND status = 'READY'`, [id, `Skipped by ${user.name}.`]);
  if (!n) throw new UserError('This message was already sent or skipped.');
}
