'use server';

import { z } from 'zod';
import { action } from '@/lib/server/auth/guard';
import {
  cancelBooking,
  checkCandidate,
  createBooking,
  deleteBooking,
  rescheduleBooking,
  setBookingStatus,
  updateBooking,
  type BookingInput,
} from '@/lib/server/domain/bookings';
import { addBookingCharge, addOvertimeCharge, removeBookingCharge } from '@/lib/server/domain/charges';
import { findOrCreateCustomer } from '@/lib/server/domain/customers';
import { scheduleDispatch } from '@/lib/server/domain/outbox';
import { cancelSchema } from './schemas';
import { setAssignmentFee } from '@/lib/server/domain/team';
import { tx } from '@/lib/server/db';
import { UserError } from '@/lib/server/errors';
import { BOOKING_STATUSES, CHARGE_KINDS } from '@/lib/constants';
import {
  bool, int, isoDate, money, optEmail, optInt, optMoney, optPhone, optStr, optTime, optUuid, positiveMoney, reqStr, uuidList,
} from '@/lib/server/validation';

const keys = <T extends Record<string, unknown>>(o: T) => Object.keys(o) as [keyof T & string, ...(keyof T & string)[]];

const itemSchema = z.object({
  id: optUuid.optional(),
  description: reqStr('Description', 200),
  quantity: int('Quantity', 1, 100),
  unitPrice: money('Price'),
  addonId: optUuid.optional(),
});

const bookingSchema = z
  .object({
    customerId: optUuid,
    newCustomer: z
      .object({ name: reqStr('Customer name', 200), phone: optPhone, whatsapp: optPhone, email: optEmail })
      .nullable()
      .optional(),
    projectId: optUuid.optional(),
    leadId: optUuid.optional(),
    serviceId: optUuid,
    packageId: optUuid,
    title: reqStr('Title', 200),
    eventType: optStr(100),
    eventDate: isoDate('Event date'),
    startTime: optTime,
    endTime: optTime,
    location: optStr(300),
    venue: optStr(300),
    peopleCount: int('Number of people', 1, 200),
    quotedAmount: money('Quoted amount'),
    discountAmount: money('Discount'),
    status: z.enum(BOOKING_STATUSES),
    requirements: optStr(4000),
    internalNotes: optStr(4000),
    travelBufferMinutes: optInt(0, 600),
    assignees: uuidList,
    items: z.array(itemSchema).default([]),
  })
  .superRefine((v, ctx) => {
    if (!v.customerId && !v.newCustomer) ctx.addIssue({ code: 'custom', path: ['customerId'], message: 'Choose or add a customer.' });
    if (v.startTime && v.endTime && v.endTime <= v.startTime) ctx.addIssue({ code: 'custom', path: ['endTime'], message: 'End time must be after the start time.' });
    if (v.discountAmount > v.quotedAmount + v.items.reduce((s, i) => s + i.quantity * i.unitPrice, 0)) {
      ctx.addIssue({ code: 'custom', path: ['discountAmount'], message: 'Discount cannot exceed the booking value.' });
    }
  });

type Parsed = z.infer<typeof bookingSchema>;

function toInput(v: Parsed, customerId: string): BookingInput {
  return {
    customerId,
    projectId: v.projectId ?? null,
    leadId: v.leadId ?? null,
    serviceId: v.serviceId,
    packageId: v.packageId,
    title: v.title,
    eventType: v.eventType,
    eventDate: v.eventDate,
    startTime: v.startTime,
    endTime: v.endTime,
    location: v.location,
    venue: v.venue,
    peopleCount: v.peopleCount,
    quotedAmount: v.quotedAmount,
    discountAmount: v.discountAmount,
    status: v.status,
    requirements: v.requirements,
    internalNotes: v.internalNotes,
    travelBufferMinutes: v.travelBufferMinutes,
    assignees: v.assignees,
    items: v.items.map((i) => ({ ...i, id: i.id ?? null, addonId: i.addonId ?? null })),
  };
}

export const createBookingAction = action('bookings.edit', bookingSchema, async (v, user) =>
  tx(async (client) => {
    let customerId = v.customerId;
    if (!customerId && v.newCustomer) {
      customerId = (await findOrCreateCustomer({ ...v.newCustomer, source: 'Direct' }, user, client)).customer.id;
    }
    return createBooking(toInput(v, customerId!), user, client);
  }).then((r) => {
    scheduleDispatch();
    return r;
  }),
);

