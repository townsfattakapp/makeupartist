import Link from 'next/link';
import { notFound } from 'next/navigation';
import { FileText, Mail, MapPin, Phone } from 'lucide-react';
import { requirePageUser, userCan } from '@/lib/server/auth/guard';
import { getBooking } from '@/lib/server/domain/bookings';
import { getCustomer } from '@/lib/server/domain/customers';
import { getContractMoney, listPayments } from '@/lib/server/domain/finance';
import { policiesForBooking } from '@/lib/server/domain/charges';
import { listActivities } from '@/lib/server/domain/activities';
import { listTasks } from '@/lib/server/domain/tasks';
import { listAttachments } from '@/lib/server/domain/files';
import { listTeam } from '@/lib/server/domain/team';
import { getSettings } from '@/lib/server/domain/settings';
import { quotationSummary } from '@/lib/server/domain/quotations';
import { quotationBadge } from '@/lib/quotation';
import { BOOKING_STATUS_LABELS, BOOKING_STATUS_TONES, CANCELLED_BY, TENTATIVE_BOOKING_STATUSES } from '@/lib/constants';
import { formatDate, formatDateTime, formatTimeRange, money, roundMoney, todayISO } from '@/lib/format';
import { Badge, KeyValue, LinkButton, NoAccess, PageHeader, Panel } from '@/components/admin/primitives';
import { Timeline } from '@/components/admin/Timeline';
import { TasksPanel } from '@/components/admin/TasksPanel';
import { AttachmentsPanel } from '@/components/admin/AttachmentsPanel';
import { PaymentsPanel } from '@/components/admin/PaymentsPanel';
import { WhatsAppComposer } from '@/components/admin/WhatsAppComposer';
import { BookingActions } from './BookingActions';
import { ChargesPanel } from './ChargesPanel';
import { TeamPanel } from './TeamPanel';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const b = /^[0-9a-f-]{36}$/i.test(id) ? await getBooking(id) : null;
  return { title: b ? `${b.reference} · ${b.customerName}` : 'Booking' };
}

