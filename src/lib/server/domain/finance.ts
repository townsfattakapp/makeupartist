import 'server-only';
import { exec, many, one, tx, type Queryable } from '../db';
import { UserError } from '../errors';
import { audit } from '../security';
import type { SessionUser } from '../auth/session';
import {
  PAYMENT_KINDS,
  type ExpenseCategory,
  type PaymentKind,
  type PaymentMethod,
  type RecurringFrequency,
} from '@/lib/constants';
import { addMonths, addDays, money, roundMoney, todayISO } from '@/lib/format';
import { nextReference } from './settings';
import { addActivity } from './activities';
import { enqueueClientMessage } from './outbox';

// ---------------------------------------------------------------------------
// Contract money (single source: v_contracts)
// ---------------------------------------------------------------------------

export interface ContractMoney {
  kind: 'BOOKING' | 'PROJECT';
  id: string;
  reference: string;
  customerId: string;
  value: number;
  received: number;
  balance: number;
  expenses: number;
  profit: number;
  isCommitted: boolean;
  isCancelled: boolean;
  paymentStatus: 'NO_CHARGE' | 'UNPAID' | 'PARTIAL' | 'PAID' | 'OVERPAID';
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export function paymentStatus(value: number, received: number): ContractMoney['paymentStatus'] {
  if (value <= 0 && received <= 0) return 'NO_CHARGE';
  if (received <= 0) return 'UNPAID';
  if (roundMoney(received) < roundMoney(value)) return 'PARTIAL';
  if (roundMoney(received) === roundMoney(value)) return 'PAID';
  return 'OVERPAID';
}

function mapContract(r: any): ContractMoney {
  return {
    kind: r.kind,
    id: r.id,
    reference: r.reference,
    customerId: r.customer_id,
    value: r.value,
    received: r.received,
    balance: roundMoney(r.value - r.received),
    expenses: r.direct_expenses,
    profit: roundMoney(r.received - r.direct_expenses),
    isCommitted: r.is_committed,
    isCancelled: r.is_cancelled,
    paymentStatus: paymentStatus(r.value, r.received),
  };
}

export async function getContractMoney(kind: 'BOOKING' | 'PROJECT', id: string): Promise<ContractMoney | null> {
  const r = await one(`SELECT * FROM v_contracts WHERE kind = $1 AND id = $2`, [kind, id]);
  return r ? mapContract(r) : null;
}

/** The contract a booking's money belongs to: the booking itself, or its project. */
export async function contractForBooking(bookingId: string): Promise<{ kind: 'BOOKING' | 'PROJECT'; id: string } | null> {
  const b = await one<{ project_id: string | null }>(`SELECT project_id FROM bookings WHERE id = $1`, [bookingId]);
  if (!b) return null;
  return b.project_id ? { kind: 'PROJECT', id: b.project_id } : { kind: 'BOOKING', id: bookingId };
}

// ---------------------------------------------------------------------------
// Payments
// ---------------------------------------------------------------------------

export interface Payment {
  id: string;
  receiptNumber: string;
  customerId: string;
  customerName: string;
  bookingId: string | null;
  bookingReference: string | null;
  projectId: string | null;
  projectReference: string | null;
  /** Academy course fee: the student's enrolment (no booking or project). */
  enrolmentId: string | null;
  contractTitle: string | null;
  kind: PaymentKind;
  amount: number;
  method: PaymentMethod;
  paidOn: string;
  transactionRef: string | null;
  notes: string | null;
  recordedByName: string | null;
  createdAt: string;
  voidedAt: string | null;
  voidReason: string | null;
}

const PAYMENT_SELECT = `
  SELECT pm.*, c.name AS customer_name, b.reference AS booking_reference, p.reference AS project_reference,
         COALESCE(p.title, b.title, af.course_title || COALESCE(' · ' || NULLIF(af.batch_label, ''), '')) AS contract_title,
         u.name AS recorded_by_name
    FROM payments pm
    JOIN customers c ON c.id = pm.customer_id
    LEFT JOIN bookings b ON b.id = pm.booking_id
    LEFT JOIN projects p ON p.id = pm.project_id
    LEFT JOIN v_academy_fees af ON af.id = pm.enrolment_id
    LEFT JOIN users u ON u.id = pm.recorded_by`;

function mapPayment(r: any): Payment {
  return {
    id: r.id,
    receiptNumber: r.receipt_number,
    customerId: r.customer_id,
    customerName: r.customer_name,
    bookingId: r.booking_id,
    bookingReference: r.booking_reference,
    projectId: r.project_id,
    projectReference: r.project_reference,
    enrolmentId: r.enrolment_id ?? null,
    contractTitle: r.contract_title,
    kind: r.kind,
    amount: r.amount,
    method: r.method,
    paidOn: r.paid_on,
    transactionRef: r.transaction_ref,
    notes: r.notes,
    recordedByName: r.recorded_by_name,
    createdAt: new Date(r.created_at).toISOString(),
    voidedAt: r.voided_at ? new Date(r.voided_at).toISOString() : null,
    voidReason: r.void_reason,
  };
}

export async function listPayments(f: {
  bookingId?: string;
  projectId?: string;
  customerId?: string;
  from?: string;
  to?: string;
  method?: string;
  kind?: string;
  /** Receipt number or transaction reference (partial match). */
  q?: string;
  includeVoided?: boolean;
  limit?: number;
}): Promise<Payment[]> {
  const params: unknown[] = [];
  const where = ['1=1'];
  const add = (v: unknown) => {
    params.push(v);
    return `$${params.length}`;
  };
  if (!f.includeVoided) where.push('pm.voided_at IS NULL');
  if (f.bookingId) where.push(`pm.booking_id = ${add(f.bookingId)}`);
  if (f.projectId) where.push(`pm.project_id = ${add(f.projectId)}`);
  if (f.customerId) where.push(`pm.customer_id = ${add(f.customerId)}`);
  if (f.from) where.push(`pm.paid_on >= ${add(f.from)}`);
  if (f.to) where.push(`pm.paid_on <= ${add(f.to)}`);
  if (f.method) where.push(`pm.method = ${add(f.method)}`);
  if (f.kind) where.push(`pm.kind = ${add(f.kind)}`);
  if (f.q?.trim()) {
    const like = add(`%${f.q.trim().toLowerCase()}%`);
    where.push(`(lower(pm.receipt_number) LIKE ${like} OR lower(COALESCE(pm.transaction_ref, '')) LIKE ${like})`);
  }
  const rows = await many(`${PAYMENT_SELECT} WHERE ${where.join(' AND ')} ORDER BY pm.paid_on DESC, pm.created_at DESC LIMIT ${add(f.limit ?? 500)}`, params);
  return rows.map(mapPayment);
}

export async function getPayment(id: string): Promise<Payment | null> {
  const r = await one(`${PAYMENT_SELECT} WHERE pm.id = $1`, [id]);
  return r ? mapPayment(r) : null;
}

export interface PaymentInput {
  bookingId?: string | null;
  projectId?: string | null;
  kind: PaymentKind;
  amount: number;
  method: PaymentMethod;
  paidOn: string;
  transactionRef?: string | null;
  notes?: string | null;
}

export async function recordPayment(input: PaymentInput, user: SessionUser): Promise<{ id: string; receiptNumber: string }> {
  return tx((client) => recordPaymentInTx(input, user, client));
}

/**
 * recordPayment inside a transaction the caller already holds (e.g. a refund recorded while
 * cancelling a booking, so both happen or neither does).
 */
export async function recordPaymentInTx(input: PaymentInput, user: SessionUser, client: Queryable): Promise<{ id: string; receiptNumber: string }> {
  if (!(input.amount > 0)) throw new UserError('Enter an amount greater than zero.');
  if (input.paidOn > todayISO()) throw new UserError('The payment date cannot be in the future.');
  {
    // Resolve which contract the money belongs to. Payments for project sessions go on the project.
    const bookingId = input.bookingId ?? null;
    let projectId = input.projectId ?? null;
    let customerId: string;
    if (bookingId) {
      const b = await one<{ customer_id: string; project_id: string | null; status: string }>(
        `SELECT customer_id, project_id, status FROM bookings WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
        [bookingId],
        client,
      );
      if (!b) throw new UserError('Booking not found.');
      customerId = b.customer_id;
      projectId = b.project_id;
    } else if (projectId) {
      const p = await one<{ customer_id: string }>(`SELECT customer_id FROM projects WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, [projectId], client);
      if (!p) throw new UserError('Project not found.');
      customerId = p.customer_id;
    } else {
      throw new UserError('A payment must belong to a booking or a project.');
    }

    const contract = projectId
      ? await one(`SELECT * FROM v_contracts WHERE kind = 'PROJECT' AND id = $1`, [projectId], client)
      : await one(`SELECT * FROM v_contracts WHERE kind = 'BOOKING' AND id = $1`, [bookingId], client);
    if (input.kind === 'REFUND' && roundMoney(input.amount) > roundMoney(contract?.received ?? 0)) {
      throw new UserError(`A refund cannot exceed the amount received (${money(contract?.received ?? 0)}).`);
    }

    const receiptNumber = await nextReference('R', client);
    const row = await one<{ id: string }>(
      `INSERT INTO payments (receipt_number, customer_id, booking_id, project_id, kind, amount, method, paid_on, transaction_ref, notes, recorded_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
      [receiptNumber, customerId, bookingId, projectId, input.kind, roundMoney(input.amount), input.method, input.paidOn, input.transactionRef ?? null, input.notes ?? null, user.id],
      client,
    );
    await addActivity(
      'PAYMENT',
      `${PAYMENT_KINDS[input.kind]} of ${money(input.amount)} recorded (${receiptNumber}).`,
      { bookingId, projectId, customerId },
      user,
      client,
      { paymentId: row!.id, amount: input.amount, kind: input.kind },
    );
    // Close any payment reminders once the balance is settled.
    const after = projectId
      ? await one(`SELECT value, received FROM v_contracts WHERE kind = 'PROJECT' AND id = $1`, [projectId], client)
      : await one(`SELECT value, received FROM v_contracts WHERE kind = 'BOOKING' AND id = $1`, [bookingId], client);
    if (after && roundMoney(after.value - after.received) <= 0) {
      await client.query(
        `UPDATE tasks SET status = 'DONE', completed_at = now() WHERE status = 'OPEN' AND type = 'PAYMENT_REMINDER'
            AND ((booking_id IS NOT NULL AND booking_id = $1) OR (project_id IS NOT NULL AND project_id = $2))`,
        [bookingId, projectId],
      );
    }
    // A refund that settles what was owed back closes the "Refund …" task created on cancellation.
    if (input.kind === 'REFUND' && after && roundMoney(after.received - after.value) <= 0) {
      await client.query(
        `UPDATE tasks SET status = 'DONE', completed_at = now() WHERE status = 'OPEN' AND type = 'OTHER' AND title LIKE 'Refund %'
            AND ((booking_id IS NOT NULL AND booking_id = $1) OR (project_id IS NOT NULL AND project_id = $2))`,
        [bookingId, projectId],
      );
    }
    await audit(user, 'create', 'payment', row!.id, `Recorded ${input.kind} ${money(input.amount)} (${receiptNumber})`, null, client);
    if (input.kind !== 'REFUND') {
      await enqueueClientMessage(
        { event: 'PAYMENT_RECEIVED', dedupeKey: `PAYMENT_RECEIVED:${row!.id}`, links: { paymentId: row!.id, bookingId, projectId, customerId } },
        client,
      );
    }
    return { id: row!.id, receiptNumber };
  }
}

export async function voidPayment(id: string, reason: string, user: SessionUser): Promise<void> {
  await tx(async (client) => {
    const p = await one(`SELECT * FROM payments WHERE id = $1 FOR UPDATE`, [id], client);
    if (!p) throw new UserError('Payment not found.');
    if (p.voided_at) throw new UserError('This payment is already void.');
    if (p.kind !== 'REFUND') {
      // A refund returns money that was received. Voiding a receipt must not leave more refunded
      // than received on the booking, project or course fee: void the refund first.
      const scope = p.project_id
        ? { sql: 'project_id = $1', id: p.project_id }
        : p.booking_id
          ? { sql: 'booking_id = $1 AND project_id IS NULL', id: p.booking_id }
          : { sql: 'enrolment_id = $1', id: p.enrolment_id };
      // Lock the contract's payments so two voids cannot both pass this check.
      const rows = await many<{ id: string; kind: string; amount: number }>(
        `SELECT id, kind, amount FROM payments WHERE ${scope.sql} AND voided_at IS NULL FOR UPDATE`,
        [scope.id],
        client,
      );
      const receivedAfter = roundMoney(rows.filter((r) => r.id !== id).reduce((sum, r) => sum + (r.kind === 'REFUND' ? -r.amount : r.amount), 0));
      if (receivedAfter < 0) {
        const refunded = roundMoney(rows.filter((r) => r.kind === 'REFUND').reduce((sum, r) => sum + r.amount, 0));
        throw new UserError(
          `Voiding ${p.receipt_number} would leave ${money(refunded)} refunded but only ${money(refunded + receivedAfter)} received. Void the refund first, then this payment.`,
        );
      }
    }
    await client.query(`UPDATE payments SET voided_at = now(), void_reason = $2 WHERE id = $1`, [id, reason]);
    await addActivity('PAYMENT', `Payment ${p.receipt_number} (${money(p.amount)}) voided. Reason: ${reason}`, { bookingId: p.booking_id, projectId: p.project_id, customerId: p.customer_id }, user, client);
    await audit(user, 'void', 'payment', id, `Voided ${p.receipt_number}: ${reason}`, null, client);
  });
}

// ---------------------------------------------------------------------------
// Expenses
// ---------------------------------------------------------------------------

export interface Expense {
  id: string;
  title: string;
  category: ExpenseCategory;
  amount: number;
  expenseDate: string;
  paymentMethod: PaymentMethod | null;
  vendor: string | null;
  bookingId: string | null;
  bookingReference: string | null;
  projectId: string | null;
  projectReference: string | null;
  teamMemberId: string | null;
  teamMemberName: string | null;
  receiptFileId: string | null;
  recurringExpenseId: string | null;
  notes: string | null;
  createdAt: string;
}

const EXPENSE_SELECT = `
  SELECT e.*, b.reference AS booking_reference, p.reference AS project_reference, t.name AS team_member_name
    FROM expenses e
    LEFT JOIN bookings b ON b.id = e.booking_id
    LEFT JOIN projects p ON p.id = e.project_id
    LEFT JOIN team_members t ON t.id = e.team_member_id`;

function mapExpense(r: any): Expense {
  return {
    id: r.id,
    title: r.title,
    category: r.category,
    amount: r.amount,
    expenseDate: r.expense_date,
    paymentMethod: r.payment_method,
    vendor: r.vendor,
    bookingId: r.booking_id,
    bookingReference: r.booking_reference,
    projectId: r.project_id,
    projectReference: r.project_reference,
    teamMemberId: r.team_member_id,
    teamMemberName: r.team_member_name,
    receiptFileId: r.receipt_file_id,
    recurringExpenseId: r.recurring_expense_id,
    notes: r.notes,
    createdAt: new Date(r.created_at).toISOString(),
  };
}

export async function listExpenses(f: {
  from?: string;
  to?: string;
  category?: string;
  q?: string;
  bookingId?: string;
  projectId?: string;
  teamMemberId?: string;
  limit?: number;
}): Promise<Expense[]> {
  const params: unknown[] = [];
  const where = ['e.deleted_at IS NULL'];
  const add = (v: unknown) => {
    params.push(v);
    return `$${params.length}`;
  };
  if (f.from) where.push(`e.expense_date >= ${add(f.from)}`);
  if (f.to) where.push(`e.expense_date <= ${add(f.to)}`);
  if (f.category) where.push(`e.category = ${add(f.category)}`);
  if (f.bookingId) where.push(`e.booking_id = ${add(f.bookingId)}`);
  if (f.projectId) {
    const p = add(f.projectId);
    where.push(`(e.project_id = ${p} OR e.booking_id IN (SELECT id FROM bookings WHERE project_id = ${p}))`);
  }
  if (f.teamMemberId) where.push(`e.team_member_id = ${add(f.teamMemberId)}`);
  if (f.q?.trim()) {
    const like = add(`%${f.q.trim().toLowerCase()}%`);
    where.push(`(lower(e.title) LIKE ${like} OR lower(coalesce(e.vendor,'')) LIKE ${like})`);
  }
  const rows = await many(`${EXPENSE_SELECT} WHERE ${where.join(' AND ')} ORDER BY e.expense_date DESC, e.created_at DESC LIMIT ${add(f.limit ?? 500)}`, params);
  return rows.map(mapExpense);
}

export interface ExpenseInput {
  title: string;
  category: ExpenseCategory;
  amount: number;
  expenseDate: string;
  paymentMethod?: PaymentMethod | null;
  vendor?: string | null;
  bookingId?: string | null;
  projectId?: string | null;
  teamMemberId?: string | null;
  receiptFileId?: string | null;
  notes?: string | null;
}

export async function saveExpense(id: string | null, input: ExpenseInput, user: SessionUser, recurringId?: string): Promise<string> {
  if (!(input.amount > 0)) throw new UserError('Enter an amount greater than zero.');
  const values = [
    input.title, input.category, roundMoney(input.amount), input.expenseDate, input.paymentMethod ?? null, input.vendor ?? null,
    input.bookingId ?? null, input.projectId ?? null, input.teamMemberId ?? null, input.receiptFileId ?? null, input.notes ?? null,
  ];
  if (id) {
    const n = await exec(
      `UPDATE expenses SET title=$2, category=$3, amount=$4, expense_date=$5, payment_method=$6, vendor=$7, booking_id=$8,
              project_id=$9, team_member_id=$10, receipt_file_id=COALESCE($11, receipt_file_id), notes=$12, updated_at=now()
        WHERE id=$1 AND deleted_at IS NULL`,
      [id, ...values],
    );
    if (!n) throw new UserError('Expense not found.');
    await audit(user, 'update', 'expense', id, `Updated expense ${input.title} (${money(input.amount)})`);
    return id;
  }
  const row = await one<{ id: string }>(
    `INSERT INTO expenses (title, category, amount, expense_date, payment_method, vendor, booking_id, project_id, team_member_id,
                           receipt_file_id, notes, recurring_expense_id, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
    [...values, recurringId ?? null, user.id],
  );
  await audit(user, 'create', 'expense', row!.id, `Recorded expense ${input.title} (${money(input.amount)})`);
  return row!.id;
}

export async function deleteExpense(id: string, user: SessionUser): Promise<void> {
  await exec(`UPDATE expenses SET deleted_at = now() WHERE id = $1`, [id]);
  await audit(user, 'delete', 'expense', id, 'Deleted expense');
}

// ---- Recurring expenses -----------------------------------------------------

export interface RecurringExpense {
  id: string;
  title: string;
  category: ExpenseCategory;
  amount: number;
  paymentMethod: PaymentMethod | null;
  vendor: string | null;
  frequency: RecurringFrequency;
  nextDueDate: string;
  isActive: boolean;
  notes: string | null;
}

function mapRecurring(r: any): RecurringExpense {
  return {
    id: r.id,
    title: r.title,
    category: r.category,
    amount: r.amount,
    paymentMethod: r.payment_method,
    vendor: r.vendor,
    frequency: r.frequency,
    nextDueDate: r.next_due_date,
    isActive: r.is_active,
    notes: r.notes,
  };
}

export async function listRecurring(): Promise<RecurringExpense[]> {
  return (await many(`SELECT * FROM recurring_expenses ORDER BY is_active DESC, next_due_date`)).map(mapRecurring);
}

export async function saveRecurring(id: string | null, input: Omit<RecurringExpense, 'id'>, user: SessionUser): Promise<void> {
  const values = [input.title, input.category, roundMoney(input.amount), input.paymentMethod ?? null, input.vendor ?? null, input.frequency, input.nextDueDate, input.isActive, input.notes ?? null];
  if (id) {
    await exec(
      `UPDATE recurring_expenses SET title=$2, category=$3, amount=$4, payment_method=$5, vendor=$6, frequency=$7, next_due_date=$8, is_active=$9, notes=$10 WHERE id=$1`,
      [id, ...values],
    );
  } else {
    await exec(
      `INSERT INTO recurring_expenses (title, category, amount, payment_method, vendor, frequency, next_due_date, is_active, notes) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      values,
    );
  }
  await audit(user, id ? 'update' : 'create', 'recurring_expense', id, `Saved recurring expense ${input.title}`);
}

export function advanceDueDate(date: string, frequency: RecurringFrequency): string {
  switch (frequency) {
    case 'WEEKLY':
      return addDays(date, 7);
    case 'MONTHLY':
      return addMonths(date, 1);
    case 'QUARTERLY':
      return addMonths(date, 3);
    case 'YEARLY':
      return addMonths(date, 12);
  }
}

/** Record the current occurrence as an expense and move the due date forward. */
export async function recordRecurringOccurrence(id: string, user: SessionUser): Promise<void> {
  await tx(async (client) => {
    const r = await one(`SELECT * FROM recurring_expenses WHERE id = $1 FOR UPDATE`, [id], client);
    if (!r) throw new UserError('Recurring expense not found.');
    if (!r.is_active) throw new UserError('This recurring expense is paused. Resume it before recording a payment.');
    await client.query(
      `INSERT INTO expenses (title, category, amount, expense_date, payment_method, vendor, recurring_expense_id, notes, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [r.title, r.category, r.amount, r.next_due_date > todayISO() ? todayISO() : r.next_due_date, r.payment_method, r.vendor, id, r.notes, user.id],
    );
    await client.query(`UPDATE recurring_expenses SET next_due_date = $2 WHERE id = $1`, [id, advanceDueDate(r.next_due_date, r.frequency)]);
    await audit(user, 'create', 'expense', null, `Recorded recurring expense ${r.title} (${money(r.amount)})`, null, client);
  });
}

// ---- Receivables -------------------------------------------------------------

/** Why money is owed: a confirmed booking or project's balance, the unpaid part of a decided cancellation charge, or a course fee. */
export type ReceivableReason = 'BALANCE' | 'CANCELLATION_CHARGE' | 'ACADEMY_FEE';

export interface Receivable {
  kind: 'BOOKING' | 'PROJECT' | 'ENROLMENT';
  reason: ReceivableReason;
  id: string;
  reference: string;
  title: string;
  customerId: string;
  customerName: string;
  customerPhone: string | null;
  startDate: string | null;
  endDate: string | null;
  value: number;
  received: number;
  balance: number;
  status: string;
}

/**
 * Everything still to collect (v_receivables): balances on confirmed bookings and projects, the
 * unpaid part of decided cancellation charges, and course fees due from current students.
 * Soonest date first.
 */
export async function listReceivables(limit = 200): Promise<Receivable[]> {
  const rows = await many(
    `SELECT r.*, c.name AS customer_name, c.phone AS customer_phone
       FROM v_receivables r JOIN customers c ON c.id = r.customer_id
      WHERE r.value - r.received > 0
      ORDER BY r.start_date NULLS LAST, r.reference LIMIT $1`,
    [limit],
  );
  return rows.map((r) => ({
    kind: r.kind,
    reason: r.reason,
    id: r.id,
    reference: r.reference,
    title: r.title,
    customerId: r.customer_id,
    customerName: r.customer_name,
    customerPhone: r.customer_phone,
    startDate: r.start_date,
    endDate: r.end_date,
    value: r.value,
    received: r.received,
    balance: roundMoney(r.value - r.received),
    status: r.status,
  }));
}

/**
 * Where the client has paid more than they owe: cancelled bookings and projects whose
 * cancellation charge is less than what was paid, contracts reduced after payment, and current
 * students who paid more than their agreed course fee.
 */
export async function listRefundsDue(limit = 200): Promise<(Receivable & { refundDue: number; isCancelled: boolean })[]> {
  const rows = await many(
    `SELECT * FROM (
       SELECT vc.kind, vc.id, vc.reference, vc.title, vc.customer_id, vc.start_date, vc.end_date, vc.status, vc.value, vc.received,
              vc.is_cancelled, CASE WHEN vc.is_committed THEN 'BALANCE' ELSE 'CANCELLATION_CHARGE' END AS reason
         FROM v_contracts vc
        WHERE vc.received - vc.value > 0
       UNION ALL
       SELECT 'ENROLMENT', f.id, COALESCE(f.application_reference, ''), f.course_title || COALESCE(' · ' || NULLIF(f.batch_label, ''), ''),
              f.customer_id, f.start_date, f.end_date, f.status, f.value, f.received, false, 'ACADEMY_FEE'
         FROM v_academy_fees f
        WHERE f.is_current AND f.value IS NOT NULL AND f.received - f.value > 0
     ) x
     JOIN LATERAL (SELECT c.name AS customer_name, c.phone AS customer_phone FROM customers c WHERE c.id = x.customer_id) c ON true
     ORDER BY x.is_cancelled DESC, x.start_date NULLS LAST LIMIT $1`,
    [limit],
  );
  return rows.map((r) => ({
    kind: r.kind,
    reason: r.reason,
    id: r.id,
    reference: r.reference,
    title: r.title,
    customerId: r.customer_id,
    customerName: r.customer_name,
    customerPhone: r.customer_phone,
    startDate: r.start_date,
    endDate: r.end_date,
    value: r.value,
    received: r.received,
    balance: roundMoney(r.value - r.received),
    status: r.status,
    refundDue: roundMoney(r.received - r.value),
    isCancelled: r.is_cancelled,
  }));
}

// ---- Receipts & contract search ------------------------------------------------

export interface ReceiptDetails {
  payment: Payment;
  contract: { kind: 'BOOKING' | 'PROJECT'; id: string; reference: string; title: string; value: number; startDate: string | null } | null;
  /** Net received on the contract up to and including this payment (voided payments excluded). */
  receivedToDate: number;
  /** Contract value minus receivedToDate; negative means overpaid. */
  balanceAfter: number;
  customer: { name: string; phone: string | null; email: string | null; address: string | null; city: string | null };
}

export async function receiptDetails(paymentId: string): Promise<ReceiptDetails | null> {
  const payment = await getPayment(paymentId);
  if (!payment) return null;
  const kind = payment.projectId ? 'PROJECT' : 'BOOKING';
  const contractId = payment.projectId ?? payment.bookingId!;
  const r = await one(
    `SELECT vc.kind, vc.id, vc.reference, vc.title, vc.value, vc.start_date,
            c.name, c.phone, c.email, c.address, c.city,
            (SELECT COALESCE(SUM(n.net_amount), 0) FROM v_payment_net n
              WHERE (CASE WHEN vc.kind = 'PROJECT' THEN n.project_id = vc.id ELSE n.booking_id = vc.id AND n.project_id IS NULL END)
                AND (n.paid_on, n.created_at) <= (pm.paid_on, pm.created_at)) AS received_to_date
       FROM payments pm
       JOIN customers c ON c.id = pm.customer_id
       LEFT JOIN v_contracts vc ON vc.kind = $2 AND vc.id = $3
      WHERE pm.id = $1`,
    [paymentId, kind, contractId],
  );
  if (!r) return null;
  return {
    payment,
    contract: r.id ? { kind: r.kind, id: r.id, reference: r.reference, title: r.title, value: r.value, startDate: r.start_date } : null,
    receivedToDate: r.received_to_date,
    balanceAfter: roundMoney((r.value ?? 0) - r.received_to_date),
    customer: { name: r.name, phone: r.phone, email: r.email, address: r.address, city: r.city },
  };
}

export interface ContractOption {
  kind: 'BOOKING' | 'PROJECT';
  id: string;
  reference: string;
  title: string;
  customerName: string;
  customerPhone: string | null;
  startDate: string | null;
  status: string;
  value: number;
  received: number;
  balance: number;
}

/**
 * Bookings and projects to attach a payment or expense to. With no query: contracts with a
 * balance due, soonest event first. Cancelled contracts only appear when searched for.
 */
export async function searchContracts(q: string, limit = 12): Promise<ContractOption[]> {
  const term = q.trim().toLowerCase();
  const digits = q.replace(/\D/g, '');
  const rows = term
    ? await many(
        `SELECT vc.*, c.name AS customer_name, c.phone AS customer_phone
           FROM v_contracts vc JOIN customers c ON c.id = vc.customer_id
          WHERE lower(vc.reference) LIKE $1 OR lower(vc.title) LIKE $1 OR lower(c.name) LIKE $1
             OR ($2 <> '' AND length($2) >= 4 AND c.phone_normalized LIKE '%' || $2 || '%')
          ORDER BY vc.is_cancelled, (vc.value - vc.received > 0) DESC, vc.start_date DESC NULLS LAST
          LIMIT $3`,
        [`%${term}%`, digits, limit],
      )
    : await many(
        `SELECT vc.*, c.name AS customer_name, c.phone AS customer_phone
           FROM v_contracts vc JOIN customers c ON c.id = vc.customer_id
          WHERE NOT vc.is_cancelled AND vc.value - vc.received > 0
          ORDER BY vc.is_committed DESC, vc.start_date NULLS LAST
          LIMIT $1`,
        [limit],
      );
  return rows.map((r) => ({
    kind: r.kind,
    id: r.id,
    reference: r.reference,
    title: r.title,
    customerName: r.customer_name,
    customerPhone: r.customer_phone,
    startDate: r.start_date,
    status: r.status,
    value: r.value,
    received: r.received,
    balance: roundMoney(r.value - r.received),
  }));
}

/** Contract summaries for the given booking/project ids (used to show existing links in forms). */
export async function contractsByIds(ids: string[]): Promise<Map<string, ContractOption>> {
  const out = new Map<string, ContractOption>();
  if (ids.length === 0) return out;
  const rows = await many(
    `SELECT vc.*, c.name AS customer_name, c.phone AS customer_phone
       FROM v_contracts vc JOIN customers c ON c.id = vc.customer_id
      WHERE vc.id = ANY($1::uuid[])`,
    [ids],
  );
  for (const r of rows) {
    out.set(r.id, {
      kind: r.kind,
      id: r.id,
      reference: r.reference,
      title: r.title,
      customerName: r.customer_name,
      customerPhone: r.customer_phone,
      startDate: r.start_date,
      status: r.status,
      value: r.value,
      received: r.received,
      balance: roundMoney(r.value - r.received),
    });
  }
  return out;
}
