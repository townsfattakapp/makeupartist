import { runMessageScheduler } from '@/lib/server/whatsapp/scheduler';
import { safeEqual } from '@/lib/server/whatsapp/signature';

// Scheduler for timed client messages (reminders, balance and advance reminders, thank-you) and
// the retry queue. Call every 15 minutes with `Authorization: Bearer <CRON_SECRET>`; Vercel Cron
// sends that header automatically when CRON_SECRET is set. Safe to call more often.

export const maxDuration = 60;

async function run(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return Response.json({ ok: false, error: 'CRON_SECRET is not set on the server.' }, { status: 503 });
  const header = request.headers.get('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!safeEqual(token, secret)) return Response.json({ ok: false, error: 'Unauthorised.' }, { status: 401 });
  try {
    const result = await runMessageScheduler();
    return Response.json({ ok: true, ...result }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('Message scheduler failed:', err instanceof Error ? err.message : err);
    return Response.json({ ok: false, error: 'The scheduler failed. See the server log.' }, { status: 500 });
  }
}

export const GET = run;
export const POST = run;
