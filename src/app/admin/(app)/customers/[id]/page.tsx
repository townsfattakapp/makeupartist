import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Mail, MapPin, MessageCircle, Phone } from 'lucide-react';
import { requirePageUser, userCan } from '@/lib/server/auth/guard';
import { customerMoney, customerTermsAccepted, getCustomer, upcomingBookingsBlockingErasure } from '@/lib/server/domain/customers';
import { listBookings, scopeForUser } from '@/lib/server/domain/bookings';
import { listProjects } from '@/lib/server/domain/projects';
import { listLeads } from '@/lib/server/domain/leads';
import { listActivities } from '@/lib/server/domain/activities';
import { listTasks } from '@/lib/server/domain/tasks';
import { listAttachments } from '@/lib/server/domain/files';
import { listPayments } from '@/lib/server/domain/finance';
import { Badge, EmptyState, KeyValue, LinkButton, NoAccess, PageHeader, Panel, Stat } from '@/components/admin/primitives';
import { Timeline } from '@/components/admin/Timeline';
import { TasksPanel } from '@/components/admin/TasksPanel';
import { AttachmentsPanel } from '@/components/admin/AttachmentsPanel';
import { WhatsAppComposer } from '@/components/admin/WhatsAppComposer';
import { Menu, menuItemClass } from '@/components/admin/overlay';
import {
  BOOKING_STATUS_LABELS,
  BOOKING_STATUS_TONES,
  LEAD_STATUS_LABELS,
  LEAD_STATUS_TONES,
  PAYMENT_KINDS,
  PAYMENT_METHODS,
  PROJECT_STATUSES,
  PROJECT_STATUS_TONES,
} from '@/lib/constants';
import { formatDate, formatTimeRange, money, todayISO, whatsappLink } from '@/lib/format';
import { CustomerDialogButton } from '../CustomerForm';
import { ArchiveCustomer } from './ArchiveCustomer';
import { PrivacyPanel } from './PrivacyPanel';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const c = /^[0-9a-f-]{36}$/i.test(id) ? await getCustomer(id) : null;
  return { title: c?.name ?? 'Customer' };
}

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePageUser();
  if (!userCan(user, 'customers.view')) return <NoAccess what="customers" />;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const c = await getCustomer(id);
  if (!c) notFound();

  const showMoney = userCan(user, 'finance.view');
  const canEdit = userCan(user, 'customers.edit');
  const seeBookings = userCan(user, 'bookings.view') || userCan(user, 'bookings.view_own');
  const erased = !!c.anonymisedAt;
  const canErase = canEdit && user.role === 'OWNER' && !erased;
  const [bookings, projects, leads, activities, tasks, attachments, moneySummary, payments, terms, blockers] = await Promise.all([
    seeBookings ? listBookings(scopeForUser(user, { customerId: c.id, sort: 'date_desc', pageSize: 100 })) : Promise.resolve({ rows: [], total: 0 }),
    userCan(user, 'projects.view') ? listProjects({ customerId: c.id }) : Promise.resolve([]),
    userCan(user, 'leads.view') ? listLeads({ customerId: c.id, pageSize: 50 }).then((r) => r.rows) : Promise.resolve([]),
    listActivities({ customerId: c.id }, 60),
    listTasks({ customerId: c.id }),
    listAttachments({ customerId: c.id }),
    showMoney ? customerMoney(c.id) : Promise.resolve(null),
    showMoney ? listPayments({ customerId: c.id, limit: 50 }) : Promise.resolve([]),
    customerTermsAccepted(c.id),
    canErase ? upcomingBookingsBlockingErasure(c.id) : Promise.resolve([]),
  ]);
  const today = todayISO();
  const upcoming = bookings.rows.filter((b) => b.eventDate >= today && b.status !== 'CANCELLED' && b.status !== 'COMPLETED').reverse();
  const past = bookings.rows.filter((b) => !upcoming.includes(b));
  const wa = whatsappLink(c.whatsapp ?? c.phone);

  return (
    <>
      <PageHeader
        back={{ href: '/admin/customers', label: 'Customers' }}
        title={c.name}
        meta={<span className="text-[13px] text-muted">Customer since {formatDate(c.createdAt.slice(0, 10))}{c.source ? ` · ${c.source}` : ''}</span>}
        actions={
          <>
            {!erased && userCan(user, 'messages.send') && <WhatsAppComposer links={{ customerId: c.id }} defaultTemplate="follow_up" />}
            {!erased && userCan(user, 'bookings.edit') && (
              <LinkButton href={`/admin/bookings/new?customer=${c.id}`} variant="primary">
                New booking
              </LinkButton>
            )}
            {canEdit && !erased && <CustomerDialogButton initial={c} variant="secondary" />}
            {canEdit && (
              <Menu>
                {userCan(user, 'projects.edit') && (
                  <Link href={`/admin/projects/new?customer=${c.id}`} className={menuItemClass} role="menuitem">
                    New project
                  </Link>
                )}
                <ArchiveCustomer id={c.id} name={c.name} />
              </Menu>
            )}
          </>
        }
      />

      {erased && (
        <div className="mb-5 rounded-xl border border-line bg-surface-2 px-4 py-3 text-sm text-ink-2" role="status">
          This customer’s personal data was erased on request on {formatDate(c.anonymisedAt!.slice(0, 10))}. Bookings and payments are kept with their amounts, dates and
          references.
        </div>
      )}

      {showMoney && moneySummary && (
        <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Confirmed work" value={money(moneySummary.committedValue)} hint="Agreed value of confirmed bookings and projects" />
          <Stat label="Paid" value={money(moneySummary.received)} tone="success" hint="Cash received, net of refunds (course fees included)" />
          <Stat
            label="Balance due"
            value={money(moneySummary.outstanding)}
            tone={moneySummary.outstanding > 0 ? 'warning' : 'default'}
            hint="Confirmed work, cancellation charges and course fees"
          />
          <Stat label="Bookings" value={bookings.total} hint={upcoming.length ? `${upcoming.length} upcoming` : 'None upcoming'} />
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(320px,380px)] lg:grid-rows-[auto_1fr]">
        <div className="min-w-0 space-y-5 lg:col-start-1 lg:row-start-1">
          {seeBookings && (
            <Panel title="Bookings" actions={!erased && userCan(user, 'bookings.edit') ? <LinkButton size="sm" href={`/admin/bookings/new?customer=${c.id}`}>Add</LinkButton> : undefined} bodyClassName="p-0 sm:p-0">
              {bookings.rows.length === 0 ? (
                <div className="p-5">
                  <EmptyState title="No bookings yet" className="py-8" />
                </div>
              ) : (
                <ul className="divide-y divide-line">
                  {[...upcoming, ...past].map((b) => (
                    <li key={b.id}>
                      <Link href={`/admin/bookings/${b.id}`} className="flex items-start justify-between gap-3 px-4 py-3 hover:bg-surface-2/50 sm:px-5">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-ink">{b.title}</p>
                          <p className="text-[13px] text-muted">
                            {formatDate(b.eventDate)} · {formatTimeRange(b.startTime, b.endTime)}
                            {b.projectReference ? ` · ${b.projectReference}` : ''}
                          </p>
                        </div>
                        <div className="shrink-0 text-right">
                          <Badge tone={BOOKING_STATUS_TONES[b.status]}>{BOOKING_STATUS_LABELS[b.status]}</Badge>
                          {showMoney && b.value !== null && <p className="tabular mt-1 text-[13px] text-muted">{money(b.value)}</p>}
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          )}

          {projects.length > 0 && (
            <Panel title="Projects" bodyClassName="p-0 sm:p-0">
              <ul className="divide-y divide-line">
                {projects.map((p) => (
                  <li key={p.id}>
                    <Link href={`/admin/projects/${p.id}`} className="flex items-start justify-between gap-3 px-4 py-3 hover:bg-surface-2/50 sm:px-5">
                      <div>
                        <p className="text-sm font-medium text-ink">{p.title}</p>
                        <p className="text-[13px] text-muted">
                          {p.reference} · {p.sessionCount} session{p.sessionCount === 1 ? '' : 's'}
                          {p.startDate ? ` · from ${formatDate(p.startDate)}` : ''}
                        </p>
                      </div>
                      <Badge tone={PROJECT_STATUS_TONES[p.status]}>{PROJECT_STATUSES[p.status]}</Badge>
                    </Link>
                  </li>
                ))}
              </ul>
            </Panel>
          )}

          {showMoney && payments.length > 0 && (
            <Panel title="Payments">
              <ul className="divide-y divide-line">
                {payments.map((p) => (
                  <li key={p.id} className="flex items-start justify-between gap-3 py-2.5">
                    <div>
                      <p className="text-sm text-ink">
                        {PAYMENT_KINDS[p.kind]} · {PAYMENT_METHODS[p.method]}
                      </p>
                      <p className="text-[13px] text-muted">
                        {formatDate(p.paidOn)} · {p.receiptNumber} · {p.bookingReference ?? p.projectReference}
                      </p>
                    </div>
                    <span className={`tabular text-sm ${p.kind === 'REFUND' ? 'text-bad' : 'text-ink'}`}>
                      {p.kind === 'REFUND' ? '−' : ''}
                      {money(p.amount)}
                    </span>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
        </div>

        <div className="min-w-0 lg:col-start-1 lg:row-start-2">
          <Panel title="History" description="Everything logged for this customer across leads, bookings and projects.">
            <Timeline items={activities} links={{ customerId: c.id }} canWrite={canEdit} />
          </Panel>
        </div>

        <div className="min-w-0 space-y-5 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <Panel title="Contact">
            <ul className="space-y-2 text-sm">
              {c.phone && (
                <li className="flex items-center gap-2">
                  <Phone className="h-3.5 w-3.5 text-muted" />
                  <a href={`tel:${c.phone}`} className="hover:underline">{c.phone}</a>
                </li>
              )}
              {wa && (
                <li className="flex items-center gap-2">
                  <MessageCircle className="h-3.5 w-3.5 text-muted" />
                  <a href={wa} target="_blank" rel="noopener" className="hover:underline">{c.whatsapp ?? c.phone} (WhatsApp)</a>
                </li>
              )}
              {c.email && (
                <li className="flex items-center gap-2">
                  <Mail className="h-3.5 w-3.5 text-muted" />
                  <a href={`mailto:${c.email}`} className="truncate hover:underline">{c.email}</a>
                </li>
              )}
              {(c.address || c.city) && (
                <li className="flex items-start gap-2">
                  <MapPin className="mt-0.5 h-3.5 w-3.5 text-muted" />
                  <span>{[c.address, c.city].filter(Boolean).join(', ')}</span>
                </li>
              )}
              {!c.phone && !c.email && <li className="text-muted">No contact details yet.</li>}
            </ul>
          </Panel>

          <Panel title="Beauty profile">
            <KeyValue
              className="sm:grid-cols-1"
              items={[
                { label: 'Skin type', value: c.skinType },
                { label: 'Allergies', value: c.allergies && <span className="font-medium text-bad">{c.allergies}</span> },
                { label: 'Preferences', value: c.preferences && <span className="whitespace-pre-line">{c.preferences}</span> },
                { label: 'Private notes', value: c.notes && <span className="whitespace-pre-line">{c.notes}</span> },
              ]}
            />
          </Panel>

          {!erased && (
            <Panel title="Consent & privacy">
              <PrivacyPanel
                id={c.id}
                whatsappConsent={c.whatsappConsent}
                whatsappConsentAt={c.whatsappConsentAt}
                whatsappConsentSource={c.whatsappConsentSource}
                photoConsent={c.photoConsent}
                photoConsentAt={c.photoConsentAt}
                terms={terms}
                blockers={blockers}
                canEdit={canEdit}
                canExport={canEdit && showMoney}
                canErase={canErase}
              />
            </Panel>
          )}

          {leads.length > 0 && (
            <Panel title="Enquiries">
              <ul className="space-y-2 text-sm">
                {leads.map((l) => (
                  <li key={l.id} className="flex items-center justify-between gap-2">
                    <Link href={`/admin/leads/${l.id}`} className="hover:underline">
                      {l.reference} {l.eventType ? `· ${l.eventType}` : ''}
                    </Link>
                    <Badge tone={LEAD_STATUS_TONES[l.status]}>{LEAD_STATUS_LABELS[l.status]}</Badge>
                  </li>
                ))}
              </ul>
            </Panel>
          )}

          <Panel title="Tasks">
            <TasksPanel tasks={tasks} links={{ customerId: c.id }} canEdit={canEdit} now={new Date().toISOString()} today={today} />
          </Panel>

          <Panel title="Files">
            <AttachmentsPanel items={attachments} links={{ customerId: c.id }} canUpload={canEdit} />
          </Panel>
        </div>
      </div>
    </>
  );
}
