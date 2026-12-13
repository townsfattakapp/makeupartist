import 'server-only';
import { after } from 'next/server';
import { getPool, one } from '../db';
import { whatsappConfig } from './config';
import { runMessageScheduler } from './scheduler';

// The free way to run the reminders scheduler: no cron service, no paid plan. Whenever someone on
// the team opens the admin, reminders that have become due are queued, at most once every few
// minutes. Without the WhatsApp API this only prepares messages for one-tap sending, so it runs
// before the page renders and the Ready-to-send count is already current. With the API connected,
// sending happens after the response, so pages never wait on WhatsApp. The optional scheduled job
// (/api/cron/messages) still works alongside it and covers hours when nobody is signed in.

/** Minimum minutes between runs started by the admin. */
export const CATCH_UP_EVERY_MINUTES = 10;
const LOCK_KEY = 'messages-scheduler';

/** Queue (and, with the API connected, send) any client messages that have become due. Never throws. */
export async function catchUpMessages(): Promise<void> {
  try {
    if (await ranRecently()) return;
    if (whatsappConfig().canSend) after(() => runOnce());
    else await runOnce();
  } catch (err) {
    console.error('Message catch-up failed:', err instanceof Error ? err.message : err);
  }
}

async function ranRecently(): Promise<boolean> {
  const r = await one(
    `SELECT 1 FROM integration_events WHERE provider = 'whatsapp' AND kind = 'cron' AND created_at > now() - make_interval(mins => $1) LIMIT 1`,
    [CATCH_UP_EVERY_MINUTES],
  );
  return !!r;
}

/**
 * One run at a time across every server instance; a second caller simply skips. The lock belongs
 * to an open transaction on a dedicated connection, so it also holds through a transaction-mode
 * pooler (Neon's pooled DATABASE_URL), where a session lock would not.
 */
async function runOnce(): Promise<void> {
  const lock = await getPool().connect();
  let broken: Error | undefined;
  try {
    await lock.query('BEGIN');
    const got = await lock.query<{ ok: boolean }>('SELECT pg_try_advisory_xact_lock(hashtext($1)) AS ok', [LOCK_KEY]);
    if (!got.rows[0]?.ok) return;
    // Another page may have finished a run between our first check and taking the lock.
    if (!(await ranRecently())) await runMessageScheduler('admin');
  } catch (err) {
    console.error('Message catch-up failed:', err instanceof Error ? err.message : err);
  } finally {
    await lock.query('ROLLBACK').catch((err: Error) => {
      broken = err;
    });
    lock.release(broken);
  }
}
