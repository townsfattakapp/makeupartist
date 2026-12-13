import 'server-only';
import { many, one } from '../db';
import { addDays, addMonths, formatDate, todayISO } from '@/lib/format';
import { EXPENSE_CATEGORIES, LEAD_SOURCE_LABELS, PROJECT_TYPES, type ExpenseCategory, type LeadSource, type ProjectType } from '@/lib/constants';

// Every money figure here is summed in SQL from the single definitions in
// migrations/003_finance_views.sql:
//   booked value  = v_contracts.value of committed contracts whose (first) event falls in the period
//   cash received = v_payment_net.net_amount by paid_on (refunds negative, voided excluded)
//   expenses      = expenses.amount by expense_date (soft-deleted excluded)
//   still owed    = v_receivables (migrations/010_receivables.sql): confirmed contracts' balances,
//                   unpaid decided cancellation charges and course fees due from current students
// Booked value and cash received are never added to each other. Course fees are cash received
// and can be owed, but they are never booked value: v_contracts holds bookings and projects only.

// ---------------------------------------------------------------------------
// Periods
// ---------------------------------------------------------------------------

export const PERIOD_OPTIONS = [
  { value: 'this_month', label: 'This month' },
  { value: 'last_month', label: 'Last month' },
  { value: 'this_quarter', label: 'This quarter' },
  { value: 'this_fy', label: 'This financial year' },
  { value: 'last_fy', label: 'Last financial year' },
  { value: 'custom', label: 'Custom range' },
] as const;
export type PeriodKey = (typeof PERIOD_OPTIONS)[number]['value'];

