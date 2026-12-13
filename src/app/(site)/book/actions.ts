'use server';

import type { ActionResult } from '@/lib/action-result';
import { clientIp } from '@/lib/server/auth/session';
import { scheduleDispatch } from '@/lib/server/domain/outbox';
import { toActionError, zodFieldErrors } from '@/lib/server/errors';
import { rateLimit } from '@/lib/server/security';
import { MIN_FILL_MS } from '@/components/site/booking/shared';
import { bookingRequestSchema, recordBookingRequest, type BookingRequestInput } from './request';

/**
 * Public booking request. Creates a LEAD only: it never creates a booking and never holds
 * or blocks a date. The studio confirms availability and the advance before anything is held.
 */
export async function submitBookingRequest(input: BookingRequestInput): Promise<ActionResult<{ reference: string }>> {
  try {
    const ip = await clientIp();
    const byIp = await rateLimit(`book:ip:${ip}`, 5, 600);
    if (!byIp.ok) {
      const mins = Math.ceil(byIp.retryAfterSeconds / 60);
      return { ok: false, error: `We have received several requests from this connection. Please wait ${mins} minute${mins === 1 ? '' : 's'}, or message us directly.` };
    }

    const parsed = bookingRequestSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: 'Please check the highlighted answers.', fieldErrors: zodFieldErrors(parsed.error) };
    const v = parsed.data;

    // Bots fill hidden fields and submit instantly. Give them nothing useful to learn from.
    if (v.website || Date.now() - v.startedAt < MIN_FILL_MS) {
      return { ok: false, error: 'We could not send your request. Please try again, or message us directly.' };
    }

    const { reference } = await recordBookingRequest(v);
    // After the response: the dispatcher sends the "request received" message automatically only
    // if WhatsApp is connected and the client asked for updates; otherwise the team sends it.
    scheduleDispatch();
    return { ok: true, data: { reference } };
  } catch (err) {
    return toActionError(err);
  }
}
