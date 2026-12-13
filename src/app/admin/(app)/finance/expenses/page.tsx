import Link from 'next/link';
import { FileText } from 'lucide-react';
import { requirePageUser, userCan } from '@/lib/server/auth/guard';
import { contractsByIds, listExpenses } from '@/lib/server/domain/finance';
import { expensesByCategory, expenseTotals, PERIOD_OPTIONS, resolvePeriod } from '@/lib/server/domain/reports';
import { listTeam } from '@/lib/server/domain/team';
import { EXPENSE_CATEGORIES, PAYMENT_METHODS, options } from '@/lib/constants';
import { formatDate, money, number, todayISO } from '@/lib/format';
import { EmptyState, LinkButton, MobileList, NoAccess, PageHeader, Panel, Stat, Table, Td, Th, buttonClass } from '@/components/admin/primitives';
import { BarList } from '@/components/admin/charts';
import { FinanceNav } from '../_components/FinanceNav';
import { PeriodPicker } from '../_components/PeriodPicker';
import type { PickedContract } from '../_components/ContractPicker';
import { AddExpenseButton, EditExpenseButton, type ExpenseFormValue } from './ExpenseDialog';

export const metadata = { title: 'Expenses' };

type SP = Promise<{ period?: string; from?: string; to?: string; category?: string; q?: string; new?: string }>;

