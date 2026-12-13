import 'server-only';
import { z } from 'zod';

// Field helpers that accept both FormData strings and JSON values.
// Empty strings become null/undefined instead of 0 or ''.

const empty = (v: unknown) => v === '' || v === null || v === undefined;

export const reqStr = (label: string, max = 500) =>
  z.preprocess((v) => (typeof v === 'string' ? v.trim() : v), z.string({ error: `${label} is required.` }).min(1, `${label} is required.`).max(max, `${label} is too long.`));

export const optStr = (max = 5000) =>
  z.preprocess((v) => (typeof v === 'string' ? (v.trim() === '' ? null : v.trim()) : v ?? null), z.string().max(max, 'Too long.').nullable());

export const optEmail = z.preprocess(
  (v) => (typeof v === 'string' ? (v.trim() === '' ? null : v.trim().toLowerCase()) : v ?? null),
  z.email('Enter a valid email address.').nullable(),
);

export const optPhone = z.preprocess(
  (v) => (typeof v === 'string' ? (v.trim() === '' ? null : v.trim()) : v ?? null),
  z
    .string()
    .regex(/^[+()\-\s\d]{7,20}$/, 'Enter a valid phone number.')
    .refine((s) => s.replace(/\D/g, '').length >= 8, 'Enter a valid phone number.')
    .nullable(),
);

export const reqPhone = z.preprocess(
  (v) => (typeof v === 'string' ? v.trim() : v),
  z
    .string({ error: 'Phone number is required.' })
    .regex(/^[+()\-\s\d]{7,20}$/, 'Enter a valid phone number.')
    .refine((s) => s.replace(/\D/g, '').length >= 8, 'Enter a valid phone number.'),
);

/** Money in rupees; accepts "45,000" or 45000. Returns null when blank. */
export const optMoney = z.preprocess(
  (v) => (empty(v) ? null : typeof v === 'string' ? Number(v.replace(/[,₹\s]/g, '')) : v),
  z.number({ error: 'Enter an amount.' }).min(0, 'Amount cannot be negative.').max(100_000_000, 'Amount is too large.').nullable(),
);

export const money = (label = 'Amount') =>
  z.preprocess(
    (v) => (empty(v) ? 0 : typeof v === 'string' ? Number(v.replace(/[,₹\s]/g, '')) : v),
    z.number({ error: `${label} must be a number.` }).min(0, `${label} cannot be negative.`).max(100_000_000, `${label} is too large.`),
  );

export const positiveMoney = (label = 'Amount') =>
  z.preprocess(
    (v) => (empty(v) ? undefined : typeof v === 'string' ? Number(v.replace(/[,₹\s]/g, '')) : v),
    z.number({ error: `${label} is required.` }).gt(0, `${label} must be more than zero.`).max(100_000_000, `${label} is too large.`),
  );

export const int = (label: string, min = 0, max = 100_000) =>
  z.preprocess(
    (v) => (empty(v) ? undefined : typeof v === 'string' ? Number(v) : v),
    z.number({ error: `${label} is required.` }).int(`${label} must be a whole number.`).min(min, `${label} must be at least ${min}.`).max(max, `${label} must be at most ${max}.`),
  );

export const optInt = (min = 0, max = 100_000) =>
  z.preprocess(
    (v) => (empty(v) ? null : typeof v === 'string' ? Number(v) : v),
    z.number().int('Must be a whole number.').min(min).max(max).nullable(),
  );

export const bool = z.preprocess((v) => v === true || v === 'true' || v === 'on' || v === '1', z.boolean());

export const isoDate = (label = 'Date') =>
  z.preprocess(
    (v) => (typeof v === 'string' ? v.trim() : v),
    z.string({ error: `${label} is required.` }).regex(/^\d{4}-\d{2}-\d{2}$/, `${label} is required.`),
  );

export const optDate = z.preprocess(
  (v) => (empty(v) ? null : v),
  z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid date.').nullable(),
);

export const optTime = z.preprocess(
  (v) => (empty(v) ? null : typeof v === 'string' ? v.slice(0, 5) : v),
  z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Enter a valid time.').nullable(),
);

export const uuid = z.uuid('Invalid reference.');
export const optUuid = z.preprocess((v) => (empty(v) ? null : v), z.uuid('Invalid reference.').nullable());
export const uuidList = z.preprocess((v) => (empty(v) ? [] : Array.isArray(v) ? v.filter(Boolean) : [v]), z.array(z.uuid()));

/** Multi-line textarea → trimmed list of non-empty lines. */
export const lines = z.preprocess(
  (v) => (Array.isArray(v) ? v : typeof v === 'string' ? v.split('\n') : []),
  z.array(z.string()).transform((a) => a.map((s) => s.trim()).filter(Boolean)),
);

export function oneOf<T extends readonly [string, ...string[]]>(values: T, label: string) {
  return z.enum(values, { error: `Choose a ${label.toLowerCase()}.` });
}
