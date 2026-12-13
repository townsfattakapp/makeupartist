'use server';

import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { action } from '@/lib/server/auth/guard';
import { loadSettings, updateSettings } from '@/lib/server/domain/settings';
import { createUser, resetUserPassword, setUserActive, signOutEverywhere, updateUser } from '@/lib/server/domain/users';
import { audit } from '@/lib/server/security';
import { ROLES } from '@/lib/permissions';
import { bool, int, optStr, optUuid, reqStr, uuid } from '@/lib/server/validation';

const time = (label: string) =>
  z.preprocess(
    (v) => (typeof v === 'string' ? v.trim().slice(0, 5) : v),
    z.string({ error: `${label} is required.` }).regex(/^([01]\d|2[0-3]):[0-5]\d$/, `${label} is required.`),
  );

// GSTIN: 2-digit state code, PAN (5 letters, 4 digits, 1 letter), entity number, 'Z', checksum.
const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

const bookingRulesSchema = z
  .object({
    dailyCapacity: int('Daily capacity', 1, 20),
    defaultSessionMinutes: int('Default session length', 15, 720),
    travelBufferMinutes: int('Travel buffer', 0, 600),
    minNoticeDays: int('Minimum notice', 0, 365),
    bookingWindowMonths: int('Booking window', 1, 36),
    workingDays: z.preprocess(
      (v) => (Array.isArray(v) ? v : v === undefined || v === null || v === '' ? [] : [v]),
      z
        .array(z.coerce.number().int().min(0).max(6))
        .min(1, 'Choose at least one working day.')
        .transform((a) => [...new Set(a)].sort((x, y) => x - y)),
    ),
    earliestStart: time('Earliest start'),
    latestStart: time('Latest start'),
    referencePrefix: z.preprocess(
      (v) => (typeof v === 'string' ? v.trim().toUpperCase() : v),
      z.string({ error: 'Reference prefix is required.' }).regex(/^[A-Z0-9]{1,6}$/, 'Use 1 to 6 letters or numbers.'),
    ),
    receiptFooter: optStr(500),
    gstNumber: z.preprocess(
      (v) => (typeof v === 'string' ? (v.trim() === '' ? null : v.replace(/\s/g, '').toUpperCase()) : (v ?? null)),
      z.string().regex(GSTIN, 'Enter a valid 15-character GSTIN, or leave it blank.').nullable(),
    ),
  })
  .superRefine((v, ctx) => {
    if (v.latestStart <= v.earliestStart) {
      ctx.addIssue({ code: 'custom', path: ['latestStart'], message: 'The latest start must be after the earliest start.' });
    }
  });

const RULE_LABELS: Record<string, string> = {
  dailyCapacity: 'bookings per day',
  defaultSessionMinutes: 'default session length',
  travelBufferMinutes: 'travel buffer',
  minNoticeDays: 'minimum notice',
  bookingWindowMonths: 'booking window',
  workingDays: 'working days',
  earliestStart: 'earliest start',
  latestStart: 'latest start',
  referencePrefix: 'reference prefix',
  receiptFooter: 'receipt footer',
  gstNumber: 'GSTIN',
};

export const saveBookingRulesAction = action('settings.manage', bookingRulesSchema, async (input, user) => {
  const before = await loadSettings();
  await updateSettings(input);
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const [k, v] of Object.entries(input)) {
    const prev = before[k as keyof typeof before];
    if (JSON.stringify(prev ?? null) !== JSON.stringify(v ?? null)) changes[k] = { from: prev ?? null, to: v ?? null };
  }
  if (Object.keys(changes).length) {
    await audit(user, 'update', 'settings', before.id, `Changed booking rules: ${Object.keys(changes).map((k) => RULE_LABELS[k] ?? k).join(', ')}`, changes);
  }
  // Capacity, notice and working days change public availability as well as admin screens.
  revalidatePath('/', 'layout');
  return { changed: Object.keys(changes).length };
});

// ---- Users -------------------------------------------------------------------

const role = z.enum(ROLES, { error: 'Choose a role.' });
const email = z.preprocess(
  (v) => (typeof v === 'string' ? v.trim().toLowerCase() : v),
  z.email('Enter a valid email address.').max(200, 'Email is too long.'),
);

export const createUserAction = action(
  'users.manage',
  z.object({ name: reqStr('Name', 120), email, role, teamMemberId: optUuid }),
  async (input, user) => {
    const res = await createUser(input, user);
    revalidatePath('/admin/settings/users');
    return res;
  },
);

export const updateUserAction = action(
  'users.manage',
  z.object({ id: uuid, name: reqStr('Name', 120), role, teamMemberId: optUuid }),
  async ({ id, ...input }, user) => {
    await updateUser(id, input, user);
    return null;
  },
);

export const setUserActiveAction = action('users.manage', z.object({ id: uuid, active: bool }), async ({ id, active }, user) => {
  await setUserActive(id, active, user);
  return null;
});

export const resetUserPasswordAction = action('users.manage', z.object({ id: uuid }), async ({ id }, user) => resetUserPassword(id, user));

export const signOutUserAction = action('users.manage', z.object({ id: uuid }), async ({ id }, user) => {
  await signOutEverywhere(id, user);
  return null;
});
