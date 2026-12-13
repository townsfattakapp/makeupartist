import 'server-only';
import { after } from 'next/server';
import { exec, getPool, type Queryable } from '../db';
import type { ClientEvent } from '@/lib/constants';

// Client messages go through an outbox. A business action (confirming a booking, recording a
// payment…) calls enqueueClientMessage inside its own transaction, so the message exists exactly
// when the change does. The dispatcher (src/lib/server/whatsapp/dispatch.ts) sends it afterwards:
// through the WhatsApp Business API when connected and the client agreed to updates, otherwise it
// is left READY for a team member to send with one tap. dedupe_key makes every enqueue idempotent.

export interface OutboxLinks {
  leadId?: string | null;
  customerId?: string | null;
  bookingId?: string | null;
  projectId?: string | null;
  paymentId?: string | null;
  academyApplicationId?: string | null;
}

export async function enqueueClientMessage(
  input: {
    event: ClientEvent;
    /** Same key, same message: e.g. `BOOKING_CONFIRMED:<bookingId>` or `EVENT_REMINDER:<bookingId>:<date>`. */
    dedupeKey: string;
    links: OutboxLinks;
    /** Extra template variables known only at this moment (e.g. charge_description). */
    vars?: Record<string, string>;
    /** Not before this time. Default: now. */
    sendAfter?: Date | string;
  },
  db: Queryable = getPool(),
): Promise<boolean> {
  const n = await exec(
    `INSERT INTO message_outbox (event, dedupe_key, lead_id, customer_id, booking_id, project_id, payment_id, vars, send_after, academy_application_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, COALESCE($9::timestamptz, now()), $10)
     ON CONFLICT (dedupe_key) DO NOTHING`,
    [
      input.event,
      input.dedupeKey,
      input.links.leadId ?? null,
      input.links.customerId ?? null,
      input.links.bookingId ?? null,
      input.links.projectId ?? null,
      input.links.paymentId ?? null,
      JSON.stringify(input.vars ?? {}),
      input.sendAfter ? new Date(input.sendAfter).toISOString() : null,
      input.links.academyApplicationId ?? null,
    ],
    db,
  );
  return n > 0;
}

/**
 * Ask for queued messages to be sent once the current response has finished. Call from a
 * Server Action or Route Handler after a successful change; never from domain code, which also
 * runs outside requests (tests, scripts). The scheduler endpoint is the safety net.
 */
export function scheduleDispatch(): void {
  after(async () => {
    try {
      const { dispatchOutbox } = await import('../whatsapp/dispatch');
      await dispatchOutbox();
    } catch (err) {
      console.error('Message dispatch failed:', err instanceof Error ? err.message : err);
    }
  });
}