export default async function ExpensesPage({ searchParams }: { searchParams: SP }) {
  const user = await requirePageUser();
  if (!userCan(user, 'finance.view')) return <NoAccess what="expenses" />;
  const sp = await searchParams;
  const period = resolvePeriod(sp);
  const category = sp.category && sp.category in EXPENSE_CATEGORIES ? sp.category : undefined;
  const q = sp.q?.slice(0, 100) || undefined;
  const canManage = userCan(user, 'expenses.manage');
  const [expenses, totals, byCategory, team] = await Promise.all([
    listExpenses({ from: period.from, to: period.to, category, q, limit: 500 }),
    expenseTotals({ from: period.from, to: period.to, category, q }),
    expensesByCategory(period.from, period.to),
    canManage ? listTeam() : Promise.resolve([]),
  ]);
  const linked = await contractsByIds([...new Set(expenses.flatMap((e) => [e.projectId, e.bookingId].filter((x): x is string => !!x)))]);
  const teamOptions = team.map((m) => ({ id: m.id, name: m.name }));
  const today = todayISO();
  const exportQs = new URLSearchParams({ report: 'expense-ledger', period: period.key, from: period.from, to: period.to, ...(category ? { category } : {}), ...(q ? { q } : {}) });
  const catQs = (c?: string) => {
    const s = new URLSearchParams({ period: period.key, ...(period.key === 'custom' ? { from: period.from, to: period.to } : {}), ...(c ? { category: c } : {}) });
    return `/admin/finance/expenses?${s}`;
  };

  const formValue = (e: (typeof expenses)[number]): ExpenseFormValue => {
    const c = linked.get(e.projectId ?? '') ?? linked.get(e.bookingId ?? '');
    const contract: PickedContract | null = c
      ? c
      : e.bookingId || e.projectId
        ? { kind: e.projectId ? 'PROJECT' : 'BOOKING', id: (e.projectId ?? e.bookingId)!, reference: e.projectReference ?? e.bookingReference ?? '', title: '', customerName: '', startDate: null, value: 0, received: 0, balance: 0 }
        : null;
    return {
      id: e.id,
      title: e.title,
      category: e.category,
      amount: e.amount,
      expenseDate: e.expenseDate,
      paymentMethod: e.paymentMethod,
      vendor: e.vendor,
      teamMemberId: e.teamMemberId,
      notes: e.notes,
      hasReceipt: !!e.receiptFileId,
      contract,
    };
  };

  const jobLink = (e: (typeof expenses)[number]) =>
    e.projectId ? (
      <Link href={`/admin/projects/${e.projectId}`} className="tabular hover:underline">
        {e.projectReference}
      </Link>
    ) : e.bookingId ? (
      <Link href={`/admin/bookings/${e.bookingId}`} className="tabular hover:underline">
        {e.bookingReference}
      </Link>
    ) : null;

  return (
    <>
      <PageHeader
        title="Expenses"
        description={`Money spent running the studio · ${period.label}`}
        actions={
          <>
            <LinkButton href={`/admin/reports/export?${exportQs}`} prefetch={false}>
              Export CSV
            </LinkButton>
            {canManage && <AddExpenseButton initialOpen={sp.new === '1'} team={teamOptions} today={today} />}
          </>
        }
      />
      <FinanceNav active="expenses" />
      <PeriodPicker period={period.key} from={period.from} to={period.to} options={PERIOD_OPTIONS}>
        <form method="get" className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="period" value={period.key} />
          {period.key === 'custom' && (
            <>
              <input type="hidden" name="from" value={period.from} />
              <input type="hidden" name="to" value={period.to} />
            </>
          )}
          <select name="category" defaultValue={category ?? ''} aria-label="Category" className="h-10 rounded-lg border border-line bg-surface px-3 pr-8 text-sm text-ink">
            <option value="">All categories</option>
            {options.expenseCategory.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <input
            type="search"
            name="q"
            defaultValue={q ?? ''}
            placeholder="Search description or vendor"
            aria-label="Search expenses"
            className="h-10 w-56 rounded-lg border border-line bg-surface px-3 text-sm text-ink placeholder:text-muted/70"
          />
          <button type="submit" className={buttonClass('secondary', 'md')}>
            Filter
          </button>
        </form>
      </PeriodPicker>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0">
          <section aria-label="Totals" className="mb-4 grid grid-cols-2 gap-3">
            <Stat label={category ? EXPENSE_CATEGORIES[category as keyof typeof EXPENSE_CATEGORIES] : 'Total spent'} value={money(totals.total)} />
            <Stat label="Expenses recorded" value={number(totals.count)} />
          </section>

          {expenses.length === 0 ? (
            <EmptyState
              title="No expenses here"
              description={canManage ? 'Record product restocks, travel, assistant payments and bills to see true profit.' : 'Try a different period or filter.'}
            />
          ) : (
            <>
              <div className="hidden md:block">
                <Table>
                  <thead>
                    <tr>
                      <Th>Date</Th>
                      <Th>Description</Th>
                      <Th>Category</Th>
                      <Th>Linked to</Th>
                      <Th align="right">Amount</Th>
                      <Th>
                        <span className="sr-only">Actions</span>
                      </Th>
                    </tr>
                  </thead>
                  <tbody>
                    {expenses.map((e) => (
                      <tr key={e.id}>
                        <Td className="whitespace-nowrap">{formatDate(e.expenseDate)}</Td>
                        <Td>
                          <span className="text-ink">{e.title}</span>
                          <span className="block text-[13px] text-muted">
                            {[e.vendor, e.paymentMethod ? PAYMENT_METHODS[e.paymentMethod] : null, e.recurringExpenseId ? 'Recurring' : null].filter(Boolean).join(' · ')}
                          </span>
                        </Td>
                        <Td className="whitespace-nowrap">{EXPENSE_CATEGORIES[e.category]}</Td>
                        <Td className="text-[13px]">
                          {jobLink(e)}
                          {e.teamMemberName && <span className="block text-muted">{e.teamMemberName}</span>}
                          {!jobLink(e) && !e.teamMemberName && <span className="text-muted">—</span>}
                        </Td>
                        <Td align="right" className="whitespace-nowrap">
                          {money(e.amount)}
                        </Td>
                        <Td className="whitespace-nowrap text-right">
                          <span className="inline-flex items-center gap-1">
                            {e.receiptFileId && (
                              <a href={`/api/files/${e.receiptFileId}`} target="_blank" rel="noopener" className="rounded p-1.5 text-muted hover:bg-surface-2 hover:text-ink" aria-label="Open receipt" title="Open receipt">
                                <FileText className="h-3.5 w-3.5" />
                              </a>
                            )}
                            {canManage && <EditExpenseButton expense={formValue(e)} team={teamOptions} today={today} />}
                          </span>
                        </Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              </div>
              <div className="md:hidden">
                <MobileList>
                  {expenses.map((e) => (
                    <li key={e.id} className="flex items-start justify-between gap-3 px-4 py-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm text-ink">{e.title}</p>
                        <p className="text-[13px] text-muted">
                          {formatDate(e.expenseDate)} · {EXPENSE_CATEGORIES[e.category]}
                          {e.bookingReference || e.projectReference ? ` · ${e.projectReference ?? e.bookingReference}` : ''}
                        </p>
                        {e.receiptFileId && (
                          <a href={`/api/files/${e.receiptFileId}`} target="_blank" rel="noopener" className="text-[13px] text-accent-ink hover:underline">
                            Receipt
                          </a>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <span className="tabular text-sm font-medium">{money(e.amount)}</span>
                        {canManage && <EditExpenseButton expense={formValue(e)} team={teamOptions} today={today} />}
                      </div>
                    </li>
                  ))}
                </MobileList>
              </div>
              {expenses.length >= 500 && <p className="mt-3 text-[13px] text-muted">Showing the latest 500. Export to CSV for the full list.</p>}
            </>
          )}
        </div>

        <Panel className="self-start">
          <BarList
            title="By category"
            description={period.label}
            data={byCategory.map((r) => ({ label: r.label, value: r.amount, href: catQs(r.key) }))}
            slot={2}
            emptyText="No expenses in this period."
          />
          {category && (
            <Link href={catQs()} className="mt-3 inline-block text-[13px] text-accent-ink hover:underline">
              Show all categories
            </Link>
          )}
        </Panel>
      </div>
    </>
  );
}
