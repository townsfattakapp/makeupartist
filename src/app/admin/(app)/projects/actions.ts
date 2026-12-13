'use server';

import { z } from 'zod';
import { action } from '@/lib/server/auth/guard';
import { archiveProject, cancelProject, confirmProjectSessions, createProjectInTx, updateProject, type ProjectInput } from '@/lib/server/domain/projects';
import { findOrCreateCustomer } from '@/lib/server/domain/customers';
import { scheduleDispatch } from '@/lib/server/domain/outbox';
import { cancelSchema } from '../bookings/schemas';
import { tx } from '@/lib/server/db';
import { UserError } from '@/lib/server/errors';
import { PROJECT_STATUSES, PROJECT_TYPES, type ProjectStatus, type ProjectType } from '@/lib/constants';
import { money, optEmail, optMoney, optPhone, optStr, optUuid, reqStr } from '@/lib/server/validation';

const projectSchema = z
  .object({
    customerId: optUuid,
    newCustomer: z.object({ name: reqStr('Customer name', 200), phone: optPhone, whatsapp: optPhone, email: optEmail }).nullable().optional(),
    title: reqStr('Title', 200),
    type: z.enum(Object.keys(PROJECT_TYPES) as [ProjectType, ...ProjectType[]]),
    venue: optStr(300),
    location: optStr(300),
    agreedAmount: money('Agreed amount'),
    discountAmount: money('Discount'),
    status: z.enum(Object.keys(PROJECT_STATUSES) as [ProjectStatus, ...ProjectStatus[]]),
    instructions: optStr(4000),
    members: z
      .array(z.object({ teamMemberId: z.uuid(), role: optStr(100).optional(), fee: optMoney.optional() }))
      .default([]),
  })
  .superRefine((v, ctx) => {
    if (!v.customerId && !v.newCustomer) ctx.addIssue({ code: 'custom', path: ['customerId'], message: 'Choose or add a customer.' });
    if (v.discountAmount > v.agreedAmount) ctx.addIssue({ code: 'custom', path: ['discountAmount'], message: 'Discount cannot exceed the agreed amount.' });
  });

type Parsed = z.infer<typeof projectSchema>;
const toInput = (v: Parsed, customerId: string): ProjectInput => ({
  title: v.title,
  customerId,
  type: v.type,
  venue: v.venue,
  location: v.location,
  agreedAmount: v.agreedAmount,
  discountAmount: v.discountAmount,
  status: v.status,
  instructions: v.instructions,
  members: v.members.map((m) => ({ teamMemberId: m.teamMemberId, role: m.role ?? null, fee: m.fee ?? null })),
});

export const createProjectAction = action('projects.edit', projectSchema, async (v, user) => {
  if (v.status === 'CANCELLED') throw new UserError('A new project cannot start as cancelled.');
  return tx(async (client) => {
    let customerId = v.customerId;
    if (!customerId && v.newCustomer) customerId = (await findOrCreateCustomer({ ...v.newCustomer, source: 'Direct' }, user, client)).customer.id;
    const id = await createProjectInTx(toInput(v, customerId!), user, client);
    return { id };
  }).then((r) => {
    scheduleDispatch();
    return r;
  });
});

export const updateProjectAction = action('projects.edit', z.object({ id: z.uuid(), data: projectSchema }), async ({ id, data }, user) => {
  if (!data.customerId) throw new UserError('Choose a customer.');
  await updateProject(id, toInput(data, data.customerId), user);
  scheduleDispatch();
  return null;
});

export const cancelProjectAction = action('bookings.confirm', cancelSchema.extend({ id: z.uuid() }), async ({ id, ...input }, user) => {
  const r = await cancelProject(id, { ...input, charge: input.charge ?? null, refund: input.refund ?? null }, user);
  scheduleDispatch();
  return r ? { charge: r.charge, refundDue: r.refundDue, stillOwed: r.stillOwed, refundReceipt: r.refundReceipt, refundTask: !!r.refundTaskId } : null;
});

export const confirmProjectSessionsAction = action('bookings.confirm', z.object({ id: z.uuid() }), async ({ id }, user) => {
  const r = await confirmProjectSessions(id, user);
  scheduleDispatch();
  return r;
});

export const archiveProjectAction = action('projects.edit', z.object({ id: z.uuid() }), async ({ id }, user) => {
  await archiveProject(id, user);
  return null;
});
