'use server';

import { z } from 'zod';
import { action } from '@/lib/server/auth/guard';
import {
  archiveCustomer,
  createCustomer,
  eraseCustomer,
  findCustomerMatches,
  setPhotoConsent,
  setWhatsappConsentByStaff,
  updateCustomer,
} from '@/lib/server/domain/customers';
import { ForbiddenError, UserError } from '@/lib/server/errors';
import { optEmail, optPhone, optStr, reqStr } from '@/lib/server/validation';

const customerSchema = z.object({
  name: reqStr('Name', 200),
  phone: optPhone,
  whatsapp: optPhone,
  email: optEmail,
  city: optStr(120),
  address: optStr(500),
  source: optStr(60),
  skinType: optStr(200),
  allergies: optStr(1000),
  preferences: optStr(2000),
  notes: optStr(4000),
});

export const createCustomerAction = action(
  'customers.edit',
  customerSchema.extend({ allowDuplicate: z.boolean().optional() }),
  async ({ allowDuplicate, ...input }, user) => {
    if (!allowDuplicate) {
      const [match] = await findCustomerMatches(input);
      if (match) {
        throw new UserError(`${match.name} already has this phone number or email. Open their profile instead of creating a duplicate.`, {
          duplicateId: match.id,
        });
      }
    }
    const c = await createCustomer(input, user);
    return { id: c.id };
  },
);

export const updateCustomerAction = action('customers.edit', z.object({ id: z.uuid(), data: customerSchema }), async ({ id, data }, user) => {
  const others = (await findCustomerMatches(data)).filter((m) => m.id !== id);
  if (others.length) throw new UserError(`${others[0].name} already uses this phone number or email.`);
  await updateCustomer(id, data, user);
  return null;
});

export const archiveCustomerAction = action('customers.edit', z.object({ id: z.uuid() }), async ({ id }, user) => {
  await archiveCustomer(id, user);
  return null;
});

export const setWhatsappConsentAction = action(
  'customers.edit',
  z.object({ id: z.uuid(), consent: z.enum(['OPTED_IN', 'OPTED_OUT']) }),
  async ({ id, consent }, user) => {
    await setWhatsappConsentByStaff(id, consent, user);
    return null;
  },
);

export const setPhotoConsentAction = action('customers.edit', z.object({ id: z.uuid(), consent: z.boolean() }), async ({ id, consent }, user) => {
  await setPhotoConsent(id, consent, user);
  return null;
});

/** Erase a customer's personal data on request. Owner only, typed confirmation. */
export const eraseCustomerAction = action('customers.edit', z.object({ id: z.uuid(), confirm: z.string().max(20) }), async ({ id, confirm }, user) => {
  if (user.role !== 'OWNER') throw new ForbiddenError('Only the owner can erase a customer’s personal data.');
  if (confirm.trim().toUpperCase() !== 'ERASE') throw new UserError('Type ERASE to confirm.', { confirm: 'Type ERASE to confirm.' });
  return eraseCustomer(id, user);
});
