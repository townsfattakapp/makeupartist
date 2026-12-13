import 'server-only';
import type { PoolClient } from 'pg';
import { exec, getPool, many, one, tx, type Queryable } from '../db';
import { UserError } from '../errors';
import { audit } from '../security';
import type { SessionUser } from '../auth/session';
import { can } from '@/lib/permissions';
import { BLOCKING_BOOKING_STATUSES, PAYMENT_KINDS, type PaymentKind, type PaymentMethod } from '@/lib/constants';
import { formatDate, money, normalizeEmail, normalizePhone, roundMoney, slugify, todayISO } from '@/lib/format';
import {
  APPLICATION_STATUSES,
  ENROLMENT_STATUSES,
  MIN_APPLICANT_AGE,
  NOTE_TYPES,
  ageOn,
  batchFee,
  batchScheduleLabel,
  classDates,
  enrolmentMoney,
  isMinor,
  seatsLeft,
  type ApplicationSource,
  type ApplicationStatus,
  type BatchStatus,
  type CourseLevel,
  type CourseMode,
  type EnrolmentMoney,
  type EnrolmentStatus,
  type ExperienceLevel,
  type LearningGoal,
  type ModePreference,
  type NoteType,
  type SchedulePreference,
} from '@/lib/academy';
import { loadSettings, nextReference } from './settings';
import { withoutCourseFees } from '@/lib/public-prices';
import { findOrCreateCustomer } from './customers';
import { notifyStaff } from './notifications';
import { addActivity } from './activities';
import { enqueueClientMessage } from './outbox';
import { lockDates } from './bookings';

/* eslint-disable @typescript-eslint/no-explicit-any */

// The makeup academy: courses and batches the studio teaches, applications from would-be
// students, enrolments (a seat in a batch) and course-fee payments. An application never takes
// a seat; only enrolApplicant does, under a row lock on the batch so a batch is never oversold.

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export interface AcademySettings {
  enabled: boolean;
  acceptingApplications: boolean;
  intro: string | null;
  feePolicy: string | null;
  updatedAt: string;
}

export async function getAcademySettings(db?: Queryable): Promise<AcademySettings> {
  const r = await one(`SELECT * FROM academy_settings WHERE id = 1`, [], db);
  if (!r) return { enabled: false, acceptingApplications: false, intro: null, feePolicy: null, updatedAt: new Date(0).toISOString() };
  return {
    enabled: r.enabled,
    acceptingApplications: r.accepting_applications,
    intro: r.intro,
    feePolicy: r.fee_policy,
    updatedAt: new Date(r.updated_at).toISOString(),
  };
}

export async function updateAcademySettings(input: Omit<AcademySettings, 'updatedAt'>, user: SessionUser): Promise<void> {
  await exec(
    `INSERT INTO academy_settings (id, enabled, accepting_applications, intro, fee_policy, updated_at)
     VALUES (1, $1, $2, $3, $4, now())
     ON CONFLICT (id) DO UPDATE SET enabled = $1, accepting_applications = $2, intro = $3, fee_policy = $4, updated_at = now()`,
    [input.enabled, input.acceptingApplications, input.intro, input.feePolicy],
  );
  await audit(user, 'update', 'academy_settings', null, `Academy settings saved (page ${input.enabled ? 'on' : 'off'}, applications ${input.acceptingApplications ? 'open' : 'closed'})`);
}

// ---------------------------------------------------------------------------
// Courses
// ---------------------------------------------------------------------------

export interface Course {
  id: string;
  title: string;
  slug: string;
  level: CourseLevel;
  summary: string;
  curriculum: string[];
  durationText: string | null;
  mode: CourseMode;
  fee: number | null;
  kitIncluded: string | null;
  certificate: string | null;
  imageUrl: string | null;
  isPublished: boolean;
  displayOrder: number;
  openBatches: number;
  activeStudents: number;
  createdAt: string;
  updatedAt: string;
}

export interface CourseInput {
  title: string;
  slug: string | null;
  level: CourseLevel;
  summary: string;
  curriculum: string[];
  durationText: string | null;
  mode: CourseMode;
  fee: number | null;
  kitIncluded: string | null;
  certificate: string | null;
  imageUrl: string | null;
  isPublished: boolean;
  displayOrder: number | null;
}

const COURSE_SELECT = `
  SELECT c.*,
         (SELECT count(*) FROM academy_batches b WHERE b.course_id = c.id AND b.deleted_at IS NULL AND b.status = 'OPEN') AS open_batches,
         (SELECT count(*) FROM academy_enrolments e JOIN academy_batches b ON b.id = e.batch_id
           WHERE b.course_id = c.id AND e.status = 'ENROLLED') AS active_students
    FROM academy_courses c`;

function mapCourse(r: any): Course {
  return {
    id: r.id,
    title: r.title,
    slug: r.slug,
    level: r.level,
    summary: r.summary,
    curriculum: r.curriculum ?? [],
    durationText: r.duration_text,
    mode: r.mode,
    fee: r.fee,
    kitIncluded: r.kit_included,
    certificate: r.certificate,
    imageUrl: r.image_url,
    isPublished: r.is_published,
    displayOrder: r.display_order,
    openBatches: Number(r.open_batches ?? 0),
    activeStudents: Number(r.active_students ?? 0),
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
  };
}

export async function listCourses(): Promise<Course[]> {
  const rows = await many(`${COURSE_SELECT} WHERE c.deleted_at IS NULL ORDER BY c.display_order, c.title`);
  return rows.map(mapCourse);
}

export async function getCourse(id: string): Promise<Course | null> {
  const r = await one(`${COURSE_SELECT} WHERE c.id = $1 AND c.deleted_at IS NULL`, [id]);
  return r ? mapCourse(r) : null;
}

export async function saveCourse(id: string | null, input: CourseInput, user: SessionUser): Promise<{ id: string }> {
  const slug = slugify(input.slug || input.title);
  if (!slug) throw new UserError('Give the course a title.', { title: 'Enter a title.' });
  return tx(async (client) => {
    const clash = await one(`SELECT id FROM academy_courses WHERE slug = $1 AND deleted_at IS NULL AND ($2::uuid IS NULL OR id <> $2)`, [slug, id], client);
    if (clash) throw new UserError('Another course already uses that web address.', { slug: 'Choose a different web address.' });
    const order = input.displayOrder ?? (await one<{ n: number }>(`SELECT COALESCE(MAX(display_order), 0) + 1 AS n FROM academy_courses WHERE deleted_at IS NULL`, [], client))!.n;
    const values = [
      input.title, slug, input.level, input.summary, input.curriculum, input.durationText, input.mode, input.fee,
      input.kitIncluded, input.certificate, input.imageUrl, input.isPublished, order,
    ];
    if (id) {
      const n = await exec(
        `UPDATE academy_courses SET title=$1, slug=$2, level=$3, summary=$4, curriculum=$5, duration_text=$6, mode=$7, fee=$8,
                kit_included=$9, certificate=$10, image_url=$11, is_published=$12, display_order=$13, updated_at=now()
          WHERE id=$14 AND deleted_at IS NULL`,
        [...values, id],
        client,
      );
      if (!n) throw new UserError('Course not found.');
      await audit(user, 'update', 'academy_course', id, `Saved course ${input.title}${input.isPublished ? ' (published)' : ' (hidden)'}`, null, client);
      return { id };
    }
    const row = await one<{ id: string }>(
      `INSERT INTO academy_courses (title, slug, level, summary, curriculum, duration_text, mode, fee, kit_included, certificate,
                                    image_url, is_published, display_order, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
      [...values, user.id],
      client,
    );
    await audit(user, 'create', 'academy_course', row!.id, `Created course ${input.title}`, null, client);
    return { id: row!.id };
  });
}

/** Hide a course for good (soft delete). Refused while it still has open batches. */
export async function archiveCourse(id: string, user: SessionUser): Promise<void> {
  await tx(async (client) => {
    const c = await one(`SELECT title FROM academy_courses WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, [id], client);
    if (!c) throw new UserError('Course not found.');
    const open = await one<{ n: number }>(`SELECT count(*) AS n FROM academy_batches WHERE course_id = $1 AND deleted_at IS NULL AND status = 'OPEN'`, [id], client);
    if ((open?.n ?? 0) > 0) throw new UserError('This course still has open batches. Close, complete or cancel them first.');
    await client.query(`UPDATE academy_courses SET deleted_at = now(), is_published = false, updated_at = now() WHERE id = $1`, [id]);
    await audit(user, 'delete', 'academy_course', id, `Archived course ${c.title}`, null, client);
  });
}

