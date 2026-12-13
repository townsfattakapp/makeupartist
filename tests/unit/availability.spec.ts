import { expect, test } from '@playwright/test';
import { checkConflicts, publicAvailability, type AvailabilityRules, type Block, type HeldBooking, type MemberRule } from '@/lib/availability';

// Scenario 7 (calendar availability updates) and 8 (duplicate booking prevented) at the rule level.
// The same rules run under a database lock whenever a booking starts holding a date.

const rules: AvailabilityRules = {
  dailyCapacity: 2,
  travelBufferMinutes: 60,
  defaultSessionMinutes: 120,
  workingDays: [0, 1, 2, 3, 4, 5, 6],
  minNoticeDays: 2,
  bookingWindowMonths: 12,
};
const asha: MemberRule = { id: 'asha', name: 'Asha', dailyCapacity: 2, workingDays: [0, 1, 2, 3, 4, 5, 6], workStart: '05:00', workEnd: '21:00' };
const ravi: MemberRule = { id: 'ravi', name: 'Ravi', dailyCapacity: 1, workingDays: [1, 2, 3, 4, 5], workStart: '08:00', workEnd: '18:00' };
const held = (over: Partial<HeldBooking>): HeldBooking => ({ id: 'h1', reference: 'KP-B26-0001', date: '2027-02-14', start: '09:00', end: '12:00', assignees: ['asha'], ...over });
const ctx = (h: HeldBooking[] = [], blocks: Block[] = []) => ({ rules, members: [asha, ravi], held: h, blocks });
const codes = (r: { conflicts: { code: string }[] }) => r.conflicts.map((c) => c.code);

test.describe('checkConflicts', () => {
  test('a free date has no conflicts', () => {
    const r = checkConflicts({ date: '2027-02-14', start: '09:00', end: '12:00', assignees: ['asha'] }, ctx());
    expect(r.conflicts).toEqual([]);
  });

  test('needs a start time before a date can be held', () => {
    expect(codes(checkConflicts({ date: '2027-02-14', start: null, end: null, assignees: [] }, ctx()))).toEqual(['NO_TIME']);
  });

  test('the same artist cannot be booked at overlapping times', () => {
    const r = checkConflicts({ date: '2027-02-14', start: '11:00', end: '13:00', assignees: ['asha'] }, ctx([held({})]));
    expect(codes(r)).toContain('OVERLAP');
  });

  test('the travel buffer separates back-to-back appointments', () => {
    // Ends 12:00; a 12:30 start is inside the 60-minute buffer, a 13:00 start is not.
    expect(codes(checkConflicts({ date: '2027-02-14', start: '12:30', end: '14:00', assignees: ['asha'] }, ctx([held({})])))).toContain('OVERLAP');
    expect(codes(checkConflicts({ date: '2027-02-14', start: '13:00', end: '15:00', assignees: ['asha'] }, ctx([held({})])))).toEqual([]);
  });

  test('a different artist at the same time is fine while studio capacity allows', () => {
    const r = checkConflicts({ date: '2027-02-15', start: '09:00', end: '12:00', assignees: ['ravi'] }, ctx([held({ date: '2027-02-15' })]));
    expect(r.conflicts).toEqual([]);
  });

  test('studio daily capacity is enforced', () => {
    const two = [held({ id: 'a' }), held({ id: 'b', start: '16:00', end: '18:00', assignees: ['ravi'] })];
    const r = checkConflicts({ date: '2027-02-14', start: '19:00', end: '20:00', assignees: [] }, ctx(two));
    expect(codes(r)).toContain('CAPACITY');
  });

  test('a booking does not conflict with itself when re-checked', () => {
    const r = checkConflicts({ id: 'h1', date: '2027-02-14', start: '09:00', end: '12:00', assignees: ['asha'] }, ctx([held({})]));
    expect(r.conflicts).toEqual([]);
  });

  test('artist daily limit is enforced', () => {
    const r = checkConflicts(
      { date: '2027-02-16', start: '15:00', end: '16:00', assignees: ['ravi'] },
      ctx([held({ date: '2027-02-16', assignees: ['ravi'] })]),
    );
    expect(codes(r)).toContain('MEMBER_CAPACITY');
  });

  test('whole-day and timed studio blocks', () => {
    const allDay: Block = { id: 'b1', teamMemberId: null, startDate: '2027-03-01', endDate: '2027-03-03', startTime: null, endTime: null, reason: 'Holiday', kind: 'HOLIDAY' };
    expect(codes(checkConflicts({ date: '2027-03-02', start: '10:00', end: '11:00', assignees: [] }, ctx([], [allDay])))).toContain('STUDIO_BLOCKED');
    const timed: Block = { ...allDay, id: 'b2', startDate: '2027-03-05', endDate: '2027-03-05', startTime: '13:00', endTime: '17:00' };
    expect(codes(checkConflicts({ date: '2027-03-05', start: '10:00', end: '12:00', assignees: [] }, ctx([], [timed])))).toEqual([]);
    expect(codes(checkConflicts({ date: '2027-03-05', start: '14:00', end: '15:00', assignees: [] }, ctx([], [timed])))).toContain('STUDIO_BLOCKED');
  });

  test('an artist block only affects that artist', () => {
    const leave: Block = { id: 'b3', teamMemberId: 'asha', startDate: '2027-04-01', endDate: '2027-04-01', startTime: null, endTime: null, reason: 'Leave', kind: 'LEAVE' };
    expect(codes(checkConflicts({ date: '2027-04-01', start: '10:00', end: '11:00', assignees: ['asha'] }, ctx([], [leave])))).toContain('MEMBER_BLOCKED');
    expect(codes(checkConflicts({ date: '2027-04-01', start: '10:00', end: '11:00', assignees: ['ravi'] }, ctx([], [leave])))).toEqual([]);
  });

  test('outside working days or hours is a warning, not a conflict', () => {
    // 2027-02-14 is a Sunday; Ravi works Monday to Friday, 08:00–18:00.
    const r = checkConflicts({ date: '2027-02-14', start: '06:00', end: '07:00', assignees: ['ravi'] }, ctx());
    expect(r.conflicts).toEqual([]);
    expect(r.warnings.join(' ')).toContain('Ravi does not usually work');
    expect(r.warnings.join(' ')).toContain('outside Ravi’s usual hours');
  });
});

