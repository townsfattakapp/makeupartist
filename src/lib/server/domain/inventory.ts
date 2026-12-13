import 'server-only';
import { many, one, tx } from '../db';
import { UserError } from '../errors';
import { audit } from '../security';
import type { SessionUser } from '../auth/session';
import { can } from '@/lib/permissions';
import { PRODUCT_CATEGORIES, type ExpenseCategory, type PaymentMethod, type ProductCategory } from '@/lib/constants';
import { addDays, formatDate, money, roundMoney, todayISO } from '@/lib/format';
import { MOVEMENT_KINDS, type MovementKind } from '@/app/admin/(app)/inventory/shared';

export { MOVEMENT_KINDS, type MovementKind };

// Stock model
// -----------
// `stock_movements` is the ledger. `products.quantity` is a running balance that is only ever
// changed inside the same transaction that inserts a movement, with the product row locked
// (SELECT … FOR UPDATE). Opening stock is itself a movement, so for every product:
//   quantity = Σ IN − Σ OUT + Σ ADJUST
// Product edits never touch quantity; a stock count is recorded as an ADJUST of the difference.

export const EXPIRY_WARNING_DAYS = 60;

export interface Product {
  id: string;
  name: string;
  brand: string | null;
  category: ProductCategory;
  unit: string;
  quantity: number;
  lowStockThreshold: number;
  purchasePrice: number | null;
  expiryDate: string | null;
  supplier: string | null;
  notes: string | null;
  isLow: boolean;
  expiry: 'EXPIRED' | 'SOON' | null;
  lastMovementAt: string | null;
  archived: boolean;
}

