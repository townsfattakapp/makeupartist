// Pure availability rules. No I/O: the server loads the data, these functions decide.
// Used for (a) the public date picker and (b) the conflict check run, under a lock,
// whenever a booking would start holding a date.

import { addDays, addMonths, minutesOf, formatTime, weekdayOf } from './format';

export const UNASSIGNED = '__unassigned__';

export interface AvailabilityRules {
  dailyCapacity: number;
  travelBufferMinutes: number;
  defaultSessionMinutes: number;
  workingDays: number[];
  minNoticeDays: number;
  bookingWindowMonths: number;
}

export interface MemberRule {
  id: string;
  name: string;
  dailyCapacity: number;
  workingDays: number[];
  workStart: string; // HH:MM
  workEnd: string;
}

/** A booking that already holds its date (confirmed or later). */
export interface HeldBooking {
  id: string;
  reference: string;
  date: string;
  start: string | null;
  end: string | null;
  assignees: string[];
  bufferMinutes?: number | null;
}

export interface Block {
  id: string;
  teamMemberId: string | null;
  startDate: string;
  endDate: string;
  startTime: string | null;
  endTime: string | null;
  reason: string | null;
  kind: string;
}

export interface Candidate {
  id?: string;
  date: string;
  start: string | null;
  end: string | null;
  assignees: string[];
  bufferMinutes?: number | null;
}

export type ConflictCode = 'NO_TIME' | 'STUDIO_BLOCKED' | 'CAPACITY' | 'MEMBER_BLOCKED' | 'MEMBER_CAPACITY' | 'OVERLAP';

export interface Conflict {
  code: ConflictCode;
  message: string;
}

export interface CheckResult {
  conflicts: Conflict[];
  warnings: string[];
}

function interval(start: string, end: string | null, defaultMinutes: number): [number, number] {
  const s = minutesOf(start);
  const e = end ? minutesOf(end) : s + defaultMinutes;
  return [s, e];
}

function overlaps(a: [number, number], b: [number, number]): boolean {
  return a[0] < b[1] && b[0] < a[1];
}

function blockCovers(block: Block, date: string): boolean {
  return block.startDate <= date && date <= block.endDate;
}

function blockLabel(block: Block): string {
  const time = block.startTime ? ` ${formatTime(block.startTime)}–${formatTime(block.endTime)}` : '';
  return `${block.reason || block.kind.toLowerCase()}${time}`;
}

/**
 * Would holding `candidate` on its date break any rule?
 * `held` must contain the other date-holding bookings (any date; filtered here).
 */