// ---------------------------------------------------------------------------
// Batches
// ---------------------------------------------------------------------------

export interface Batch {
  id: string;
  courseId: string;
  courseTitle: string;
  coursePublished: boolean;
  label: string | null;
  startDate: string;
  endDate: string;
  classDays: number[];
  startTime: string | null;
  endTime: string | null;
  seats: number;
  taken: number;
  seatsLeft: number;
  feeOverride: number | null;
  /** The fee that applies: the batch's own, else the course fee, else null (on request). */
  fee: number | null;
  teacherId: string | null;
  teacherName: string | null;
  status: BatchStatus;
  reserveCalendar: boolean;
  calendarBlocks: number;
  notes: string | null;
  createdAt: string;
}

export interface BatchInput {
  courseId: string;
  label: string | null;
  startDate: string;
  endDate: string;
  classDays: number[];
  startTime: string | null;
  endTime: string | null;
  seats: number;
  feeOverride: number | null;
  teacherId: string | null;
  reserveCalendar: boolean;
  notes: string | null;
}

const BATCH_SELECT = `
  SELECT b.*, c.title AS course_title, c.fee AS course_fee, c.is_published AS course_published, t.name AS teacher_name,
         (SELECT count(*) FROM academy_enrolments e WHERE e.batch_id = b.id AND e.status IN ('ENROLLED','COMPLETED')) AS taken,
         (SELECT count(*) FROM calendar_blocks k WHERE k.academy_batch_id = b.id) AS calendar_blocks
    FROM academy_batches b
    JOIN academy_courses c ON c.id = b.course_id
    LEFT JOIN team_members t ON t.id = b.teacher_id`;

const time5 = (t: string | null) => (t ? String(t).slice(0, 5) : null);

function mapBatch(r: any): Batch {
  const taken = Number(r.taken ?? 0);
  return {
    id: r.id,
    courseId: r.course_id,
    courseTitle: r.course_title,
    coursePublished: r.course_published,
    label: r.label,
    startDate: r.start_date,
    endDate: r.end_date,
    classDays: r.class_days ?? [],
    startTime: time5(r.start_time),
    endTime: time5(r.end_time),
    seats: r.seats,
    taken,
    seatsLeft: seatsLeft(r.seats, taken),
    feeOverride: r.fee_override,
    fee: batchFee(r.course_fee, r.fee_override),
    teacherId: r.teacher_id,
    teacherName: r.teacher_name,
    status: r.status,
    reserveCalendar: r.reserve_calendar,
    calendarBlocks: Number(r.calendar_blocks ?? 0),
    notes: r.notes,
    createdAt: new Date(r.created_at).toISOString(),
  };
}

export function batchName(b: Pick<Batch, 'courseTitle' | 'label' | 'startDate'>): string {
  return `${b.courseTitle} · ${b.label || `starts ${formatDate(b.startDate)}`}`;
}

export async function listBatches(f: { courseId?: string; statuses?: BatchStatus[]; upcomingOnly?: boolean } = {}): Promise<Batch[]> {
  const rows = await many(
    `${BATCH_SELECT}
      WHERE b.deleted_at IS NULL AND c.deleted_at IS NULL
        AND ($1::uuid IS NULL OR b.course_id = $1)
        AND ($2::text[] IS NULL OR b.status = ANY($2))
        AND (NOT $3 OR b.end_date >= $4::date)
      ORDER BY b.start_date, c.title`,
    [f.courseId ?? null, f.statuses ?? null, !!f.upcomingOnly, todayISO()],
  );
  return rows.map(mapBatch);
}

export async function getBatch(id: string, db?: Queryable): Promise<Batch | null> {
  const r = await one(`${BATCH_SELECT} WHERE b.id = $1 AND b.deleted_at IS NULL`, [id], db);
  return r ? mapBatch(r) : null;
}

function validateBatch(input: BatchInput) {
  if (input.endDate < input.startDate) throw new UserError('The last class must be on or after the first.', { endDate: 'Must be on or after the start date.' });
  if ((input.startTime === null) !== (input.endTime === null)) throw new UserError('Give both class times, or neither.', { endTime: 'Give both times, or neither.' });
  if (input.startTime && input.endTime && input.endTime <= input.startTime) throw new UserError('Classes must end after they start.', { endTime: 'Must be after the start time.' });
  if (input.classDays.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) throw new UserError('Choose valid class days.');
  if (input.reserveCalendar && classDates(input).length === 0) {
    throw new UserError('None of the dates in this range fall on the chosen class days.', { classDays: 'No class falls between these dates.' });
  }
}

export interface TeachingConflict {
  id: string;
  reference: string;
  date: string;
}

/**
 * Replace the batch's TEACHING calendar blocks with one per class day (for the teacher, or the
 * whole studio when there is no teacher). Holds the same date locks bookings use. Confirmed
 * bookings already in that time are returned, never moved.
 */
async function syncTeachingBlocks(batchId: string, user: SessionUser, client: PoolClient): Promise<TeachingConflict[]> {
  const b = await one(
    `SELECT b.*, c.title AS course_title FROM academy_batches b JOIN academy_courses c ON c.id = b.course_id WHERE b.id = $1`,
    [batchId],
    client,
  );
  const existing = await many<{ start_date: string }>(`SELECT start_date FROM calendar_blocks WHERE academy_batch_id = $1`, [batchId], client);
  const keep = b && !b.deleted_at && b.reserve_calendar && b.status !== 'CANCELLED';
  const dates = keep
    ? classDates({ startDate: b.start_date, endDate: b.end_date, classDays: b.class_days ?? [] })
    : [];
  await lockDates([...existing.map((e) => e.start_date), ...dates], client);
  await client.query(`DELETE FROM calendar_blocks WHERE academy_batch_id = $1`, [batchId]);
  if (!keep || !dates.length) return [];

  const reason = `Academy: ${b.course_title}${b.label ? ` (${b.label})` : ''}`;
  await client.query(
    `INSERT INTO calendar_blocks (team_member_id, start_date, end_date, start_time, end_time, kind, reason, created_by, academy_batch_id)
     SELECT $1, d, d, $2, $3, 'TEACHING', $4, $5, $6 FROM unnest($7::date[]) AS d`,
    [b.teacher_id, b.start_time, b.end_time, reason, user.id, batchId, dates],
  );
  return findTeachingConflicts(b, dates, client);
}

/** Confirmed bookings from today on that fall in the batch's teaching time. */
async function findTeachingConflicts(
  b: any, // academy_batches row: teacher_id, start_time, end_time
  dates: string[],
  db: Queryable,
): Promise<TeachingConflict[]> {
  if (!dates.length) return [];
  const affected = await many<{ id: string; reference: string; event_date: string }>(
    `SELECT DISTINCT bk.id, bk.reference, bk.event_date FROM bookings bk
       LEFT JOIN booking_assignments ba ON ba.booking_id = bk.id
      WHERE bk.deleted_at IS NULL AND bk.status = ANY($1::text[]) AND bk.event_date = ANY($2::date[]) AND bk.event_date >= $6::date
        AND ($3::uuid IS NULL OR ba.team_member_id = $3)
        AND ($4::time IS NULL OR bk.start_time IS NULL OR (bk.start_time < $5::time AND coalesce(bk.end_time, bk.start_time) > $4::time))
      ORDER BY bk.event_date`,
    [BLOCKING_BOOKING_STATUSES, dates, b.teacher_id, b.start_time, b.end_time, todayISO()],
    db,
  );
  return affected.map((a) => ({ id: a.id, reference: a.reference, date: a.event_date }));
}

/** Current overlaps between a batch's reserved teaching time and confirmed bookings. */
export async function getTeachingConflicts(batchId: string): Promise<TeachingConflict[]> {
  const b = await one(`SELECT teacher_id, start_time, end_time FROM academy_batches WHERE id = $1`, [batchId]);
  if (!b) return [];
  const dates = await many<{ start_date: string }>(`SELECT start_date FROM calendar_blocks WHERE academy_batch_id = $1`, [batchId]);
  return findTeachingConflicts(b, dates.map((d) => d.start_date), getPool());
}