export interface Period {
  key: PeriodKey;
  from: string;
  to: string;
  label: string;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const monthStart = (iso: string) => `${iso.slice(0, 7)}-01`;
const monthEnd = (iso: string) => addDays(addMonths(monthStart(iso), 1), -1);

/** Indian financial year (1 April – 31 March) containing `iso`. */
export function financialYear(iso: string): { from: string; to: string; label: string } {
  const y = Number(iso.slice(0, 4));
  const start = Number(iso.slice(5, 7)) >= 4 ? y : y - 1;
  return { from: `${start}-04-01`, to: `${start + 1}-03-31`, label: `FY ${start}–${String(start + 1).slice(2)}` };
}

/** Resolve ?period=…&from=…&to=… into concrete studio-local dates. Invalid input falls back to this month. */
export function resolvePeriod(sp: { period?: string; from?: string; to?: string }, today = todayISO()): Period {
  const key = (PERIOD_OPTIONS.some((o) => o.value === sp.period) ? sp.period : 'this_month') as PeriodKey;
  switch (key) {
    case 'last_month': {
      const from = monthStart(addMonths(monthStart(today), -1));
      return { key, from, to: monthEnd(from), label: formatMonth(from) };
    }
    case 'this_quarter': {
      const m = Number(today.slice(5, 7));
      const qStartMonth = Math.floor((m - 1) / 3) * 3 + 1;
      const from = `${today.slice(0, 4)}-${String(qStartMonth).padStart(2, '0')}-01`;
      return { key, from, to: monthEnd(addMonths(from, 2)), label: `${formatMonth(from)} – ${formatMonth(addMonths(from, 2))}` };
    }
    case 'this_fy': {
      const fy = financialYear(today);
      return { key, ...fy };
    }
    case 'last_fy': {
      const fy = financialYear(addMonths(financialYear(today).from, -1));
      return { key, ...fy };
    }
    case 'custom': {
      let from = sp.from && ISO.test(sp.from) ? sp.from : monthStart(today);
      let to = sp.to && ISO.test(sp.to) ? sp.to : today;
      if (from > to) [from, to] = [to, from];
      // Keep reports bounded (10 years) so a typo cannot request a century of months.
      if (to > addMonths(from, 120)) to = addMonths(from, 120);
      return { key, from, to, label: `${formatDate(from)} – ${formatDate(to)}` };
    }
    default: {
      const from = monthStart(today);
      return { key: 'this_month', from, to: monthEnd(from), label: formatMonth(from) };
    }
  }
}

function formatMonth(iso: string) {
  return new Intl.DateTimeFormat('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`));
}

// ---------------------------------------------------------------------------
// Finance overview
// ---------------------------------------------------------------------------

export interface FinanceSummary {
  bookedValue: number;
  bookedCount: number;
  cashIn: number; // net of refunds
  grossIn: number;
  refunds: number;
  paymentCount: number;
  expenses: number;
  expenseCount: number;
  net: number; // cash received − expenses
  outstanding: number; // everything still owed today (v_receivables), any date
  outstandingCount: number;
  overpaid: number;
}

export async function financeSummary(from: string, to: string): Promise<FinanceSummary> {
  const r = await one(
    `WITH c AS (
       SELECT COALESCE(SUM(value), 0) AS booked, count(*) AS booked_count
         FROM v_contracts WHERE is_committed AND start_date BETWEEN $1 AND $2),
     p AS (
       SELECT COALESCE(SUM(net_amount), 0) AS cash_in,
              COALESCE(SUM(amount) FILTER (WHERE kind <> 'REFUND'), 0) AS gross_in,
              COALESCE(SUM(amount) FILTER (WHERE kind = 'REFUND'), 0) AS refunds,
              count(*) AS payment_count
         FROM v_payment_net WHERE paid_on BETWEEN $1 AND $2),
     e AS (
       SELECT COALESCE(SUM(amount), 0) AS expenses, count(*) AS expense_count
         FROM expenses WHERE deleted_at IS NULL AND expense_date BETWEEN $1 AND $2),
     o AS (
       SELECT COALESCE(SUM(value - received), 0) AS outstanding, count(*) AS outstanding_count
         FROM v_receivables WHERE value - received > 0),
     op AS (
       SELECT COALESCE(SUM(received - value) FILTER (WHERE received - value > 0), 0) AS overpaid
         FROM v_contracts WHERE is_committed)
     SELECT c.*, p.*, e.*, o.*, op.*, (p.cash_in - e.expenses)::NUMERIC(14,2) AS net FROM c, p, e, o, op`,
    [from, to],
  );
  return {
    bookedValue: r!.booked,
    bookedCount: r!.booked_count,
    cashIn: r!.cash_in,
    grossIn: r!.gross_in,
    refunds: r!.refunds,
    paymentCount: r!.payment_count,
    expenses: r!.expenses,
    expenseCount: r!.expense_count,
    net: r!.net,
    outstanding: r!.outstanding,
    outstandingCount: r!.outstanding_count,
    overpaid: r!.overpaid,
  };
}

export type SeriesUnit = 'day' | 'week' | 'month';

export interface SeriesRow {
  start: string; // first day of the bucket, YYYY-MM-DD
  label: string; // "5 Dec", "w/c 2 Dec", "Apr 26"
  cashIn: number;
  expenses: number;
  booked: number;
  net: number;
}

/** Bucket size that keeps a chart readable: days for about a month, weeks for a quarter, else months. */
export function seriesUnit(from: string, to: string): SeriesUnit {
  const days = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
  return days <= 45 ? 'day' : days <= 120 ? 'week' : 'month';
}

/** One row per day/week/month in the range; buckets at the edges are clipped to the range. */
export async function timeSeries(from: string, to: string, unit: SeriesUnit = seriesUnit(from, to)): Promise<SeriesRow[]> {
  const rows = await many(
    `WITH buckets AS (
       SELECT b::date AS b,
              GREATEST(b::date, $1::date) AS lo,
              LEAST((b + ('1 ' || $3)::interval - interval '1 day')::date, $2::date) AS hi
         FROM generate_series(date_trunc($3, $1::date), date_trunc($3, $2::date), ('1 ' || $3)::interval) AS b)
     SELECT to_char(buckets.lo, 'YYYY-MM-DD') AS start,
            COALESCE((SELECT SUM(n.net_amount) FROM v_payment_net n WHERE n.paid_on BETWEEN buckets.lo AND buckets.hi), 0) AS cash_in,
            COALESCE((SELECT SUM(e.amount) FROM expenses e WHERE e.deleted_at IS NULL AND e.expense_date BETWEEN buckets.lo AND buckets.hi), 0) AS expenses,
            COALESCE((SELECT SUM(c.value) FROM v_contracts c WHERE c.is_committed AND c.start_date BETWEEN buckets.lo AND buckets.hi), 0) AS booked,
            (SELECT COALESCE(SUM(n.net_amount), 0) FROM v_payment_net n WHERE n.paid_on BETWEEN buckets.lo AND buckets.hi)
              - (SELECT COALESCE(SUM(e.amount), 0) FROM expenses e WHERE e.deleted_at IS NULL AND e.expense_date BETWEEN buckets.lo AND buckets.hi) AS net
       FROM buckets ORDER BY buckets.b`,
    [from, to, unit],
  );
  const fmt =
    unit === 'month'
      ? new Intl.DateTimeFormat('en-IN', { month: 'short', year: '2-digit', timeZone: 'UTC' })
      : new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  return rows.map((r) => ({
    start: r.start,
    label: `${unit === 'week' ? 'w/c ' : ''}${fmt.format(new Date(`${r.start}T00:00:00Z`))}`,
    cashIn: r.cash_in,
    expenses: r.expenses,
    booked: r.booked,
    net: r.net,
  }));
}

export interface BreakdownRow {
  key: string;
  label: string;
  amount: number;
  count: number;
}

export async function expensesByCategory(from: string, to: string): Promise<BreakdownRow[]> {
  const rows = await many(
    `SELECT category, SUM(amount) AS amount, count(*) AS n
       FROM expenses WHERE deleted_at IS NULL AND expense_date BETWEEN $1 AND $2
      GROUP BY category ORDER BY SUM(amount) DESC`,
    [from, to],
  );
  return rows.map((r) => ({ key: r.category, label: EXPENSE_CATEGORIES[r.category as ExpenseCategory] ?? r.category, amount: r.amount, count: r.n }));
}

/** Cash received grouped by what it was for: service category, or project type for project payments. */
export async function incomeBySource(from: string, to: string): Promise<BreakdownRow[]> {
  const rows = await many(
    // v_payment_net predates payments.enrolment_id, so course fees are found through payments.
    `SELECT CASE WHEN n.project_id IS NOT NULL THEN 'PROJECT:' || p.type
                 WHEN pay.enrolment_id IS NOT NULL THEN 'ACADEMY'
                 WHEN s.category IS NOT NULL THEN 'SERVICE:' || s.category
                 ELSE 'OTHER' END AS key,
            SUM(n.net_amount) AS amount, count(*) AS n
       FROM v_payment_net n
       JOIN payments pay ON pay.id = n.id
       LEFT JOIN projects p ON p.id = n.project_id
       LEFT JOIN bookings b ON b.id = n.booking_id AND n.project_id IS NULL
       LEFT JOIN services s ON s.id = b.service_id
      WHERE n.paid_on BETWEEN $1 AND $2
      GROUP BY 1 ORDER BY SUM(n.net_amount) DESC`,
    [from, to],
  );
  return rows.map((r) => {
    const [kind, value] = String(r.key).split(':');
    const label =
      kind === 'PROJECT'
        ? `${PROJECT_TYPES[value as ProjectType] ?? value} projects`
        : kind === 'SERVICE'
          ? value
          : kind === 'ACADEMY'
            ? 'Academy course fees'
            : 'Bookings without a service';
    return { key: r.key, label, amount: r.amount, count: r.n };
  });
}

// ---------------------------------------------------------------------------
// Reports
// ---------------------------------------------------------------------------

export interface CountValueRow {
  key: string;
  label: string;
  count: number;
  value: number | null; // standalone booking value; project sessions carry no value of their own
}

/** Bookings whose event date falls in the range, by status (cancelled included so they can be counted). */
export async function bookingsByStatus(from: string, to: string): Promise<CountValueRow[]> {
  const rows = await many(
    `SELECT b.status, count(*) AS n, SUM(vc.value) AS value
       FROM bookings b LEFT JOIN v_contracts vc ON vc.kind = 'BOOKING' AND vc.id = b.id
      WHERE b.deleted_at IS NULL AND b.event_date BETWEEN $1 AND $2
      GROUP BY b.status ORDER BY count(*) DESC`,
    [from, to],
  );
  return rows.map((r) => ({ key: r.status, label: r.status, count: r.n, value: r.value }));
}

/** Committed bookings (holding a date) by service. */
export async function bookingsByService(from: string, to: string): Promise<CountValueRow[]> {
  const rows = await many(
    `SELECT COALESCE(s.title, 'No service selected') AS label, count(*) AS n, SUM(vc.value) AS value
       FROM bookings b
       LEFT JOIN services s ON s.id = b.service_id
       LEFT JOIN v_contracts vc ON vc.kind = 'BOOKING' AND vc.id = b.id
      WHERE b.deleted_at IS NULL AND b.event_date BETWEEN $1 AND $2
        AND b.status IN ('CONFIRMED','IN_PREPARATION','IN_PROGRESS','COMPLETED','RESCHEDULED')
      GROUP BY 1 ORDER BY count(*) DESC, 1`,
    [from, to],
  );
  return rows.map((r) => ({ key: r.label, label: r.label, count: r.n, value: r.value }));
}

/** Committed bookings by where the client came from (the lead's source; "Direct" when booked without a lead). */
export async function bookingsBySource(from: string, to: string): Promise<CountValueRow[]> {
  const rows = await many(
    `SELECT COALESCE(l.source, 'DIRECT') AS source, count(*) AS n, SUM(vc.value) AS value
       FROM bookings b
       LEFT JOIN leads l ON l.id = b.lead_id
       LEFT JOIN v_contracts vc ON vc.kind = 'BOOKING' AND vc.id = b.id
      WHERE b.deleted_at IS NULL AND b.event_date BETWEEN $1 AND $2
        AND b.status IN ('CONFIRMED','IN_PREPARATION','IN_PROGRESS','COMPLETED','RESCHEDULED')
      GROUP BY 1 ORDER BY count(*) DESC`,
    [from, to],
  );
  return rows.map((r) => ({
    key: r.source,
    label: r.source === 'DIRECT' ? 'Direct (no lead)' : LEAD_SOURCE_LABELS[r.source as LeadSource] ?? r.source,
    count: r.n,
    value: r.value,
  }));
}

export interface LeadConversion {
  created: number;
  converted: number;
  lost: number;
  open: number;
  rate: number | null; // converted ÷ (converted + lost); null when nothing has closed yet
  bySource: { key: string; label: string; created: number; converted: number; lost: number }[];
  lostReasons: { label: string; count: number }[];
}

/** Leads created in the range and what has happened to them since. */
export async function leadConversion(from: string, to: string): Promise<LeadConversion> {
  const [totals, bySource, lostReasons] = await Promise.all([
    one(
      `SELECT count(*) AS created,
              count(*) FILTER (WHERE status = 'CONVERTED') AS converted,
              count(*) FILTER (WHERE status = 'LOST') AS lost
         FROM leads
        WHERE deleted_at IS NULL AND (created_at AT TIME ZONE current_setting('TimeZone'))::date BETWEEN $1 AND $2`,
      [from, to],
    ),
    many(
      `SELECT source, count(*) AS created,
              count(*) FILTER (WHERE status = 'CONVERTED') AS converted,
              count(*) FILTER (WHERE status = 'LOST') AS lost
         FROM leads
        WHERE deleted_at IS NULL AND (created_at AT TIME ZONE current_setting('TimeZone'))::date BETWEEN $1 AND $2
        GROUP BY source ORDER BY count(*) DESC`,
      [from, to],
    ),
    many(
      `SELECT COALESCE(NULLIF(lost_reason, ''), 'No reason recorded') AS label, count(*) AS n
         FROM leads
        WHERE deleted_at IS NULL AND status = 'LOST'
          AND (created_at AT TIME ZONE current_setting('TimeZone'))::date BETWEEN $1 AND $2
        GROUP BY 1 ORDER BY count(*) DESC`,
      [from, to],
    ),
  ]);
  const created = totals?.created ?? 0;
  const converted = totals?.converted ?? 0;
  const lost = totals?.lost ?? 0;
  return {
    created,
    converted,
    lost,
    open: created - converted - lost,
    rate: converted + lost > 0 ? converted / (converted + lost) : null,
    bySource: bySource.map((r) => ({
      key: r.source,
      label: LEAD_SOURCE_LABELS[r.source as LeadSource] ?? r.source,
      created: r.created,
      converted: r.converted,
      lost: r.lost,
    })),
    lostReasons: lostReasons.map((r) => ({ label: r.label, count: r.n })),
  };
}

export interface TopCustomer {
  id: string;
  name: string;
  phone: string | null;
  cashIn: number;
  payments: number;
  committedContracts: number;
}

/** Customers ranked by cash received in the range. */
export async function topCustomers(from: string, to: string, limit = 25): Promise<TopCustomer[]> {
  const rows = await many(
    `SELECT c.id, c.name, c.phone, SUM(n.net_amount) AS cash_in, count(*) AS payments,
            (SELECT count(*) FROM v_contracts vc WHERE vc.customer_id = c.id AND vc.is_committed) AS committed
       FROM v_payment_net n JOIN customers c ON c.id = n.customer_id
      WHERE n.paid_on BETWEEN $1 AND $2
      GROUP BY c.id, c.name, c.phone
      HAVING SUM(n.net_amount) <> 0
      ORDER BY SUM(n.net_amount) DESC LIMIT $3`,
    [from, to, limit],
  );
  return rows.map((r) => ({ id: r.id, name: r.name, phone: r.phone, cashIn: r.cash_in, payments: r.payments, committedContracts: r.committed }));
}

export interface TeamRow {
  id: string;
  name: string;
  roleTitle: string | null;
  sessions: number;
  fees: number;
  paidOut: number;
}

/** Per team member: committed sessions in the range, agreed fees on them, and expenses paid to them. */
export async function teamReport(from: string, to: string): Promise<TeamRow[]> {
  const rows = await many(
    `SELECT t.id, t.name, t.role_title,
            COALESCE(a.sessions, 0) AS sessions, COALESCE(a.fees, 0) AS fees, COALESCE(x.paid, 0) AS paid
       FROM team_members t
       LEFT JOIN (
         SELECT ba.team_member_id, count(*) AS sessions, SUM(ba.fee) AS fees
           FROM booking_assignments ba JOIN bookings b ON b.id = ba.booking_id
          WHERE b.deleted_at IS NULL AND b.event_date BETWEEN $1 AND $2
            AND b.status IN ('CONFIRMED','IN_PREPARATION','IN_PROGRESS','COMPLETED','RESCHEDULED')
          GROUP BY ba.team_member_id) a ON a.team_member_id = t.id
       LEFT JOIN (
         SELECT team_member_id, SUM(amount) AS paid FROM expenses
          WHERE deleted_at IS NULL AND team_member_id IS NOT NULL AND expense_date BETWEEN $1 AND $2
          GROUP BY team_member_id) x ON x.team_member_id = t.id
      WHERE t.deleted_at IS NULL OR a.sessions IS NOT NULL OR x.paid IS NOT NULL
      ORDER BY COALESCE(a.sessions, 0) DESC, t.name`,
    [from, to],
  );
  return rows.map((r) => ({ id: r.id, name: r.name, roleTitle: r.role_title, sessions: r.sessions, fees: r.fees, paidOut: r.paid }));
}

// ---------------------------------------------------------------------------
// Ledger totals (same filters as listPayments / listExpenses)
// ---------------------------------------------------------------------------

export interface PaymentTotals {
  received: number; // non-refund payments
  refunds: number;
  net: number;
  count: number;
  voidedCount: number;
}

export async function paymentTotals(f: { from: string; to: string; method?: string; kind?: string }): Promise<PaymentTotals> {
  const r = await one(
    `SELECT COALESCE(SUM(amount) FILTER (WHERE voided_at IS NULL AND kind <> 'REFUND'), 0) AS received,
            COALESCE(SUM(amount) FILTER (WHERE voided_at IS NULL AND kind = 'REFUND'), 0) AS refunds,
            COALESCE(SUM(CASE WHEN kind = 'REFUND' THEN -amount ELSE amount END) FILTER (WHERE voided_at IS NULL), 0) AS net,
            count(*) FILTER (WHERE voided_at IS NULL) AS n,
            count(*) FILTER (WHERE voided_at IS NOT NULL) AS voided
       FROM payments
      WHERE paid_on BETWEEN $1 AND $2 AND ($3::text IS NULL OR method = $3) AND ($4::text IS NULL OR kind = $4)`,
    [f.from, f.to, f.method || null, f.kind || null],
  );
  return { received: r!.received, refunds: r!.refunds, net: r!.net, count: r!.n, voidedCount: r!.voided };
}

export async function expenseTotals(f: { from: string; to: string; category?: string; q?: string }): Promise<{ total: number; count: number }> {
  const q = f.q?.trim() ? `%${f.q.trim().toLowerCase()}%` : null;
  const r = await one(
    `SELECT COALESCE(SUM(amount), 0) AS total, count(*) AS n FROM expenses
      WHERE deleted_at IS NULL AND expense_date BETWEEN $1 AND $2 AND ($3::text IS NULL OR category = $3)
        AND ($4::text IS NULL OR lower(title) LIKE $4 OR lower(coalesce(vendor, '')) LIKE $4)`,
    [f.from, f.to, f.category || null, q],
  );
  return { total: r!.total, count: r!.n };
}

/** Active recurring expenses expressed as an approximate monthly amount. */
export async function recurringMonthlyEstimate(): Promise<number> {
  const r = await one(
    `SELECT COALESCE(ROUND(SUM(amount * CASE frequency WHEN 'WEEKLY' THEN 52.0 / 12 WHEN 'MONTHLY' THEN 1
                                                   WHEN 'QUARTERLY' THEN 1.0 / 3 ELSE 1.0 / 12 END)), 0) AS monthly
       FROM recurring_expenses WHERE is_active`,
  );
  return r!.monthly;
}

export interface ReceivableTotals {
  /** Everything still owed (v_receivables). */
  total: number;
  count: number;
  /** Confirmed bookings and projects whose event has already happened. */
  pastTotal: number;
  pastCount: number;
  /** Unpaid part of decided cancellation charges. */
  cancellationTotal: number;
  cancellationCount: number;
  /** Course fees due from current students. */
  academyTotal: number;
  academyCount: number;
}

/** Money still to collect, with the parts that need chasing first picked out. */
export async function receivableTotals(): Promise<ReceivableTotals> {
  const r = await one(
    `SELECT COALESCE(SUM(value - received), 0) AS total, count(*) AS n,
            COALESCE(SUM(value - received) FILTER (WHERE reason = 'BALANCE' AND COALESCE(end_date, start_date) < CURRENT_DATE), 0) AS past_total,
            count(*) FILTER (WHERE reason = 'BALANCE' AND COALESCE(end_date, start_date) < CURRENT_DATE) AS past_n,
            COALESCE(SUM(value - received) FILTER (WHERE reason = 'CANCELLATION_CHARGE'), 0) AS cancel_total,
            count(*) FILTER (WHERE reason = 'CANCELLATION_CHARGE') AS cancel_n,
            COALESCE(SUM(value - received) FILTER (WHERE reason = 'ACADEMY_FEE'), 0) AS academy_total,
            count(*) FILTER (WHERE reason = 'ACADEMY_FEE') AS academy_n
       FROM v_receivables WHERE value - received > 0`,
  );
  return {
    total: r!.total,
    count: r!.n,
    pastTotal: r!.past_total,
    pastCount: r!.past_n,
    cancellationTotal: r!.cancel_total,
    cancellationCount: r!.cancel_n,
    academyTotal: r!.academy_total,
    academyCount: r!.academy_n,
  };
}

/** Cash received (net of refunds) by payment method. */
export async function cashByMethod(from: string, to: string): Promise<BreakdownRow[]> {
  const rows = await many(
    `SELECT method, SUM(net_amount) AS amount, count(*) AS n FROM v_payment_net
      WHERE paid_on BETWEEN $1 AND $2 GROUP BY method ORDER BY SUM(net_amount) DESC`,
    [from, to],
  );
  return rows.map((r) => ({ key: r.method, label: r.method, amount: r.amount, count: r.n }));
}

/** Expenses by vendor/payee (top 25). */
export async function expensesByVendor(from: string, to: string): Promise<BreakdownRow[]> {
  const rows = await many(
    `SELECT COALESCE(NULLIF(trim(vendor), ''), 'Not recorded') AS label, SUM(amount) AS amount, count(*) AS n
       FROM expenses WHERE deleted_at IS NULL AND expense_date BETWEEN $1 AND $2
      GROUP BY 1 ORDER BY SUM(amount) DESC LIMIT 25`,
    [from, to],
  );
  return rows.map((r) => ({ key: r.label, label: r.label, amount: r.amount, count: r.n }));
}
