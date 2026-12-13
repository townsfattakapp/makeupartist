'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { action, userCan } from '@/lib/server/auth/guard';
import { ForbiddenError, UserError } from '@/lib/server/errors';
import { one } from '@/lib/server/db';
import {
  addApplicationNote,
  archiveApplication,
  archiveCourse,
  createApplication,
  enrolApplicant,
  getBatch,
  getCourse,
  recordFeePayment,
  saveBatch,
  saveCourse,
  setApplicationFollowUp,
  setApplicationStatus,
  setBatchStatus,
  setCertificate,
  setEnrolmentStatus,
  updateAcademySettings,
  updateApplication,
  updateEnrolmentTerms,
} from '@/lib/server/domain/academy';
import { voidPayment } from '@/lib/server/domain/finance';
import {
  APPLICATION_SOURCES,
  APPLICATION_STATUSES,
  BATCH_STATUSES,
  COURSE_LEVELS,
  COURSE_MODES,
  ENROLMENT_STATUSES,
  EXPERIENCE_LEVELS,
  LEARNING_GOALS,
  MODE_PREFERENCES,
  NOTE_TYPES,
  SCHEDULE_PREFERENCES,
} from '@/lib/academy';
import { PAYMENT_KINDS, PAYMENT_METHODS } from '@/lib/constants';
import { bool, int, isoDate, optDate, optEmail, optInt, optMoney, optPhone, optStr, optTime, optUuid, positiveMoney, reqStr, lines, money } from '@/lib/server/validation';

