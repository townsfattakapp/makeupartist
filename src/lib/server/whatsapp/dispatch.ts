import 'server-only';
import type { PoolClient } from 'pg';
import { exec, getPool, many, one, tx, type Queryable } from '../db';
import { whatsappConsentFor } from '../domain/consent';
import { getTemplateByKey, messageContext, renderTemplate } from '../domain/messages';
import { notifyStaff } from '../domain/notifications';
import { BLOCKING_BOOKING_STATUSES, CLIENT_EVENTS, type BookingStatus, type ClientEvent } from '@/lib/constants';
import { money, normalizePhone } from '@/lib/format';
import { insideServiceWindow, missingVariables, templateVariablesInOrder } from '@/lib/whatsapp';
import { sendTemplate, sendText, WhatsAppApiError } from './cloud';
import { whatsappConfig } from './config';
import { AUTOMATION_NAME, lastInboundAt, recordOutbound, systemActivity } from './send';

// Sends due PENDING rows of message_outbox. Each row is claimed with FOR UPDATE SKIP LOCKED inside
// its own transaction, so two dispatchers never take the same row, and a bad row never stops the rest.
//
// Outcome per row:
//   SENT     through the WhatsApp Business API (client agreed to updates, API connected)
//   READY    left for a person to send with one tap (no API, no agreement, missing details,
//            or outside the 24-hour window without an approved template)
//   SKIPPED  no longer relevant, switched off, or the client opted out
//   FAILED   WhatsApp refused it, or kept failing after retries; the team is notified

export const MAX_ATTEMPTS = 4;
const BACKOFF_MINUTES = [1, 5, 15, 60];
/** Instant messages (confirmation, receipt…) older than this are not sent automatically any more. */
const STALE_DAYS = 7;

const INSTANT: ClientEvent[] = [
  'LEAD_RECEIVED',
  'BOOKING_CONFIRMED',
  'PAYMENT_RECEIVED',
  'CHARGE_ADDED',
  'BOOKING_RESCHEDULED',
  'BOOKING_CANCELLED',
  'ACADEMY_APPLICATION_RECEIVED',
];
const ACTIVE_FOR_REMINDER: BookingStatus[] = ['CONFIRMED', 'IN_PREPARATION', 'RESCHEDULED'];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type OutboxRow = Record<string, any>;

export async function dispatchOutbox(opts: { limit?: number } = {}): Promise<{ processed: number }> {
  const limit = opts.limit ?? 25;
  let processed = 0;
  for (let i = 0; i < limit; i++) {
    const handled = await tx(async (client) => {
      const row = await one<OutboxRow>(
        `SELECT * FROM message_outbox WHERE status = 'PENDING' AND send_after <= now()
          ORDER BY send_after, created_at LIMIT 1 FOR UPDATE SKIP LOCKED`,
        [],
        client,
      );
      if (!row) return false;
      await client.query('SAVEPOINT outbox_row');
      try {
        await handleRow(row, client);
      } catch (err) {
        // A bug or bad data in one row: undo its partial writes, then retry later or give up.
        await client.query('ROLLBACK TO SAVEPOINT outbox_row');
        const message = err instanceof Error ? err.message : String(err);
        await retryOrFail(row, `Unexpected error: ${message}`.slice(0, 500), client);
      }
      return true;
    });
    if (!handled) break;
    processed++;
  }
  return { processed };
}

async function finish(row: OutboxRow, status: 'SKIPPED' | 'READY', reason: string, client: PoolClient) {
  await client.query(
    `UPDATE message_outbox SET status = $2, skip_reason = $3, processed_at = now(), attempts = attempts + 1 WHERE id = $1`,
    [row.id, status, reason],
  );
}

async function retryOrFail(row: OutboxRow, error: string, client: PoolClient): Promise<'retry' | 'failed'> {
  const attempts = (row.attempts ?? 0) + 1;
  if (attempts < MAX_ATTEMPTS) {
    const wait = BACKOFF_MINUTES[Math.min(attempts - 1, BACKOFF_MINUTES.length - 1)];
    await client.query(
      `UPDATE message_outbox SET attempts = $2, last_error = $3, send_after = now() + make_interval(mins => $4) WHERE id = $1`,
      [row.id, attempts, error, wait],
    );
    return 'retry';
  }
  await client.query(`UPDATE message_outbox SET status = 'FAILED', attempts = $2, last_error = $3, processed_at = now() WHERE id = $1`, [row.id, attempts, error]);
  return 'failed';
}

