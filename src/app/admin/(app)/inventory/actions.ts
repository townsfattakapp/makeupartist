'use server';

import { z } from 'zod';
import { action } from '@/lib/server/auth/guard';
import { archiveProduct, recordMovement, restoreProduct, saveProduct } from '@/lib/server/domain/inventory';
import { MOVEMENT_KINDS } from './shared';
import { roundMoney, todayISO } from '@/lib/format';
import { PAYMENT_METHODS, PRODUCT_CATEGORIES } from '@/lib/constants';
import { bool, optDate, optMoney, optStr, optUuid, reqStr } from '@/lib/server/validation';

const keys = <T extends Record<string, string>>(o: T) => Object.keys(o) as [keyof T & string, ...(keyof T & string)[]];
const qty = (label: string, allowZero = true) =>
  z.preprocess(
    (v) => (v === '' || v === null || v === undefined ? undefined : typeof v === 'string' ? Number(v.replace(/,/g, '')) : v),
    z
      .number({ error: `${label} is required.` })
      .min(allowZero ? 0 : 0.01, allowZero ? `${label} cannot be negative.` : `${label} must be more than zero.`)
      .max(1_000_000, `${label} is too large.`)
      .transform(roundMoney),
  );

const productSchema = z.object({
  id: optUuid.optional(),
  name: reqStr('Product name', 200),
  brand: optStr(120),
  category: z.enum(keys(PRODUCT_CATEGORIES), { error: 'Choose a category.' }),
  unit: z.preprocess((v) => (typeof v === 'string' && v.trim() ? v.trim() : 'pcs'), z.string().max(20, 'Unit is too long.')),
  lowStockThreshold: qty('Low-stock level'),
  purchasePrice: optMoney,
  expiryDate: optDate,
  supplier: optStr(200),
  notes: optStr(2000),
  openingStock: z.preprocess((v) => (v === '' || v === undefined || v === null ? 0 : v), qty('Opening stock')),
});

export const saveProductAction = action('inventory.manage', productSchema, async ({ id, openingStock, ...input }, user) => ({
  id: await saveProduct(id ?? null, input, id ? 0 : openingStock, user),
}));

export const archiveProductAction = action('inventory.manage', z.object({ id: z.uuid() }), async ({ id }, user) => {
  await archiveProduct(id, user);
  return null;
});

export const restoreProductAction = action('inventory.manage', z.object({ id: z.uuid() }), async ({ id }, user) => {
  await restoreProduct(id, user);
  return null;
});

export const recordMovementAction = action(
  'inventory.manage',
  z
    .object({
      productId: z.uuid(),
      kind: z.enum(keys(MOVEMENT_KINDS), { error: 'Choose what happened.' }),
      quantity: qty('Quantity'),
      unitCost: optMoney.optional(),
      bookingId: optUuid.optional(),
      note: optStr(500),
      recordExpense: bool.optional(),
      expenseDate: optDate.optional(),
      paymentMethod: z.preprocess((v) => (v === '' ? null : v), z.enum(keys(PAYMENT_METHODS)).nullable().optional()),
    }),
  async (v, user) =>
    recordMovement(
      {
        productId: v.productId,
        kind: v.kind,
        quantity: v.quantity,
        unitCost: v.kind === 'PURCHASE' ? v.unitCost ?? null : null,
        bookingId: v.kind === 'USED' ? v.bookingId ?? null : null,
        note: v.note,
        expense: v.kind === 'PURCHASE' && v.recordExpense ? { date: v.expenseDate ?? todayISO(), paymentMethod: v.paymentMethod ?? null } : null,
      },
      user,
    ),
);
