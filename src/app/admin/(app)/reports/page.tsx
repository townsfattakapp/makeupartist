import Link from 'next/link';
import { requirePageUser, userCan } from '@/lib/server/auth/guard';
import { PERIOD_OPTIONS, resolvePeriod, timeSeries } from '@/lib/server/domain/reports';
import { formatDate, money, number } from '@/lib/format';
import { cn } from '@/lib/cn';
import { EmptyState, LinkButton, NoAccess, PageHeader, Panel, Stat, Tabs } from '@/components/admin/primitives';
import { BarList, ColumnChart } from '@/components/admin/charts';
import { SERIES } from '@/components/admin/chart-series';
import { PeriodPicker } from '../finance/_components/PeriodPicker';
import { PrintButton, PrintStyles } from '../finance/_components/PrintButton';
import { buildReport, REPORTS, type Cell, type Column, type ReportKey, type ReportTable } from './definitions';

export const metadata = { title: 'Reports' };

type SP = Promise<{ report?: string; period?: string; from?: string; to?: string }>;

function show(v: Cell | undefined, c: Column) {
  if (v === null || v === undefined || v === '') return <span className="text-muted">—</span>;
  switch (c.type) {
    case 'money':
      return money(Number(v));
    case 'number':
      return number(Number(v));
    case 'percent':
      return `${v}%`;
    case 'date':
      return formatDate(String(v));
    default:
      return String(v);
  }
}

