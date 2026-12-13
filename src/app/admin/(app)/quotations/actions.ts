'use server';

import { z } from 'zod';
import { action } from '@/lib/server/auth/guard';
import { createQuotation, markQuotationSent, withdrawQuotation } from '@/lib/server/domain/quotations';
import { optDate, optMoney, optStr } from '@/lib/server/validation';

const target = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('BOOKING'), id: z.uuid() }),
  z.object({ kind: z.literal('PROJECT'), id: z.uuid() }),
]);

/** Make a quotation from the booking or project as it stands now. */
export const createQuotationAction = action(
  ['bookings.edit', 'projects.edit'],
  z.object({
    target,
    validUntil: optDate,
    advance: optMoney,
    note: optStr(2000),
  }),
  async ({ target: t, validUntil, advance, note }, user) => {
    return createQuotation(t, { validUntil: validUntil ?? null, advance: advance ?? null, note: note ?? null }, user);
  },
);

/** The team sent the quotation another way (in person, by email, as a PDF). */
export const markQuotationSentAction = action(['bookings.edit', 'projects.edit'], z.object({ id: z.uuid() }), async ({ id }, user) => {
  return markQuotationSent(id, 'OTHER', user);
});

export const withdrawQuotationAction = action(
  ['bookings.edit', 'projects.edit'],
  z.object({ id: z.uuid(), reason: optStr(500) }),
  async ({ id, reason }, user) => {
    await withdrawQuotation(id, reason ?? null, user);
    return null;
  },
);
