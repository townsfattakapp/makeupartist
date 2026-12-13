'use server';

import { z } from 'zod';
import { action } from '@/lib/server/auth/guard';
import { archiveTeamMember, getTeamMember, saveTeamMember } from '@/lib/server/domain/team';
import { can } from '@/lib/permissions';
import { PAY_TYPES, TEAM_ROLE_TITLES } from '@/lib/constants';
import { bool, int, optEmail, optMoney, optPhone, optStr, optUuid, reqStr } from '@/lib/server/validation';

const keys = <T extends Record<string, string>>(o: T) => Object.keys(o) as [keyof T & string, ...(keyof T & string)[]];
const time = (label: string) => z.string({ error: `${label} is required.` }).regex(/^([01]\d|2[0-3]):[0-5]\d/, `${label} is required.`).transform((t) => t.slice(0, 5));

const memberSchema = z.object({
  id: optUuid.optional(),
  name: reqStr('Name', 120),
  roleTitle: z.enum(keys(TEAM_ROLE_TITLES), { error: 'Choose a role.' }),
  phone: optPhone,
  email: optEmail,
  payType: z.enum(keys(PAY_TYPES), { error: 'Choose how they are paid.' }),
  payRate: optMoney,
  commissionPercent: z.preprocess(
    (v) => (v === '' || v === null || v === undefined ? null : Number(v)),
    z.number({ error: 'Enter a percentage.' }).min(0, 'Cannot be negative.').max(100, 'At most 100%.').nullable(),
  ),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Choose a colour.'),
  workingDays: z.preprocess(
    (v) => (Array.isArray(v) ? v : v === undefined || v === '' ? [] : [v]),
    z.array(z.coerce.number().int().min(0).max(6)).min(1, 'Choose at least one working day.'),
  ),
  workStart: time('Start time'),
  workEnd: time('End time'),
  dailyCapacity: int('Bookings per day', 1, 10),
  isActive: bool,
  notes: optStr(2000),
});

export const saveTeamMemberAction = action('team.manage', memberSchema, async ({ id, ...m }, user) => {
  // People without finance access never see pay details, so keep what is stored.
  if (!can(user.role, 'finance.view') && id) {
    const existing = await getTeamMember(id);
    if (existing) Object.assign(m, { payType: existing.payType, payRate: existing.payRate, commissionPercent: existing.commissionPercent });
  }
  const workingDays = [...new Set(m.workingDays)].sort();
  return { id: await saveTeamMember(id ?? null, { ...m, workingDays }, user) };
});

export const archiveTeamMemberAction = action('team.manage', z.object({ id: z.uuid() }), async ({ id }, user) => {
  await archiveTeamMember(id, user);
  return null;
});
