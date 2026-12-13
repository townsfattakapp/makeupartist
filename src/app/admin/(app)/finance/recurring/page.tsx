import { requirePageUser, userCan } from '@/lib/server/auth/guard';
import { advanceDueDate, listRecurring } from '@/lib/server/domain/finance';
import { recurringMonthlyEstimate } from '@/lib/server/domain/reports';
import { EXPENSE_CATEGORIES, RECURRING_FREQUENCIES } from '@/lib/constants';
import { addDays, formatDate, money, todayISO } from '@/lib/format';
import { Badge, EmptyState, MobileList, NoAccess, PageHeader, Stat, Table, Td, Th } from '@/components/admin/primitives';
import { FinanceNav } from '../_components/FinanceNav';
import { AddRecurringButton, EditRecurringButton, RecordOccurrenceButton } from './RecurringControls';

export const metadata = { title: 'Recurring expenses' };

export default async function RecurringPage() {
  const user = await requirePageUser();
  if (!userCan(user, 'finance.view')) return <NoAccess what="recurring expenses" />;
  const canManage = userCan(user, 'expenses.manage');
  const [items, monthly] = await Promise.all([listRecurring(), recurringMonthlyEstimate()]);
  const today = todayISO();
  const soon = addDays(today, 7);
  const active = items.filter((i) => i.isActive);
  const overdue = active.filter((i) => i.nextDueDate < today);

  const status = (i: (typeof items)[number]) =>
    !i.isActive ? (
      <Badge tone="neutral">Paused</Badge>
    ) : i.nextDueDate < today ? (
      <Badge tone="danger" dot>
        Overdue
      </Badge>
    ) : i.nextDueDate <= soon ? (
      <Badge tone="warning" dot>
        Due soon
      </Badge>
    ) : (
      <Badge tone="success">Scheduled</Badge>
    );

  return (
    <>
      <PageHeader
        title="Recurring expenses"
        description="Bills that repeat. Recording a payment adds it to expenses and schedules the next one."
        actions={canManage ? <AddRecurringButton today={today} /> : undefined}
      />
      <FinanceNav active="recurring" />

      <section aria-label="Summary" className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Stat label="Active" value={String(active.length)} />
        <Stat label="Overdue" value={String(overdue.length)} tone={overdue.length ? 'danger' : undefined} />
        <div className="col-span-2 lg:col-span-1">
          <Stat label="About per month" value={money(monthly)} hint="Active items converted to a monthly figure" />
        </div>
      </section>

      {items.length === 0 ? (
        <EmptyState title="No recurring expenses yet" description={canManage ? 'Add rent, software subscriptions or salaries to track them on schedule.' : undefined} />
      ) : (
        <>
          <div className="hidden md:block">
            <Table>
              <thead>
                <tr>
                  <Th>Description</Th>
                  <Th>Category</Th>
                  <Th>Repeats</Th>
                  <Th>Next due</Th>
                  <Th>Status</Th>
                  <Th align="right">Amount</Th>
                  <Th>
                    <span className="sr-only">Actions</span>
                  </Th>
                </tr>
              </thead>
              <tbody>
                {items.map((i) => (
                  <tr key={i.id} className={i.isActive ? undefined : 'text-muted'}>
                    <Td>
                      {i.title}
                      {i.vendor && <span className="block text-[13px] text-muted">{i.vendor}</span>}
                    </Td>
                    <Td className="whitespace-nowrap">{EXPENSE_CATEGORIES[i.category]}</Td>
                    <Td>{RECURRING_FREQUENCIES[i.frequency]}</Td>
                    <Td className="whitespace-nowrap">{formatDate(i.nextDueDate)}</Td>
                    <Td>{status(i)}</Td>
                    <Td align="right">{money(i.amount)}</Td>
                    <Td className="whitespace-nowrap text-right">
                      {canManage && (
                        <span className="inline-flex items-center gap-1">
                          {i.isActive && (
                            <RecordOccurrenceButton item={i} nextAfter={advanceDueDate(i.nextDueDate, i.frequency)} expenseDate={i.nextDueDate > today ? today : i.nextDueDate} />
                          )}
                          <EditRecurringButton item={i} today={today} />
                        </span>
                      )}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
          <div className="md:hidden">
            <MobileList>
              {items.map((i) => (
                <li key={i.id} className="px-4 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm text-ink">{i.title}</p>
                      <p className="text-[13px] text-muted">
                        {RECURRING_FREQUENCIES[i.frequency]} · next {formatDate(i.nextDueDate)}
                      </p>
                      <div className="mt-1">{status(i)}</div>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <span className="tabular text-sm font-medium">{money(i.amount)}</span>
                      {canManage && (
                        <span className="inline-flex items-center gap-1">
                          {i.isActive && (
                            <RecordOccurrenceButton item={i} nextAfter={advanceDueDate(i.nextDueDate, i.frequency)} expenseDate={i.nextDueDate > today ? today : i.nextDueDate} />
                          )}
                          <EditRecurringButton item={i} today={today} />
                        </span>
                      )}
                    </div>
                  </div>
                </li>
              ))}
            </MobileList>
          </div>
        </>
      )}
    </>
  );
}
