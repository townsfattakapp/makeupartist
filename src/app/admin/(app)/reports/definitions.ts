import 'server-only';
import type { Permission } from '@/lib/permissions';
import {
  bookingsBySource,
  bookingsByService,
  bookingsByStatus,
  cashByMethod,
  expensesByCategory,
  expensesByVendor,
  expenseTotals,
  financeSummary,
  incomeBySource,
  leadConversion,
  teamReport,
  timeSeries,
  topCustomers,
  type Period,
} from '@/lib/server/domain/reports';
import { listExpenses, listPayments } from '@/lib/server/domain/finance';
import {
  BOOKING_STATUS_LABELS,
  EXPENSE_CATEGORIES,
  PAYMENT_KINDS,
  PAYMENT_METHODS,
  TEAM_ROLE_TITLES,
  type BookingStatus,
  type PaymentMethod,
  type TeamRoleTitle,
} from '@/lib/constants';

// One definition per table, used by the on-screen report and by the CSV export,
// so the downloaded numbers are always the ones on screen.

export type ColType = 'text' | 'money' | 'number' | 'percent' | 'date';
export interface Column {
  key: string;
  label: string;
  type: ColType;
}
export type Cell = string | number | null;
export interface ReportTable {
  id: string;
  title: string;
  description?: string;
  columns: Column[];
  rows: Record<string, Cell>[];
  total?: Record<string, Cell>;
}

export const REPORTS = [
  { key: 'revenue', label: 'Revenue' },
  { key: 'bookings', label: 'Bookings' },
  { key: 'leads', label: 'Leads' },
  { key: 'customers', label: 'Top clients' },
  { key: 'team', label: 'Team' },
  { key: 'expenses', label: 'Expenses' },
] as const;
export type ReportKey = (typeof REPORTS)[number]['key'];

/** Ledger exports used by the finance screens; not shown as report tabs. */
export const LEDGERS = ['payment-ledger', 'expense-ledger', 'pnl'] as const;
export type LedgerKey = (typeof LEDGERS)[number];

export function permissionFor(key: string): Permission | null {
  if ((REPORTS as readonly { key: string }[]).some((r) => r.key === key)) return 'reports.view';
  if ((LEDGERS as readonly string[]).includes(key)) return 'finance.view';
  return null;
}

const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : null);
const sum = (rows: Record<string, Cell>[], key: string) => Math.round(rows.reduce((s, r) => s + (Number(r[key]) || 0), 0) * 100) / 100;

