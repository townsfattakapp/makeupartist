import { expect, test } from '@playwright/test';
import { exec, getPool, many, one } from '@/lib/server/db';
import { academyApplicationSchema, looksAutomated, recordAcademyApplication, type AcademyApplicationInput } from '@/app/(site)/academy/request';
import { NOT_SURE } from '@/components/site/academy/shared';
import {
  createApplication,
  enrolApplicant,
  getAcademySettings,
  getApplication,
  getBatch,
  getEnrolment,
  getPublicCourses,
  getTeachingConflicts,
  listFeePayments,
  recordFeePayment,
  saveBatch,
  saveCourse,
  setBatchStatus,
  setEnrolmentStatus,
  updateAcademySettings,
  updateEnrolmentTerms,
  academyFeeSummary,
  type ApplicationInput,
  type BatchInput,
  type CourseInput,
} from '@/lib/server/domain/academy';
import { createBooking, setBookingStatus } from '@/lib/server/domain/bookings';
import { voidPayment } from '@/lib/server/domain/finance';
import { financeSummary } from '@/lib/server/domain/reports';
import { addDays, todayISO, weekdayOf } from '@/lib/format';
import { classDates } from '@/lib/academy';
import { asRole, dayFor, newCustomer, owner, uniquePhone } from '../support/fixtures';

// The makeup academy end to end: interest registration with no courses, applications with the
// under-18 rules, seat-safe enrolment, course fees in the shared payments table, and teaching time
// reserved in the calendar.

test.describe.configure({ mode: 'serial' });

const today = todayISO();
const yearsAgo = (n: number, extraDays = 0) => addDays(`${Number(today.slice(0, 4)) - n}${today.slice(4)}`, extraDays);

function form(over: Partial<AcademyApplicationInput> = {}): AcademyApplicationInput {
  return {
    name: 'Academy Applicant',
    phone: uniquePhone(),
    whatsappSame: true,
    whatsapp: '',
    email: '',
    city: 'Pune',
    dateOfBirth: yearsAgo(24),
    guardianName: '',
    guardianPhone: '',
    guardianConsent: false,
    courseId: NOT_SURE,
    batchId: '',
    preferredSchedule: 'WEEKEND',
    modePreference: '',
    experience: 'NONE',
    goal: 'CAREER',
    heardFrom: 'Instagram',
    message: '',
    consent: true,
    feePolicySeen: false,
    whatsappUpdates: false,
    website: '',
    startedAt: Date.now() - 60_000,
    ...over,
  };
}

function manual(over: Partial<ApplicationInput> = {}): ApplicationInput {
  return {
    name: 'Walk-in Student',
    phone: uniquePhone(),
    whatsapp: null,
    email: null,
    dateOfBirth: yearsAgo(22),
    city: null,
    courseId: null,
    batchId: null,
    preferredStart: null,
    preferredSchedule: null,
    modePreference: null,
    experience: null,
    goal: null,
    heardFrom: null,
    message: null,
    guardianName: null,
    guardianPhone: null,
    guardianConsent: false,
    termsAccepted: true,
    feePolicySeen: false,
    whatsappOptIn: false,
    source: 'WALK_IN',
    ...over,
  };
}

function course(over: Partial<CourseInput> = {}): CourseInput {
  return {
    title: `Course ${Math.random().toString(36).slice(2, 8)}`,
    slug: null,
    level: 'BEGINNER',
    summary: 'Test course summary.',
    curriculum: ['Skin preparation', 'Base and colour'],
    durationText: null,
    mode: 'IN_STUDIO',
    fee: 20000,
    kitIncluded: null,
    certificate: null,
    imageUrl: null,
    isPublished: true,
    displayOrder: null,
    ...over,
  };
}

function batch(courseId: string, over: Partial<BatchInput> = {}): BatchInput {
  const start = dayFor(52);
  return {
    courseId,
    label: null,
    startDate: start,
    endDate: addDays(start, 13),
    classDays: [],
    startTime: '09:00',
    endTime: '12:00',
    seats: 10,
    feeOverride: null,
    teacherId: null,
    reserveCalendar: false,
    notes: null,
    ...over,
  };
}

