'use server';

import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { action, requireUser } from '@/lib/server/auth/guard';
import {
  deleteExpense,
  recordPayment,
  recordRecurringOccurrence,
  saveExpense,
  saveRecurring,
  searchContracts,
  voidPayment,
} from '@/lib/server/domain/finance';
import { storeFile } from '@/lib/server/domain/files';
import { scheduleDispatch } from '@/lib/server/domain/outbox';
import { toActionError } from '@/lib/server/errors';
import type { ActionResult } from '@/lib/action-result';
import { EXPENSE_CATEGORIES, PAYMENT_KINDS, PAYMENT_METHODS, RECURRING_FREQUENCIES } from '@/lib/constants';
import { bool, isoDate, optStr, optUuid, positiveMoney, reqStr } from '@/lib/server/validation';

const keys = <T extends Record<string, string>>(o: T) => Object.keys(o) as [keyof T & string, ...(keyof T & string)[]];
const method = z.enum(keys(PAYMENT_METHODS), { error: 'Choose a payment method.' });
const optMethod = z.preprocess((v) => (v === '' ? null : v), method.nullable());

export const recordPaymentAction = action(
  'payments.record',
  z
    .object({
      bookingId: optUuid.optional(),
      projectId: optUuid.optional(),
      kind: z.enum(keys(PAYMENT_KINDS), { error: 'Choose what this payment is for.' }),
      amount: positiveMoney('Amount'),
      method,
      paidOn: isoDate('Payment date'),
      transactionRef: optStr(120),
      notes: optStr(1000),
    })
    .refine((v) => v.bookingId || v.projectId, { message: 'A payment must belong to a booking or a project.' }),
  async (input, user) => {
    const res = await recordPayment(input, user);
    revalidatePath('/admin', 'layout');
    scheduleDispatch();
    return res;
  },
);

export const voidPaymentAction = action(
  'payments.void',
  z.object({ id: z.uuid(), reason: reqStr('Reason', 500) }),
  async ({ id, reason }, user) => {
    await voidPayment(id, reason, user);
    return null;
  },
);

const expenseSchema = z.object({
  id: optUuid.optional(),
  title: reqStr('Description', 200),
  category: z.enum(keys(EXPENSE_CATEGORIES), { error: 'Choose a category.' }),
  amount: positiveMoney('Amount'),
  expenseDate: isoDate('Date'),
  paymentMethod: optMethod,
  vendor: optStr(200),
  bookingId: optUuid.optional(),
  projectId: optUuid.optional(),
  teamMemberId: optUuid.optional(),
  notes: optStr(2000),
});

/** Save an expense, with an optional receipt file in the same form. */
export async function saveExpenseAction(fd: FormData): Promise<ActionResult<{ id: string }>> {
  try {
    const user = await requireUser('expenses.manage');
    const raw: Record<string, unknown> = {};
    for (const [k, v] of fd.entries()) if (typeof v === 'string') raw[k] = v;
    const { id, ...input } = expenseSchema.parse(raw);
    const file = fd.get('receipt');
    let receiptFileId: string | null = null;
    if (file instanceof File && file.size > 0) {
      receiptFileId = (await storeFile(file, 'RECEIPT', { user })).id;
    }
    const saved = await saveExpense(id ?? null, { ...input, receiptFileId }, user);
    return { ok: true, data: { id: saved } };
  } catch (err) {
    return toActionError(err);
  }
}

export const deleteExpenseAction = action('expenses.manage', z.object({ id: z.uuid() }), async ({ id }, user) => {
  await deleteExpense(id, user);
  return null;
});

export const saveRecurringAction = action(
  'expenses.manage',
  z.object({
    id: optUuid.optional(),
    title: reqStr('Description', 200),
    category: z.enum(keys(EXPENSE_CATEGORIES), { error: 'Choose a category.' }),
    amount: positiveMoney('Amount'),
    paymentMethod: optMethod,
    vendor: optStr(200),
    frequency: z.enum(keys(RECURRING_FREQUENCIES), { error: 'Choose how often.' }),
    nextDueDate: isoDate('Next due date'),
    isActive: bool,
    notes: optStr(2000),
  }),
  async ({ id, ...input }, user) => {
    await saveRecurring(id ?? null, input, user);
    return null;
  },
);

export const recordRecurringAction = action('expenses.manage', z.object({ id: z.uuid() }), async ({ id }, user) => {
  await recordRecurringOccurrence(id, user);
  return null;
});

/** Contract picker for recording payments and linking expenses. */
export const searchContractsAction = action(
  ['payments.record', 'expenses.manage'],
  z.object({ q: z.string().max(100).default('') }),
  async ({ q }) => searchContracts(q),
);