const keys = <T extends Record<string, unknown>>(o: T) => Object.keys(o) as [keyof T & string, ...(keyof T & string)[]];
const empty = (v: unknown) => v === '' || v === null || v === undefined;
const dateOnly = z.preprocess((v) => (empty(v) ? null : v), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a date.').nullable());
const timeOnly = z.preprocess((v) => (empty(v) ? '10:00' : v), z.string().regex(/^\d{2}:\d{2}$/, 'Choose a time.'));

/** A date and time entered by staff, read in the studio's timezone (as tasks do). */
async function studioTimestamp(date: string | null, time: string): Promise<string | null> {
  if (!date) return null;
  const row = await one<{ ts: Date }>(`SELECT ($1::date + $2::time)::timestamp AT TIME ZONE current_setting('TimeZone') AS ts`, [date, time]);
  return row!.ts.toISOString();
}

const optEnum = <T extends readonly [string, ...string[]]>(values: T) => z.preprocess((v) => (empty(v) ? null : v), z.enum(values).nullable());

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export const saveAcademySettingsAction = action(
  'academy.manage',
  z.object({ enabled: bool, acceptingApplications: bool, intro: optStr(1500), feePolicy: optStr(5000) }),
  async (input, user) => {
    await updateAcademySettings(input, user);
    revalidatePath('/', 'layout'); // the header, footer, sitemap and home page show the academy only while it is on
    return null;
  },
);

// ---------------------------------------------------------------------------
// Courses and batches
// ---------------------------------------------------------------------------

const courseSchema = z.object({
  title: reqStr('Title', 150),
  slug: optStr(120),
  level: z.enum(keys(COURSE_LEVELS), { error: 'Choose a level.' }),
  summary: reqStr('Summary', 3000),
  curriculum: lines,
  durationText: optStr(120),
  mode: z.enum(keys(COURSE_MODES), { error: 'Choose how it is taught.' }),
  fee: optMoney.optional(),
  kitIncluded: optStr(500),
  certificate: optStr(300),
  imageUrl: optStr(1000),
  isPublished: bool,
  displayOrder: optInt(0, 10_000),
});

export const saveCourseAction = action('academy.manage', z.object({ id: optUuid, data: courseSchema }), async ({ id, data }, user) => {
  // Fees are financial data: roles without finance access keep whatever is saved.
  let fee = data.fee ?? null;
  if (!userCan(user, 'finance.view')) fee = id ? ((await getCourse(id))?.fee ?? null) : null;
  return saveCourse(id, { ...data, fee }, user);
});

export const archiveCourseAction = action('academy.manage', z.object({ id: z.uuid() }), async ({ id }, user) => {
  await archiveCourse(id, user);
  return null;
});

const classDays = z.preprocess(
  (v) => (empty(v) ? [] : Array.isArray(v) ? v : [v]),
  z.array(z.coerce.number().int().min(0).max(6)).transform((a) => [...new Set(a)].sort()),
);

const batchSchema = z.object({
  courseId: z.uuid('Choose a course.'),
  label: optStr(120),
  startDate: isoDate('First class'),
  endDate: isoDate('Last class'),
  classDays,
  startTime: optTime,
  endTime: optTime,
  seats: int('Seats', 1, 500),
  feeOverride: optMoney.optional(),
  teacherId: optUuid,
  reserveCalendar: bool,
  notes: optStr(2000),
});

export const saveBatchAction = action('academy.manage', z.object({ id: optUuid, data: batchSchema }), async ({ id, data }, user) => {
  let feeOverride = data.feeOverride ?? null;
  if (!userCan(user, 'finance.view')) feeOverride = id ? ((await getBatch(id))?.feeOverride ?? null) : null;
  return saveBatch(id, { ...data, feeOverride }, user);
});

export const setBatchStatusAction = action(
  'academy.manage',
  z.object({ id: z.uuid(), status: z.enum(keys(BATCH_STATUSES)) }),
  async ({ id, status }, user) => setBatchStatus(id, status, user),
);

// ---------------------------------------------------------------------------
// Applications
// ---------------------------------------------------------------------------

const applicationSchema = z
  .object({
    name: reqStr('Name', 120),
    phone: optPhone,
    whatsapp: optPhone,
    email: optEmail,
    dateOfBirth: optDate,
    city: optStr(120),
    courseId: optUuid,
    batchId: optUuid,
    preferredStart: optDate,
    preferredSchedule: optEnum(keys(SCHEDULE_PREFERENCES)),
    modePreference: optEnum(keys(MODE_PREFERENCES)),
    experience: optEnum(keys(EXPERIENCE_LEVELS)),
    goal: optEnum(keys(LEARNING_GOALS)),
    heardFrom: optStr(100),
    message: optStr(4000),
    guardianName: optStr(120),
    guardianPhone: optPhone,
    guardianConsent: bool,
    termsAccepted: bool,
    whatsappOptIn: bool,
    source: z.enum(keys(APPLICATION_SOURCES), { error: 'Choose where the application came from.' }),
    assignedTo: optUuid,
  })
  .refine((v) => v.phone || v.whatsapp || v.email, { path: ['phone'], message: 'Add a phone number, WhatsApp number or email so you can reply.' });

export const createApplicationAction = action('academy.manage', applicationSchema, async (input, user) =>
  createApplication({ ...input, feePolicySeen: false }, user, { followUpInHours: 24 }),
);

export const updateApplicationAction = action('academy.manage', z.object({ id: z.uuid(), data: applicationSchema }), async ({ id, data }, user) => {
  await updateApplication(id, { ...data, feePolicySeen: false }, user);
  return null;
});

export const setApplicationStatusAction = action(
  'academy.manage',
  z.object({ id: z.uuid(), status: z.enum(keys(APPLICATION_STATUSES)), reason: optStr(300).optional(), note: optStr(1000).optional(), batchId: optUuid.optional() }),
  async ({ id, status, reason, note, batchId }, user) => {
    await setApplicationStatus(id, status, { reason: reason ?? null, note: note ?? null, batchId: batchId ?? null }, user);
    return null;
  },
);

export const addApplicationNoteAction = action(
  'academy.manage',
  z.object({
    id: z.uuid(),
    type: z.enum(keys(NOTE_TYPES)),
    body: reqStr('Note', 4000),
    followUpDate: dateOnly.optional(),
    followUpTime: timeOnly.optional(),
  }),
  async ({ id, type, body, followUpDate, followUpTime }, user) => {
    // A real conversation clears the follow-up unless a new one is set; a plain note leaves it alone.
    const next = followUpDate ? await studioTimestamp(followUpDate, followUpTime ?? '10:00') : undefined;
    await addApplicationNote(id, { type, body, followUpAt: next, clearFollowUp: !next && type !== 'NOTE' }, user);
    return null;
  },
);

export const setApplicationFollowUpAction = action(
  'academy.manage',
  z.object({
    id: z.uuid(),
    followUpDate: dateOnly,
    followUpTime: timeOnly,
    assignedTo: optUuid,
  }),
  async ({ id, followUpDate, followUpTime, assignedTo }, user) => {
    await setApplicationFollowUp(id, await studioTimestamp(followUpDate, followUpTime), assignedTo, user);
    return null;
  },
);

export const archiveApplicationAction = action('academy.manage', z.object({ id: z.uuid() }), async ({ id }, user) => {
  await archiveApplication(id, user);
  return null;
});

// ---------------------------------------------------------------------------
// Enrolments and fees
// ---------------------------------------------------------------------------

export const enrolAction = action(
  'academy.manage',
  z.object({ applicationId: z.uuid(), batchId: z.uuid('Choose a batch.'), feeAgreed: optMoney.optional(), discount: money('Discount').optional(), notes: optStr(1000) }),
  async ({ applicationId, ...input }, user) => {
    const canMoney = userCan(user, 'finance.view');
    return enrolApplicant(applicationId, { batchId: input.batchId, feeAgreed: canMoney ? (input.feeAgreed ?? null) : undefined, discount: canMoney ? input.discount : 0, notes: input.notes }, user);
  },
);

export const setEnrolmentStatusAction = action(
  'academy.manage',
  z.object({ id: z.uuid(), status: z.enum(keys(ENROLMENT_STATUSES)), reason: optStr(300).optional() }),
  async ({ id, status, reason }, user) => {
    await setEnrolmentStatus(id, status, reason ?? null, user);
    return null;
  },
);

export const setCertificateAction = action('academy.manage', z.object({ id: z.uuid(), issuedOn: optDate }), async ({ id, issuedOn }, user) => {
  await setCertificate(id, issuedOn, user);
  return null;
});

export const updateEnrolmentTermsAction = action(
  'academy.manage',
  z.object({ id: z.uuid(), feeAgreed: optMoney, discount: money('Discount'), notes: optStr(1000) }),
  async ({ id, ...input }, user) => {
    await updateEnrolmentTerms(id, input, user);
    return null;
  },
);

export const recordFeePaymentAction = action(
  'payments.record',
  z.object({
    enrolmentId: z.uuid(),
    kind: z.enum(keys(PAYMENT_KINDS), { error: 'Choose what the payment is for.' }),
    amount: positiveMoney(),
    method: z.enum(keys(PAYMENT_METHODS), { error: 'Choose how it was paid.' }),
    paidOn: isoDate('Payment date'),
    transactionRef: optStr(120),
    notes: optStr(1000),
  }),
  async ({ enrolmentId, ...input }, user) => {
    if (!userCan(user, 'academy.view')) throw new ForbiddenError();
    return recordFeePayment(enrolmentId, input, user);
  },
);

export const voidFeePaymentAction = action('payments.void', z.object({ id: z.uuid(), reason: reqStr('Reason', 300) }), async ({ id, reason }, user) => {
  const p = await one(`SELECT enrolment_id FROM payments WHERE id = $1`, [id]);
  if (!p?.enrolment_id) throw new UserError('This is not an academy fee payment.');
  await voidPayment(id, reason, user);
  return null;
});