async function apply(v: AcademyApplicationInput) {
  return recordAcademyApplication(academyApplicationSchema.parse(v));
}

test('with no courses, the website form registers interest only', async () => {
  const published = await one<{ n: number }>(`SELECT count(*) AS n FROM academy_courses WHERE is_published AND deleted_at IS NULL`);
  expect(published!.n).toBe(0);
  expect(await getPublicCourses()).toEqual([]);

  const settings = await getAcademySettings();
  expect(settings).toMatchObject({ enabled: true, acceptingApplications: true, feePolicy: null });
  expect(settings.intro).toBeTruthy();

  const { id, reference } = await apply(form({ name: 'Interest Only', whatsappUpdates: true }));
  expect(reference).toMatch(/^[A-Z]+-A\d{2}-\d{4}$/);
  const a = (await getApplication(id))!;
  expect(a).toMatchObject({ status: 'NEW', courseId: null, batchId: null, source: 'WEBSITE', isMinor: false, whatsappConsent: 'OPTED_IN', feePolicySeen: false });
  expect(a.termsAcceptedAt).toBeTruthy();
  expect(a.nextFollowUpAt).toBeTruthy();
  expect(a.events.map((e) => e.type)).toContain('SYSTEM');
  // Staff who can see the academy are told; nothing takes a seat.
  const notes = await one<{ n: number }>(`SELECT count(*) AS n FROM notifications WHERE link = $1`, [`/admin/academy/applications/${id}`]);
  expect(notes!.n).toBeGreaterThan(0);
  expect((await one<{ n: number }>(`SELECT count(*) AS n FROM academy_enrolments`))!.n).toBe(0);
});

test('applicants under 18 need a guardian, and under 13 cannot apply online', async () => {
  const minor = academyApplicationSchema.safeParse(form({ dateOfBirth: yearsAgo(15) }));
  expect(minor.success).toBe(false);
  const paths = minor.error!.issues.map((i) => i.path.join('.'));
  expect(paths).toEqual(expect.arrayContaining(['guardianName', 'guardianPhone', 'guardianConsent']));

  // Name and number are not enough without the agreement.
  const noConsent = academyApplicationSchema.safeParse(form({ dateOfBirth: yearsAgo(16), guardianName: 'Parent Name', guardianPhone: uniquePhone(), guardianConsent: false }));
  expect(noConsent.success).toBe(false);
  expect(noConsent.error!.issues.map((i) => i.path.join('.'))).toEqual(['guardianConsent']);

  const child = academyApplicationSchema.safeParse(form({ dateOfBirth: yearsAgo(12) }));
  expect(child.success).toBe(false);
  expect(child.error!.issues[0].path).toEqual(['dateOfBirth']);

  // Turning 18 today counts as an adult.
  expect(academyApplicationSchema.safeParse(form({ dateOfBirth: yearsAgo(18) })).success).toBe(true);
  expect(academyApplicationSchema.safeParse(form({ dateOfBirth: yearsAgo(18, 1) })).success).toBe(false);

  const ok = await apply(form({ dateOfBirth: yearsAgo(16), guardianName: 'Parent Name', guardianPhone: uniquePhone(), guardianConsent: true }));
  const a = (await getApplication(ok.id))!;
  expect(a).toMatchObject({ isMinor: true, guardianName: 'Parent Name' });
  expect(a.guardianConsentAt).toBeTruthy();

  // Staff entries follow the same rule, and so does the database.
  const me = await owner();
  await expect(createApplication(manual({ dateOfBirth: yearsAgo(15), guardianName: 'Parent', guardianPhone: uniquePhone(), guardianConsent: false }), me)).rejects.toThrow(/parent or guardian/i);
  await expect(
    exec(
      `INSERT INTO academy_applications (reference, name, phone, is_minor, guardian_name, guardian_phone) VALUES ('TEST-MINOR', 'Minor', '9000000000', true, 'P', '9000000001')`,
    ),
  ).rejects.toThrow(/check constraint/i);
});

