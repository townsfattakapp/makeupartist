import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requirePageUser, userCan } from '@/lib/server/auth/guard';
import { getProject, projectCancellationPreview } from '@/lib/server/domain/projects';
import { getCustomer } from '@/lib/server/domain/customers';
import { listBookings } from '@/lib/server/domain/bookings';
import { getContractMoney, listExpenses, listPayments } from '@/lib/server/domain/finance';
import { listActivities } from '@/lib/server/domain/activities';
import { listTasks } from '@/lib/server/domain/tasks';
import { listAttachments } from '@/lib/server/domain/files';
import { getSettings } from '@/lib/server/domain/settings';
import { quotationSummary } from '@/lib/server/domain/quotations';
import { quotationBadge } from '@/lib/quotation';
import { FileText } from 'lucide-react';
import { listTeam } from '@/lib/server/domain/team';
import { Avatar, Badge, EmptyState, KeyValue, LinkButton, NoAccess, PageHeader, Panel } from '@/components/admin/primitives';
import { Timeline } from '@/components/admin/Timeline';
import { TasksPanel } from '@/components/admin/TasksPanel';
import { AttachmentsPanel } from '@/components/admin/AttachmentsPanel';
import { PaymentsPanel } from '@/components/admin/PaymentsPanel';
import { WhatsAppComposer } from '@/components/admin/WhatsAppComposer';
import {
  BLOCKING_BOOKING_STATUSES,
  BOOKING_STATUS_LABELS,
  BOOKING_STATUS_TONES,
  CANCELLED_BY,
  EXPENSE_CATEGORIES,
  PRE_CONFIRMATION_STATUSES,
  PROJECT_STATUSES,
  PROJECT_STATUS_TONES,
  PROJECT_TYPES,
} from '@/lib/constants';
import { formatDate, formatDateTime, formatTimeRange, isUuid, money, roundMoney, todayISO } from '@/lib/format';
import { cn } from '@/lib/cn';
import { ProjectActions } from './ProjectActions';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const p = isUuid(id) ? await getProject(id) : null;
  return { title: p?.title ?? 'Project' };
}

