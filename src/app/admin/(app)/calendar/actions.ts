'use server';

import { z } from 'zod';
import { action } from '@/lib/server/auth/guard';
import { createBlock, deleteBlock } from '@/lib/server/domain/calendar';
import { BLOCK_KINDS, type BlockKind } from '@/lib/constants';
import { bool, isoDate, optStr, optTime, optUuid } from '@/lib/server/validation';

export const createBlockAction = action(
  'calendar.manage',
  z
    .object({
      teamMemberId: optUuid,
      startDate: isoDate('Start date'),
      endDate: isoDate('End date'),
      allDay: bool,
      startTime: optTime,
      endTime: optTime,
      kind: z.enum(Object.keys(BLOCK_KINDS) as [BlockKind, ...BlockKind[]]),
      reason: optStr(300),
    })
    .superRefine((v, ctx) => {
      if (v.endDate < v.startDate) ctx.addIssue({ code: 'custom', path: ['endDate'], message: 'End date must be on or after the start date.' });
      if (!v.allDay && (!v.startTime || !v.endTime)) ctx.addIssue({ code: 'custom', path: ['startTime'], message: 'Give a start and end time, or tick “All day”.' });
      if (!v.allDay && v.startTime && v.endTime && v.endTime <= v.startTime) ctx.addIssue({ code: 'custom', path: ['endTime'], message: 'End time must be after the start time.' });
    }),
  async (v, user) =>
    createBlock(
      {
        teamMemberId: v.teamMemberId,
        startDate: v.startDate,
        endDate: v.endDate,
        startTime: v.allDay ? null : v.startTime,
        endTime: v.allDay ? null : v.endTime,
        kind: v.kind,
        reason: v.reason,
      },
      user,
    ),
);

export const deleteBlockAction = action('calendar.manage', z.object({ id: z.uuid() }), async ({ id }, user) => {
  await deleteBlock(id, user);
  return null;
});