test('the website form is rate limited per phone and screens bots', async () => {
  const phone = uniquePhone();
  for (let i = 0; i < 3; i++) await apply(form({ phone, name: `Repeat ${i}` }));
  await expect(apply(form({ phone, name: 'Repeat 4' }))).rejects.toThrow(/already have applications from this number/);
  // A different number is not affected.
  await apply(form({ name: 'Different number' }));

  expect(looksAutomated({ website: 'http://spam.example', startedAt: Date.now() - 60_000 })).toBe(true);
  expect(looksAutomated({ website: '', startedAt: Date.now() - 500 })).toBe(true);
  expect(looksAutomated({ website: '', startedAt: Date.now() - 60_000 })).toBe(false);

  // No consent, no application.
  expect(academyApplicationSchema.safeParse(form({ consent: false as unknown as true })).success).toBe(false);
});

test('closed applications and a disabled academy refuse new applications', async () => {
  const me = await owner();
  const before = await getAcademySettings();
  try {
    await updateAcademySettings({ ...before, acceptingApplications: false }, me);
    await expect(apply(form())).rejects.toThrow(/not taking academy applications/);
    await updateAcademySettings({ ...before, enabled: false }, me);
    await expect(apply(form())).rejects.toThrow(/not taking academy applications/);
  } finally {
    await updateAcademySettings(before, me);
  }
});

test('only published courses and open batches that have not started are public', async () => {
  const me = await owner();
  const hidden = await saveCourse(null, course({ title: 'Hidden course', isPublished: false }), me);
  const shown = await saveCourse(null, course({ title: 'Shown course', fee: null }), me);
  const open = await saveBatch(null, batch(shown.id, { label: 'Open batch' }), me);
  const closed = await saveBatch(null, batch(shown.id, { label: 'Closed batch' }), me);
  await setBatchStatus(closed.id, 'CLOSED', me);
  const started = await saveBatch(null, batch(shown.id, { label: 'Started batch', startDate: addDays(today, -3), endDate: addDays(today, 10) }), me);
  await saveBatch(null, batch(hidden.id, { label: 'Batch of hidden course' }), me);

  const pub = await getPublicCourses();
  expect(pub.map((c) => c.title)).toEqual(['Shown course']);
  expect(pub[0].fee).toBeNull();
  expect(pub[0].batches.map((b) => b.label)).toEqual(['Open batch']);
  expect(pub[0].batches[0]).toMatchObject({ seatsLeft: 10, fee: null });

  // The website cannot apply to what it cannot see.
  await expect(apply(form({ courseId: hidden.id }))).rejects.toThrow(/not offered/);
  await expect(apply(form({ courseId: shown.id, batchId: closed.id }))).rejects.toThrow(/no longer open/);
  await expect(apply(form({ courseId: shown.id, batchId: started.id }))).rejects.toThrow(/no longer open/);
  const ok = await apply(form({ courseId: shown.id, batchId: open.id }));
  expect((await getApplication(ok.id))!).toMatchObject({ courseId: shown.id, batchId: open.id, status: 'NEW' });
});