export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePageUser();
  if (!userCan(user, 'projects.view')) return <NoAccess what="projects" />;
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const p = await getProject(id);
  if (!p) notFound();

  const showMoney = userCan(user, 'finance.view');
  const canEdit = userCan(user, 'projects.edit');
  const canConfirm = userCan(user, 'bookings.confirm');
  const closed = p.status === 'CANCELLED' || p.status === 'COMPLETED';
  const canQuote = showMoney && canEdit;
  const [customer, sessions, activities, tasks, attachments, settings, team, contract, payments, expenses, preview, quotation] = await Promise.all([
    getCustomer(p.customerId),
    listBookings({ projectId: p.id, sort: 'date_asc', pageSize: 100 }),
    listActivities({ projectId: p.id }),
    listTasks({ projectId: p.id }),
    listAttachments({ projectId: p.id }),
    getSettings(),
    canEdit ? listTeam({ activeOnly: true }) : Promise.resolve([]),
    showMoney ? getContractMoney('PROJECT', p.id) : Promise.resolve(null),
    showMoney ? listPayments({ projectId: p.id, includeVoided: true }) : Promise.resolve([]),
    showMoney ? listExpenses({ projectId: p.id }) : Promise.resolve([]),
    // What cancelling today would keep and refund, by the project's own policies.
    showMoney && canEdit && canConfirm && !closed ? projectCancellationPreview(p.id, 'CLIENT') : Promise.resolve(null),
    canQuote ? quotationSummary({ kind: 'PROJECT', id: p.id }) : Promise.resolve(null),
  ]);
  const unconfirmed = sessions.rows.filter((s) => PRE_CONFIRMATION_STATUSES.includes(s.status)).length;
  const today = todayISO();
  const expenseTotal = roundMoney(expenses.reduce((s, e) => s + e.amount, 0));

  return (
    <>
      <PageHeader
        back={{ href: '/admin/projects', label: 'Projects' }}
        title={p.title}
        meta={
          <>
            <span className="tabular text-[13px] text-muted">{p.reference}</span>
            <Badge tone={PROJECT_STATUS_TONES[p.status]} dot>
              {PROJECT_STATUSES[p.status]}
            </Badge>
            <span className="text-[13px] text-muted">{PROJECT_TYPES[p.type]}</span>
            {quotation?.latest && (
              <Link href={`/admin/projects/${p.id}/quotation`} className="hover:opacity-80">
                <Badge tone={quotationBadge(quotation.latest, quotation.stale).tone}>
                  {quotation.latest.number} · {quotationBadge(quotation.latest, quotation.stale).label}
                </Badge>
              </Link>
            )}
          </>
        }
        actions={
          <>
            {canQuote && p.status !== 'CANCELLED' && (
              <LinkButton href={`/admin/projects/${p.id}/quotation`}>
                <FileText className="h-4 w-4" /> {quotation?.latest ? 'Quotation' : 'Make quotation'}
              </LinkButton>
            )}
            {userCan(user, 'messages.send') && <WhatsAppComposer links={{ projectId: p.id }} defaultTemplate="follow_up" />}
            <ProjectActions
              project={{ id: p.id, reference: p.reference, status: p.status }}
              canEdit={canEdit}
              canConfirm={canConfirm}
              canAddSession={userCan(user, 'bookings.edit')}
              unconfirmed={unconfirmed}
              hasPayments={payments.some((x) => !x.voidedAt)}
              today={today}
              cancelMoney={
                preview
                  ? { value: preview.value, received: preview.received, eventDate: preview.eventDate, wasConfirmed: preview.wasConfirmed, policy: preview.policy }
                  : null
              }
              canRecordRefund={userCan(user, 'payments.record')}
            />
          </>
        }
      />

      {p.status === 'CANCELLED' && (
        <div className="mb-5 rounded-xl border border-bad/20 bg-bad-bg px-4 py-3 text-sm text-bad">
          {p.cancelledBy ? CANCELLED_BY[p.cancelledBy] : 'Cancelled'}
          {p.cancelledAt ? ` ${formatDateTime(p.cancelledAt)}` : ''}.{p.cancelReason ? ` Reason: ${p.cancelReason.replace(/[.\s]+$/, '')}.` : ''}
          {showMoney && p.cancellationCharge !== null && ` Cancellation charge: ${money(p.cancellationCharge)}.`}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(320px,380px)] lg:grid-rows-[auto_1fr]">
        <div className="min-w-0 space-y-5 lg:col-start-1 lg:row-start-1">
          <Panel
            title="Sessions"
            description={unconfirmed > 0 ? `${unconfirmed} not yet confirmed. Unconfirmed sessions do not hold their dates.` : 'Each session is its own dated appointment.'}
            bodyClassName="p-0 sm:p-0"
          >
            {sessions.rows.length === 0 ? (
              <div className="p-5">
                <EmptyState title="No sessions yet" description="Add each function as a session: haldi, mehendi, sangeet, wedding, reception…" className="py-8" />
              </div>
            ) : (
              <ol className="divide-y divide-line">
                {sessions.rows.map((s) => {
                  const past = s.eventDate < today;
                  const held = BLOCKING_BOOKING_STATUSES.includes(s.status);
                  return (
                    <li key={s.id}>
                      <Link href={`/admin/bookings/${s.id}`} className="flex gap-4 px-4 py-3 hover:bg-surface-2/50 sm:px-5">
                        <div className={cn('w-12 shrink-0 text-center', past && 'opacity-60')}>
                          <div className="text-[12px] tracking-wide text-muted uppercase">{new Intl.DateTimeFormat('en-IN', { month: 'short', timeZone: 'UTC' }).format(new Date(s.eventDate))}</div>
                          <div className="tabular text-xl leading-tight font-semibold text-ink">{Number(s.eventDate.slice(8, 10))}</div>
                          <div className="text-[12px] text-muted">{new Intl.DateTimeFormat('en-IN', { weekday: 'short', timeZone: 'UTC' }).format(new Date(s.eventDate))}</div>
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm font-medium text-ink">{s.title}</p>
                            <Badge tone={BOOKING_STATUS_TONES[s.status]}>{BOOKING_STATUS_LABELS[s.status]}</Badge>
                            {!held && s.status !== 'CANCELLED' && <span className="text-[12px] text-muted">date not held</span>}
                          </div>
                          <p className="text-[13px] text-muted">
                            {formatTimeRange(s.startTime, s.endTime)}
                            {s.location ? ` · ${s.location}` : ''}
                          </p>
                          {s.assignees.length > 0 && (
                            <div className="mt-1.5 flex -space-x-1.5">
                              {s.assignees.map((a) => (
                                <Avatar key={a.id} name={a.name} color={a.color} size={20} />
                              ))}
                            </div>
                          )}
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ol>
            )}
          </Panel>

          <Panel title="Details">
            <KeyValue
              items={[
                { label: 'Client', value: customer && <Link href={`/admin/customers/${customer.id}`} className="hover:underline">{customer.name}</Link> },
                { label: 'Phone', value: customer?.phone },
                { label: 'Venue', value: p.venue },
                { label: 'Location', value: p.location },
                {
                  label: 'Dates',
                  value: p.startDate ? (p.endDate && p.endDate !== p.startDate ? `${formatDate(p.startDate)} – ${formatDate(p.endDate)}` : formatDate(p.startDate)) : null,
                },
                { label: 'Team', value: p.members.length ? p.members.map((m) => (m.role ? `${m.name} (${m.role})` : m.name)).join(', ') : null },
                { label: 'Instructions', value: p.instructions && <span className="whitespace-pre-line">{p.instructions}</span>, full: true },
                ...(customer?.allergies ? [{ label: 'Client allergies', value: <span className="font-medium text-bad">{customer.allergies}</span>, full: true }] : []),
              ]}
            />
          </Panel>
        </div>

        <div className="min-w-0 lg:col-start-1 lg:row-start-2">
          <Panel title="Timeline">
            <Timeline items={activities} links={{ projectId: p.id, customerId: p.customerId }} canWrite={canEdit} />
          </Panel>
        </div>

        <div className="min-w-0 space-y-5 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          {showMoney && contract && (
            <Panel title="Payments" description="One contract for all sessions.">
              <PaymentsPanel
                target={{ projectId: p.id }}
                summary={{ value: contract.value, received: contract.received, balance: contract.balance, status: contract.paymentStatus }}
                payments={payments}
                canRecord={userCan(user, 'payments.record')}
                canVoid={userCan(user, 'payments.void')}
                today={today}
                suggestedAdvance={contract.value > 0 ? roundMoney((contract.value * settings.advancePercent) / 100) : null}
                cancelled={p.status === 'CANCELLED' && p.cancellationCharge !== null}
              />
            </Panel>
          )}

          {showMoney && (
            <Panel title="Job costs" description="Expenses linked to this project or its sessions.">
              {expenses.length === 0 ? (
                <p className="text-sm text-muted">No costs recorded. Link travel, products or freelancer fees to this project from Finance → Expenses.</p>
              ) : (
                <ul className="divide-y divide-line">
                  {expenses.map((e) => (
                    <li key={e.id} className="flex justify-between gap-3 py-2 text-sm">
                      <span className="min-w-0">
                        <span className="block truncate text-ink">{e.title}</span>
                        <span className="text-[13px] text-muted">
                          {EXPENSE_CATEGORIES[e.category]} · {formatDate(e.expenseDate)}
                        </span>
                      </span>
                      <span className="tabular shrink-0">{money(e.amount)}</span>
                    </li>
                  ))}
                </ul>
              )}
              {contract && (
                <dl className="mt-3 space-y-1 border-t border-line pt-3 text-sm">
                  <div className="flex justify-between">
                    <dt className="text-muted">Cash received</dt>
                    <dd className="tabular">{money(contract.received)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-muted">Costs</dt>
                    <dd className="tabular">{expenseTotal > 0 ? "−" : ""}{money(expenseTotal)}</dd>
                  </div>
                  <div className="flex justify-between font-semibold">
                    <dt>Profit so far</dt>
                    <dd className="tabular">{money(roundMoney(contract.received - expenseTotal))}</dd>
                  </div>
                </dl>
              )}
            </Panel>
          )}

          <Panel title="Tasks">
            <TasksPanel tasks={tasks} links={{ projectId: p.id }} canEdit={canEdit} now={new Date().toISOString()} today={today} team={team.map((t) => ({ id: t.id, name: t.name }))} />
          </Panel>

          <Panel title="Files">
            <AttachmentsPanel items={attachments} links={{ projectId: p.id }} canUpload={canEdit} />
          </Panel>
        </div>
      </div>
    </>
  );
}
