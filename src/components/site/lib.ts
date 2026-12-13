// Helpers shared by the public website pages (server-safe, no data access).
import { money } from '@/lib/format';
import type { PriceType } from '@/lib/constants';

export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000').replace(/\/$/, '');

export function absoluteUrl(path: string | null | undefined): string | undefined {
  if (!path) return undefined;
  if (/^https?:\/\//.test(path)) return path;
  return `${SITE_URL}${path.startsWith('/') ? '' : '/'}${path}`;
}

/** Public price wording that follows the price type set in the admin. */
export function priceLabel(price: number | null, type: PriceType): string {
  if (type === 'ON_REQUEST' || price === null || price === undefined) return 'Price on request';
  return type === 'STARTING_AT' ? `From ${money(price)}` : money(price);
}

export function packagePrice(price: number | null): string {
  return price === null || price === undefined ? 'On request' : money(price);
}

export function durationLabel(minutes: number | null | undefined): string | null {
  if (!minutes || minutes <= 0) return null;
  if (minutes < 60) return `${minutes} minutes`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (m === 0) return h === 1 ? 'About 1 hour' : `About ${h} hours`;
  return `About ${h} h ${m} min`;
}

export function instagramUrl(handle: string | null | undefined): string | null {
  const h = (handle ?? '').trim().replace(/^@/, '');
  if (!h) return null;
  if (/^https?:\/\//.test(h)) return h;
  return `https://www.instagram.com/${encodeURIComponent(h)}/`;
}

export function telHref(phone: string | null | undefined): string | null {
  const p = (phone ?? '').replace(/[^\d+]/g, '');
  return p ? `tel:${p}` : null;
}

/** "Mumbai, Delhi NCR and Udaipur" */
export function listSentence(items: string[]): string {
  const xs = items.map((s) => s.trim()).filter(Boolean);
  if (xs.length <= 1) return xs[0] ?? '';
  return `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
}

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Working days (0 = Sunday) as words: "Monday to Saturday", "Every day", "Monday, Wednesday and Friday". */
export function workingDaysLabel(days: number[]): string | null {
  const set = [...new Set(days)].filter((d) => d >= 0 && d <= 6);
  if (set.length === 0) return null;
  if (set.length === 7) return 'Every day';
  // Look for one consecutive run in Monday-first order.
  const order = [1, 2, 3, 4, 5, 6, 0];
  const idx = order.map((d) => set.includes(d));
  const start = idx.indexOf(true);
  const end = idx.lastIndexOf(true);
  if (idx.slice(start, end + 1).every(Boolean) && end - start >= 2) return `${DAY_NAMES[order[start]]} to ${DAY_NAMES[order[end]]}`;
  const names = order.filter((d) => set.includes(d)).map((d) => DAY_NAMES[d]);
  return names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** Split long text stored with blank lines into paragraphs. */
export function paragraphs(text: string | null | undefined): string[] {
  return (text ?? '')
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
}

export function firstSentence(text: string | null | undefined): string {
  const t = (text ?? '').trim();
  const m = t.match(/^.+?[.!?](\s|$)/);
  return (m ? m[0] : t).trim();
}
