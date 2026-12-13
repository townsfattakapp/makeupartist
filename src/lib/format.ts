// Formatting helpers safe for server and client. Calendar dates are 'YYYY-MM-DD' strings in
// studio-local time; they are always formatted in UTC so they never shift by a day.

export const STUDIO_TIMEZONE = process.env.NEXT_PUBLIC_STUDIO_TIMEZONE || 'Asia/Kolkata';

const inr0 = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const inr2 = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num = new Intl.NumberFormat('en-IN');

export function money(value: number | null | undefined): string {
  const v = Number(value ?? 0);
  if (!Number.isFinite(v)) return '—';
  return Number.isInteger(Math.round(v * 100) / 100) ? inr0.format(v) : inr2.format(v);
}

/** Compact ₹ for chart axes and tiles: ₹1.2L, ₹45K. */
export function moneyShort(value: number): string {
  const v = Math.abs(value);
  const sign = value < 0 ? '−' : '';
  if (v >= 1_00_00_000) return `${sign}₹${trim(v / 1_00_00_000)}Cr`;
  if (v >= 1_00_000) return `${sign}₹${trim(v / 1_00_000)}L`;
  if (v >= 1_000) return `${sign}₹${trim(v / 1_000)}K`;
  return `${sign}₹${Math.round(v)}`;
}
function trim(n: number) {
  return n >= 10 ? Math.round(n).toString() : (Math.round(n * 10) / 10).toString();
}

export function number(value: number | null | undefined): string {
  return num.format(Number(value ?? 0));
}

/** Round to paise; use before comparing money values computed in JS. */
export function roundMoney(v: number): number {
  return Math.round((v + Number.EPSILON) * 100) / 100;
}

function parseDate(d: string): Date {
  return new Date(`${d.slice(0, 10)}T00:00:00Z`);
}

export function formatDate(d: string | null | undefined, style: 'short' | 'long' | 'weekday' = 'short'): string {
  if (!d) return '—';
  const opts: Intl.DateTimeFormatOptions =
    style === 'long'
      ? { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }
      : style === 'weekday'
        ? { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }
        : { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' };
  return new Intl.DateTimeFormat('en-IN', opts).format(parseDate(d));
}

export function formatDateTime(ts: string | Date | null | undefined): string {
  if (!ts) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: STUDIO_TIMEZONE,
  }).format(new Date(ts));
}

/** '13 Dec, 11:30 am' (no year) in the studio's timezone. */
export function formatShortDateTime(ts: string | Date | null | undefined): string {
  if (!ts) return '—';
  return new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: STUDIO_TIMEZONE }).format(new Date(ts));
}

export function relativeTime(ts: string | Date): string {
  const diff = (new Date(ts).getTime() - Date.now()) / 1000;
  const abs = Math.abs(diff);
  const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  if (abs < 60) return 'just now';
  if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour');
  if (abs < 86400 * 30) return rtf.format(Math.round(diff / 86400), 'day');
  return formatDateTime(ts);
}

/** '14:30:00' → '2:30 pm' */
export function formatTime(t: string | null | undefined): string {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  const suffix = h >= 12 ? 'pm' : 'am';
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}:${String(m).padStart(2, '0')} ${suffix}`;
}

export function formatTimeRange(start?: string | null, end?: string | null): string {
  if (!start) return 'Time to be confirmed';
  return end ? `${formatTime(start)} – ${formatTime(end)}` : formatTime(start);
}

/** Today's date in the studio's timezone as 'YYYY-MM-DD'. */
export function todayISO(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: STUDIO_TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

export function addDays(iso: string, days: number): string {
  const d = parseDate(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function addMonths(iso: string, months: number): string {
  const d = parseDate(iso);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d.toISOString().slice(0, 10);
}

export function weekdayOf(iso: string): number {
  return parseDate(iso).getUTCDay();
}

export function monthLabel(iso: string): string {
  return new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(parseDate(iso));
}

export function daysBetween(a: string, b: string): number {
  return Math.round((parseDate(b).getTime() - parseDate(a).getTime()) / 86_400_000);
}

export function minutesOf(t: string): number {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + (m || 0);
}

export function timeFromMinutes(mins: number): string {
  const clamped = Math.max(0, Math.min(24 * 60 - 1, mins));
  return `${String(Math.floor(clamped / 60)).padStart(2, '0')}:${String(clamped % 60).padStart(2, '0')}`;
}

/** Digits only, Indian numbers normalised to 12 digits with the 91 prefix. */
export function normalizePhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  let digits = phone.replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  if (digits.length === 10) digits = `91${digits}`;
  return digits.length >= 8 ? digits : null;
}

export function normalizeEmail(email: string | null | undefined): string | null {
  const e = email?.trim().toLowerCase();
  return e ? e : null;
}

export function whatsappLink(phone: string | null | undefined, text?: string): string | null {
  const digits = normalizePhone(phone);
  if (!digits) return null;
  return `https://wa.me/${digits}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)+/g, '')
    .slice(0, 80);
}

/** True for a canonical UUID string (guards URL parameters before they reach SQL). */
export function isUuid(v: string | null | undefined): v is string {
  return !!v && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
}

/** '919829228473' → '+91 98292 28473'. Other numbers get a leading '+'. */
export function formatPhone(phone: string | null | undefined): string {
  const d = normalizePhone(phone);
  if (!d) return phone ?? '';
  if (d.length === 12 && d.startsWith('91')) return `+91 ${d.slice(2, 7)} ${d.slice(7)}`;
  return `+${d}`;
}

/** The studio-local calendar day of a moment, as 'YYYY-MM-DD'. */
export function studioDay(ts: string | Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: STUDIO_TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ts));
}

/** '12:07 am' in the studio's timezone. */
export function clockTime(ts: string | Date): string {
  return new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: STUDIO_TIMEZONE }).format(new Date(ts));
}

/** Short time for a list: '12:07 am' today, 'Yesterday', 'Mon' this week, '14 Dec', or '14 Dec 2025'. */
export function listTime(ts: string | Date, now: Date = new Date()): string {
  const day = studioDay(ts);
  const today = studioDay(now);
  const ago = daysBetween(day, today);
  if (ago <= 0) return clockTime(ts);
  if (ago === 1) return 'Yesterday';
  if (ago < 7) return new Intl.DateTimeFormat('en-IN', { weekday: 'short', timeZone: 'UTC' }).format(parseDate(day));
  const sameYear = day.slice(0, 4) === today.slice(0, 4);
  return new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }), timeZone: 'UTC' }).format(parseDate(day));
}

/** Heading for a day in a conversation: 'Today', 'Yesterday', 'Monday, 14 December' (with the year when not this year). */
export function dayHeading(day: string, today: string = todayISO()): string {
  const ago = daysBetween(day, today);
  if (ago === 0) return 'Today';
  if (ago === 1) return 'Yesterday';
  const sameYear = day.slice(0, 4) === today.slice(0, 4);
  return new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long', ...(sameYear ? {} : { year: 'numeric' }), timeZone: 'UTC' }).format(parseDate(day));
}