export async function buildReport(key: ReportKey, p: Period): Promise<ReportTable[]> {
  switch (key) {
    case 'revenue': {
      const [series, bySource, byMethod, totals] = await Promise.all([
        timeSeries(p.from, p.to),
        incomeBySource(p.from, p.to),
        cashByMethod(p.from, p.to),
        financeSummary(p.from, p.to),
      ]);
      // Only the days (weeks, months) where something happened: a month of ₹0 rows hides the few
      // that matter. The chart above still draws every period, and the totals come from SQL.
      const periodRows = series
        .filter((r) => r.cashIn !== 0 || r.expenses !== 0 || r.booked !== 0)
        .map((r) => ({ period: r.label, start: r.start, cash: r.cashIn, expenses: r.expenses, net: r.net, booked: r.booked }));
      const sourceRows = bySource.map((r) => ({ source: r.label, payments: r.count, cash: r.amount }));
      const methodRows = byMethod.map((r) => ({ method: PAYMENT_METHODS[r.key as PaymentMethod] ?? r.key, payments: r.count, cash: r.amount }));
      return [
        {
          id: 'by-period',
          title: 'Cash received over time',
          description: 'Cash on the day received, net of refunds. Booked value on the event date, shown for comparison only. Periods with nothing recorded are left out.',
          columns: [
            { key: 'period', label: 'Period', type: 'text' },
            { key: 'start', label: 'Starts', type: 'date' },
            { key: 'cash', label: 'Cash received', type: 'money' },
            { key: 'expenses', label: 'Expenses', type: 'money' },
            { key: 'net', label: 'Net', type: 'money' },
            { key: 'booked', label: 'Booked value', type: 'money' },
          ],
          rows: periodRows,
          // Totals come straight from SQL (financeSummary), not from adding the rows up.
          total: { period: 'Total', start: null, cash: totals.cashIn, expenses: totals.expenses, net: totals.net, booked: totals.bookedValue },
        },
        {
          id: 'by-service',
          title: 'Cash received by service',
          columns: [
            { key: 'source', label: 'Service', type: 'text' },
            { key: 'payments', label: 'Payments', type: 'number' },
            { key: 'cash', label: 'Cash received', type: 'money' },
          ],
          rows: sourceRows,
          total: { source: 'Total', payments: totals.paymentCount, cash: totals.cashIn },
        },
        {
          id: 'by-method',
          title: 'Cash received by payment method',
          columns: [
            { key: 'method', label: 'Method', type: 'text' },
            { key: 'payments', label: 'Payments', type: 'number' },
            { key: 'cash', label: 'Cash received', type: 'money' },
          ],
          rows: methodRows,
          total: { method: 'Total', payments: totals.paymentCount, cash: totals.cashIn },
        },
      ];
    }
    case 'bookings': {
      const [byStatus, byService, bySource] = await Promise.all([bookingsByStatus(p.from, p.to), bookingsByService(p.from, p.to), bookingsBySource(p.from, p.to)]);
      const valueNote = 'Value covers standalone bookings; sessions inside a project are valued on the project.';
      const statusRows = byStatus.map((r) => ({ status: BOOKING_STATUS_LABELS[r.key as BookingStatus] ?? r.key, bookings: r.count, value: r.value }));
      const serviceRows = byService.map((r) => ({ service: r.label, bookings: r.count, value: r.value }));
      const sourceRows = bySource.map((r) => ({ source: r.label, bookings: r.count, value: r.value }));
      const cols = (first: string, label: string): Column[] => [
        { key: first, label, type: 'text' },
        { key: 'bookings', label: 'Bookings', type: 'number' },
        { key: 'value', label: 'Booking value', type: 'money' },
      ];
      return [
        {
          id: 'status',
          title: 'Bookings by status',
          description: `Every booking with an event date in the period, including requests and cancellations. ${valueNote}`,
          columns: cols('status', 'Status'),
          rows: statusRows,
          total: { status: 'Total', bookings: sum(statusRows, 'bookings'), value: sum(statusRows, 'value') },
        },
        {
          id: 'service',
          title: 'Confirmed bookings by service',
          description: valueNote,
          columns: cols('service', 'Service'),
          rows: serviceRows,
          total: { service: 'Total', bookings: sum(serviceRows, 'bookings'), value: sum(serviceRows, 'value') },
        },
        {
          id: 'source',
          title: 'Confirmed bookings by source',
          description: 'Where the client first came from, taken from the lead the booking was converted from.',
          columns: cols('source', 'Source'),
          rows: sourceRows,
          total: { source: 'Total', bookings: sum(sourceRows, 'bookings'), value: sum(sourceRows, 'value') },
        },
      ];
    }
    case 'leads': {
      const c = await leadConversion(p.from, p.to);
      const sourceRows = c.bySource.map((r) => ({
        source: r.label,
        created: r.created,
        converted: r.converted,
        lost: r.lost,
        open: r.created - r.converted - r.lost,
        rate: r.converted + r.lost > 0 ? pct(r.converted, r.converted + r.lost) : null,
      }));
      const lostTotal = c.lostReasons.reduce((s, r) => s + r.count, 0);
      return [
        {
          id: 'summary',
          title: 'Lead conversion',
          description: 'Leads created in the period and where they stand today. Conversion rate = converted ÷ (converted + lost).',
          columns: [
            { key: 'created', label: 'Created', type: 'number' },
            { key: 'converted', label: 'Converted', type: 'number' },
            { key: 'lost', label: 'Lost', type: 'number' },
            { key: 'open', label: 'Still open', type: 'number' },
            { key: 'rate', label: 'Conversion rate', type: 'percent' },
          ],
          rows: [{ created: c.created, converted: c.converted, lost: c.lost, open: c.open, rate: c.rate === null ? null : Math.round(c.rate * 1000) / 10 }],
        },
        {
          id: 'source',
          title: 'Leads by source',
          columns: [
            { key: 'source', label: 'Source', type: 'text' },
            { key: 'created', label: 'Created', type: 'number' },
            { key: 'converted', label: 'Converted', type: 'number' },
            { key: 'lost', label: 'Lost', type: 'number' },
            { key: 'open', label: 'Still open', type: 'number' },
            { key: 'rate', label: 'Conversion rate', type: 'percent' },
          ],
          rows: sourceRows,
        },
        {
          id: 'lost-reasons',
          title: 'Why leads were lost',
          columns: [
            { key: 'reason', label: 'Reason', type: 'text' },
            { key: 'leads', label: 'Leads', type: 'number' },
            { key: 'share', label: 'Share', type: 'percent' },
          ],
          rows: c.lostReasons.map((r) => ({ reason: r.label, leads: r.count, share: pct(r.count, lostTotal) })),
        },
      ];
    }
    case 'customers': {
      const rows = await topCustomers(p.from, p.to, 50);
      const tableRows = rows.map((r) => ({ id: r.id, client: r.name, phone: r.phone, payments: r.payments, cash: r.cashIn, contracts: r.committedContracts }));
      return [
        {
          id: 'top',
          title: 'Clients by cash received',
          description: 'Top 50 by money received in the period, net of refunds.',
          columns: [
            { key: 'client', label: 'Client', type: 'text' },
            { key: 'phone', label: 'Phone', type: 'text' },
            { key: 'payments', label: 'Payments', type: 'number' },
            { key: 'cash', label: 'Cash received', type: 'money' },
            { key: 'contracts', label: 'Confirmed bookings and projects (all time)', type: 'number' },
          ],
          rows: tableRows,
          total: { client: 'Total', phone: null, payments: sum(tableRows, 'payments'), cash: sum(tableRows, 'cash'), contracts: null },
        },
      ];
    }
    case 'team': {
      const rows = await teamReport(p.from, p.to);
      const tableRows = rows.map((r) => ({
        id: r.id,
        name: r.name,
        role: r.roleTitle ? TEAM_ROLE_TITLES[r.roleTitle as TeamRoleTitle] ?? r.roleTitle : null,
        sessions: r.sessions,
        fees: r.fees,
        paid: r.paidOut,
      }));
      return [
        {
          id: 'team',
          title: 'Sessions and payouts',
          description: 'Confirmed sessions with an event date in the period, the fee agreed for each, and expenses recorded as paid to that person.',
          columns: [
            { key: 'name', label: 'Team member', type: 'text' },
            { key: 'role', label: 'Role', type: 'text' },
            { key: 'sessions', label: 'Sessions', type: 'number' },
            { key: 'fees', label: 'Agreed fees', type: 'money' },
            { key: 'paid', label: 'Paid to them', type: 'money' },
          ],
          rows: tableRows,
          total: { name: 'Total', role: null, sessions: sum(tableRows, 'sessions'), fees: sum(tableRows, 'fees'), paid: sum(tableRows, 'paid') },
        },
      ];
    }
    case 'expenses': {
      const [byCategory, byVendor, totals] = await Promise.all([expensesByCategory(p.from, p.to), expensesByVendor(p.from, p.to), expenseTotals({ from: p.from, to: p.to })]);
      const total = totals.total;
      const catRows = byCategory.map((r) => ({ category: r.label, expenses: r.count, amount: r.amount, share: pct(r.amount, total) }));
      return [
        {
          id: 'category',
          title: 'Expenses by category',
          columns: [
            { key: 'category', label: 'Category', type: 'text' },
            { key: 'expenses', label: 'Entries', type: 'number' },
            { key: 'amount', label: 'Amount', type: 'money' },
            { key: 'share', label: 'Share', type: 'percent' },
          ],
          rows: catRows,
          total: { category: 'Total', expenses: totals.count, amount: total, share: total > 0 ? 100 : null },
        },
        {
          id: 'vendor',
          title: 'Top vendors and payees',
          columns: [
            { key: 'vendor', label: 'Vendor or payee', type: 'text' },
            { key: 'expenses', label: 'Entries', type: 'number' },
            { key: 'amount', label: 'Amount', type: 'money' },
          ],
          rows: byVendor.map((r) => ({ vendor: r.label, expenses: r.count, amount: r.amount })),
        },
      ];
    }
  }
}

