import { z } from 'zod';
import { CANCELLED_BY, PAYMENT_METHODS } from '@/lib/constants';
import { isoDate, optMoney, optStr, reqStr } from '@/lib/server/validation';

// Shared by the booking and project cancel actions ('use server' files may only export functions).

const keys = <T extends Record<string, unknown>>(o: T) => Object.keys(o) as [keyof T & string, ...(keyof T & string)[]];

export const cancelSchema = z.object({
  reason: reqStr('Reason', 500),
  by: z.enum(keys(CANCELLED_BY), { error: 'Choose who cancelled.' }),
  /** The amount kept when it differs from the policy. */
  charge: optMoney.optional(),
  overrideNote: optStr(500).optional(),
  /** Record the refund now; leave out to create a refund task instead. */
  refund: z
    .object({
      method: z.enum(keys(PAYMENT_METHODS), { error: 'Choose how the refund was paid.' }),
      paidOn: isoDate('Refund date'),
      transactionRef: optStr(120),
    })
    .nullable()
    .optional(),
});
