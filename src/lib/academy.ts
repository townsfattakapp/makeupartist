// Makeup academy: labels, options and pure helpers shared by the public page, the admin and
// the server. No I/O, so both client and server code can import it.

import type { Tone } from './constants';
import { addDays, formatDate, formatTimeRange, roundMoney, weekdayOf } from './format';

const entries = <T extends Record<string, string>>(o: T) => Object.entries(o).map(([value, label]) => ({ value: value as keyof T & string, label }));

export const COURSE_LEVELS = {
  SELF_MAKEUP: 'Self-makeup',
  BEGINNER: 'Beginner',
  ADVANCED: 'Advanced',
  PROFESSIONAL: 'Professional',
} as const;
export type CourseLevel = keyof typeof COURSE_LEVELS;

export const COURSE_MODES = { IN_STUDIO: 'In the studio', ONLINE: 'Online', HYBRID: 'Studio and online' } as const;
export type CourseMode = keyof typeof COURSE_MODES;

export const BATCH_STATUSES = { OPEN: 'Open for enrolment', CLOSED: 'Enrolment closed', COMPLETED: 'Completed', CANCELLED: 'Cancelled' } as const;
export type BatchStatus = keyof typeof BATCH_STATUSES;
export const BATCH_STATUS_TONES: Record<BatchStatus, Tone> = { OPEN: 'success', CLOSED: 'neutral', COMPLETED: 'info', CANCELLED: 'danger' };

export const APPLICATION_STATUSES = {
  NEW: 'New',
  CONTACTED: 'Contacted',
  COUNSELLING: 'Counselling',
  WAITLISTED: 'Waitlisted',
  ENROLLED: 'Enrolled',
  NOT_JOINING: 'Not joining',
} as const;
export type ApplicationStatus = keyof typeof APPLICATION_STATUSES;
export const APPLICATION_STATUS_TONES: Record<ApplicationStatus, Tone> = {
  NEW: 'accent',
  CONTACTED: 'info',
  COUNSELLING: 'info',
  WAITLISTED: 'warning',
  ENROLLED: 'success',
  NOT_JOINING: 'neutral',
};
export const OPEN_APPLICATION_STATUSES: ApplicationStatus[] = ['NEW', 'CONTACTED', 'COUNSELLING', 'WAITLISTED'];

export const APPLICATION_SOURCES = {
  WEBSITE: 'Website',
  WALK_IN: 'Walk-in',
  PHONE: 'Phone call',
  INSTAGRAM: 'Instagram',
  WHATSAPP: 'WhatsApp',
  REFERRAL: 'Referral',
  OTHER: 'Other',
} as const;
export type ApplicationSource = keyof typeof APPLICATION_SOURCES;

export const SCHEDULE_PREFERENCES = { WEEKDAY: 'Weekdays', WEEKEND: 'Weekends', ANY: 'Either is fine' } as const;
export type SchedulePreference = keyof typeof SCHEDULE_PREFERENCES;

export const MODE_PREFERENCES = { IN_STUDIO: 'In the studio', ONLINE: 'Online', EITHER: 'Either is fine' } as const;
export type ModePreference = keyof typeof MODE_PREFERENCES;

export const EXPERIENCE_LEVELS = {
  NONE: 'New to makeup',
  SELF_TAUGHT: 'I do my own or friends’ makeup',
  WORKING_ARTIST: 'I already work as a makeup artist',
} as const;
export type ExperienceLevel = keyof typeof EXPERIENCE_LEVELS;

export const LEARNING_GOALS = {
  PERSONAL: 'For myself',
  CAREER: 'To start a career',
  UPSKILL: 'To build on my professional skills',
} as const;
export type LearningGoal = keyof typeof LEARNING_GOALS;

export const ENROLMENT_STATUSES = { ENROLLED: 'Enrolled', COMPLETED: 'Completed', DROPPED: 'Dropped out' } as const;
export type EnrolmentStatus = keyof typeof ENROLMENT_STATUSES;
export const ENROLMENT_STATUS_TONES: Record<EnrolmentStatus, Tone> = { ENROLLED: 'success', COMPLETED: 'info', DROPPED: 'neutral' };

export const NOTE_TYPES = { NOTE: 'Note', CALL: 'Call', WHATSAPP: 'WhatsApp', EMAIL: 'Email', MEETING: 'Meeting' } as const;
export type NoteType = keyof typeof NOTE_TYPES;

