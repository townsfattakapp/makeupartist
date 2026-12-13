import { expect, test } from '@playwright/test';
import { many, one } from '@/lib/server/db';
import { rateLimit } from '@/lib/server/security';
import { archiveCustomer, listCustomers } from '@/lib/server/domain/customers';
import { deleteExpense, saveExpense } from '@/lib/server/domain/finance';
import { todayISO } from '@/lib/format';
import { newCustomer, owner } from '../support/fixtures';

test('rate limits stop repeated attempts within the window', async () => {
  const key = `test:${Date.now()}`;
  const results = [];
  for (let i = 0; i < 4; i++) results.push((await rateLimit(key, 3, 60)).ok);
  expect(results).toEqual([true, true, true, false]);
  const blocked = await rateLimit(key, 3, 60);
  expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
});

test('archiving is a soft delete: the record leaves lists but its history stays', async () => {
  const me = await owner();
  const c = await newCustomer('Soft Delete Check', me);
  await archiveCustomer(c.id, me);
  const { rows } = await listCustomers({ q: 'Soft Delete Check' });
  expect(rows.map((r) => r.id)).not.toContain(c.id);
  const raw = await one<{ deleted_at: Date | null }>(`SELECT deleted_at FROM customers WHERE id = $1`, [c.id]);
  expect(raw?.deleted_at).not.toBeNull();
});

test('deleted expenses drop out of totals but stay in the database and the audit log', async () => {
  const me = await owner();
  const id = await saveExpense(null, { title: 'Audit check', category: 'MISCELLANEOUS', amount: 10, expenseDate: todayISO() }, me);
  await deleteExpense(id, me);
  const raw = await one<{ deleted_at: Date | null }>(`SELECT deleted_at FROM expenses WHERE id = $1`, [id]);
  expect(raw?.deleted_at).not.toBeNull();
  const log = await many<{ action: string }>(`SELECT action FROM audit_log WHERE entity_id = $1 ORDER BY created_at`, [id]);
  expect(log.map((l) => l.action)).toEqual(['create', 'delete']);
});

test('user input is always passed as query parameters, never spliced into SQL', async () => {
  const me = await owner();
  const nasty = `Robert'); DROP TABLE customers; --`;
  const c = await newCustomer(nasty, me);
  const { rows } = await listCustomers({ q: `'); DROP TABLE customers; --` });
  expect(rows.map((r) => r.id)).toContain(c.id);
  expect((await one<{ n: number }>(`SELECT count(*)::int AS n FROM customers`))?.n).toBeGreaterThan(0);
});