/** Finance ledgers for CSV export, with the same filters as the finance screens. */
export async function buildLedger(key: LedgerKey, p: Period, f: Record<string, string | undefined>): Promise<ReportTable> {
  if (key === 'payment-ledger') {
    const method = f.method && f.method in PAYMENT_METHODS ? f.method : undefined;
    const kind = f.kind && f.kind in PAYMENT_KINDS ? f.kind : undefined;
    const rows = await listPayments({ from: p.from, to: p.to, method, kind, includeVoided: f.voided === '1', limit: 100_000 });
    return {
      id: 'payments',
      title: 'Payments',
      columns: [
        { key: 'date', label: 'Date', type: 'date' },
        { key: 'receipt', label: 'Receipt', type: 'text' },
        { key: 'client', label: 'Client', type: 'text' },
        { key: 'contract', label: 'Booking, project or course', type: 'text' },
        { key: 'kind', label: 'Type', type: 'text' },
        { key: 'method', label: 'Method', type: 'text' },
        { key: 'reference', label: 'Transaction reference', type: 'text' },
        { key: 'amount', label: 'Amount', type: 'money' },
        { key: 'net', label: 'Net (refunds negative)', type: 'money' },
        { key: 'status', label: 'Status', type: 'text' },
        { key: 'voidReason', label: 'Void reason', type: 'text' },
      ],
      rows: rows.map((r) => ({
        date: r.paidOn,
        receipt: r.receiptNumber,
        client: r.customerName,
        contract: r.projectReference ?? r.bookingReference ?? (r.enrolmentId ? `Course fee: ${r.contractTitle ?? ''}`.trim() : null),
        kind: PAYMENT_KINDS[r.kind],
        method: PAYMENT_METHODS[r.method],
        reference: r.transactionRef,
        amount: r.amount,
        net: r.voidedAt ? 0 : r.kind === 'REFUND' ? -r.amount : r.amount,
        status: r.voidedAt ? 'Void' : 'Valid',
        voidReason: r.voidReason,
      })),
    };
  }
  if (key === 'expense-ledger') {
    const category = f.category && f.category in EXPENSE_CATEGORIES ? f.category : undefined;
    const rows = await listExpenses({ from: p.from, to: p.to, category, q: f.q?.slice(0, 100), limit: 100_000 });
    return {
      id: 'expenses',
      title: 'Expenses',
      columns: [
        { key: 'date', label: 'Date', type: 'date' },
        { key: 'title', label: 'Description', type: 'text' },
        { key: 'category', label: 'Category', type: 'text' },
        { key: 'vendor', label: 'Vendor or payee', type: 'text' },
        { key: 'method', label: 'Paid by', type: 'text' },
        { key: 'contract', label: 'Booking or project', type: 'text' },
        { key: 'member', label: 'Team member', type: 'text' },
        { key: 'amount', label: 'Amount', type: 'money' },
        { key: 'notes', label: 'Notes', type: 'text' },
      ],
      rows: rows.map((r) => ({
        date: r.expenseDate,
        title: r.title,
        category: EXPENSE_CATEGORIES[r.category],
        vendor: r.vendor,
        method: r.paymentMethod ? PAYMENT_METHODS[r.paymentMethod] : null,
        contract: r.projectReference ?? r.bookingReference,
        member: r.teamMemberName,
        amount: r.amount,
        notes: r.notes,
      })),
    };
  }
  // Profit and loss, cash basis
  const [summary, income, expenses] = await Promise.all([financeSummary(p.from, p.to), incomeBySource(p.from, p.to), expensesByCategory(p.from, p.to)]);
  return {
    id: 'pnl',
    title: `Profit and loss ${p.label}`,
    columns: [
      { key: 'section', label: 'Section', type: 'text' },
      { key: 'line', label: 'Line', type: 'text' },
      { key: 'amount', label: 'Amount', type: 'money' },
    ],
    rows: [
      ...income.map((r) => ({ section: 'Income', line: r.label, amount: r.amount })),
      { section: 'Income', line: 'Total income (net of refunds)', amount: summary.cashIn },
      ...expenses.map((r) => ({ section: 'Expenses', line: r.label, amount: r.amount })),
      { section: 'Expenses', line: 'Total expenses', amount: summary.expenses },
      { section: 'Result', line: 'Net profit', amount: summary.net },
    ],
  };
}