export function checkConflicts(
  candidate: Candidate,
  ctx: { rules: AvailabilityRules; members: MemberRule[]; held: HeldBooking[]; blocks: Block[] },
): CheckResult {
  const { rules, members, blocks } = ctx;
  const conflicts: Conflict[] = [];
  const warnings: string[] = [];
  const date = candidate.date;
  const others = ctx.held.filter((b) => b.date === date && b.id !== candidate.id);
  const dayBlocks = blocks.filter((b) => blockCovers(b, date));

  if (!candidate.start) {
    conflicts.push({ code: 'NO_TIME', message: 'Set a start time first, so overlaps with other appointments can be checked.' });
    return { conflicts, warnings };
  }
  const span = interval(candidate.start, candidate.end, rules.defaultSessionMinutes);
  const buffer = candidate.bufferMinutes ?? rules.travelBufferMinutes;

  // Studio-wide blocks
  for (const b of dayBlocks.filter((x) => x.teamMemberId === null)) {
    if (!b.startTime || overlaps(span, [minutesOf(b.startTime), minutesOf(b.endTime!)])) {
      conflicts.push({ code: 'STUDIO_BLOCKED', message: `The studio calendar is blocked: ${blockLabel(b)}.` });
    }
  }

  // Studio daily capacity
  if (others.length + 1 > rules.dailyCapacity) {
    conflicts.push({
      code: 'CAPACITY',
      message: `Daily capacity reached: ${others.length} of ${rules.dailyCapacity} appointment${rules.dailyCapacity === 1 ? '' : 's'} already confirmed on this date.`,
    });
  }

  if (!rules.workingDays.includes(weekdayOf(date))) warnings.push('This date is outside the studio’s usual working days.');

  const assignees = candidate.assignees.length ? candidate.assignees : [UNASSIGNED];
  if (!candidate.assignees.length) {
    warnings.push('No artist is assigned, so overlaps are only checked against other unassigned bookings.');
  }

  for (const memberId of assignees) {
    const member = members.find((m) => m.id === memberId);
    const name = member?.name ?? 'Unassigned';
    const mine = others.filter((o) =>
      memberId === UNASSIGNED ? o.assignees.length === 0 : o.assignees.includes(memberId),
    );

    if (member) {
      for (const b of dayBlocks.filter((x) => x.teamMemberId === memberId)) {
        if (!b.startTime || overlaps(span, [minutesOf(b.startTime), minutesOf(b.endTime!)])) {
          conflicts.push({ code: 'MEMBER_BLOCKED', message: `${name} is unavailable: ${blockLabel(b)}.` });
        }
      }
      if (mine.length + 1 > member.dailyCapacity) {
        conflicts.push({
          code: 'MEMBER_CAPACITY',
          message: `${name} already has ${mine.length} appointment${mine.length === 1 ? '' : 's'} on this date (limit ${member.dailyCapacity}).`,
        });
      }
      if (!member.workingDays.includes(weekdayOf(date))) warnings.push(`${name} does not usually work on this weekday.`);
      if (span[0] < minutesOf(member.workStart) || span[1] > minutesOf(member.workEnd)) {
        warnings.push(`The time is outside ${name}’s usual hours (${formatTime(member.workStart)}–${formatTime(member.workEnd)}).`);
      }
    }

    for (const o of mine) {
      if (!o.start) {
        warnings.push(`${name} has another booking on this date (${o.reference}) without a start time.`);
        continue;
      }
      const other = interval(o.start, o.end, rules.defaultSessionMinutes);
      const gap = Math.max(buffer, o.bufferMinutes ?? rules.travelBufferMinutes);
      if (overlaps([span[0] - gap, span[1] + gap], other)) {
        conflicts.push({
          code: 'OVERLAP',
          message: `${name} is booked ${formatTime(o.start)}${o.end ? `–${formatTime(o.end)}` : ''} (${o.reference}); with the ${gap}-minute travel buffer these times overlap.`,
        });
      }
    }
  }

  return { conflicts, warnings: [...new Set(warnings)] };
}

export type DayState = 'available' | 'limited' | 'unavailable';

/** Customer-facing availability for each date in [from, to]. Reveals nothing about who booked. */
export function publicAvailability(
  from: string,
  to: string,
  today: string,
  ctx: { rules: AvailabilityRules; held: Pick<HeldBooking, 'date'>[]; blocks: Block[] },
): Record<string, DayState> {
  const { rules } = ctx;
  const earliest = addDays(today, rules.minNoticeDays);
  const latest = addMonths(today, rules.bookingWindowMonths);
  const counts = new Map<string, number>();
  for (const h of ctx.held) counts.set(h.date, (counts.get(h.date) ?? 0) + 1);

  const out: Record<string, DayState> = {};
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const blocked = ctx.blocks.some((b) => b.teamMemberId === null && !b.startTime && blockCovers(b, d));
    const used = counts.get(d) ?? 0;
    if (d < earliest || d > latest || blocked || !rules.workingDays.includes(weekdayOf(d)) || used >= rules.dailyCapacity) {
      out[d] = 'unavailable';
    } else {
      out[d] = used > 0 ? 'limited' : 'available';
    }
  }
  return out;
}
