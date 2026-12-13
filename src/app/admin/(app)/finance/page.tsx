import { requirePageUser, userCan } from '@/lib/server/auth/guard';
import { expensesByCategory, financeSummary, incomeBySource, PERIOD_OPTIONS, resolvePeriod, timeSeries } from '@/lib/server/domain/reports';
import { money, number, roundMoney } from '@/lib/format';
import { LinkButton, NoAccess, PageHeader, Panel, Stat } from '@/components/admin/primitives';
import { BarList, ColumnChart } from '@/components/admin/charts';
import { SERIES } from '@/components/admin/chart-series';
import { FinanceNav } from './_components/FinanceNav';
import { PeriodPicker } from './_components/PeriodPicker';
import { PrintButton, PrintStyles } from './_components/PrintButton';

export const metadata = { title: 'Finance' };

type SP = Promise<{ period?: string; from?: string; to?: string }>;

export default async function FinancePage({ searchParams }: { searchParams: SP }) {
  const user = await requirePageUser();
  if (!userCan(user, 'finance.view')) return <NoAccess what="finance" />;
  const sp = await searchParams;
  const period = resolvePeriod(sp);
  const [summary, series, byCategory, bySource] = await Promise.all([
    financeSummary(period.from, period.to),
    timeSeries(period.from, period.to),
    expensesByCategory(period.from, period.to),
    incomeBySource(period.from, period.to),
  ]);
  const exportQs = new URLSearchParams({ period: period.key, from: period.from, to: period.to }).toString();
  const margin = summary.cashIn > 0 ? Math.round((summary.net / summary.cashIn) * 100) : null;

  return (
    <>
      <PrintStyles />
      <PageHeader
        title="Finance"
        description={`${period.label}. Cash is counted on the day it was received; booked value on the day of the event.`}
        actions={
          <>
            {userCan(user, 'payments.record') && (
              <LinkButton href="/admin/finance/payments?record=1" variant="primary" className="no-print">
                Record payment
              </LinkButton>
            )}
            {userCan(user, 'expenses.manage') && (
              <LinkButton href="/admin/finance/expenses?new=1" className="no-print">
                Add expense
              </LinkButton>
            )}
          </>
        }
      />
      <FinanceNav active="overview" />
      <PeriodPicker period={period.key} from={period.from} to={period.to} options={PERIOD_OPTIONS} />

      {/* Money in, money out, what is left. Booked value sits apart: it is a promise, not cash. */}
      <section aria-label="Cash summary" className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Stat
          label="Cash received"
          value={money(summary.cashIn)}
          hint={`${number(summary.paymentCount)} payment${summary.paymentCount === 1 ? '' : 's'}${summary.refunds > 0 ? ` · ${money(summary.refunds)} refunded` : ''}`}
          href={`/admin/finance/payments?${exportQs}`}
        />
        <Stat label="Expenses" value={money(summary.expenses)} hint={`${number(summary.expenseCount)} recorded`} href={`/admin/finance/expenses?${exportQs}`} />
        <div className="col-span-2 lg:col-span-1">
          <Stat
            label="Net profit"
            value={money(summary.net)}
            tone={summary.net < 0 ? 'danger' : undefined}
            hint={margin !== null ? `Cash received minus expenses · ${margin}% margin` : 'Cash received minus expenses'}
          />
        </div>
      </section>
      <section aria-label="Contracts" className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Stat
          label="Booked value"
          value={money(summary.bookedValue)}
          hint={`${number(summary.bookedCount)} confirmed booking${summary.bookedCount === 1 ? '' : 's'} or project${summary.bookedCount === 1 ? '' : 's'} with events in this period. Not cash.`}
        />
        <Stat
          label="Outstanding today"
          value={money(summary.outstanding)}
          tone={summary.outstanding > 0 ? 'warning' : undefined}
          hint={`Still to collect on ${number(summary.outstandingCount)} account${summary.outstandingCount === 1 ? '' : 's'} (confirmed work, cancellation charges, course fees), any date${summary.overpaid > 0 ? ` · ${money(summary.overpaid)} overpaid` : ''}`}
          href="/admin/finance/receivables"
        />
      </section>

      <div className="mt-5 grid gap-5 xl:grid-cols-2">
        <Panel>
          <ColumnChart title="Cash received and expenses" description={period.label} data={series} series={[SERIES.cash, SERIES.expenses]} />
        </Panel>
        <Panel>
          <ColumnChart
            title="Booked value and cash received"
            description="Booked value is placed on the event date; cash on the day it arrived."
            data={series}
            series={[SERIES.booked, SERIES.cash]}
          />
        </Panel>
        <Panel>
          <BarList title="Income by service" description="Cash received, net of refunds" data={bySource.map((r) => ({ label: r.label, value: r.amount }))} slot={1} />
        </Panel>
        <Panel>
          <BarList
            title="Expenses by category"
            data={byCategory.map((r) => ({ label: r.label, value: r.amount, href: `/admin/finance/expenses?${exportQs}&category=${r.key}` }))}
            slot={2}
          />
        </Panel>
      </div>

      <Panel
        className="mt-5"
        title="Profit and loss"
        description={`${period.label} · cash basis`}
        actions={
          <>
            <LinkButton size="sm" href={`/admin/reports/export?report=pnl&${exportQs}`} className="no-print" prefetch={false}>
              CSV
            </LinkButton>
            <PrintButton size="sm" />
          </>
        }
      >
        <table className="w-full text-sm">
          <caption className="sr-only">Profit and loss for {period.label}</caption>
          <tbody>
            <tr>
              <th colSpan={2} scope="colgroup" className="pb-1 text-left text-[13px] font-medium tracking-wide text-muted uppercase">
                Income
              </th>
            </tr>
            {bySource.length === 0 && (
              <tr>
                <td className="py-1.5 text-muted">No payments received</td>
                <td className="tabular py-1.5 text-right">{money(0)}</td>
              </tr>
            )}
            {bySource.map((r) => (
              <tr key={r.key}>
                <th scope="row" className="py-1.5 pl-3 text-left font-normal text-ink-2">
                  {r.label}
                </th>
                <td className="tabular py-1.5 text-right">{money(r.amount)}</td>
              </tr>
            ))}
            {summary.refunds > 0 && (
              <tr>
                <td className="py-1.5 pl-3 text-[13px] text-muted" colSpan={2}>
                  Includes {money(summary.grossIn)} received less {money(summary.refunds)} refunded.
                </td>
              </tr>
            )}
            <tr className="border-t border-line font-medium">
              <th scope="row" className="py-2 text-left">
                Total income
              </th>
              <td className="tabular py-2 text-right">{money(summary.cashIn)}</td>
            </tr>

            <tr>
              <th colSpan={2} scope="colgroup" className="pt-4 pb-1 text-left text-[13px] font-medium tracking-wide text-muted uppercase">
                Expenses
              </th>
            </tr>
            {byCategory.length === 0 && (
              <tr>
                <td className="py-1.5 text-muted">No expenses recorded</td>
                <td className="tabular py-1.5 text-right">{money(0)}</td>
              </tr>
            )}
            {byCategory.map((r) => (
              <tr key={r.key}>
                <th scope="row" className="py-1.5 pl-3 text-left font-normal text-ink-2">
                  {r.label}
                </th>
                <td className="tabular py-1.5 text-right">{money(r.amount)}</td>
              </tr>
            ))}
            <tr className="border-t border-line font-medium">
              <th scope="row" className="py-2 text-left">
                Total expenses
              </th>
              <td className="tabular py-2 text-right">{money(summary.expenses)}</td>
            </tr>

            <tr className="border-t-2 border-ink text-[15px] font-semibold">
              <th scope="row" className="pt-3 text-left">
                Net profit
              </th>
              <td className={`tabular pt-3 text-right ${summary.net < 0 ? 'text-bad' : ''}`}>{money(roundMoney(summary.net))}</td>
            </tr>
          </tbody>
        </table>
        <p className="mt-4 text-[13px] text-muted">
          Cash basis: income is money received in the period, net of refunds; voided payments are excluded. Booked value ({money(summary.bookedValue)}) is shown above
          for planning and is not part of this statement.
        </p>
      </Panel>
    </>
  );
}
