'use server';

import type { ActionResult } from '@/lib/action-result';
import { clientIp } from '@/lib/server/auth/session';
import { toActionError, zodFieldErrors } from '@/lib/server/errors';
import { rateLimit } from '@/lib/server/security';
import { scheduleDispatch } from '@/lib/server/domain/outbox';
import { academyApplicationSchema, looksAutomated, recordAcademyApplication, type AcademyApplicationInput } from './request';

/**
 * Public academy application (or interest registration when no courses are listed yet).
 * Records an application only: it never takes a seat in a batch.
 */
export async function submitAcademyApplication(input: AcademyApplicationInput): Promise<ActionResult<{ reference: string }>> {
  try {
    const ip = await clientIp();
    const byIp = await rateLimit(`academy:ip:${ip}`, 5, 600);
    if (!byIp.ok) {
      const mins = Math.ceil(byIp.retryAfterSeconds / 60);
      return { ok: false, error: `We have received several applications from this connection. Please wait ${mins} minute${mins === 1 ? '' : 's'}, or message us directly.` };
    }

    const parsed = academyApplicationSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: 'Please check the highlighted answers.', fieldErrors: zodFieldErrors(parsed.error) };
    const v = parsed.data;

    // Bots fill hidden fields and submit instantly. Give them nothing useful to learn from.
    if (looksAutomated(v)) {
      return { ok: false, error: 'We could not send your application. Please try again, or message us directly.' };
    }

    const { reference } = await recordAcademyApplication(v);
    scheduleDispatch();
    return { ok: true, data: { reference } };
  } catch (err) {
    return toActionError(err);
  }
}