export const updateBookingAction = action('bookings.edit', z.object({ id: z.uuid(), data: bookingSchema }), async ({ id, data }, user) => {
  if (!data.customerId) throw new UserError('Choose a customer.');
  const r = await updateBooking(id, toInput(data, data.customerId), user);
  scheduleDispatch();
  return r;
});

export const setBookingStatusAction = action(
  'bookings.edit',
  z.object({ id: z.uuid(), status: z.enum(BOOKING_STATUSES), note: optStr(500).optional() }),
  async ({ id, status, note }, user) => {
    const r = await setBookingStatus(id, status, note ?? null, user);
    scheduleDispatch();
    return r;
  },
);

export const cancelBookingAction = action('bookings.confirm', cancelSchema.extend({ id: z.uuid() }), async ({ id, ...input }, user) => {
  const r = await cancelBooking(id, { ...input, charge: input.charge ?? null, refund: input.refund ?? null }, user);
  scheduleDispatch();
  return r ? { charge: r.charge, refundDue: r.refundDue, stillOwed: r.stillOwed, refundReceipt: r.refundReceipt, refundTask: !!r.refundTaskId } : null;
});

export const rescheduleBookingAction = action(
  'bookings.confirm',
  z.object({ id: z.uuid(), eventDate: isoDate('New date'), startTime: optTime, endTime: optTime, reason: reqStr('Reason', 500), addFee: bool.optional() }),
  async ({ id, ...rest }, user) => {
    const r = await rescheduleBooking(id, { ...rest, addFee: rest.addFee ?? false }, user);
    scheduleDispatch();
    return { warnings: r.warnings, feeAdded: r.feeAdded };
  },
);

// ---- Extra charges ----------------------------------------------------------------

const CHARGE_KIND_KEYS = keys(CHARGE_KINDS).filter((k) => k !== 'OVERTIME' && k !== 'ADDON' && k !== 'RESCHEDULE_FEE') as [string, ...string[]];

export const addChargeAction = action(
  ['bookings.edit'],
  z.object({
    bookingId: z.uuid(),
    kind: z.enum(CHARGE_KIND_KEYS as ['EARLY_START', 'TRAVEL', 'EXTRA_PERSON', 'OTHER'], { error: 'Choose the kind of charge.' }),
    description: reqStr('Description', 200),
    quantity: int('Quantity', 1, 100),
    unitPrice: positiveMoney('Amount'),
    note: optStr(500).optional(),
  }),
  async ({ bookingId, ...input }, user) => {
    const r = await addBookingCharge(bookingId, { ...input, note: input.note ?? null }, user);
    scheduleDispatch();
    return r;
  },
);

export const addOvertimeAction = action(
  ['bookings.edit'],
  z.object({
    bookingId: z.uuid(),
    actualEnd: optTime.optional(),
    extraMinutes: optInt(1, 24 * 60).optional(),
    artists: int('Artists', 1, 50),
    amount: optMoney.optional(),
    note: optStr(500).optional(),
  }),
  async ({ bookingId, ...input }, user) => {
    const r = await addOvertimeCharge(
      bookingId,
      { actualEnd: input.actualEnd ?? null, extraMinutes: input.extraMinutes ?? null, artists: input.artists, amount: input.amount ?? null, note: input.note ?? null },
      user,
    );
    scheduleDispatch();
    return r;
  },
);

export const removeChargeAction = action(['bookings.edit'], z.object({ itemId: z.uuid(), reason: reqStr('Reason', 500) }), async ({ itemId, reason }, user) => {
  await removeBookingCharge(itemId, reason, user);
  return null;
});

export const deleteBookingAction = action('bookings.confirm', z.object({ id: z.uuid() }), async ({ id }, user) => {
  await deleteBooking(id, user);
  return null;
});

/** Live check used by the booking form and calendar while choosing a date and time. */
export const checkAvailabilityAction = action(
  ['bookings.edit', 'calendar.view'],
  z.object({ id: optUuid.optional(), date: isoDate(), start: optTime, end: optTime, assignees: uuidList }),
  async (v) => checkCandidate({ id: v.id ?? undefined, date: v.date, start: v.start, end: v.end, assignees: v.assignees }),
);

/** Per-booking fee for an assigned team member (feeds payouts and job profit). */
export const setAssignmentFeeAction = action(
  'team.manage',
  z.object({ bookingId: z.uuid(), teamMemberId: z.uuid(), fee: optMoney, role: optStr(100) }),
  async ({ bookingId, teamMemberId, fee, role }) => {
    await setAssignmentFee(bookingId, teamMemberId, fee, role);
    return null;
  },
);