export async function saveBatch(id: string | null, input: BatchInput, user: SessionUser): Promise<{ id: string; conflicts: TeachingConflict[] }> {
  validateBatch(input);
  return tx(async (client) => {
    const course = await one(`SELECT title FROM academy_courses WHERE id = $1 AND deleted_at IS NULL`, [input.courseId], client);
    if (!course) throw new UserError('Choose a course.', { courseId: 'Choose a course.' });
    let batchId = id;
    const values = [
      input.courseId, input.label, input.startDate, input.endDate, input.classDays, input.startTime, input.endTime,
      input.seats, input.feeOverride, input.teacherId, input.reserveCalendar, input.notes,
    ];
    if (id) {
      const before = await one(`SELECT * FROM academy_batches WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, [id], client);
      if (!before) throw new UserError('Batch not found.');
      const taken = await one<{ n: number }>(`SELECT count(*) AS n FROM academy_enrolments WHERE batch_id = $1 AND status IN ('ENROLLED','COMPLETED')`, [id], client);
      if (input.seats < (taken?.n ?? 0)) {
        throw new UserError(`${taken!.n} students are already enrolled, so the batch needs at least ${taken!.n} seats.`, { seats: `At least ${taken!.n}.` });
      }
      if (before.course_id !== input.courseId && (taken?.n ?? 0) > 0) {
        throw new UserError('Students are enrolled in this batch, so it cannot move to another course.', { courseId: 'Keep the current course.' });
      }
      await client.query(
        `UPDATE academy_batches SET course_id=$1, label=$2, start_date=$3, end_date=$4, class_days=$5, start_time=$6, end_time=$7,
                seats=$8, fee_override=$9, teacher_id=$10, reserve_calendar=$11, notes=$12, updated_at=now()
          WHERE id=$13`,
        [...values, id],
      );
      await audit(user, 'update', 'academy_batch', id, `Saved batch of ${course.title} starting ${formatDate(input.startDate)}`, null, client);
    } else {
      const row = await one<{ id: string }>(
        `INSERT INTO academy_batches (course_id, label, start_date, end_date, class_days, start_time, end_time, seats, fee_override,
                                      teacher_id, reserve_calendar, notes, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
        [...values, user.id],
        client,
      );
      batchId = row!.id;
      await audit(user, 'create', 'academy_batch', batchId, `Created batch of ${course.title} starting ${formatDate(input.startDate)}`, null, client);
    }
    const conflicts = await syncTeachingBlocks(batchId!, user, client);
    return { id: batchId!, conflicts };
  });
}

/**
 * Change a batch's status. Cancelling is refused while students are enrolled (drop or move them
 * first, so refunds are handled one by one). Completing a batch completes its enrolled students.
 */
export async function setBatchStatus(id: string, status: BatchStatus, user: SessionUser): Promise<{ conflicts: TeachingConflict[] }> {
  return tx(async (client) => {
    const b = await one(`SELECT b.*, c.title FROM academy_batches b JOIN academy_courses c ON c.id = b.course_id WHERE b.id = $1 AND b.deleted_at IS NULL FOR UPDATE OF b`, [id], client);
    if (!b) throw new UserError('Batch not found.');
    if (b.status === status) return { conflicts: [] };
    if (status === 'CANCELLED') {
      const active = await one<{ n: number }>(`SELECT count(*) AS n FROM academy_enrolments WHERE batch_id = $1 AND status = 'ENROLLED'`, [id], client);
      if ((active?.n ?? 0) > 0) throw new UserError(`${active!.n} student${active!.n === 1 ? ' is' : 's are'} still enrolled. Drop them (and record any refunds) before cancelling the batch.`);
    }
    await client.query(`UPDATE academy_batches SET status = $2, updated_at = now() WHERE id = $1`, [id, status]);
    if (status === 'COMPLETED') {
      await client.query(`UPDATE academy_enrolments SET status = 'COMPLETED', updated_at = now() WHERE batch_id = $1 AND status = 'ENROLLED'`, [id]);
    }
    await audit(user, 'status', 'academy_batch', id, `Batch of ${b.title} (${formatDate(b.start_date)}): ${b.status} → ${status}`, null, client);
    const conflicts = await syncTeachingBlocks(id, user, client);
    return { conflicts };
  });
}

// ---------------------------------------------------------------------------
// Public page
// ---------------------------------------------------------------------------

export interface PublicBatch {
  id: string;
  label: string | null;
  startDate: string;
  endDate: string;
  classDays: number[];
  startTime: string | null;
  endTime: string | null;
  seatsLeft: number;
  fee: number | null;
  schedule: string;
}

export interface PublicCourse {
  id: string;
  title: string;
  slug: string;
  level: CourseLevel;
  summary: string;
  curriculum: string[];
  durationText: string | null;
  mode: CourseMode;
  fee: number | null;
  kitIncluded: string | null;
  certificate: string | null;
  imageUrl: string | null;
  batches: PublicBatch[];
}

/** Published courses with their open batches that have not started yet. */
export async function getPublicCourses(db?: Queryable): Promise<PublicCourse[]> {
  const [list, settings] = await Promise.all([publishedCourses(db), loadSettings(db)]);
  // With prices hidden on the website, fees are "on request" there too.
  return settings.showPrices ? list : list.map(withoutCourseFees);
}

async function publishedCourses(db?: Queryable): Promise<PublicCourse[]> {
  const courses = await many(`SELECT * FROM academy_courses WHERE deleted_at IS NULL AND is_published ORDER BY display_order, title`, [], db);
  if (!courses.length) return [];
  const batches = await many(
    `${BATCH_SELECT}
      WHERE b.deleted_at IS NULL AND b.status = 'OPEN' AND b.start_date >= $1::date AND b.course_id = ANY($2::uuid[])
      ORDER BY b.start_date`,
    [todayISO(), courses.map((c) => c.id)],
    db,
  );
  const mapped = batches.map(mapBatch);
  return courses.map((c) => ({
    id: c.id,
    title: c.title,
    slug: c.slug,
    level: c.level,
    summary: c.summary,
    curriculum: c.curriculum ?? [],
    durationText: c.duration_text,
    mode: c.mode,
    fee: c.fee,
    kitIncluded: c.kit_included,
    certificate: c.certificate,
    imageUrl: c.image_url,
    batches: mapped
      .filter((b) => b.courseId === c.id)
      .map((b) => ({
        id: b.id,
        label: b.label,
        startDate: b.startDate,
        endDate: b.endDate,
        classDays: b.classDays,
        startTime: b.startTime,
        endTime: b.endTime,
        seatsLeft: b.seatsLeft,
        fee: b.fee,
        schedule: batchScheduleLabel(b),
      })),
  }));
}

// ---------------------------------------------------------------------------
// Applications
// ---------------------------------------------------------------------------

export interface ApplicationInput {
  name: string;
  phone: string | null;
  whatsapp: string | null;
  email: string | null;
  dateOfBirth: string | null;
  city: string | null;
  courseId: string | null;
  batchId: string | null;
  preferredStart: string | null;
  preferredSchedule: SchedulePreference | null;
  modePreference: ModePreference | null;
  experience: ExperienceLevel | null;
  goal: LearningGoal | null;
  heardFrom: string | null;
  message: string | null;
  guardianName: string | null;
  guardianPhone: string | null;
  guardianConsent: boolean;
  /** The applicant agreed to the privacy notice and to be contacted (always true from the website). */
  termsAccepted: boolean;
  feePolicySeen: boolean;
  whatsappOptIn: boolean;
  source: ApplicationSource;
  assignedTo?: string | null;
}

export interface ApplicationEvent {
  id: string;
  type: string;
  body: string;
  createdByName: string | null;
  createdAt: string;
}

export interface Application {
  id: string;
  reference: string;
  name: string;
  phone: string | null;
  whatsapp: string | null;
  email: string | null;
  dateOfBirth: string | null;
  age: number | null;
  city: string | null;
  courseId: string | null;
  courseTitle: string | null;
  batchId: string | null;
  batchLabel: string | null;
  batchStartDate: string | null;
  preferredStart: string | null;
  preferredSchedule: SchedulePreference | null;
  modePreference: ModePreference | null;
  experience: ExperienceLevel | null;
  goal: LearningGoal | null;
  heardFrom: string | null;
  message: string | null;
  isMinor: boolean;
  guardianName: string | null;
  guardianPhone: string | null;
  guardianConsentAt: string | null;
  termsAcceptedAt: string | null;
  feePolicySeen: boolean;
  whatsappConsent: 'OPTED_IN' | 'OPTED_OUT' | null;
  status: ApplicationStatus;
  notJoiningReason: string | null;
  nextFollowUpAt: string | null;
  assignedTo: string | null;
  assignedName: string | null;
  source: ApplicationSource;
  customerId: string | null;
  possibleDuplicate: boolean;
  createdAt: string;
  updatedAt: string;
}

const APPLICATION_SELECT = `
  SELECT a.*, c.title AS course_title, b.label AS batch_label, b.start_date AS batch_start_date, t.name AS assigned_name,
         EXISTS (SELECT 1 FROM academy_applications d WHERE d.id <> a.id AND d.deleted_at IS NULL
                   AND ((a.phone_normalized IS NOT NULL AND d.phone_normalized = a.phone_normalized)
                        OR (a.email_normalized IS NOT NULL AND d.email_normalized = a.email_normalized))) AS possible_duplicate
    FROM academy_applications a
    LEFT JOIN academy_courses c ON c.id = a.course_id
    LEFT JOIN academy_batches b ON b.id = a.batch_id
    LEFT JOIN team_members t ON t.id = a.assigned_to`;

function mapApplication(r: any): Application {
  const iso = (v: any) => (v ? new Date(v).toISOString() : null);
  return {
    id: r.id,
    reference: r.reference,
    name: r.name,
    phone: r.phone,
    whatsapp: r.whatsapp,
    email: r.email,
    dateOfBirth: r.date_of_birth,
    age: r.date_of_birth ? ageOn(r.date_of_birth, todayISO()) : null,
    city: r.city,
    courseId: r.course_id,
    courseTitle: r.course_title,
    batchId: r.batch_id,
    batchLabel: r.batch_label,
    batchStartDate: r.batch_start_date,
    preferredStart: r.preferred_start,
    preferredSchedule: r.preferred_schedule,
    modePreference: r.mode_preference,
    experience: r.experience,
    goal: r.goal,
    heardFrom: r.heard_from,
    message: r.message,
    isMinor: r.is_minor,
    guardianName: r.guardian_name,
    guardianPhone: r.guardian_phone,
    guardianConsentAt: iso(r.guardian_consent_at),
    termsAcceptedAt: iso(r.terms_accepted_at),
    feePolicySeen: r.fee_policy_seen,
    whatsappConsent: r.whatsapp_consent,
    status: r.status,
    notJoiningReason: r.not_joining_reason,
    nextFollowUpAt: iso(r.next_follow_up_at),
    assignedTo: r.assigned_to,
    assignedName: r.assigned_name,
    source: r.source,
    customerId: r.customer_id,
    possibleDuplicate: !!r.possible_duplicate,
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
  };
}

async function addEvent(applicationId: string, type: string, body: string, user: Pick<SessionUser, 'id' | 'name'> | null, db: Queryable): Promise<void> {
  await exec(
    `INSERT INTO academy_application_events (application_id, type, body, created_by, created_by_name) VALUES ($1,$2,$3,$4,$5)`,
    [applicationId, type, body, user?.id ?? null, user?.name ?? 'Website'],
    db,
  );
}

/** Check the course/batch choice and the under-18 rules. Public applications may only pick published courses and open batches. */
async function checkApplication(input: ApplicationInput, isPublic: boolean, db: Queryable): Promise<{ minor: boolean; courseTitle: string | null }> {
  const today = todayISO();
  let minor = false;
  if (input.dateOfBirth) {
    if (input.dateOfBirth >= today) throw new UserError('Enter a valid date of birth.', { dateOfBirth: 'Enter a valid date of birth.' });
    const age = ageOn(input.dateOfBirth, today);
    if (age > 100) throw new UserError('Enter a valid date of birth.', { dateOfBirth: 'Enter a valid date of birth.' });
    if (isPublic && age < MIN_APPLICANT_AGE) {
      throw new UserError(`Applicants must be at least ${MIN_APPLICANT_AGE}. A parent or guardian is welcome to contact us directly.`, {
        dateOfBirth: `Applicants must be at least ${MIN_APPLICANT_AGE}.`,
      });
    }
    minor = isMinor(input.dateOfBirth, today);
  }
  if (minor) {
    const errs: Record<string, string> = {};
    if (!input.guardianName) errs.guardianName = 'Enter the name of a parent or guardian.';
    if (!input.guardianPhone) errs.guardianPhone = 'Enter a phone number for the parent or guardian.';
    if (!input.guardianConsent) errs.guardianConsent = 'A parent or guardian must agree for applicants under 18.';
    if (Object.keys(errs).length) throw new UserError('Applicants under 18 need a parent or guardian’s agreement.', errs);
  }
  let courseTitle: string | null = null;
  if (input.courseId) {
    const c = await one(`SELECT title, is_published FROM academy_courses WHERE id = $1 AND deleted_at IS NULL`, [input.courseId], db);
    if (!c || (isPublic && !c.is_published)) throw new UserError('That course is not offered any more. Please choose again.', { courseId: 'Choose a course.' });
    courseTitle = c.title;
  }
  if (input.batchId) {
    if (!input.courseId) throw new UserError('Choose the course for that batch.', { courseId: 'Choose a course.' });
    const b = await one(`SELECT course_id, status, start_date FROM academy_batches WHERE id = $1 AND deleted_at IS NULL`, [input.batchId], db);
    if (!b || b.course_id !== input.courseId) throw new UserError('That batch is not part of the chosen course.', { batchId: 'Choose a batch of this course.' });
    if (isPublic && (b.status !== 'OPEN' || b.start_date < today)) throw new UserError('That batch is no longer open. Please choose another, or leave it to us.', { batchId: 'Choose another batch.' });
  }
  return { minor, courseTitle };
}

export async function createApplication(
  input: ApplicationInput,
  user: SessionUser | null,
  opts: { followUpInHours?: number } = {},
): Promise<{ id: string; reference: string; duplicate: boolean }> {
  if (!input.phone && !input.whatsapp && !input.email) throw new UserError('Add a phone number, WhatsApp number or email.', { phone: 'Add a way to reach the applicant.' });
  return tx(async (client) => {
    const { minor, courseTitle } = await checkApplication(input, !user, client);
    const reference = await nextReference('A', client);
    const phoneN = normalizePhone(input.phone ?? input.whatsapp);
    const emailN = normalizeEmail(input.email);
    const dup = await one<{ n: number }>(
      `SELECT count(*) AS n FROM academy_applications WHERE deleted_at IS NULL AND ((phone_normalized IS NOT NULL AND phone_normalized = $1) OR ($2::text IS NOT NULL AND email_normalized = $2))`,
      [phoneN, emailN],
      client,
    );
    const hours = opts.followUpInHours ?? 4;
    const row = await one<{ id: string }>(
      `INSERT INTO academy_applications
         (reference, name, phone, phone_normalized, whatsapp, email, email_normalized, date_of_birth, city, course_id, batch_id,
          preferred_start, preferred_schedule, mode_preference, experience, goal, heard_from, message, is_minor,
          guardian_name, guardian_phone, guardian_consent_at, terms_accepted_at, fee_policy_seen, whatsapp_consent,
          source, assigned_to, created_by, next_follow_up_at, whatsapp_normalized, whatsapp_consent_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,
               CASE WHEN $22 THEN now() END, CASE WHEN $23 THEN now() END, $24, $25, $26, $27, $28,
               now() + make_interval(hours => $29), $30, CASE WHEN $25::text IS NOT NULL THEN now() END)
       RETURNING id`,
      [
        reference, input.name.trim(), input.phone, phoneN, input.whatsapp, input.email, emailN, input.dateOfBirth, input.city,
        input.courseId, input.batchId, input.preferredStart, input.preferredSchedule, input.modePreference, input.experience,
        input.goal, input.heardFrom, input.message, minor, minor ? input.guardianName : null, minor ? input.guardianPhone : null,
        minor && input.guardianConsent, input.termsAccepted, input.feePolicySeen, input.whatsappOptIn ? 'OPTED_IN' : null,
        input.source, input.assignedTo ?? null, user?.id ?? null, hours, normalizePhone(input.whatsapp ?? input.phone),
      ],
      client,
    );
    const id = row!.id;
    // Website applications get an acknowledgement on WhatsApp, sent automatically only to applicants
    // who agreed to WhatsApp updates (otherwise it waits in Messages → Ready to send).
    if (!user && (input.whatsapp || input.phone)) {
      await enqueueClientMessage({ event: 'ACADEMY_APPLICATION_RECEIVED', dedupeKey: `ACADEMY_APPLICATION_RECEIVED:${id}`, links: { academyApplicationId: id } }, client);
    }
    const what = courseTitle ? `for ${courseTitle}` : 'to register interest';
    await addEvent(id, 'SYSTEM', user ? `Application ${what} added by ${user.name}.` : `Application ${what} received through the website.`, user, client);
    if (input.whatsappOptIn) await addEvent(id, 'SYSTEM', 'Applicant agreed to updates on WhatsApp.', user, client);
    if (minor) await addEvent(id, 'SYSTEM', `Applicant is under 18. Parent/guardian ${input.guardianName} agreed${user ? ' (recorded by the team)' : ' on the form'}.`, user, client);
    if (!user) {
      await notifyStaff(
        'academy.view',
        {
          type: 'ACADEMY_APPLICATION',
          title: `New academy application from ${input.name.trim()}`,
          body: [courseTitle ?? 'Registering interest', input.city].filter(Boolean).join(' · '),
          link: `/admin/academy/applications/${id}`,
        },
        client,
      );
    } else {
      await audit(user, 'create', 'academy_application', id, `Created academy application ${reference}`, null, client);
    }
    return { id, reference, duplicate: (dup?.n ?? 0) > 0 };
  });
}

export async function updateApplication(id: string, input: ApplicationInput, user: SessionUser): Promise<void> {
  if (!input.phone && !input.whatsapp && !input.email) throw new UserError('Add a phone number, WhatsApp number or email.', { phone: 'Add a way to reach the applicant.' });
  await tx(async (client) => {
    const before = await one(`SELECT * FROM academy_applications WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, [id], client);
    if (!before) throw new UserError('Application not found.');
    // An enrolled applicant's course and batch follow the enrolment, not this form.
    if (before.status === 'ENROLLED') input = { ...input, courseId: before.course_id, batchId: before.batch_id };
    const { minor } = await checkApplication(input, false, client);
    await client.query(
      `UPDATE academy_applications SET name=$2, phone=$3, phone_normalized=$4, whatsapp=$5, email=$6, email_normalized=$7, date_of_birth=$8,
              city=$9, course_id=$10, batch_id=$11, preferred_start=$12, preferred_schedule=$13, mode_preference=$14, experience=$15,
              goal=$16, heard_from=$17, message=$18, is_minor=$19, guardian_name=$20, guardian_phone=$21,
              guardian_consent_at = CASE WHEN $19 AND $22 THEN COALESCE(guardian_consent_at, now()) ELSE NULL END,
              source=$23, assigned_to=$24,
              terms_accepted_at = CASE WHEN $25 THEN COALESCE(terms_accepted_at, now()) ELSE NULL END,
              whatsapp_consent = CASE WHEN $26 THEN 'OPTED_IN' WHEN whatsapp_consent = 'OPTED_IN' THEN 'OPTED_OUT' ELSE whatsapp_consent END,
              whatsapp_consent_at = CASE WHEN $26 IS DISTINCT FROM (COALESCE(whatsapp_consent, '') = 'OPTED_IN') THEN now() ELSE whatsapp_consent_at END,
              whatsapp_normalized=$27,
              updated_at=now()
        WHERE id=$1`,
      [
        id, input.name.trim(), input.phone, normalizePhone(input.phone ?? input.whatsapp), input.whatsapp, input.email, normalizeEmail(input.email),
        input.dateOfBirth, input.city, input.courseId, input.batchId, input.preferredStart, input.preferredSchedule, input.modePreference,
        input.experience, input.goal, input.heardFrom, input.message, minor, minor ? input.guardianName : null, minor ? input.guardianPhone : null,
        minor && input.guardianConsent, input.source, input.assignedTo ?? null, input.termsAccepted, input.whatsappOptIn,
        normalizePhone(input.whatsapp ?? input.phone),
      ],
    );
    await addEvent(id, 'SYSTEM', `Details updated by ${user.name}.`, user, client);
    if (before.whatsapp_consent === 'OPTED_IN' && !input.whatsappOptIn) await addEvent(id, 'SYSTEM', 'WhatsApp updates turned off.', user, client);
    if (before.whatsapp_consent !== 'OPTED_IN' && input.whatsappOptIn) await addEvent(id, 'SYSTEM', 'Applicant agreed to updates on WhatsApp.', user, client);
    await audit(user, 'update', 'academy_application', id, `Updated academy application ${before.reference}`, null, client);
  });
}

export interface ApplicationFilters {
  status?: ApplicationStatus[];
  q?: string;
  courseId?: string;
  batchId?: string;
  followUp?: 'overdue' | 'today';
  page?: number;
  pageSize?: number;
}

export async function listApplications(f: ApplicationFilters = {}): Promise<{ rows: Application[]; total: number }> {
  const params: unknown[] = [];
  const add = (v: unknown) => {
    params.push(v);
    return `$${params.length}`;
  };
  const where = ['a.deleted_at IS NULL'];
  if (f.status?.length) where.push(`a.status = ANY(${add(f.status)}::text[])`);
  if (f.courseId) where.push(`a.course_id = ${add(f.courseId)}`);
  if (f.batchId) where.push(`a.batch_id = ${add(f.batchId)}`);
  if (f.q?.trim()) {
    const like = add(`%${f.q.trim().toLowerCase()}%`);
    const digits = f.q.replace(/\D/g, '');
    where.push(
      `(lower(a.name) LIKE ${like} OR lower(a.reference) LIKE ${like} OR lower(coalesce(a.email, '')) LIKE ${like}${digits.length >= 4 ? ` OR a.phone_normalized LIKE ${add(`%${digits}%`)}` : ''})`,
    );
  }
  if (f.followUp === 'overdue') where.push(`a.next_follow_up_at < now()`);
  if (f.followUp === 'today') where.push(`a.next_follow_up_at::date = ${add(todayISO())}::date`);
  const total = await one<{ n: number }>(`SELECT count(*) AS n FROM academy_applications a WHERE ${where.join(' AND ')}`, params);
  const pageSize = f.pageSize ?? 25;
  const page = Math.max(1, f.page ?? 1);
  const rows = await many(
    `${APPLICATION_SELECT} WHERE ${where.join(' AND ')}
      ORDER BY ${f.followUp ? 'a.next_follow_up_at NULLS LAST,' : ''} a.created_at DESC
      LIMIT ${add(pageSize)} OFFSET ${add((page - 1) * pageSize)}`,
    params,
  );
  return { rows: rows.map(mapApplication), total: total?.n ?? 0 };
}

export async function applicationCounts(): Promise<Record<ApplicationStatus, number> & { overdue: number }> {
  const rows = await many<{ status: ApplicationStatus; n: number }>(
    `SELECT status, count(*) AS n FROM academy_applications WHERE deleted_at IS NULL GROUP BY status`,
  );
  const overdue = await one<{ n: number }>(
    `SELECT count(*) AS n FROM academy_applications WHERE deleted_at IS NULL AND next_follow_up_at < now() AND status = ANY($1::text[])`,
    [['NEW', 'CONTACTED', 'COUNSELLING', 'WAITLISTED']],
  );
  const out = Object.fromEntries(Object.keys(APPLICATION_STATUSES).map((k) => [k, 0])) as Record<ApplicationStatus, number>;
  for (const r of rows) out[r.status] = Number(r.n);
  return { ...out, overdue: overdue?.n ?? 0 };
}

export async function getApplication(id: string): Promise<(Application & { events: ApplicationEvent[] }) | null> {
  const r = await one(`${APPLICATION_SELECT} WHERE a.id = $1 AND a.deleted_at IS NULL`, [id]);
  if (!r) return null;
  const events = await many(`SELECT * FROM academy_application_events WHERE application_id = $1 ORDER BY created_at DESC LIMIT 200`, [id]);
  return {
    ...mapApplication(r),
    events: events.map((e) => ({ id: e.id, type: e.type, body: e.body, createdByName: e.created_by_name, createdAt: new Date(e.created_at).toISOString() })),
  };
}

/** Other applications, and existing customers, with the same phone number or email. */
export async function findApplicationDuplicates(a: Pick<Application, 'id' | 'phone' | 'whatsapp' | 'email'>): Promise<{
  applications: { id: string; reference: string; name: string; status: ApplicationStatus; courseTitle: string | null; createdAt: string }[];
  customers: { id: string; name: string; phone: string | null }[];
}> {
  const phones = [normalizePhone(a.phone), normalizePhone(a.whatsapp)].filter(Boolean);
  const email = normalizeEmail(a.email);
  if (!phones.length && !email) return { applications: [], customers: [] };
  const [apps, customers] = await Promise.all([
    many(
      `SELECT a.id, a.reference, a.name, a.status, a.created_at, c.title AS course_title FROM academy_applications a
         LEFT JOIN academy_courses c ON c.id = a.course_id
        WHERE a.id <> $1 AND a.deleted_at IS NULL AND (a.phone_normalized = ANY($2::text[]) OR ($3::text IS NOT NULL AND a.email_normalized = $3))
        ORDER BY a.created_at DESC LIMIT 10`,
      [a.id, phones, email],
    ),
    many(
      `SELECT id, name, phone FROM customers WHERE deleted_at IS NULL AND (phone_normalized = ANY($1::text[]) OR ($2::text IS NOT NULL AND email_normalized = $2)) LIMIT 5`,
      [phones, email],
    ),
  ]);
  return {
    applications: apps.map((r) => ({ id: r.id, reference: r.reference, name: r.name, status: r.status, courseTitle: r.course_title, createdAt: new Date(r.created_at).toISOString() })),
    customers: customers.map((r) => ({ id: r.id, name: r.name, phone: r.phone })),
  };
}

export async function setApplicationStatus(
  id: string,
  status: ApplicationStatus,
  opts: { reason?: string | null; note?: string | null; batchId?: string | null },
  user: SessionUser,
): Promise<void> {
  if (status === 'ENROLLED') throw new UserError('Use “Enrol” to give the applicant a seat in a batch.');
  if (status === 'NOT_JOINING' && !opts.reason) throw new UserError('Say why they are not joining.', { reason: 'Give a reason.' });
  await tx(async (client) => {
    const a = await one(`SELECT * FROM academy_applications WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, [id], client);
    if (!a) throw new UserError('Application not found.');
    if (a.status === 'ENROLLED') throw new UserError('This applicant is enrolled. Change the enrolment instead (complete it or record that they dropped out).');
    let batchId: string | null = a.batch_id;
    if (status === 'WAITLISTED' && opts.batchId) {
      const b = await one(`SELECT course_id FROM academy_batches WHERE id = $1 AND deleted_at IS NULL`, [opts.batchId], client);
      if (!b) throw new UserError('Batch not found.');
      batchId = opts.batchId;
      await client.query(`UPDATE academy_applications SET course_id = $2 WHERE id = $1`, [id, b.course_id]);
    }
    await client.query(
      `UPDATE academy_applications SET status = $2, not_joining_reason = $3, batch_id = $4,
              next_follow_up_at = CASE WHEN $2 = 'NOT_JOINING' THEN NULL ELSE next_follow_up_at END, updated_at = now()
        WHERE id = $1`,
      [id, status, status === 'NOT_JOINING' ? opts.reason : null, batchId],
    );
    const text = `Status changed from ${APPLICATION_STATUSES[a.status as ApplicationStatus]} to ${APPLICATION_STATUSES[status]}.${opts.reason ? ` Reason: ${opts.reason}.` : ''}${opts.note ? ` ${opts.note}` : ''}`;
    await addEvent(id, 'STATUS_CHANGE', text, user, client);
    await audit(user, 'status', 'academy_application', id, `${a.reference}: ${a.status} → ${status}`, null, client);
  });
}

export async function addApplicationNote(
  id: string,
  input: { type: NoteType; body: string; followUpAt?: string | null; clearFollowUp?: boolean },
  user: SessionUser,
): Promise<void> {
  await tx(async (client) => {
    const a = await one(`SELECT status FROM academy_applications WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, [id], client);
    if (!a) throw new UserError('Application not found.');
    await addEvent(id, input.type, `${input.type === 'NOTE' ? '' : `${NOTE_TYPES[input.type]}: `}${input.body}`, user, client);
    // A real conversation with a brand-new applicant moves them to Contacted.
    if (a.status === 'NEW' && input.type !== 'NOTE') {
      await client.query(`UPDATE academy_applications SET status = 'CONTACTED' WHERE id = $1`, [id]);
      await addEvent(id, 'STATUS_CHANGE', 'Status changed from New to Contacted.', user, client);
    }
    if (input.followUpAt !== undefined || input.clearFollowUp) {
      await client.query(`UPDATE academy_applications SET next_follow_up_at = $2, updated_at = now() WHERE id = $1`, [id, input.clearFollowUp ? null : input.followUpAt]);
    } else {
      await client.query(`UPDATE academy_applications SET updated_at = now() WHERE id = $1`, [id]);
    }
  });
}

export async function setApplicationFollowUp(id: string, at: string | null, assignedTo: string | null | undefined, user: SessionUser): Promise<void> {
  await tx(async (client) => {
    const a = await one(`SELECT reference FROM academy_applications WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, [id], client);
    if (!a) throw new UserError('Application not found.');
    await client.query(
      `UPDATE academy_applications SET next_follow_up_at = $2, assigned_to = CASE WHEN $3 THEN $4::uuid ELSE assigned_to END, updated_at = now() WHERE id = $1`,
      [id, at, assignedTo !== undefined, assignedTo ?? null],
    );
    await addEvent(id, 'SYSTEM', at ? `Follow-up set for ${new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: process.env.NEXT_PUBLIC_STUDIO_TIMEZONE || 'Asia/Kolkata' }).format(new Date(at))}.` : 'Follow-up cleared.', user, client);
  });
}

/** Remove an application entered by mistake or spam (soft delete). Enrolled applicants stay. */
export async function archiveApplication(id: string, user: SessionUser): Promise<void> {
  await tx(async (client) => {
    const a = await one(`SELECT reference, status FROM academy_applications WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, [id], client);
    if (!a) throw new UserError('Application not found.');
    if (a.status === 'ENROLLED') throw new UserError('Enrolled applicants cannot be deleted.');
    await client.query(`UPDATE academy_applications SET deleted_at = now() WHERE id = $1`, [id]);
    await audit(user, 'delete', 'academy_application', id, `Deleted academy application ${a.reference}`, null, client);
  });
}

// ---------------------------------------------------------------------------
// Enrolments
// ---------------------------------------------------------------------------

export interface Enrolment {
  id: string;
  applicationId: string | null;
  applicationReference: string | null;
  customerId: string;
  studentName: string;
  phone: string | null;
  whatsapp: string | null;
  email: string | null;
  batchId: string;
  batchLabel: string | null;
  batchStartDate: string;
  batchEndDate: string;
  courseId: string;
  courseTitle: string;
  status: EnrolmentStatus;
  droppedReason: string | null;
  certificateIssuedOn: string | null;
  notes: string | null;
  money: EnrolmentMoney;
  createdAt: string;
}

// Cash in minus refunds; voided payments are excluded by each query. (v_payment_net predates
// payments.enrolment_id, so its p.* does not carry that column.)
const NET = `CASE WHEN p.kind = 'REFUND' THEN -p.amount ELSE p.amount END`;

const ENROLMENT_SELECT = `
  SELECT e.*, cu.name AS student_name, cu.phone, cu.whatsapp, cu.email,
         b.label AS batch_label, b.start_date AS batch_start_date, b.end_date AS batch_end_date, b.course_id,
         c.title AS course_title, a.reference AS application_reference,
         COALESCE((SELECT SUM(${NET}) FROM payments p WHERE p.enrolment_id = e.id AND p.voided_at IS NULL), 0) AS received
    FROM academy_enrolments e
    JOIN customers cu ON cu.id = e.customer_id
    JOIN academy_batches b ON b.id = e.batch_id
    JOIN academy_courses c ON c.id = b.course_id
    LEFT JOIN academy_applications a ON a.id = e.application_id`;

function mapEnrolment(r: any): Enrolment {
  return {
    id: r.id,
    applicationId: r.application_id,
    applicationReference: r.application_reference,
    customerId: r.customer_id,
    studentName: r.student_name,
    phone: r.phone,
    whatsapp: r.whatsapp,
    email: r.email,
    batchId: r.batch_id,
    batchLabel: r.batch_label,
    batchStartDate: r.batch_start_date,
    batchEndDate: r.batch_end_date,
    courseId: r.course_id,
    courseTitle: r.course_title,
    status: r.status,
    droppedReason: r.dropped_reason,
    certificateIssuedOn: r.certificate_issued_on,
    notes: r.notes,
    money: enrolmentMoney(r.fee_agreed, Number(r.discount ?? 0), Number(r.received ?? 0)),
    createdAt: new Date(r.created_at).toISOString(),
  };
}

export async function listEnrolments(
  f: { batchId?: string; customerId?: string; applicationId?: string; courseId?: string; statuses?: EnrolmentStatus[]; q?: string } = {},
): Promise<Enrolment[]> {
  const rows = await many(
    `${ENROLMENT_SELECT}
      WHERE ($1::uuid IS NULL OR e.batch_id = $1) AND ($2::uuid IS NULL OR e.customer_id = $2) AND ($3::uuid IS NULL OR e.application_id = $3)
        AND ($4::uuid IS NULL OR b.course_id = $4) AND ($5::text[] IS NULL OR e.status = ANY($5))
        AND ($6::text IS NULL OR lower(cu.name) LIKE $6 OR cu.phone_normalized LIKE $7)
      ORDER BY CASE e.status WHEN 'ENROLLED' THEN 0 WHEN 'COMPLETED' THEN 1 ELSE 2 END, b.start_date DESC, cu.name
      LIMIT 500`,
    [
      f.batchId ?? null,
      f.customerId ?? null,
      f.applicationId ?? null,
      f.courseId ?? null,
      f.statuses ?? null,
      f.q?.trim() ? `%${f.q.trim().toLowerCase()}%` : null,
      f.q?.replace(/\D/g, '').length && f.q.replace(/\D/g, '').length >= 4 ? `%${f.q.replace(/\D/g, '')}%` : '__none__',
    ],
  );
  return rows.map(mapEnrolment);
}

export async function getEnrolment(id: string, db?: Queryable): Promise<Enrolment | null> {
  const r = await one(`${ENROLMENT_SELECT} WHERE e.id = $1`, [id], db);
  return r ? mapEnrolment(r) : null;
}

/** Lock a batch row and count the seats taken. Every seat-taking change goes through here. */
async function lockBatchSeats(batchId: string, client: PoolClient): Promise<{ batch: any; taken: number }> {
  const batch = await one(
    `SELECT b.*, c.title AS course_title, c.fee AS course_fee FROM academy_batches b JOIN academy_courses c ON c.id = b.course_id
      WHERE b.id = $1 AND b.deleted_at IS NULL FOR UPDATE OF b`,
    [batchId],
    client,
  );
  if (!batch) throw new UserError('Batch not found.');
  const taken = await one<{ n: number }>(`SELECT count(*) AS n FROM academy_enrolments WHERE batch_id = $1 AND status IN ('ENROLLED','COMPLETED')`, [batchId], client);
  return { batch, taken: Number(taken?.n ?? 0) };
}

export interface EnrolInput {
  batchId: string;
  /** Ignored unless the user can see finance; otherwise the batch/course fee applies. */
  feeAgreed?: number | null;
  discount?: number;
  notes?: string | null;
}

/**
 * Give an applicant a seat: one transaction that locks the batch, checks a seat is free, finds or
 * creates the student as a customer (so payments and receipts work) and records the enrolment.
 */
export async function enrolApplicant(applicationId: string, input: EnrolInput, user: SessionUser): Promise<{ enrolmentId: string; customerId: string }> {
  return tx(async (client) => {
    const a = await one(`SELECT * FROM academy_applications WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, [applicationId], client);
    if (!a) throw new UserError('Application not found.');
    const { batch, taken } = await lockBatchSeats(input.batchId, client);
    if (batch.status !== 'OPEN') throw new UserError('This batch is not open for enrolment.', { batchId: 'Choose an open batch.' });
    if (taken >= batch.seats) throw new UserError('This batch is full. Put the applicant on the waitlist or choose another batch.', { batchId: 'This batch is full.' });
    if (a.is_minor && !a.guardian_consent_at) throw new UserError('Record a parent or guardian’s agreement before enrolling an applicant under 18.');

    const { customer } = await findOrCreateCustomer(
      { name: a.name, phone: a.phone, whatsapp: a.whatsapp, email: a.email, city: a.city, source: 'Academy' },
      user,
      client,
    );
    const canMoney = can(user.role, 'finance.view');
    const defaultFee = batchFee(batch.course_fee, batch.fee_override);
    const fee = canMoney && input.feeAgreed !== undefined ? input.feeAgreed : defaultFee;
    const discount = canMoney ? roundMoney(input.discount ?? 0) : 0;
    if (fee !== null && discount > fee) throw new UserError('The discount cannot be more than the fee.', { discount: 'Too large.' });

    const existing = await one(`SELECT id, status FROM academy_enrolments WHERE batch_id = $1 AND customer_id = $2 FOR UPDATE`, [input.batchId, customer.id], client);
    let enrolmentId: string;
    if (existing && existing.status !== 'DROPPED') {
      throw new UserError(`${customer.name} is already enrolled in this batch.`);
    } else if (existing) {
      await client.query(
        `UPDATE academy_enrolments SET status = 'ENROLLED', dropped_reason = NULL, application_id = $2, fee_agreed = $3, discount = $4,
                notes = COALESCE($5, notes), updated_at = now() WHERE id = $1`,
        [existing.id, applicationId, fee, discount, input.notes ?? null],
      );
      enrolmentId = existing.id;
    } else {
      const row = await one<{ id: string }>(
        `INSERT INTO academy_enrolments (application_id, customer_id, batch_id, fee_agreed, discount, notes, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
        [applicationId, customer.id, input.batchId, fee, discount, input.notes ?? null, user.id],
        client,
      );
      enrolmentId = row!.id;
    }
    await client.query(
      `UPDATE academy_applications SET status = 'ENROLLED', customer_id = $2, batch_id = $3, course_id = $4, next_follow_up_at = NULL, updated_at = now() WHERE id = $1`,
      [applicationId, customer.id, input.batchId, batch.course_id],
    );
    const where = `${batch.course_title}${batch.label ? ` (${batch.label})` : ''}, starting ${formatDate(batch.start_date)}`;
    await addEvent(applicationId, 'STATUS_CHANGE', `Enrolled in ${where}. ${batch.seats - taken - 1} seat${batch.seats - taken - 1 === 1 ? '' : 's'} left in the batch.`, user, client);
    await addActivity('SYSTEM', `Enrolled in the academy: ${where} (application ${a.reference}).`, { customerId: customer.id }, user, client);
    await audit(user, 'enrol', 'academy_enrolment', enrolmentId, `Enrolled ${a.name} (${a.reference}) in ${where}`, null, client);
    return { enrolmentId, customerId: customer.id };
  });
}

export async function setEnrolmentStatus(id: string, status: EnrolmentStatus, reason: string | null, user: SessionUser): Promise<void> {
  if (status === 'DROPPED' && !reason) throw new UserError('Say why the student dropped out.', { reason: 'Give a reason.' });
  await tx(async (client) => {
    const e = await one(`SELECT * FROM academy_enrolments WHERE id = $1 FOR UPDATE`, [id], client);
    if (!e) throw new UserError('Enrolment not found.');
    if (e.status === status) return;
    if (e.status === 'DROPPED') {
      // Coming back takes a seat again.
      const { batch, taken } = await lockBatchSeats(e.batch_id, client);
      if (batch.status === 'CANCELLED') throw new UserError('This batch was cancelled.');
      if (taken >= batch.seats) throw new UserError('This batch is full, so the student cannot be re-enrolled.');
    }
    await client.query(`UPDATE academy_enrolments SET status = $2, dropped_reason = $3, updated_at = now() WHERE id = $1`, [id, status, status === 'DROPPED' ? reason : null]);
    if (e.application_id) {
      const text = `Enrolment changed from ${ENROLMENT_STATUSES[e.status as EnrolmentStatus]} to ${ENROLMENT_STATUSES[status]}.${reason ? ` Reason: ${reason}.` : ''}`;
      await addEvent(e.application_id, 'STATUS_CHANGE', text, user, client);
    }
    await addActivity('SYSTEM', `Academy enrolment ${ENROLMENT_STATUSES[status].toLowerCase()}${reason ? `: ${reason}` : ''}.`, { customerId: e.customer_id }, user, client);
    await audit(user, 'status', 'academy_enrolment', id, `Enrolment ${e.status} → ${status}${reason ? `: ${reason}` : ''}`, null, client);
  });
}

export async function setCertificate(id: string, issuedOn: string | null, user: SessionUser): Promise<void> {
  await tx(async (client) => {
    const e = await one(`SELECT status, customer_id FROM academy_enrolments WHERE id = $1 FOR UPDATE`, [id], client);
    if (!e) throw new UserError('Enrolment not found.');
    if (issuedOn && e.status === 'DROPPED') throw new UserError('A student who dropped out cannot be given a certificate.');
    if (issuedOn && issuedOn > todayISO()) throw new UserError('The issue date cannot be in the future.');
    await client.query(`UPDATE academy_enrolments SET certificate_issued_on = $2, updated_at = now() WHERE id = $1`, [id, issuedOn]);
    await audit(user, 'update', 'academy_enrolment', id, issuedOn ? `Certificate issued on ${issuedOn}` : 'Certificate record cleared', null, client);
  });
}

export async function updateEnrolmentTerms(id: string, input: { feeAgreed: number | null; discount: number; notes: string | null }, user: SessionUser): Promise<void> {
  if (!can(user.role, 'finance.view')) throw new UserError('Your role cannot change fees.');
  if (input.feeAgreed !== null && input.discount > input.feeAgreed) throw new UserError('The discount cannot be more than the fee.', { discount: 'Too large.' });
  await tx(async (client) => {
    const e = await one(`SELECT fee_agreed, discount FROM academy_enrolments WHERE id = $1 FOR UPDATE`, [id], client);
    if (!e) throw new UserError('Enrolment not found.');
    await client.query(`UPDATE academy_enrolments SET fee_agreed = $2, discount = $3, notes = $4, updated_at = now() WHERE id = $1`, [id, input.feeAgreed, roundMoney(input.discount), input.notes]);
    await audit(
      user,
      'update',
      'academy_enrolment',
      id,
      `Fee terms: ${e.fee_agreed === null ? 'not set' : money(e.fee_agreed)} − ${money(e.discount)} → ${input.feeAgreed === null ? 'not set' : money(input.feeAgreed)} − ${money(input.discount)}`,
      null,
      client,
    );
  });
}

// ---------------------------------------------------------------------------
// Fees
// ---------------------------------------------------------------------------

export interface FeePaymentInput {
  kind: PaymentKind;
  amount: number;
  method: PaymentMethod;
  paidOn: string;
  transactionRef?: string | null;
  notes?: string | null;
}

/** Record a course-fee payment (or refund) in the shared payments table, with a receipt number. */
export async function recordFeePayment(enrolmentId: string, input: FeePaymentInput, user: SessionUser): Promise<{ id: string; receiptNumber: string }> {
  if (!(input.amount > 0)) throw new UserError('Enter an amount greater than zero.', { amount: 'Must be more than zero.' });
  if (input.paidOn > todayISO()) throw new UserError('The payment date cannot be in the future.', { paidOn: 'Cannot be in the future.' });
  return tx(async (client) => {
    const e = await one(
      `SELECT e.*, c.title AS course_title FROM academy_enrolments e JOIN academy_batches b ON b.id = e.batch_id
         JOIN academy_courses c ON c.id = b.course_id WHERE e.id = $1 FOR UPDATE OF e`,
      [enrolmentId],
      client,
    );
    if (!e) throw new UserError('Enrolment not found.');
    const rec = await one<{ received: number }>(`SELECT COALESCE(SUM(${NET}), 0) AS received FROM payments p WHERE p.enrolment_id = $1 AND p.voided_at IS NULL`, [enrolmentId], client);
    const received = Number(rec?.received ?? 0);
    if (input.kind === 'REFUND' && roundMoney(input.amount) > roundMoney(received)) {
      throw new UserError(`A refund cannot be more than the amount received (${money(received)}).`, { amount: `At most ${money(received)}.` });
    }
    const receiptNumber = await nextReference('R', client);
    const row = await one<{ id: string }>(
      `INSERT INTO payments (receipt_number, customer_id, enrolment_id, kind, amount, method, paid_on, transaction_ref, notes, recorded_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      [receiptNumber, e.customer_id, enrolmentId, input.kind, roundMoney(input.amount), input.method, input.paidOn, input.transactionRef ?? null, input.notes ?? null, user.id],
      client,
    );
    await addActivity(
      'PAYMENT',
      `Academy fee for ${e.course_title}: ${PAYMENT_KINDS[input.kind]} of ${money(input.amount)} recorded (${receiptNumber}).`,
      { customerId: e.customer_id },
      user,
      client,
      { paymentId: row!.id, amount: input.amount, kind: input.kind, enrolmentId },
    );
    await audit(user, 'create', 'payment', row!.id, `Academy fee ${receiptNumber}: ${PAYMENT_KINDS[input.kind]} ${money(input.amount)}`, null, client);
    return { id: row!.id, receiptNumber };
  });
}

export interface FeePayment {
  id: string;
  receiptNumber: string;
  kind: PaymentKind;
  amount: number;
  method: PaymentMethod;
  paidOn: string;
  transactionRef: string | null;
  notes: string | null;
  voidedAt: string | null;
  voidReason: string | null;
  recordedByName: string | null;
  createdAt: string;
}

export async function listFeePayments(enrolmentId: string): Promise<FeePayment[]> {
  const rows = await many(
    `SELECT p.*, u.name AS recorded_by_name FROM payments p LEFT JOIN users u ON u.id = p.recorded_by
      WHERE p.enrolment_id = $1 ORDER BY p.paid_on DESC, p.created_at DESC`,
    [enrolmentId],
  );
  return rows.map((r) => ({
    id: r.id,
    receiptNumber: r.receipt_number,
    kind: r.kind,
    amount: r.amount,
    method: r.method,
    paidOn: r.paid_on,
    transactionRef: r.transaction_ref,
    notes: r.notes,
    voidedAt: r.voided_at ? new Date(r.voided_at).toISOString() : null,
    voidReason: r.void_reason,
    recordedByName: r.recorded_by_name,
    createdAt: new Date(r.created_at).toISOString(),
  }));
}

/** Totals across current students (enrolled or completed): fees agreed, received and still due. */
export async function academyFeeSummary(db: Queryable = getPool()): Promise<{ students: number; agreed: number; received: number; due: number; feeNotSet: number }> {
  const r = await one(
    `SELECT count(*) AS students,
            COALESCE(SUM(e.fee_agreed - e.discount) FILTER (WHERE e.fee_agreed IS NOT NULL), 0) AS agreed,
            COALESCE(SUM(p.received), 0) AS received,
            COALESCE(SUM(GREATEST(e.fee_agreed - e.discount - COALESCE(p.received, 0), 0)) FILTER (WHERE e.fee_agreed IS NOT NULL), 0) AS due,
            count(*) FILTER (WHERE e.fee_agreed IS NULL) AS fee_not_set
       FROM academy_enrolments e
       LEFT JOIN (SELECT p.enrolment_id, SUM(${NET}) AS received FROM payments p WHERE p.enrolment_id IS NOT NULL AND p.voided_at IS NULL GROUP BY p.enrolment_id) p
         ON p.enrolment_id = e.id
      WHERE e.status IN ('ENROLLED','COMPLETED')`,
    [],
    db,
  );
  return {
    students: Number(r?.students ?? 0),
    agreed: roundMoney(Number(r?.agreed ?? 0)),
    received: roundMoney(Number(r?.received ?? 0)),
    due: roundMoney(Number(r?.due ?? 0)),
    feeNotSet: Number(r?.fee_not_set ?? 0),
  };
}

/** One fee payment with the student's account as it stood after it, for the printable receipt. */
export async function feeReceipt(enrolmentId: string, paymentId: string): Promise<{
  payment: FeePayment;
  enrolment: Enrolment;
  receivedToDate: number;
  balanceAfter: number | null;
  customer: { name: string; phone: string | null; email: string | null; address: string | null; city: string | null };
} | null> {
  const enrolment = await getEnrolment(enrolmentId);
  if (!enrolment) return null;
  const payment = (await listFeePayments(enrolmentId)).find((p) => p.id === paymentId);
  if (!payment) return null;
  const r = await one(
    `SELECT c.name, c.phone, c.email, c.address, c.city,
            (SELECT COALESCE(SUM(${NET}), 0) FROM payments p
              WHERE p.enrolment_id = $1 AND p.voided_at IS NULL AND (p.paid_on, p.created_at) <= (pm.paid_on, pm.created_at)) AS received_to_date
       FROM payments pm JOIN customers c ON c.id = pm.customer_id
      WHERE pm.id = $2 AND pm.enrolment_id = $1`,
    [enrolmentId, paymentId],
  );
  if (!r) return null;
  const receivedToDate = roundMoney(Number(r.received_to_date));
  return {
    payment,
    enrolment,
    receivedToDate,
    balanceAfter: enrolment.money.value === null ? null : roundMoney(enrolment.money.value - receivedToDate),
    customer: { name: r.name, phone: r.phone, email: r.email, address: r.address, city: r.city },
  };
}
