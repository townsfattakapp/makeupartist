import { NextResponse } from 'next/server';
import { publicAvailability, type DayState } from '@/lib/availability';
import { addDays, addMonths, daysBetween, todayISO } from '@/lib/format';
import { getSettings } from '@/lib/server/domain/settings';
import { loadBlocks, loadHeld } from '@/lib/server/domain/bookings';
import { clientIp } from '@/lib/server/auth/session';
import { rateLimit } from '@/lib/server/security';
import type { ActionResult } from '@/lib/action-result';

export const dynamic = 'force-dynamic';

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const MAX_SPAN_DAYS = 62;

export interface AvailabilityResponse {
  days: Record<string, DayState>;
  /** First and last dates the website accepts requests for (minimum notice / booking window). */
  minDate: string;
  maxDate: string;
}

const NO_STORE = { 'Cache-Control': 'no-store' };

function fail(status: number, error: string, extra: Record<string, string> = {}) {
  return NextResponse.json({ ok: false, error } satisfies ActionResult, { status, headers: { ...NO_STORE, ...extra } });
}

function validDate(s: string | null): s is string {
  if (!s || !ISO.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/**
 * Public, live availability for the booking form: one state per date and nothing else.
 * Never reveals who booked or why a date is closed. Only confirmed (date-holding) bookings
 * and whole-studio blocks make a date unavailable; requests never do.
 */
export async function GET(req: Request) {
  const ip = await clientIp();
  const limit = await rateLimit(`availability:ip:${ip}`, 120, 60);
  if (!limit.ok) return fail(429, 'Too many requests. Please wait a moment.', { 'Retry-After': String(limit.retryAfterSeconds) });

  const url = new URL(req.url);
  const from = url.searchParams.get('from');
  const to = url.searchParams.get('to');
  if (!validDate(from) || !validDate(to)) return fail(400, 'Use from=YYYY-MM-DD and to=YYYY-MM-DD.');
  const span = daysBetween(from, to);
  if (span < 0 || span > MAX_SPAN_DAYS) return fail(400, `The range must be between 1 and ${MAX_SPAN_DAYS + 1} days.`);

  const settings = await getSettings();
  const today = todayISO();
  const rules = {
    dailyCapacity: settings.dailyCapacity,
    travelBufferMinutes: settings.travelBufferMinutes,
    defaultSessionMinutes: settings.defaultSessionMinutes,
    workingDays: settings.workingDays,
    minNoticeDays: settings.minNoticeDays,
    bookingWindowMonths: settings.bookingWindowMonths,
  };
  const [held, blocks] = await Promise.all([loadHeld(from, to), loadBlocks(from, to)]);
  const days = publicAvailability(from, to, today, { rules, held: held.map((h) => ({ date: h.date })), blocks });

  const body: ActionResult<AvailabilityResponse> = {
    ok: true,
    data: { days, minDate: addDays(today, rules.minNoticeDays), maxDate: addMonths(today, rules.bookingWindowMonths) },
  };
  return NextResponse.json(body, { headers: NO_STORE });
}