export interface StockMovement {
  id: string;
  type: 'IN' | 'OUT' | 'ADJUST';
  quantity: number;
  unitCost: number | null;
  bookingId: string | null;
  bookingReference: string | null;
  customerName: string | null;
  expenseId: string | null;
  note: string | null;
  createdByName: string | null;
  createdAt: string;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function mapProduct(r: any, today: string): Product {
  const expiry = r.expiry_date ? (r.expiry_date < today ? 'EXPIRED' : r.expiry_date <= addDays(today, EXPIRY_WARNING_DAYS) ? 'SOON' : null) : null;
  return {
    id: r.id,
    name: r.name,
    brand: r.brand,
    category: r.category,
    unit: r.unit,
    quantity: r.quantity,
    lowStockThreshold: r.low_stock_threshold,
    purchasePrice: r.purchase_price,
    expiryDate: r.expiry_date,
    supplier: r.supplier,
    notes: r.notes,
    isLow: r.quantity <= r.low_stock_threshold,
    expiry,
    lastMovementAt: r.last_movement_at ? new Date(r.last_movement_at).toISOString() : null,
    archived: !!r.deleted_at,
  };
}

const PRODUCT_SELECT = `
  SELECT p.*, (SELECT max(created_at) FROM stock_movements m WHERE m.product_id = p.id) AS last_movement_at
    FROM products p`;

export async function listProducts(f: { q?: string; category?: string; view?: 'low' | 'expiring' | 'archived' } = {}): Promise<Product[]> {
  const today = todayISO();
  const params: unknown[] = [];
  const add = (v: unknown) => {
    params.push(v);
    return `$${params.length}`;
  };
  const where = [f.view === 'archived' ? 'p.deleted_at IS NOT NULL' : 'p.deleted_at IS NULL'];
  if (f.category && f.category in PRODUCT_CATEGORIES) where.push(`p.category = ${add(f.category)}`);
  if (f.q?.trim()) {
    const like = add(`%${f.q.trim().toLowerCase()}%`);
    where.push(`(lower(p.name) LIKE ${like} OR lower(coalesce(p.brand,'')) LIKE ${like} OR lower(coalesce(p.supplier,'')) LIKE ${like})`);
  }
  if (f.view === 'low') where.push('p.quantity <= p.low_stock_threshold');
  if (f.view === 'expiring') where.push(`p.expiry_date IS NOT NULL AND p.expiry_date <= ${add(addDays(today, EXPIRY_WARNING_DAYS))}`);
  const rows = await many(
    `${PRODUCT_SELECT} WHERE ${where.join(' AND ')}
      ORDER BY (p.quantity <= p.low_stock_threshold) DESC, p.category, lower(p.name) LIMIT 1000`,
    params,
  );
  return rows.map((r) => mapProduct(r, today));
}

export async function getProduct(id: string): Promise<Product | null> {
  const r = await one(`${PRODUCT_SELECT} WHERE p.id = $1`, [id]);
  return r ? mapProduct(r, todayISO()) : null;
}

export async function inventorySummary(): Promise<{ products: number; lowStock: number; expiringSoon: number; expired: number; stockValue: number; unpriced: number }> {
  const today = todayISO();
  const r = await one(
    `SELECT count(*) AS products,
            count(*) FILTER (WHERE quantity <= low_stock_threshold) AS low_stock,
            count(*) FILTER (WHERE expiry_date IS NOT NULL AND expiry_date >= $1 AND expiry_date <= $2) AS expiring_soon,
            count(*) FILTER (WHERE expiry_date IS NOT NULL AND expiry_date < $1) AS expired,
            coalesce(sum(quantity * purchase_price) FILTER (WHERE quantity > 0), 0) AS stock_value,
            count(*) FILTER (WHERE purchase_price IS NULL AND quantity > 0) AS unpriced
       FROM products WHERE deleted_at IS NULL`,
    [today, addDays(today, EXPIRY_WARNING_DAYS)],
  );
  return {
    products: r?.products ?? 0,
    lowStock: r?.low_stock ?? 0,
    expiringSoon: r?.expiring_soon ?? 0,
    expired: r?.expired ?? 0,
    stockValue: roundMoney(r?.stock_value ?? 0),
    unpriced: r?.unpriced ?? 0,
  };
}

export interface ProductInput {
  name: string;
  brand: string | null;
  category: ProductCategory;
  unit: string;
  lowStockThreshold: number;
  purchasePrice: number | null;
  expiryDate: string | null;
  supplier: string | null;
  notes: string | null;
}

/** Create a product (with optional opening stock, recorded as a movement) or edit its details. */
export async function saveProduct(id: string | null, input: ProductInput, openingStock: number, user: SessionUser): Promise<string> {
  const values = [input.name, input.brand, input.category, input.unit, input.lowStockThreshold, input.purchasePrice, input.expiryDate, input.supplier, input.notes];
  if (id) {
    const row = await one<{ id: string }>(
      `UPDATE products SET name=$2, brand=$3, category=$4, unit=$5, low_stock_threshold=$6, purchase_price=$7, expiry_date=$8,
              supplier=$9, notes=$10, updated_at=now()
        WHERE id=$1 AND deleted_at IS NULL RETURNING id`,
      [id, ...values],
    );
    if (!row) throw new UserError('Product not found.');
    await audit(user, 'update', 'product', id, `Updated product ${input.name}`);
    return id;
  }
  return tx(async (client) => {
    const row = await one<{ id: string }>(
      `INSERT INTO products (name, brand, category, unit, low_stock_threshold, purchase_price, expiry_date, supplier, notes, quantity)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,0) RETURNING id`,
      values,
      client,
    );
    if (openingStock > 0) {
      await client.query(
        `INSERT INTO stock_movements (product_id, type, quantity, unit_cost, note, created_by) VALUES ($1,'IN',$2,$3,'Opening stock',$4)`,
        [row!.id, openingStock, input.purchasePrice, user.id],
      );
      await client.query(`UPDATE products SET quantity = quantity + $2 WHERE id = $1`, [row!.id, openingStock]);
    }
    await audit(user, 'create', 'product', row!.id, `Added product ${input.name}${openingStock > 0 ? ` with ${openingStock} ${input.unit}` : ''}`, null, client);
    return row!.id;
  });
}

export async function archiveProduct(id: string, user: SessionUser): Promise<void> {
  const row = await one<{ name: string }>(`UPDATE products SET deleted_at = now(), updated_at = now() WHERE id = $1 AND deleted_at IS NULL RETURNING name`, [id]);
  if (!row) throw new UserError('Product not found.');
  await audit(user, 'archive', 'product', id, `Archived product ${row.name}`);
}

export async function restoreProduct(id: string, user: SessionUser): Promise<void> {
  const row = await one<{ name: string }>(`UPDATE products SET deleted_at = NULL, updated_at = now() WHERE id = $1 RETURNING name`, [id]);
  if (!row) throw new UserError('Product not found.');
  await audit(user, 'restore', 'product', id, `Restored product ${row.name}`);
}

// ---- Movements -------------------------------------------------------------------


const EXPENSE_CATEGORY_FOR: Record<ProductCategory, ExpenseCategory> = {
  FOUNDATION: 'MAKEUP_PRODUCTS',
  CONCEALER: 'MAKEUP_PRODUCTS',
  LIPSTICK: 'MAKEUP_PRODUCTS',
  EYESHADOW: 'MAKEUP_PRODUCTS',
  SKINCARE: 'SKINCARE',
  BRUSHES: 'BRUSHES_TOOLS',
  TOOLS: 'BRUSHES_TOOLS',
  HAIR: 'COSMETICS',
  OTHER: 'COSMETICS',
};

export interface MovementInput {
  productId: string;
  kind: MovementKind;
  /** Amount moved; for COUNT, the counted total on the shelf. */
  quantity: number;
  unitCost?: number | null;
  bookingId?: string | null;
  note?: string | null;
  /** PURCHASE only: also record the purchase as a business expense (needs expenses.manage). */
  expense?: { date: string; paymentMethod: PaymentMethod | null } | null;
}

export async function recordMovement(input: MovementInput, user: SessionUser): Promise<{ quantity: number; expenseId: string | null }> {
  if (input.kind === 'COUNT' ? input.quantity < 0 : !(input.quantity > 0)) {
    throw new UserError(input.kind === 'COUNT' ? 'Enter the counted quantity.' : 'Enter a quantity greater than zero.', { quantity: 'Required' });
  }
  if (input.expense && input.kind !== 'PURCHASE') throw new UserError('Only purchases can be recorded as expenses.');
  if (input.expense && !can(user.role, 'expenses.manage')) throw new UserError('Your role cannot record expenses. Save the purchase without it.');
  if (input.expense && !(input.unitCost && input.unitCost > 0)) throw new UserError('Enter the cost per unit to record the purchase as an expense.', { unitCost: 'Required' });
  if (input.expense && input.expense.date > todayISO()) throw new UserError('The purchase date cannot be in the future.');

  return tx(async (client) => {
    const p = await one(`SELECT * FROM products WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, [input.productId], client);
    if (!p) throw new UserError('Product not found.');
    if (input.bookingId) {
      const b = await one(`SELECT id FROM bookings WHERE id = $1 AND deleted_at IS NULL`, [input.bookingId], client);
      if (!b) throw new UserError('Booking not found.');
    }

    let type: 'IN' | 'OUT' | 'ADJUST';
    let delta: number;
    let note = input.note?.trim() || null;
    switch (input.kind) {
      case 'PURCHASE':
        type = 'IN';
        delta = input.quantity;
        break;
      case 'USED':
      case 'WASTAGE':
        if (input.quantity > p.quantity) {
          throw new UserError(`Only ${p.quantity} ${p.unit} in stock. Record a stock count if the shelf has more.`, { quantity: 'More than in stock' });
        }
        type = 'OUT';
        delta = -input.quantity;
        if (input.kind === 'WASTAGE') note = note ? `Wastage: ${note}` : 'Wastage';
        break;
      case 'COUNT':
        delta = roundMoney(input.quantity - p.quantity);
        if (delta === 0) throw new UserError('The count matches the recorded stock. Nothing to change.');
        type = 'ADJUST';
        note = note ? `Stock count: ${note}` : 'Stock count';
        break;
    }

    let expenseId: string | null = null;
    if (input.expense) {
      const amount = roundMoney(input.quantity * (input.unitCost ?? 0));
      const e = await one<{ id: string }>(
        `INSERT INTO expenses (title, category, amount, expense_date, payment_method, vendor, notes, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [
          `${p.name}${p.brand ? ` (${p.brand})` : ''} × ${input.quantity} ${p.unit}`,
          EXPENSE_CATEGORY_FOR[p.category as ProductCategory] ?? 'MAKEUP_PRODUCTS',
          amount,
          input.expense.date,
          input.expense.paymentMethod,
          p.supplier,
          'Recorded from inventory purchase.',
          user.id,
        ],
        client,
      );
      expenseId = e!.id;
      await audit(user, 'create', 'expense', expenseId, `Recorded expense for stock purchase ${p.name} (${money(amount)})`, null, client);
    }

    await client.query(
      `INSERT INTO stock_movements (product_id, type, quantity, unit_cost, booking_id, expense_id, note, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [p.id, type, type === 'ADJUST' ? delta : Math.abs(delta), input.unitCost ?? null, input.bookingId ?? null, expenseId, note, user.id],
    );
    const updated = await one<{ quantity: number }>(
      `UPDATE products SET quantity = quantity + $2, purchase_price = COALESCE($3, purchase_price), updated_at = now() WHERE id = $1 RETURNING quantity`,
      [p.id, delta, input.kind === 'PURCHASE' && input.unitCost ? input.unitCost : null],
      client,
    );
    await audit(user, 'stock', 'product', p.id, `${MOVEMENT_KINDS[input.kind]}: ${p.name} ${delta > 0 ? '+' : ''}${delta} ${p.unit}`, null, client);
    return { quantity: updated!.quantity, expenseId };
  });
}

export async function listMovements(productId: string, limit = 100): Promise<StockMovement[]> {
  const rows = await many(
    `SELECT m.*, b.reference AS booking_reference, c.name AS customer_name, u.name AS created_by_name
       FROM stock_movements m
       LEFT JOIN bookings b ON b.id = m.booking_id
       LEFT JOIN customers c ON c.id = b.customer_id
       LEFT JOIN users u ON u.id = m.created_by
      WHERE m.product_id = $1 ORDER BY m.created_at DESC LIMIT $2`,
    [productId, limit],
  );
  return rows.map((r) => ({
    id: r.id,
    type: r.type,
    quantity: r.quantity,
    unitCost: r.unit_cost,
    bookingId: r.booking_id,
    bookingReference: r.booking_reference,
    customerName: r.customer_name,
    expenseId: r.expense_id,
    note: r.note,
    createdByName: r.created_by_name,
    createdAt: new Date(r.created_at).toISOString(),
  }));
}

/** Recent and upcoming bookings to pick from when logging product usage. */
export async function bookingsForUsage(): Promise<{ id: string; label: string }[]> {
  const today = todayISO();
  const rows = await many(
    `SELECT b.id, b.reference, b.event_date, c.name AS customer_name
       FROM bookings b JOIN customers c ON c.id = b.customer_id
      WHERE b.deleted_at IS NULL AND b.status <> 'CANCELLED' AND b.event_date BETWEEN $1 AND $2
      ORDER BY abs(b.event_date - $3::date), b.event_date DESC LIMIT 40`,
    [addDays(today, -21), addDays(today, 7), today],
  );
  return rows.map((r) => ({ id: r.id, label: `${formatDate(r.event_date)} · ${r.customer_name} · ${r.reference}` }));
}