function ReportTableView({
  table,
  exportHref,
  linkFor,
  emptyText = 'Nothing recorded in this period.',
}: {
  table: ReportTable;
  exportHref: string;
  linkFor?: (row: Record<string, Cell>) => string | null;
  emptyText?: string;
}) {
  const right = (c: Column) => c.type !== 'text' && c.type !== 'date';
  return (
    <Panel
      title={table.title}
      description={table.description}
      actions={
        <LinkButton size="sm" href={exportHref} prefetch={false} className="no-print">
          CSV
        </LinkButton>
      }
      bodyClassName="p-0 sm:p-0"
    >
      {table.rows.length === 0 ? (
        <p className="px-4 py-6 text-sm text-muted sm:px-5">{emptyText}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <caption className="sr-only">{table.title}</caption>
            <thead>
              <tr>
                {table.columns.map((c) => (
                  <th key={c.key} scope="col" className={cn('border-b border-line bg-surface-2/60 px-4 py-2.5 text-[13px] font-medium whitespace-nowrap text-muted', right(c) ? 'text-right' : 'text-left')}>
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((r, i) => {
                const href = linkFor?.(r);
                return (
                  <tr key={i} className="border-b border-line last:border-b-0">
                    {table.columns.map((c, j) => (
                      <td key={c.key} className={cn('px-4 py-2.5 align-top', right(c) ? 'tabular text-right whitespace-nowrap' : 'text-ink')}>
                        {j === 0 && href ? (
                          <Link href={href} className="hover:underline">
                            {show(r[c.key], c)}
                          </Link>
                        ) : (
                          show(r[c.key], c)
                        )}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
            {table.total && (
              <tfoot>
                <tr className="border-t-2 border-line font-semibold">
                  {table.columns.map((c) => (
                    <td key={c.key} className={cn('px-4 py-2.5', right(c) ? 'tabular text-right whitespace-nowrap' : '')}>
                      {table.total![c.key] === null || table.total![c.key] === undefined ? '' : show(table.total![c.key], c)}
                    </td>
                  ))}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
    </Panel>
  );
}

export default async function ReportsPage({ searchParams }: { searchParams: SP }) {
  const user = await requirePageUser();
  if (!userCan(user, 'reports.view')) return <NoAccess what="reports" />;
  const sp = await searchParams;
  const key: ReportKey = (REPORTS.find((r) => r.key === sp.report)?.key ?? 'revenue') as ReportKey;
  const period = resolvePeriod(sp);
  const periodQs = { period: period.key, ...(period.key === 'custom' ? { from: period.from, to: period.to } : {}) };
  const [tables, series] = await Promise.all([buildReport(key, period), key === 'revenue' ? timeSeries(period.from, period.to) : Promise.resolve([])]);
  const byId = (id: string) => tables.find((t) => t.id === id);
  const exportHref = (tableId: string) => `/admin/reports/export?${new URLSearchParams({ report: key, table: tableId, period: period.key, from: period.from, to: period.to })}`;
  const label = REPORTS.find((r) => r.key === key)!.label;

  const tabs = REPORTS.map((r) => ({ key: r.key, label: r.label, href: `/admin/reports?${new URLSearchParams({ report: r.key, ...periodQs })}` }));

  return (
    <>
      <PrintStyles />
      <PageHeader
        title={`${label} report`}
        description={`${period.label} · ${formatDate(period.from)} to ${formatDate(period.to)}`}
        actions={
          <>
            <LinkButton href={`/admin/reports/export?${new URLSearchParams({ report: key, period: period.key, from: period.from, to: period.to })}`} prefetch={false} className="no-print">
              Download all as CSV
            </LinkButton>
            <PrintButton label="Print or save PDF" />
          </>
        }
      />
      <div className="no-print">
        <Tabs items={tabs} active={key} />
      </div>
      <PeriodPicker period={period.key} from={period.from} to={period.to} options={PERIOD_OPTIONS} />

      <div className="space-y-5">
        {key === 'revenue' && (
          <>
            {(() => {
              const t = byId('by-period')!;
              return (
                <section aria-label="Totals" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                  <Stat label="Cash received" value={money(Number(t.total?.cash ?? 0))} />
                  <Stat label="Expenses" value={money(Number(t.total?.expenses ?? 0))} />
                  <Stat label="Net" value={money(Number(t.total?.net ?? 0))} tone={Number(t.total?.net ?? 0) < 0 ? 'danger' : undefined} />
                  <Stat label="Booked value" value={money(Number(t.total?.booked ?? 0))} hint="Events in the period. Not cash." />
                </section>
              );
            })()}
            {['by-period', 'by-service', 'by-method'].every((id) => byId(id)!.rows.length === 0) ? (
              // Nothing at all in the period: one clear message, not a chart, a table of ₹0 days and two empty tables.
              <EmptyState
                title={`Nothing recorded for ${period.label}`}
                description="Payments, refunds and expenses show here as they are recorded, along with the value of confirmed events in the period."
                action={
                  (userCan(user, 'payments.record') || userCan(user, 'expenses.manage')) && (
                    <div className="no-print flex flex-wrap justify-center gap-2">
                      {userCan(user, 'payments.record') && (
                        <LinkButton size="sm" href="/admin/finance/payments?record=1">
                          Record a payment
                        </LinkButton>
                      )}
                      {userCan(user, 'expenses.manage') && (
                        <LinkButton size="sm" href="/admin/finance/expenses?new=1">
                          Add an expense
                        </LinkButton>
                      )}
                    </div>
                  )
                }
              />
            ) : (
              <>
                <Panel>
                  <ColumnChart title="Cash received and expenses" description={period.label} data={series} series={[SERIES.cash, SERIES.expenses]} emptyText="No cash received or expenses in this period." />
                </Panel>
                <ReportTableView table={byId('by-period')!} exportHref={exportHref('by-period')} emptyText="No cash, expenses or booked value in this period." />
                <div className="grid gap-5 xl:grid-cols-2">
                  <ReportTableView table={byId('by-service')!} exportHref={exportHref('by-service')} />
                  <ReportTableView table={byId('by-method')!} exportHref={exportHref('by-method')} />
                </div>
              </>
            )}
          </>
        )}

        {key === 'bookings' && (
          <>
            <div className="grid gap-5 xl:grid-cols-2">
              <Panel>
                <BarList
                  title="Confirmed bookings by service"
                  format="number"
                  data={byId('service')!.rows.map((r) => ({ label: String(r.service), value: Number(r.bookings) }))}
                />
              </Panel>
              <Panel>
                <BarList title="Confirmed bookings by source" format="number" data={byId('source')!.rows.map((r) => ({ label: String(r.source), value: Number(r.bookings) }))} />
              </Panel>
            </div>
            <ReportTableView table={byId('status')!} exportHref={exportHref('status')} />
            <div className="grid gap-5 xl:grid-cols-2">
              <ReportTableView table={byId('service')!} exportHref={exportHref('service')} />
              <ReportTableView table={byId('source')!} exportHref={exportHref('source')} />
            </div>
          </>
        )}

        {key === 'leads' && (
          <>
            {(() => {
              const s = byId('summary')!.rows[0];
              return (
                <section aria-label="Lead summary" className="grid grid-cols-2 gap-3 lg:grid-cols-5">
                  <Stat label="Leads created" value={number(Number(s.created))} />
                  <Stat label="Converted" value={number(Number(s.converted))} />
                  <Stat label="Lost" value={number(Number(s.lost))} />
                  <Stat label="Still open" value={number(Number(s.open))} />
                  <div className="col-span-2 lg:col-span-1">
                    <Stat label="Conversion rate" value={s.rate === null ? '—' : `${s.rate}%`} hint="Converted ÷ (converted + lost)" />
                  </div>
                </section>
              );
            })()}
            <div className="grid gap-5 xl:grid-cols-2">
              <Panel>
                <BarList title="Leads by source" format="number" data={byId('source')!.rows.map((r) => ({ label: String(r.source), value: Number(r.created) }))} />
              </Panel>
              <Panel>
                <BarList title="Why leads were lost" format="number" data={byId('lost-reasons')!.rows.map((r) => ({ label: String(r.reason), value: Number(r.leads) }))} emptyText="No leads lost in this period." />
              </Panel>
            </div>
            <ReportTableView table={byId('source')!} exportHref={exportHref('source')} />
            <ReportTableView table={byId('lost-reasons')!} exportHref={exportHref('lost-reasons')} />
          </>
        )}

        {key === 'customers' && <ReportTableView table={byId('top')!} exportHref={exportHref('top')} linkFor={(r) => (r.id ? `/admin/customers/${r.id}` : null)} />}

        {key === 'team' &&
          (byId('team')!.rows.length === 0 ? (
            <EmptyState title="No team members yet" description="Add the team to see sessions and payouts here." />
          ) : (
            <ReportTableView table={byId('team')!} exportHref={exportHref('team')} linkFor={(r) => (r.id ? `/admin/team/${r.id}` : null)} />
          ))}

        {key === 'expenses' && (
          <>
            <Panel>
              <BarList title="Expenses by category" data={byId('category')!.rows.map((r) => ({ label: String(r.category), value: Number(r.amount) }))} slot={2} />
            </Panel>
            <ReportTableView table={byId('category')!} exportHref={exportHref('category')} />
            <ReportTableView table={byId('vendor')!} exportHref={exportHref('vendor')} />
          </>
        )}
      </div>
    </>
  );
}