/** Why a queued message should no longer go out, or null if it still should. */
async function irrelevance(row: OutboxRow, client: PoolClient): Promise<string | null> {
  const event = row.event as ClientEvent;
  const dateInKey = String(row.dedupe_key).match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? null;

  if (INSTANT.includes(event) && Date.now() - new Date(row.created_at).getTime() > STALE_DAYS * 86_400_000) {
    return `Queued more than ${STALE_DAYS} days ago, so it was not sent automatically.`;
  }
  if (row.payment_id) {
    const p = await one(`SELECT voided_at FROM payments WHERE id = $1`, [row.payment_id], client);
    if (!p || p.voided_at) return 'The payment was voided.';
  }
  if (row.academy_application_id) {
    const a = await one(`SELECT deleted_at FROM academy_applications WHERE id = $1`, [row.academy_application_id], client);
    if (!a || a.deleted_at) return 'The academy application was deleted.';
  }
  if (event === 'LEAD_RECEIVED' && row.lead_id) {
    const l = await one(`SELECT deleted_at FROM leads WHERE id = $1`, [row.lead_id], client);
    if (!l || l.deleted_at) return 'The enquiry was deleted.';
  }

  if (row.booking_id) {
    const b = await one(
      `SELECT b.status, b.event_date, b.deleted_at, b.project_id,
              (b.event_date + COALESCE(b.start_time, time '00:00'))::timestamptz < now() AS started
         FROM bookings b WHERE b.id = $1`,
      [row.booking_id],
      client,
    );
    if (!b || b.deleted_at) return 'The booking was deleted.';
    const status = b.status as BookingStatus;
    switch (event) {
      case 'BOOKING_CONFIRMED':
        if (!BLOCKING_BOOKING_STATUSES.includes(status)) return 'The booking is no longer confirmed.';
        break;
      case 'EVENT_REMINDER':
        if (!ACTIVE_FOR_REMINDER.includes(status)) return 'The booking is no longer active.';
        if (dateInKey && dateInKey !== b.event_date) return 'The booking moved to another date.';
        if (b.started) return 'The appointment has already started.';
        break;
      case 'ADVANCE_REMINDER':
        if (status !== 'AWAITING_ADVANCE') return 'The booking is no longer waiting for the advance.';
        break;
      case 'THANK_YOU':
        if (status !== 'COMPLETED') return 'The appointment was not marked completed.';
        break;
      case 'BOOKING_RESCHEDULED':
      case 'CHARGE_ADDED':
        if (status === 'CANCELLED') return 'The booking was cancelled.';
        break;
      case 'BALANCE_REMINDER': {
        if (!BLOCKING_BOOKING_STATUSES.includes(status) || status === 'COMPLETED') return 'The booking is no longer active.';
        if (!b.project_id && dateInKey && dateInKey !== b.event_date) return 'The booking moved to another date.';
        break;
      }
    }
  }

  if (row.project_id && (!row.booking_id || event === 'BALANCE_REMINDER')) {
    const p = await one(`SELECT status, deleted_at FROM projects WHERE id = $1`, [row.project_id], client);
    if (!p || p.deleted_at) return 'The project was deleted.';
    if (p.status === 'CANCELLED' && event !== 'BOOKING_CANCELLED') return 'The project was cancelled.';
  }

  if (event === 'BALANCE_REMINDER') {
    const c = row.booking_id && !row.project_id
      ? await one(`SELECT value, received, start_date FROM v_contracts WHERE kind = 'BOOKING' AND id = $1`, [row.booking_id], client)
      : row.project_id
        ? await one(`SELECT value, received, start_date FROM v_contracts WHERE kind = 'PROJECT' AND id = $1`, [row.project_id], client)
        : null;
    if (!c) return 'The booking was not found.';
    if (Number(c.value) - Number(c.received) <= 0) return 'Nothing is due any more.';
    if (row.project_id && dateInKey && c.start_date && dateInKey !== c.start_date) return 'The project dates changed.';
  }
  return null;
}

