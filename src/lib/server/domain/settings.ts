import 'server-only';
import { cache } from 'react';
import { exec, one, type Queryable } from '../db';
import { todayISO } from '@/lib/format';
import { normaliseTiers, policiesOf, type CancellationTier, type StudioPolicies } from '@/lib/policies';

export interface StudioSettings {
  id: string;
  studioName: string;
  tagline: string;
  artistName: string;
  bio: string;
  aboutIntro: string;
  philosophy: string;
  experienceYears: number | null;
  expertise: string[];
  achievements: string[];
  certifications: string[];
  artistPhotoUrl: string | null;
  contactEmail: string;
  phone: string;
  whatsapp: string;
  instagramHandle: string;
  facebookUrl: string | null;
  youtubeUrl: string | null;
  address: string | null;
  city: string | null;
  mapUrl: string | null;
  serviceAreas: string[];
  responseTimeHours: number;
  seoTitle: string;
  seoDescription: string;
  heroImageUrl: string | null;
  heroVideoUrl: string | null;
  referencePrefix: string;
  dailyCapacity: number;
  defaultSessionMinutes: number;
  travelBufferMinutes: number;
  minNoticeDays: number;
  bookingWindowMonths: number;
  advancePercent: number;
  workingDays: number[];
  earliestStart: string;
  latestStart: string;
  receiptFooter: string | null;
  gstNumber: string | null;
  publicWhatsappMessage: string | null;
  // Legal identity and policies (Settings → Policies). Money values are null until the studio sets them.
  legalName: string | null;
  grievanceContact: string | null;
  overtimeRate: number | null;
  overtimeIncrementMinutes: number;
  overtimeGraceMinutes: number;
  earlyStartBefore: string | null;
  earlyStartFee: number | null;
  advanceRefundable: boolean;
  cancellationTiers: CancellationTier[];
  rescheduleFreeUntilDays: number | null;
  rescheduleFee: number | null;
  rescheduleMaxCount: number | null;
  rescheduleWindowMonths: number | null;
  balanceDueDaysBefore: number | null;
  quoteValidityDays: number | null;
  holdDays: number | null;
  travelPolicy: string | null;
  trialPolicy: string | null;
  policyNotes: string | null;
  policiesVersion: number;
  policiesUpdatedOn: string | null;
  /** Whether the public website shows prices. Off: everything says "on request". */
  showPrices: boolean;
  /** The website lists each service's packages (off: packages are for the team only). */
  showPackages: boolean;
  updatedAt: string;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function map(r: any): StudioSettings {
  return {
    id: r.id,
    studioName: r.studio_name,
    tagline: r.tagline ?? '',
    artistName: r.artist_name ?? '',
    bio: r.bio ?? '',
    aboutIntro: r.about_intro ?? '',
    philosophy: r.philosophy ?? '',
    experienceYears: r.experience_years,
    expertise: r.expertise ?? [],
    achievements: r.achievements ?? [],
    certifications: r.certifications ?? [],
    artistPhotoUrl: r.artist_photo_url,
    contactEmail: r.contact_email ?? '',
    phone: r.phone ?? '',
    whatsapp: r.whatsapp ?? '',
    instagramHandle: (r.instagram_handle ?? '').replace(/^@/, ''),
    facebookUrl: r.facebook_url,
    youtubeUrl: r.youtube_url,
    address: r.address,
    city: r.city,
    mapUrl: r.map_url,
    serviceAreas: r.service_areas ?? [],
    responseTimeHours: r.response_time_hours ?? 24,
    seoTitle: r.seo_title ?? '',
    seoDescription: r.seo_description ?? '',
    heroImageUrl: r.hero_image_url,
    heroVideoUrl: r.hero_video_url,
    referencePrefix: r.reference_prefix,
    dailyCapacity: r.daily_capacity,
    defaultSessionMinutes: r.default_session_minutes,
    travelBufferMinutes: r.travel_buffer_minutes,
    minNoticeDays: r.min_notice_days,
    bookingWindowMonths: r.booking_window_months,
    advancePercent: r.advance_percent,
    workingDays: r.working_days ?? [0, 1, 2, 3, 4, 5, 6],
    earliestStart: (r.earliest_start ?? '04:00').slice(0, 5),
    latestStart: (r.latest_start ?? '20:00').slice(0, 5),
    receiptFooter: r.receipt_footer,
    gstNumber: r.gst_number,
    publicWhatsappMessage: r.public_whatsapp_message,
    legalName: r.legal_name ?? null,
    grievanceContact: r.grievance_contact ?? null,
    overtimeRate: r.overtime_rate ?? null,
    overtimeIncrementMinutes: r.overtime_increment_minutes ?? 30,
    overtimeGraceMinutes: r.overtime_grace_minutes ?? 15,
    earlyStartBefore: r.early_start_before ? String(r.early_start_before).slice(0, 5) : null,
    earlyStartFee: r.early_start_fee ?? null,
    advanceRefundable: !!r.advance_refundable,
    cancellationTiers: normaliseTiers(r.cancellation_tiers),
    rescheduleFreeUntilDays: r.reschedule_free_until_days ?? null,
    rescheduleFee: r.reschedule_fee ?? null,
    rescheduleMaxCount: r.reschedule_max_count ?? null,
    rescheduleWindowMonths: r.reschedule_window_months ?? null,
    balanceDueDaysBefore: r.balance_due_days_before ?? null,
    quoteValidityDays: r.quote_validity_days ?? null,
    holdDays: r.hold_days ?? null,
    travelPolicy: r.travel_policy ?? null,
    trialPolicy: r.trial_policy ?? null,
    policyNotes: r.policy_notes ?? null,
    policiesVersion: r.policies_version ?? 1,
    policiesUpdatedOn: r.policies_updated_on ?? null,
    showPrices: !!r.show_prices,
    showPackages: !!r.show_packages,
    updatedAt: new Date(r.updated_at).toISOString(),
  };
}

export async function loadSettings(db?: Queryable): Promise<StudioSettings> {
  const row = await one(`SELECT * FROM site_settings ORDER BY updated_at LIMIT 1`, [], db);
  if (!row) throw new Error('Studio settings are missing. Run `npm run db:seed` once to initialise the database.');
  return map(row);
}

/** Per-request cached settings for pages and layouts. */
export const getSettings = cache(() => loadSettings());

const COLUMN: Partial<Record<keyof StudioSettings, string>> = {
  studioName: 'studio_name', tagline: 'tagline', artistName: 'artist_name', bio: 'bio', aboutIntro: 'about_intro',
  philosophy: 'philosophy', experienceYears: 'experience_years', expertise: 'expertise', achievements: 'achievements',
  certifications: 'certifications', artistPhotoUrl: 'artist_photo_url', contactEmail: 'contact_email', phone: 'phone',
  whatsapp: 'whatsapp', instagramHandle: 'instagram_handle', facebookUrl: 'facebook_url', youtubeUrl: 'youtube_url',
  address: 'address', city: 'city', mapUrl: 'map_url', serviceAreas: 'service_areas',
  responseTimeHours: 'response_time_hours', seoTitle: 'seo_title', seoDescription: 'seo_description',
  heroImageUrl: 'hero_image_url', heroVideoUrl: 'hero_video_url', referencePrefix: 'reference_prefix',
  dailyCapacity: 'daily_capacity', defaultSessionMinutes: 'default_session_minutes',
  travelBufferMinutes: 'travel_buffer_minutes', minNoticeDays: 'min_notice_days',
  bookingWindowMonths: 'booking_window_months', advancePercent: 'advance_percent', workingDays: 'working_days',
  earliestStart: 'earliest_start', latestStart: 'latest_start', receiptFooter: 'receipt_footer',
  gstNumber: 'gst_number', publicWhatsappMessage: 'public_whatsapp_message',
  legalName: 'legal_name', grievanceContact: 'grievance_contact', overtimeRate: 'overtime_rate',
  overtimeIncrementMinutes: 'overtime_increment_minutes', overtimeGraceMinutes: 'overtime_grace_minutes',
  earlyStartBefore: 'early_start_before', earlyStartFee: 'early_start_fee', advanceRefundable: 'advance_refundable',
  rescheduleFreeUntilDays: 'reschedule_free_until_days', rescheduleFee: 'reschedule_fee',
  rescheduleMaxCount: 'reschedule_max_count', rescheduleWindowMonths: 'reschedule_window_months',
  balanceDueDaysBefore: 'balance_due_days_before', quoteValidityDays: 'quote_validity_days', holdDays: 'hold_days',
  travelPolicy: 'travel_policy', trialPolicy: 'trial_policy', policyNotes: 'policy_notes', showPrices: 'show_prices', showPackages: 'show_packages',
  // cancellationTiers, policiesVersion and policiesUpdatedOn are written only by updatePolicies().
};

export async function updateSettings(patch: Partial<StudioSettings>, db?: Queryable): Promise<void> {
  const sets: string[] = [];
  const values: unknown[] = [];
  for (const [key, value] of Object.entries(patch)) {
    const col = COLUMN[key as keyof StudioSettings];
    if (!col || value === undefined) continue;
    values.push(value);
    sets.push(`${col} = $${values.length}`);
  }
  if (!sets.length) return;
  await exec(`UPDATE site_settings SET ${sets.join(', ')}, updated_at = now()`, values, db);
}

/** The studio's current booking policies (overtime, cancellation, date changes, payment timing). */
export async function loadPolicies(db?: Queryable): Promise<StudioPolicies> {
  return policiesOf(await loadSettings(db));
}

export type PolicyPatch = Pick<
  StudioSettings,
  | 'legalName' | 'grievanceContact' | 'overtimeRate' | 'overtimeIncrementMinutes' | 'overtimeGraceMinutes'
  | 'earlyStartBefore' | 'earlyStartFee' | 'advancePercent' | 'advanceRefundable' | 'cancellationTiers'
  | 'rescheduleFreeUntilDays' | 'rescheduleFee' | 'rescheduleMaxCount' | 'rescheduleWindowMonths'
  | 'balanceDueDaysBefore' | 'quoteValidityDays' | 'holdDays' | 'travelPolicy' | 'trialPolicy' | 'policyNotes'
>;

/**
 * Save the policies. When anything a client agrees to changes, the policy version goes up and
 * the "last updated" date becomes today, so new requests record the version they accepted.
 * Returns whether the version changed.
 */
export async function updatePolicies(patch: PolicyPatch, db?: Queryable): Promise<{ versionChanged: boolean; version: number }> {
  const before = await loadSettings(db);
  const tiers = normaliseTiers(patch.cancellationTiers);
  const clientFacing: (keyof PolicyPatch)[] = [
    'overtimeRate', 'overtimeIncrementMinutes', 'overtimeGraceMinutes', 'earlyStartBefore', 'earlyStartFee', 'advancePercent',
    'advanceRefundable', 'rescheduleFreeUntilDays', 'rescheduleFee', 'rescheduleMaxCount', 'rescheduleWindowMonths',
    'balanceDueDaysBefore', 'quoteValidityDays', 'holdDays', 'travelPolicy', 'trialPolicy', 'policyNotes', 'legalName',
  ];
  const changed =
    clientFacing.some((k) => (before[k] ?? null) !== (patch[k] ?? null)) || JSON.stringify(before.cancellationTiers) !== JSON.stringify(tiers);
  const { cancellationTiers: _tiers, ...rest } = patch;
  void _tiers;
  await updateSettings(rest, db);
  const version = changed ? before.policiesVersion + 1 : before.policiesVersion;
  await exec(
    `UPDATE site_settings SET cancellation_tiers = $1::jsonb, policies_version = $2,
            policies_updated_on = CASE WHEN $3 THEN $4::date ELSE policies_updated_on END, updated_at = now()`,
    [JSON.stringify(tiers), version, changed, todayISO()],
    db,
  );
  return { versionChanged: changed, version };
}

/** Next sequential reference such as KP-B26-0042. Call inside the creating transaction. */
export async function nextReference(kind: 'L' | 'B' | 'P' | 'R' | 'A', db: Queryable): Promise<string> {
  const year = Number(todayISO().slice(0, 4));
  const row = await one<{ value: number; prefix: string }>(
    `WITH c AS (
       INSERT INTO counters (kind, year, value) VALUES ($1, $2, 1)
       ON CONFLICT (kind, year) DO UPDATE SET value = counters.value + 1
       RETURNING value)
     SELECT c.value, COALESCE((SELECT reference_prefix FROM site_settings LIMIT 1), 'KP') AS prefix FROM c`,
    [kind, year],
    db,
  );
  return `${row!.prefix}-${kind}${String(year).slice(2)}-${String(row!.value).padStart(4, '0')}`;
}