test('enrolment never oversells the last seat, even when several happen at once', async () => {
  const me = await owner();
  const c = await saveCourse(null, course({ title: 'One seat course' }), me);
  const b = await saveBatch(null, batch(c.id, { seats: 1 }), me);
  const apps = [];
  for (let i = 0; i < 5; i++) apps.push(await createApplication(manual({ name: `Racer ${i + 1}`, courseId: c.id }), me));

  // Open enough connections first, so the enrolments really run side by side.
  await Promise.all(Array.from({ length: 8 }, () => getPool().query('SELECT pg_sleep(0.05)')));
  const results = await Promise.allSettled(apps.map((a) => enrolApplicant(a.id, { batchId: b.id }, me)));
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  for (const r of results) if (r.status === 'rejected') expect(String(r.reason.message)).toMatch(/batch is full/);
  expect((await one<{ n: number }>(`SELECT count(*) AS n FROM academy_enrolments WHERE batch_id = $1`, [b.id]))!.n).toBe(1);
  expect((await getBatch(b.id))!).toMatchObject({ taken: 1, seatsLeft: 0 });

  const statuses = await Promise.all(apps.map(async (a) => (await getApplication(a.id))!.status));
  expect(statuses.filter((s) => s === 'ENROLLED')).toHaveLength(1);
  expect(statuses.filter((s) => s === 'NEW')).toHaveLength(4);

  // Dropping out frees the seat for someone else…
  const winner = results.find((r) => r.status === 'fulfilled') as PromiseFulfilledResult<{ enrolmentId: string }>;
  await setEnrolmentStatus(winner.value.enrolmentId, 'DROPPED', 'Moved city', me);
  const next = apps[statuses.indexOf('NEW')];
  await enrolApplicant(next.id, { batchId: b.id }, me);
  // …and the drop-out cannot come back while the batch is full.
  await expect(setEnrolmentStatus(winner.value.enrolmentId, 'ENROLLED', null, me)).rejects.toThrow(/full/);
});

test('an enrolled student becomes one customer, however many courses they take', async () => {
  const me = await owner();
  const phone = uniquePhone();
  const c = await saveCourse(null, course({ title: 'Customer course' }), me);
  const b1 = await saveBatch(null, batch(c.id), me);
  const b2 = await saveBatch(null, batch(c.id, { startDate: dayFor(53), endDate: addDays(dayFor(53), 6) }), me);
  const first = await createApplication(manual({ name: 'Repeat Student', phone, courseId: c.id }), me);
  const second = await createApplication(manual({ name: 'Repeat Student', phone: `+91 ${phone}`, courseId: c.id }), me);
  expect(second.duplicate).toBe(true);

  const e1 = await enrolApplicant(first.id, { batchId: b1.id }, me);
  const e2 = await enrolApplicant(second.id, { batchId: b2.id }, me);
  expect(e2.customerId).toBe(e1.customerId);
  const customers = await many(`SELECT id, source FROM customers WHERE phone_normalized = (SELECT phone_normalized FROM academy_applications WHERE id = $1) AND deleted_at IS NULL`, [first.id]);
  expect(customers).toHaveLength(1);
  expect((await getApplication(first.id))!).toMatchObject({ status: 'ENROLLED', customerId: e1.customerId });

  // The same person cannot hold two seats in one batch.
  const third = await createApplication(manual({ name: 'Repeat Student', phone, courseId: c.id }), me);
  await expect(enrolApplicant(third.id, { batchId: b1.id }, me)).rejects.toThrow(/already enrolled/);
});

