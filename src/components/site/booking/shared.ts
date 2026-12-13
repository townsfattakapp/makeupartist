// Booking request flow: types and pure helpers shared by the client stepper and the
// server action. No I/O and no 'use client', so both sides can import it.

import type { PriceType } from '@/lib/constants';
import { money, timeFromMinutes, minutesOf, formatTime } from '@/lib/format';

export type DayState = 'available' | 'limited' | 'unavailable';

export interface AvailabilityPayload {
  days: Record<string, DayState>;
  minDate: string;
  maxDate: string;
}

export interface CatalogPackage {
  id: string;
  name: string;
  description: string | null;
  price: number | null;
  inclusions: string[];
}

export interface CatalogAddon {
  id: string;
  name: string;
  description: string | null;
  price: number | null;
}

export interface CatalogService {
  id: string;
  slug: string;
  title: string;
  category: string;
  shortDescription: string;
  priceFrom: number | null;
  priceType: PriceType;
  imageUrl: string | null;
  packages: CatalogPackage[];
  addons: CatalogAddon[];
}

export interface BookingConfig {
  studioName: string;
  earliestStart: string;
  latestStart: string;
  advancePercent: number;
  responseTimeHours: number;
  serviceAreas: string[];
  /** Studio address is set, so "At the studio" is a real option. */
  hasStudio: boolean;
  studioArea: string | null;
  whatsapp: string | null;
  eventTypes: string[];
  /** "Good to know" lines on the review step, from the studio's policies. */
  policyNotes: string[];
}

export const UNSURE = 'UNSURE';

export interface Answers {
  serviceId: string | null;
  /** A package id, UNSURE ("not sure yet"), or null when not answered. */
  packageId: string | null;
  addonIds: string[];
  eventType: string;
  peopleCount: number;
  date: string | null;
  timeMode: 'READY_BY' | 'START_AT';
  time: string;
  flexible: boolean;
  locationType: 'STUDIO' | 'ON_LOCATION' | null;
  venue: string;
  area: string;
  name: string;
  phone: string;
  whatsappSame: boolean;
  whatsapp: string;
  email: string;
  notes: string;
  heardFrom: string;
  /** Required: has read the booking policy and terms, and agrees to be contacted about this request. */
  consent: boolean;
  /** Optional: wants booking updates on WhatsApp. */
  whatsappUpdates: boolean;
  /** Optional: photos of the look may be shared on the website and social media. */
  photoConsent: boolean;
}

export const EMPTY_ANSWERS: Answers = {
  serviceId: null,
  packageId: null,
  addonIds: [],
  eventType: '',
  peopleCount: 1,
  date: null,
  timeMode: 'READY_BY',
  time: '',
  flexible: false,
  locationType: null,
  venue: '',
  area: '',
  name: '',
  phone: '',
  whatsappSame: true,
  whatsapp: '',
  email: '',
  notes: '',
  heardFrom: '',
  consent: false,
  whatsappUpdates: false,
  photoConsent: false,
};

export const HEARD_FROM_OPTIONS = ['Instagram', 'Google search', 'Friend or family', 'Wedding planner or vendor', 'Facebook', 'YouTube', 'Saw your work at an event', 'Other'];

export const MAX_PEOPLE = 30;
export const MIN_FILL_MS = 4000;

/** Indian mobile (10 digits starting 6–9, optional +91 / 0 prefix) or an international number written with "+". */
export function isValidPhone(input: string): boolean {
  const s = input.trim();
  if (!/^[+()\-\s\d]{7,20}$/.test(s)) return false;
  const digits = s.replace(/\D/g, '');
  if (s.startsWith('+') && !s.replace(/[\s()-]/g, '').startsWith('+91')) return digits.length >= 8 && digits.length <= 15;
  let local = digits;
  if (local.length === 12 && local.startsWith('91')) local = local.slice(2);
  else if (local.length === 11 && local.startsWith('0')) local = local.slice(1);
  return /^[6-9]\d{9}$/.test(local);
}

export const PHONE_HINT = 'Enter a 10-digit mobile number. For a number outside India, start with + and the country code.';

export function isValidEmail(input: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(input.trim()) && input.trim().length <= 200;
}

/** Start/ready-by choices in 30-minute steps between the studio's earliest and latest start. */
export function timeSlots(earliest: string, latest: string, step = 30): string[] {
  const out: string[] = [];
  const start = minutesOf(earliest);
  const end = Math.max(start, minutesOf(latest));
  for (let m = start; m <= end; m += step) out.push(timeFromMinutes(m));
  return out;
}

export function priceLabel(price: number | null, type: PriceType): string {
  if (price === null || type === 'ON_REQUEST') return 'Price on request';
  return type === 'FIXED' ? money(price) : `From ${money(price)}`;
}

export function packagePriceLabel(pkg: CatalogPackage): string {
  return pkg.price === null ? 'Price on request' : money(pkg.price);
}

export interface Estimate {
  amount: number;
  /** Plain-language caveats shown under the figure. */
  notes: string[];
}

/**
 * "Estimated from ₹…" for the review step: the chosen package (or the service's starting
 * price when the client is unsure) plus priced add-ons. Returns null when nothing is priced.
 * It is never a quote: the studio confirms the final price.
 */
export function computeEstimate(service: CatalogService | undefined, answers: Pick<Answers, 'packageId' | 'addonIds' | 'peopleCount'>): Estimate | null {
  if (!service) return null;
  const pkg = service.packages.find((p) => p.id === answers.packageId);
  let base: number | null = null;
  if (pkg) base = pkg.price;
  else if (service.priceType !== 'ON_REQUEST') base = service.priceFrom;
  if (base === null) return null;
  const chosen = service.addons.filter((a) => answers.addonIds.includes(a.id));
  const priced = chosen.filter((a) => a.price !== null);
  const amount = base + priced.reduce((sum, a) => sum + (a.price ?? 0), 0);
  const notes: string[] = [];
  if (answers.peopleCount > 1) notes.push(`This is for one person. We will quote for all ${answers.peopleCount} people.`);
  if (priced.length < chosen.length) notes.push('Some add-ons are priced on request.');
  if (!pkg) notes.push('Based on the starting price for this service.');
  return { amount, notes };
}

export function timeLabel(a: Pick<Answers, 'time' | 'timeMode' | 'flexible'>): string {
  if (!a.time) return a.flexible ? 'Flexible' : '';
  return `${a.timeMode === 'READY_BY' ? 'Ready by' : 'Start at'} ${formatTime(a.time)}${a.flexible ? ' (flexible)' : ''}`;
}