/**
 * The message an outbox row stands for, filled from the client's current record. Shared by the
 * dispatcher and the "Ready to send" queue, so both show exactly the same text.
 */
export async function buildOutboxMessage(row: OutboxRow, db: Queryable = getPool()) {
  const event = row.event as ClientEvent;
  const automation = await one<{ template_key: string; enabled: boolean }>(`SELECT template_key, enabled FROM message_automations WHERE event = $1`, [event], db);
  const ctx = await messageContext(
    {
      leadId: row.lead_id,
      customerId: row.customer_id,
      bookingId: row.booking_id,
      projectId: row.project_id,
      paymentId: row.payment_id,
      academyApplicationId: row.academy_application_id,
    },
    db,
  );
  const vars: Record<string, string> = { ...ctx.vars };
  for (const [k, v] of Object.entries((row.vars ?? {}) as Record<string, unknown>)) if (v !== null && v !== undefined) vars[k] = String(v);
  // Money details that may legitimately be nothing read as ₹0 rather than a gap.
  for (const k of ['refund_amount', 'cancellation_charge', 'reschedule_fee']) if (k in vars && !vars[k].trim()) vars[k] = money(0);
  const tpl = automation ? await getTemplateByKey(automation.template_key, db) : null;
  return {
    event,
    label: CLIENT_EVENTS[event]?.label ?? event,
    automation,
    ctx,
    vars,
    phone: normalizePhone(ctx.to),
    tpl,
    body: tpl ? renderTemplate(tpl.body, vars) : '',
    missing: tpl ? missingVariables(tpl.body, vars) : [],
    links: { leadId: ctx.leadId, customerId: ctx.customerId, bookingId: ctx.bookingId, projectId: ctx.projectId, academyApplicationId: ctx.academyApplicationId },
  };
}

async function handleRow(row: OutboxRow, client: PoolClient): Promise<void> {
  const built = await buildOutboxMessage(row, client);
  const { label, automation, ctx, vars, phone, tpl, missing, links } = built;
  if (!automation?.enabled) return finish(row, 'SKIPPED', `Automatic “${label}” messages are switched off.`, client);

  const why = await irrelevance(row, client);
  if (why) return finish(row, 'SKIPPED', why, client);
  if (!phone) return finish(row, 'SKIPPED', 'No WhatsApp number on file for this client.', client);

  const consent = await whatsappConsentFor(
    { customerId: ctx.customerId, leadId: ctx.leadId, academyApplicationId: ctx.academyApplicationId, phoneNormalized: phone },
    client,
  );
  if (consent === 'OPTED_OUT') return finish(row, 'SKIPPED', 'The client opted out of WhatsApp messages.', client);
  if (!tpl || !tpl.isActive) return finish(row, 'SKIPPED', `The message template “${automation.template_key}” is missing or switched off.`, client);

  if (missing.length) {
    return finish(row, 'READY', `Some details are missing (${missing.map((m) => m.replace(/_/g, ' ')).join(', ')}). Check the text before sending.`, client);
  }

  const cfg = whatsappConfig();
  if (!cfg.canSend) return finish(row, 'READY', 'The WhatsApp Business API is not connected, so this waits for one-tap sending.', client);
  if (consent !== 'OPTED_IN') return finish(row, 'READY', 'The client has not agreed to automatic WhatsApp updates, so a person should send it.', client);

  const body = built.body;
  const params = templateVariablesInOrder(tpl.body).map((k) => vars[k]);
  const canTemplate = !!tpl.waTemplateName;
  const inWindow = insideServiceWindow(await lastInboundAt(phone, client));
  if (!inWindow && !canTemplate) {
    return finish(row, 'READY', `More than 24 hours since the client’s last message: WhatsApp needs a Meta-approved template for “${tpl.name}”.`, client);
  }

  let mode: 'text' | 'template' = inWindow ? 'text' : 'template';
  try {
    let res;
    try {
      res = mode === 'text' ? await sendText(phone, body) : await sendTemplate(phone, tpl.waTemplateName!, tpl.waLanguage, params);
    } catch (err) {
      // Our clock and Meta's disagree about the window: fall back to the approved template once.
      if (err instanceof WhatsAppApiError && err.needsTemplate && mode === 'text' && canTemplate) {
        mode = 'template';
        res = await sendTemplate(phone, tpl.waTemplateName!, tpl.waLanguage, params);
      } else throw err;
    }
    const messageId = await recordOutbound({ to: phone, body, templateKey: tpl.key, messageType: mode, status: 'SENT', providerMessageId: res.id, links }, client);
    await client.query(
      `UPDATE message_outbox SET status = 'SENT', message_id = $2, processed_at = now(), attempts = attempts + 1, last_error = NULL WHERE id = $1`,
      [row.id, messageId],
    );
    await systemActivity('WHATSAPP', `WhatsApp sent automatically (${label}): “${body.slice(0, 280)}${body.length > 280 ? '…' : ''}”`, links, AUTOMATION_NAME, client);
  } catch (err) {
    if (!(err instanceof WhatsAppApiError)) throw err;
    if (err.needsTemplate) return finish(row, 'READY', err.message, client);
    const outcome = err.transient ? await retryOrFail(row, err.message, client) : null;
    if (outcome === 'retry') return;
    if (!outcome) {
      await client.query(`UPDATE message_outbox SET status = 'FAILED', attempts = attempts + 1, last_error = $2, processed_at = now() WHERE id = $1`, [row.id, err.message]);
    }
    const messageId = await recordOutbound({ to: phone, body, templateKey: tpl.key, messageType: mode, status: 'FAILED', error: err.message, errorCode: err.code, links }, client);
    await client.query(`UPDATE message_outbox SET message_id = $2 WHERE id = $1`, [row.id, messageId]);
    const who = await clientName(ctx.customerId, ctx.leadId, ctx.academyApplicationId, client);
    await notifyStaff(
      'messages.send',
      { type: 'WHATSAPP_FAILED', title: `WhatsApp to ${who ?? phone} was not sent`, body: `${label}: ${err.message}`, link: `/admin/messages?tab=inbox&phone=${phone}` },
      client,
    );
  }
}