test('course fees: payments and refunds change what was received, never the fee', async () => {
  const me = await owner();
  const c = await saveCourse(null, course({ title: 'Fee course', fee: 20000 }), me);
  const b = await saveBatch(null, batch(c.id, { feeOverride: 18000 }), me);
  const app = await createApplication(manual({ name: 'Fee Student', courseId: c.id }), me);
  const { enrolmentId } = await enrolApplicant(app.id, { batchId: b.id, feeAgreed: 18000, discount: 1000 }, me);

  let e = (await getEnrolment(enrolmentId))!;
  expect(e.money).toEqual({ feeAgreed: 18000, discount: 1000, value: 17000, received: 0, balance: 17000 });

  const before = await financeSummary(today, today);
  const p1 = await recordFeePayment(enrolmentId, { kind: 'ADVANCE', amount: 5000, method: 'UPI', paidOn: today }, me);
  expect(p1.receiptNumber).toMatch(/^[A-Z]+-R\d{2}-\d{4}$/);
  e = (await getEnrolment(enrolmentId))!;
  expect(e.money).toMatchObject({ value: 17000, received: 5000, balance: 12000 });

  // An enrolment-only payment satisfies the payments check and counts as cash received.
  const row = await one(`SELECT booking_id, project_id, enrolment_id, customer_id FROM payments WHERE id = $1`, [p1.id]);
  expect(row).toMatchObject({ booking_id: null, project_id: null, enrolment_id: enrolmentId, customer_id: e.customerId });
  const after = await financeSummary(today, today);
  expect(after.cashIn - before.cashIn).toBe(5000);

  await expect(recordFeePayment(enrolmentId, { kind: 'REFUND', amount: 6000, method: 'UPI', paidOn: today }, me)).rejects.toThrow(/cannot be more than the amount received/);
  await recordFeePayment(enrolmentId, { kind: 'REFUND', amount: 2000, method: 'UPI', paidOn: today }, me);
  e = (await getEnrolment(enrolmentId))!;
  expect(e.money).toMatchObject({ value: 17000, received: 3000, balance: 14000 });
  expect((await financeSummary(today, today)).cashIn - before.cashIn).toBe(3000);

  // Voiding uses the shared finance path and stops the payment counting. A receipt cannot be
  // voided while a refund against it stands: that would leave more refunded than received.
  await expect(voidPayment(p1.id, 'Entered twice', me)).rejects.toThrow(/Void the refund first/);
  const refund = (await listFeePayments(enrolmentId)).find((p) => p.kind === 'REFUND' && !p.voidedAt)!;
  await voidPayment(refund.id, 'Refund entered by mistake', me);
  await voidPayment(p1.id, 'Entered twice', me);
  e = (await getEnrolment(enrolmentId))!;
  expect(e.money).toMatchObject({ value: 17000, received: 0, balance: 17000 });
  const list = await listFeePayments(enrolmentId);
  expect(list.find((p) => p.id === p1.id)?.voidedAt).toBeTruthy();

  // The agreed fee changes only through the fee terms, and only for finance roles.
  await expect(updateEnrolmentTerms(enrolmentId, { feeAgreed: 1, discount: 0, notes: null }, asRole(me, 'ASSISTANT'))).rejects.toThrow(/cannot change fees/);
  await updateEnrolmentTerms(enrolmentId, { feeAgreed: 16000, discount: 0, notes: null }, me);
  expect((await getEnrolment(enrolmentId))!.money).toMatchObject({ value: 16000, received: 0 });

  // A payment must belong to a booking, a project or an enrolment.
  const cust = await newCustomer('Orphan payment', me);
  await expect(
    exec(`INSERT INTO payments (receipt_number, customer_id, kind, amount, method, paid_on) VALUES ('TEST-ORPHAN', $1, 'ADVANCE', 100, 'UPI', $2)`, [cust.id, today]),
  ).rejects.toThrow(/payments_contract_check/);

  const summary = await academyFeeSummary();
  expect(summary.students).toBeGreaterThan(0);
});

test('fees are set from the listed fee when the user cannot see finance', async () => {
  const me = await owner();
  const assistant = asRole(me, 'ASSISTANT');
  const c = await saveCourse(null, course({ title: 'Assistant course', fee: 12000 }), me);
  const b = await saveBatch(null, batch(c.id), me);
  const app = await createApplication(manual({ name: 'Assistant Enrolled', courseId: c.id }), assistant);
  const { enrolmentId } = await enrolApplicant(app.id, { batchId: b.id, feeAgreed: 1, discount: 500 }, assistant);
  expect((await getEnrolment(enrolmentId))!.money).toMatchObject({ feeAgreed: 12000, discount: 0, value: 12000 });

  // Fee on request: nothing agreed yet, so no balance is shown.
  const free = await saveCourse(null, course({ title: 'On request course', fee: null }), me);
  const fb = await saveBatch(null, batch(free.id), me);
  const app2 = await createApplication(manual({ name: 'On Request', courseId: free.id }), assistant);
  const e2 = await enrolApplicant(app2.id, { batchId: fb.id }, assistant);
  expect((await getEnrolment(e2.enrolmentId))!.money).toEqual({ feeAgreed: null, discount: 0, value: null, received: 0, balance: null });
});

