import 'server-only';
import { z } from 'zod';
import { todayISO } from '@/lib/format';
import { MIN_APPLICANT_AGE, ageOn, isMinor } from '@/lib/academy';
import { createApplication, getAcademySettings } from '@/lib/server/domain/academy';
import { UserError } from '@/lib/server/errors';
import { rateLimit } from '@/lib/server/security';
import { HEARD_FROM_OPTIONS, MIN_FILL_MS, PHONE_HINT, isValidPhone } from '@/components/site/booking/shared';
import { NOT_SURE } from '@/components/site/academy/shared';

// The website academy application, after the bot and rate-limit checks in actions.ts. Kept apart
// from the Server Action so it can be tested directly. An application never takes a seat: the
// studio enrols the student once the batch, fee and start are agreed.

const text = (max: number) => z.string().trim().max(max, 'Too long.');
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const opt = <T extends readonly [string, ...string[]]>(values: T) => z.union([z.literal(''), z.enum(values)]);

export const academyApplicationSchema = z
  .object({
    name: z.string().trim().min(2, 'Enter your name.').max(120, 'Name is too long.'),
    phone: z.string().trim().refine(isValidPhone, PHONE_HINT),
    whatsappSame: z.boolean(),
    whatsapp: z.string().trim().max(30),
    email: z.union([z.literal(''), z.email('Enter a valid email address.').max(200)]),
    city: text(120),
    dateOfBirth: z.string().regex(ISO_DATE, 'Enter your date of birth.'),
    guardianName: text(120),
    guardianPhone: z.string().trim().max(30),
    guardianConsent: z.boolean().default(false),
    courseId: z.union([z.literal(NOT_SURE), z.uuid('Choose a course.')], { error: 'Choose a course, or “Not sure yet”.' }),
    batchId: z.union([z.literal(''), z.uuid()]),
    preferredSchedule: opt(['WEEKDAY', 'WEEKEND', 'ANY'] as const),
    modePreference: opt(['IN_STUDIO', 'ONLINE', 'EITHER'] as const),
    experience: opt(['NONE', 'SELF_TAUGHT', 'WORKING_ARTIST'] as const),
    goal: opt(['PERSONAL', 'CAREER', 'UPSKILL'] as const),
    heardFrom: z.union([z.literal(''), z.enum(HEARD_FROM_OPTIONS as [string, ...string[]])]),
    message: text(2000),
    consent: z.literal(true, { error: 'Please agree to the privacy notice so we can contact you about your application.' }),
    feePolicySeen: z.boolean().default(false),
    whatsappUpdates: z.boolean().default(false),
    // Bot traps: a hidden field people never fill, and how long the form was open.
    website: z.string().max(200),
    startedAt: z.number(),
  })
  .superRefine((v, ctx) => {
    if (!v.whatsappSame && v.whatsapp && !isValidPhone(v.whatsapp)) ctx.addIssue({ code: 'custom', path: ['whatsapp'], message: PHONE_HINT });
    const today = todayISO();
    if (v.dateOfBirth >= today || ageOn(v.dateOfBirth, today) > 100) {
      ctx.addIssue({ code: 'custom', path: ['dateOfBirth'], message: 'Enter a valid date of birth.' });
      return;
    }
    if (ageOn(v.dateOfBirth, today) < MIN_APPLICANT_AGE) {
      ctx.addIssue({ code: 'custom', path: ['dateOfBirth'], message: `Applicants must be at least ${MIN_APPLICANT_AGE}. A parent or guardian is welcome to contact us directly.` });
      return;
    }
    if (isMinor(v.dateOfBirth, today)) {
      if (v.guardianName.length < 2) ctx.addIssue({ code: 'custom', path: ['guardianName'], message: 'Enter the name of a parent or guardian.' });
      if (!isValidPhone(v.guardianPhone)) ctx.addIssue({ code: 'custom', path: ['guardianPhone'], message: 'Enter a phone number for the parent or guardian.' });
      if (!v.guardianConsent) ctx.addIssue({ code: 'custom', path: ['guardianConsent'], message: 'A parent or guardian must agree for applicants under 18.' });
    }
    if (v.batchId && v.courseId === NOT_SURE) ctx.addIssue({ code: 'custom', path: ['courseId'], message: 'Choose the course for that batch.' });
  });

export type AcademyApplicationInput = z.input<typeof academyApplicationSchema>;
export type AcademyApplicationRequest = z.output<typeof academyApplicationSchema>;

/** Bots fill the hidden field or submit faster than a person can read the form. */
export function looksAutomated(v: Pick<AcademyApplicationRequest, 'website' | 'startedAt'>, now = Date.now()): boolean {
  return !!v.website || now - v.startedAt < MIN_FILL_MS;
}

/**
 * Record a parsed website application. Throws UserError when the academy has stopped taking
 * applications, or when the chosen course or batch has changed since the form was opened.
 */
export async function recordAcademyApplication(v: AcademyApplicationRequest): Promise<{ id: string; reference: string }> {
  const settings = await getAcademySettings();
  if (!settings.enabled || !settings.acceptingApplications) {
    throw new UserError('We are not taking academy applications at the moment. Please check back soon, or message us directly.');
  }

  // Counted only for complete, valid applications, so a closed batch never locks anyone out.
  const phoneDigits = v.phone.replace(/\D/g, '').slice(-10);
  const byPhone = await rateLimit(`academy:phone:${phoneDigits}`, 3, 86_400);
  if (!byPhone.ok) {
    throw new UserError('We already have applications from this number today. We will be in touch soon, or you can message us directly.');
  }

  const minor = isMinor(v.dateOfBirth, todayISO());
  const { id, reference } = await createApplication(
    {
      name: v.name,
      phone: v.phone,
      whatsapp: v.whatsappSame ? v.phone : v.whatsapp || null,
      email: v.email || null,
      dateOfBirth: v.dateOfBirth,
      city: v.city || null,
      courseId: v.courseId === NOT_SURE ? null : v.courseId,
      batchId: v.batchId || null,
      preferredStart: null,
      preferredSchedule: v.preferredSchedule || null,
      modePreference: v.modePreference || null,
      experience: v.experience || null,
      goal: v.goal || null,
      heardFrom: v.heardFrom || null,
      message: v.message || null,
      guardianName: minor ? v.guardianName : null,
      guardianPhone: minor ? v.guardianPhone : null,
      guardianConsent: minor && v.guardianConsent,
      termsAccepted: true,
      feePolicySeen: !!settings.feePolicy && v.feePolicySeen,
      whatsappOptIn: v.whatsappUpdates,
      source: 'WEBSITE',
    },
    null,
  );
  return { id, reference };
}