async function clientName(customerId: string | null, leadId: string | null, applicationId: string | null, client: PoolClient): Promise<string | null> {
  if (customerId) return (await one<{ name: string }>(`SELECT name FROM customers WHERE id = $1`, [customerId], client))?.name ?? null;
  if (leadId) return (await one<{ name: string }>(`SELECT name FROM leads WHERE id = $1`, [leadId], client))?.name ?? null;
  if (applicationId) return (await one<{ name: string }>(`SELECT name FROM academy_applications WHERE id = $1`, [applicationId], client))?.name ?? null;
  return null;
}

/** Skip every unsent queued message for a phone number (after the client opts out). */
export async function skipQueuedForPhone(
  phone: string,
  reason: string,
  client?: PoolClient,
  owners: { customerId?: string | null; leadId?: string | null; academyApplicationId?: string | null } = {},
): Promise<number> {
  const ids = await many<{ id: string }>(
    `SELECT o.id FROM message_outbox o
       LEFT JOIN customers c ON c.id = o.customer_id
       LEFT JOIN leads l ON l.id = o.lead_id
       LEFT JOIN bookings b ON b.id = o.booking_id LEFT JOIN customers bc ON bc.id = b.customer_id
       LEFT JOIN projects p ON p.id = o.project_id LEFT JOIN customers pc ON pc.id = p.customer_id
       LEFT JOIN academy_applications a ON a.id = o.academy_application_id
      WHERE o.status IN ('PENDING', 'READY')
        AND ($1 IN (c.phone_normalized, l.phone_normalized, bc.phone_normalized, pc.phone_normalized, a.whatsapp_normalized)
             OR $2::uuid IN (o.customer_id, b.customer_id, p.customer_id)
             OR $3::uuid = o.lead_id
             OR $4::uuid = o.academy_application_id)`,
    [phone, owners.customerId ?? null, owners.leadId ?? null, owners.academyApplicationId ?? null],
    client,
  );
  if (!ids.length) return 0;
  return exec(
    `UPDATE message_outbox SET status = 'SKIPPED', skip_reason = $2, processed_at = now() WHERE id = ANY($1::uuid[]) AND status IN ('PENDING', 'READY')`,
    [ids.map((r) => r.id), reason],
    client,
  );
}