test('teaching time is reserved in the calendar, follows the schedule and goes on cancel', async () => {
  const me = await owner();
  const start = dayFor(54);
  const wd = weekdayOf(start);
  // A confirmed booking that the teaching time will overlap.
  const cust = await newCustomer('Overlap Bride', me);
  const bk = await createBooking(
    { customerId: cust.id, title: 'Bridal makeup', eventDate: start, startTime: '10:00', endTime: '11:00', peopleCount: 1, quotedAmount: 30000, discountAmount: 0, status: 'AWAITING_ADVANCE', assignees: [] },
    me,
  );
  await setBookingStatus(bk.id, 'CONFIRMED', null, me);

  const c = await saveCourse(null, course({ title: 'Calendar course' }), me);
  const input = batch(c.id, { startDate: start, endDate: addDays(start, 20), classDays: [wd], reserveCalendar: true });
  const saved = await saveBatch(null, input, me);
  expect(saved.conflicts.map((x) => x.reference)).toEqual([bk.reference]);
  expect(await getTeachingConflicts(saved.id)).toHaveLength(1);

  const blocks = async () =>
    many<{ start_date: string; kind: string; team_member_id: string | null; start_time: string }>(
      `SELECT start_date, kind, team_member_id, start_time::text FROM calendar_blocks WHERE academy_batch_id = $1 ORDER BY start_date`,
      [saved.id],
    );
  let rows = await blocks();
  expect(rows.map((r) => r.start_date)).toEqual(classDates(input));
  expect(rows).toHaveLength(3);
  expect(rows.every((r) => r.kind === 'TEACHING' && r.team_member_id === null && r.start_time.startsWith('09:00'))).toBe(true);

  // Change the class days and time: the blocks are rebuilt to match, with no leftovers.
  const next = { ...input, classDays: [(wd + 1) % 7, (wd + 2) % 7], startTime: '14:00', endTime: '16:00' };
  const resaved = await saveBatch(saved.id, next, me);
  expect(resaved.conflicts).toEqual([]);
  rows = await blocks();
  expect(rows.map((r) => r.start_date)).toEqual(classDates(next));
  expect(rows.every((r) => r.start_time.startsWith('14:00'))).toBe(true);

  // Turning the reservation off removes them; so does cancelling.
  await saveBatch(saved.id, { ...next, reserveCalendar: false }, me);
  expect(await blocks()).toHaveLength(0);
  await saveBatch(saved.id, next, me);
  expect((await blocks()).length).toBeGreaterThan(0);
  await setBatchStatus(saved.id, 'CANCELLED', me);
  expect(await blocks()).toHaveLength(0);
  expect((await getBatch(saved.id))!.status).toBe('CANCELLED');
});

test('a batch with enrolled students cannot be cancelled or shrunk below its students', async () => {
  const me = await owner();
  const c = await saveCourse(null, course({ title: 'Busy course' }), me);
  const input = batch(c.id, { seats: 3 });
  const b = await saveBatch(null, input, me);
  for (const n of ['One', 'Two']) {
    const a = await createApplication(manual({ name: `Busy ${n}`, courseId: c.id }), me);
    await enrolApplicant(a.id, { batchId: b.id }, me);
  }
  await expect(saveBatch(b.id, { ...input, seats: 1 }, me)).rejects.toThrow(/at least 2 seats/);
  await expect(setBatchStatus(b.id, 'CANCELLED', me)).rejects.toThrow(/still enrolled/);
  await setBatchStatus(b.id, 'COMPLETED', me);
  const rows = await many(`SELECT status FROM academy_enrolments WHERE batch_id = $1`, [b.id]);
  expect(rows.map((r) => r.status)).toEqual(['COMPLETED', 'COMPLETED']);
});