export const academyOptions = {
  level: entries(COURSE_LEVELS),
  mode: entries(COURSE_MODES),
  batchStatus: entries(BATCH_STATUSES),
  applicationStatus: entries(APPLICATION_STATUSES),
  source: entries(APPLICATION_SOURCES),
  schedule: entries(SCHEDULE_PREFERENCES),
  modePreference: entries(MODE_PREFERENCES),
  experience: entries(EXPERIENCE_LEVELS),
  goal: entries(LEARNING_GOALS),
  noteType: entries(NOTE_TYPES),
};

export const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
export const WEEKDAY_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

/** Applicants must be at least this old; younger children are not taken through the form. */
export const MIN_APPLICANT_AGE = 13;
export const ADULT_AGE = 18;

/** Whole years between a date of birth and `on` (both YYYY-MM-DD). */
export function ageOn(dateOfBirth: string, on: string): number {
  const [by, bm, bd] = dateOfBirth.slice(0, 10).split('-').map(Number);
  const [y, m, d] = on.slice(0, 10).split('-').map(Number);
  let age = y - by;
  if (m < bm || (m === bm && d < bd)) age -= 1;
  return age;
}

export function isMinor(dateOfBirth: string | null | undefined, on: string): boolean {
  return !!dateOfBirth && ageOn(dateOfBirth, on) < ADULT_AGE;
}

/** "Mon, Wed, Fri" — in week order starting Monday. */
export function classDaysLabel(days: number[]): string {
  if (!days.length) return '';
  const order = [1, 2, 3, 4, 5, 6, 0];
  const sorted = order.filter((d) => days.includes(d));
  if (sorted.length === 7) return 'Every day';
  if (sorted.length === 5 && [1, 2, 3, 4, 5].every((d) => sorted.includes(d))) return 'Monday to Friday';
  if (sorted.length === 2 && sorted.includes(6) && sorted.includes(0)) return 'Saturday and Sunday';
  return sorted.map((d) => WEEKDAY_SHORT[d]).join(', ');
}

export interface BatchScheduleLike {
  startDate: string;
  endDate: string;
  classDays: number[];
  startTime: string | null;
  endTime: string | null;
}

/** "12 Jan – 6 Feb 2027 · Mon, Wed, Fri · 11:00 am – 2:00 pm" */
export function batchScheduleLabel(b: BatchScheduleLike): string {
  const dates = b.startDate === b.endDate ? formatDate(b.startDate, 'long') : `${formatDate(b.startDate)} – ${formatDate(b.endDate)}`;
  const days = classDaysLabel(b.classDays);
  const time = b.startTime ? formatTimeRange(b.startTime, b.endTime) : '';
  return [dates, days, time].filter(Boolean).join(' · ');
}

/**
 * Every date the batch meets: dates from start to end that fall on a class day. With no class
 * days set, every day in the range counts. Capped so a typo cannot create thousands of blocks.
 */
export function classDates(b: Pick<BatchScheduleLike, 'startDate' | 'endDate' | 'classDays'>, max = 400): string[] {
  const out: string[] = [];
  for (let d = b.startDate; d <= b.endDate && out.length < max; d = addDays(d, 1)) {
    if (!b.classDays.length || b.classDays.includes(weekdayOf(d))) out.push(d);
  }
  return out;
}

export function seatsLeft(seats: number, taken: number): number {
  return Math.max(0, seats - taken);
}

/** The fee that applies to a batch: its own fee when set, else the course fee, else null (on request). */
export function batchFee(courseFee: number | null, feeOverride: number | null): number | null {
  return feeOverride ?? courseFee ?? null;
}

export interface EnrolmentMoney {
  /** null: the fee has not been agreed yet. */
  feeAgreed: number | null;
  discount: number;
  /** What the student owes in total: fee agreed − discount (null until the fee is agreed). */
  value: number | null;
  /** Payments minus refunds, voided payments excluded. */
  received: number;
  /** value − received; negative means the student has paid more than the fee. null until agreed. */
  balance: number | null;
}

export function enrolmentMoney(feeAgreed: number | null, discount: number, received: number): EnrolmentMoney {
  const rec = roundMoney(received);
  if (feeAgreed === null) return { feeAgreed: null, discount: roundMoney(discount), value: null, received: rec, balance: null };
  const value = roundMoney(feeAgreed - discount);
  return { feeAgreed: roundMoney(feeAgreed), discount: roundMoney(discount), value, received: rec, balance: roundMoney(value - rec) };
}

/** "3 seats left", "1 seat left", "Batch full". */
export function seatsLabel(left: number): string {
  if (left <= 0) return 'Batch full';
  return `${left} seat${left === 1 ? '' : 's'} left`;
}
