'use server';

import { z } from 'zod';
import { action } from '@/lib/server/auth/guard';
import { archiveLead, convertLead, createLead, logLeadContact, setLeadStatus, updateLead } from '@/lib/server/domain/leads';
import { BOOKING_STATUSES, LEAD_SOURCES, LEAD_STATUSES, PROJECT_TYPES, type ProjectType } from '@/lib/constants';
import { UserError } from '@/lib/server/errors';
import { scheduleDispatch } from '@/lib/server/domain/outbox';
import { can } from '@/lib/permissions';
import { bool, int, isoDate, money, optDate, optEmail, optMoney, optPhone, optStr, optTime, optUuid, reqStr, uuidList } from '@/lib/server/validation';

const leadSchema = z
  .object({
    name: reqStr('Name', 200),
    phone: optPhone,
    whatsapp: optPhone,
    email: optEmail,
    source: z.enum(LEAD_SOURCES, { error: 'Choose where the lead came from.' }),
    serviceId: optUuid,
    packageId: optUuid,
    eventType: optStr(100),
    eventDate: optDate,
    preferredTime: optStr(100),
    location: optStr(300),
    peopleCount: int('Number of people', 1, 200).optional().default(1),
    estimatedBudget: optMoney,
    quotedAmount: optMoney,
    message: optStr(4000),
    assignedTo: optUuid,
  })
  .refine((v) => v.phone || v.whatsapp || v.email, { path: ['phone'], message: 'Add a phone number, WhatsApp number or email so you can reply.' });

export const createLeadAction = action('leads.edit', leadSchema, async (input, user) => createLead(input, user, { followUpInHours: 4 }));

export const updateLeadAction = action('leads.edit', z.object({ id: z.uuid(), data: leadSchema }), async ({ id, data }, user) => {
  await updateLead(id, data, user);
  return null;
});

export const setLeadStatusAction = action(
  'leads.edit',
  z.object({ id: z.uuid(), status: z.enum(LEAD_STATUSES), lostReason: optStr(200).optional(), note: optStr(500).optional() }),
  async ({ id, status, lostReason, note }, user) => {
    await setLeadStatus(id, status, { lostReason: lostReason ?? null, note: note ?? null }, user);
    return null;
  },
);

export const logLeadContactAction = action(
  'leads.edit',
  z.object({
    leadId: z.uuid(),
    type: z.enum(['NOTE', 'CALL', 'WHATSAPP', 'EMAIL', 'SMS', 'MEETING']),
    body: reqStr('Note', 4000),
    completeFollowUps: bool.optional(),
  }),
  async ({ leadId, type, body, completeFollowUps }, user) => {
    // Logging a conversation clears today's follow-up reminder unless it is just a note.
    await logLeadContact(leadId, { type, body, completeFollowUps: completeFollowUps ?? type !== 'NOTE' }, user);
    return null;
  },
);

export const convertLeadAction = action(
  'leads.edit',
  z
    .object({
      id: z.uuid(),
      mode: z.enum(['BOOKING', 'PROJECT']),
      customerId: optUuid.optional(),
      title: reqStr('Title', 200),
      eventDate: isoDate('Event date'),
      startTime: optTime,
      endTime: optTime,
      location: optStr(300),
      venue: optStr(300),
      serviceId: optUuid,
      packageId: optUuid,
      peopleCount: int('Number of people', 1, 200),
      amount: money('Amount'),
      status: z.enum(BOOKING_STATUSES).default('QUOTATION_SENT'),
      assignees: uuidList,
      projectType: z.enum(Object.keys(PROJECT_TYPES) as [ProjectType, ...ProjectType[]]).optional(),
      requirements: optStr(4000),
    })
    .superRefine((v, ctx) => {
      if (v.startTime && v.endTime && v.endTime <= v.startTime) ctx.addIssue({ code: 'custom', path: ['endTime'], message: 'End time must be after the start time.' });
    }),
  async ({ id, ...input }, user) => {
    if (input.mode === 'BOOKING' && ['CONFIRMED', 'IN_PREPARATION', 'IN_PROGRESS', 'COMPLETED', 'RESCHEDULED'].includes(input.status) && !can(user.role, 'bookings.confirm')) {
      throw new UserError('Your role can create the booking but not confirm it. Choose a status before confirmation.');
    }
    if (input.mode === 'PROJECT' && !can(user.role, 'projects.edit')) throw new UserError('Your role cannot create projects.');
    if (input.mode === 'BOOKING' && !can(user.role, 'bookings.edit')) throw new UserError('Your role cannot create bookings.');
    const result = await convertLead(id, input, user);
    // A booking created as confirmed queues its confirmation message; send it now rather than at the next scheduler run.
    scheduleDispatch();
    return result;
  },
);

export const archiveLeadAction = action('leads.edit', z.object({ id: z.uuid() }), async ({ id }, user) => {
  await archiveLead(id, user);
  return null;
});