export default async function BookingPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePageUser();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const b = await getBooking(id);
  if (!b) notFound();

  const seeAll = userCan(user, 'bookings.view');
  if (!seeAll) {
    const mine = userCan(user, 'bookings.view_own') && !!user.teamMemberId && b.assignments.some((a) => a.teamMemberId === user.teamMemberId);
    if (!mine) return <NoAccess what="this booking" />;
  }

  const showMoney = userCan(user, 'finance.view');
  const canEdit = userCan(user, 'bookings.edit');
  const canConfirm = userCan(user, 'bookings.confirm');
  const contract = b.projectId ? { kind: 'PROJECT' as const, id: b.projectId } : { kind: 'BOOKING' as const, id: b.id };
  // Quotations are made on the booking, or on the project for a project session.
  const canQuote = showMoney && userCan(user, b.projectId ? 'projects.edit' : 'bookings.edit');

  const [customer, settings, activities, tasks, attachments, team, contractMoney, payments, policy, quotation] = await Promise.all([
    getCustomer(b.customerId),
    getSettings(),
    listActivities({ bookingId: b.id }),
    listTasks({ bookingId: b.id }),
    listAttachments({ bookingId: b.id }),
    canEdit ? listTeam({ activeOnly: true }) : Promise.resolve([]),
    showMoney ? getContractMoney(contract.kind, contract.id) : Promise.resolve(null),
    showMoney ? listPayments(b.projectId ? { projectId: b.projectId, includeVoided: true } : { bookingId: b.id, includeVoided: true }) : Promise.resolve([]),
    // The policies this booking was confirmed under (or today's, before confirmation).
    policiesForBooking(b.id),
    canQuote ? quotationSummary(contract) : Promise.resolve(null),
  ]);
  const quotationHref = b.projectId ? `/admin/projects/${b.projectId}/quotation` : `/admin/bookings/${b.id}/quotation`;

  const hasPayments = payments.some((p) => !p.voidedAt);
  const now = new Date().toISOString();
  const today = todayISO();
  const tentative = TENTATIVE_BOOKING_STATUSES.includes(b.status);
  const links = { bookingId: b.id, customerId: b.customerId, ...(b.projectId ? { projectId: b.projectId } : {}) };

  return (
    <>
      <PageHeader
        back={b.projectId ? { href: `/admin/projects/${b.projectId}`, label: b.projectTitle ?? 'Project' } : { href: '/admin/bookings', label: 'Bookings' }}
        title={b.title}
        meta={
          <>
            <span className="tabular text-[13px] text-muted">{b.reference}</span>
            <Badge tone={BOOKING_STATUS_TONES[b.status]} dot>
              {BOOKING_STATUS_LABELS[b.status]}
            </Badge>
            {tentative && <span className="text-[13px] text-muted">Tentative hold, not blocking the date</span>}
            {b.projectId && (
              <Link href={`/admin/projects/${b.projectId}`} className="text-[13px] text-accent-ink hover:underline">
                Part of {b.projectReference}
              </Link>
            )}
            {quotation?.latest && (
              <Link href={quotationHref} className="hover:opacity-80">
                <Badge tone={quotationBadge(quotation.latest, quotation.stale).tone}>
                  {quotation.latest.number} · {quotationBadge(quotation.latest, quotation.stale).label}
                </Badge>
              </Link>
            )}
          </>
        }
        actions={
          <>
            {canQuote && b.status !== 'CANCELLED' && (
              <LinkButton href={quotationHref}>
                <FileText className="h-4 w-4" /> {quotation?.latest ? 'Quotation' : 'Make quotation'}
              </LinkButton>
            )}
            {userCan(user, 'messages.send') && <WhatsAppComposer links={{ bookingId: b.id }} defaultTemplate={b.status === 'CONFIRMED' ? 'booking_confirmed' : 'appointment_reminder'} />}
            {(canEdit || canConfirm) && (
              <BookingActions
                booking={{
                  id: b.id,
                  reference: b.reference,
                  status: b.status,
                  eventDate: b.eventDate,
                  startTime: b.startTime,
                  endTime: b.endTime,
                  assignees: b.assignments.map((a) => a.teamMemberId),
                }}
                canEdit={canEdit}
                canConfirm={canConfirm}
                hasPayments={hasPayments}
                received={contractMoney ? contractMoney.received : null}
                isProjectSession={!!b.projectId}
                projectReference={b.projectReference}
                today={today}
                rescheduleCount={b.rescheduleCount}
                policy={showMoney ? policy : null}
                cancelMoney={
                  showMoney && contractMoney && !b.projectId
                    ? {
                        value: contractMoney.value,
                        received: contractMoney.received,
                        eventDate: b.eventDate,
                        wasConfirmed: !!b.confirmedAt || !!b.policySnapshot,
                        policy,
                      }
                    : null
                }
                canRecordRefund={userCan(user, 'payments.record')}
              />
            )}
          </>
        }
      />

      {b.status === 'CANCELLED' && (
        <div className="mb-5 rounded-xl border border-bad/20 bg-bad-bg px-4 py-3 text-sm text-bad">
          {b.cancelledBy ? CANCELLED_BY[b.cancelledBy] : 'Cancelled'} {b.cancelledAt ? formatDateTime(b.cancelledAt) : ''}. {b.cancelReason ? `Reason: ${b.cancelReason.replace(/[.\s]+$/, '')}.` : ''}
          {showMoney && b.cancellationCharge !== null && !b.projectId && <> Cancellation charge: {money(b.cancellationCharge)}.</>}
        </div>
      )}

      {/* Phones: details, then client/payments/team, then the timeline. Desktop: two columns. */}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(320px,380px)] lg:grid-rows-[auto_1fr]">
        <div className="min-w-0 space-y-5 lg:col-start-1 lg:row-start-1">
          <Panel title="Appointment">
            <KeyValue
              items={[
                { label: 'Date', value: formatDate(b.eventDate, 'long') },
                { label: 'Time', value: formatTimeRange(b.startTime, b.endTime) },
                { label: 'Event', value: b.eventType },
                { label: 'Service', value: [b.serviceTitle, b.packageName].filter(Boolean).join(' · ') || null },
                { label: 'Location', value: b.location },
                { label: 'Venue', value: b.venue },
                { label: 'People', value: String(b.peopleCount) },
                { label: 'Travel buffer', value: `${b.travelBufferMinutes ?? settings.travelBufferMinutes} min before and after` },
                { label: 'Client requirements', value: b.requirements && <span className="whitespace-pre-line">{b.requirements}</span>, full: true },
                { label: 'Internal notes', value: b.internalNotes && <span className="whitespace-pre-line">{b.internalNotes}</span>, full: true },
              ]}
            />
            {b.confirmedAt && <p className="mt-4 text-[13px] text-muted">Confirmed {formatDateTime(b.confirmedAt)}</p>}
          </Panel>

          {showMoney && (!b.projectId || b.items.length > 0 || canEdit) && (
            <Panel title={b.projectId ? 'Session charges' : 'Price'}>
              <ChargesPanel
                bookingId={b.id}
                baseLabel={[b.serviceTitle, b.packageName].filter(Boolean).join(' · ') || 'Quoted amount'}
                quotedAmount={b.projectId ? null : b.quotedAmount}
                discountAmount={b.projectId ? 0 : b.discountAmount}
                items={b.items.map((i) => ({ id: i.id, kind: i.kind, description: i.description, quantity: i.quantity, unitPrice: i.unitPrice, minutes: i.minutes }))}
                policy={policy}
                startTime={b.startTime}
                endTime={b.endTime}
                artists={Math.max(1, b.assignments.length)}
                canCharge={canEdit && b.status !== 'CANCELLED'}
                cancellationCharge={b.status === 'CANCELLED' && !b.projectId ? b.cancellationCharge : null}
                isProjectSession={!!b.projectId}
              />
            </Panel>
          )}

        </div>

        <div className="min-w-0 lg:col-start-1 lg:row-start-2">
          <Panel title="Timeline">
            <Timeline items={activities} links={links} canWrite={canEdit} />
          </Panel>
        </div>

        <div className="min-w-0 space-y-5 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          {customer && (
            <Panel
              title={
                <Link href={`/admin/customers/${customer.id}`} className="hover:underline">
                  {customer.name}
                </Link>
              }
              description="Client"
            >
              <ul className="space-y-2 text-sm">
                {customer.phone && (
                  <li className="flex items-center gap-2">
                    <Phone className="h-3.5 w-3.5 text-muted" />
                    <a href={`tel:${customer.phone}`} className="hover:underline">
                      {customer.phone}
                    </a>
                  </li>
                )}
                {customer.email && (
                  <li className="flex items-center gap-2">
                    <Mail className="h-3.5 w-3.5 text-muted" />
                    <a href={`mailto:${customer.email}`} className="truncate hover:underline">
                      {customer.email}
                    </a>
                  </li>
                )}
                {customer.city && (
                  <li className="flex items-center gap-2">
                    <MapPin className="h-3.5 w-3.5 text-muted" />
                    {customer.city}
                  </li>
                )}
              </ul>
              {(customer.skinType || customer.allergies || customer.preferences) && (
                <KeyValue
                  className="mt-4 border-t border-line pt-4 sm:grid-cols-1"
                  items={[
                    ...(customer.skinType ? [{ label: 'Skin type', value: customer.skinType }] : []),
                    ...(customer.allergies ? [{ label: 'Allergies', value: <span className="font-medium text-bad">{customer.allergies}</span> }] : []),
                    ...(customer.preferences ? [{ label: 'Preferences', value: customer.preferences }] : []),
                  ]}
                />
              )}
            </Panel>
          )}

          {showMoney && contractMoney && (
            <Panel
              title="Payments"
              description={b.projectId ? `Tracked on ${b.projectReference} for the whole project.` : undefined}
              actions={b.projectId ? <LinkButton size="sm" href={`/admin/projects/${b.projectId}`}>Open project</LinkButton> : undefined}
            >
              <PaymentsPanel
                target={b.projectId ? { projectId: b.projectId } : { bookingId: b.id }}
                summary={{ value: contractMoney.value, received: contractMoney.received, balance: contractMoney.balance, status: contractMoney.paymentStatus }}
                payments={payments}
                canRecord={userCan(user, 'payments.record')}
                canVoid={userCan(user, 'payments.void')}
                today={today}
                suggestedAdvance={contractMoney.value > 0 ? roundMoney((contractMoney.value * settings.advancePercent) / 100) : null}
                cancelled={b.status === 'CANCELLED' && !b.projectId && b.cancellationCharge !== null}
              />
            </Panel>
          )}

          <Panel title="Team">
            <TeamPanel bookingId={b.id} assignments={b.assignments} showFees={showMoney} canEditFees={showMoney && userCan(user, 'team.manage')} />
          </Panel>

          <Panel title="Tasks">
            <TasksPanel tasks={tasks} links={{ bookingId: b.id }} canEdit={canEdit || userCan(user, 'payments.record')} now={now} today={today} team={team.map((m) => ({ id: m.id, name: m.name }))} />
          </Panel>

          <Panel title="Files">
            <AttachmentsPanel items={attachments} links={{ bookingId: b.id }} canUpload={canEdit} />
          </Panel>
        </div>
      </div>
    </>
  );
}