test.describe('publicAvailability', () => {
  const today = '2027-01-10';
  const run = (h: Pick<HeldBooking, 'date'>[] = [], blocks: Block[] = [], r: Partial<AvailabilityRules> = {}) =>
    publicAvailability('2027-01-10', '2027-01-20', today, { rules: { ...rules, ...r }, held: h, blocks });

  test('respects minimum notice', () => {
    const days = run();
    expect(days['2027-01-10']).toBe('unavailable');
    expect(days['2027-01-11']).toBe('unavailable');
    expect(days['2027-01-12']).toBe('available');
  });

  test('a held date shows limited, then unavailable at capacity', () => {
    expect(run([{ date: '2027-01-15' }])['2027-01-15']).toBe('limited');
    expect(run([{ date: '2027-01-15' }, { date: '2027-01-15' }])['2027-01-15']).toBe('unavailable');
  });

  test('whole-studio blocks and non-working days are unavailable; artist leave is not shown', () => {
    const studio: Block = { id: 'x', teamMemberId: null, startDate: '2027-01-16', endDate: '2027-01-17', startTime: null, endTime: null, reason: null, kind: 'HOLIDAY' };
    const leave: Block = { ...studio, id: 'y', teamMemberId: 'asha', startDate: '2027-01-18', endDate: '2027-01-18' };
    const days = run([], [studio, leave], { workingDays: [1, 2, 3, 4, 5, 6] }); // closed Sundays
    expect(days['2027-01-16']).toBe('unavailable');
    expect(days['2027-01-17']).toBe('unavailable');
    expect(days['2027-01-18']).toBe('available');
    expect(days['2027-01-19']).toBe('available');
  });

  test('dates beyond the booking window are unavailable', () => {
    const days = publicAvailability('2027-01-01', '2027-03-15', '2026-12-13', { rules: { ...rules, bookingWindowMonths: 2 }, held: [], blocks: [] });
    expect(days['2027-02-13']).toBe('available');
    expect(days['2027-02-14']).toBe('unavailable');
  });
});
