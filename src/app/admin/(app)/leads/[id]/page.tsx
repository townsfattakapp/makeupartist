import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AlertTriangle, Mail, MessageCircle, Phone } from 'lucide-react';
import { requirePageUser, userCan } from '@/lib/server/auth/guard';
import { findLeadDuplicates, getLead } from '@/lib/server/domain/leads';
import { getSettings } from '@/lib/server/domain/settings';
import { listActivities } from '@/lib/server/domain/activities';
import { listTasks } from '@/lib/server/domain/tasks';
import { listAttachments } from '@/lib/server/domain/files';
import { Badge, KeyValue, LinkButton, NoAccess, PageHeader, Panel } from '@/components/admin/primitives';
import { Timeline } from '@/components/admin/Timeline';
import { TasksPanel } from '@/components/admin/TasksPanel';
import { AttachmentsPanel } from '@/components/admin/AttachmentsPanel';
import { WhatsAppComposer } from '@/components/admin/WhatsAppComposer';
import { LEAD_SOURCE_LABELS, LEAD_STATUS_LABELS, LEAD_STATUS_TONES } from '@/lib/constants';
import { formatDate, formatDateTime, money, todayISO, whatsappLink } from '@/lib/format';
import { bookingFormOptions } from '../../bookings/form-data';
import { logLeadContactAction } from '../actions';
import { LeadActions, StageStepper } from './LeadControls';
import { chatPhone, conversationBack } from '../../quotations/links';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const lead = /^[0-9a-f-]{36}$/i.test(id) ? await getLead(id) : null;
  return { title: lead ? `${lead.name} · Lead` : 'Lead' };
}

export default async function LeadPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requirePageUser();
  if (!userCan(user, 'leads.view')) return <NoAccess what="leads" />;
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const lead = await getLead(id);
  if (!lead) notFound();

  const canEdit = userCan(user, 'leads.edit');
  const showMoney = userCan(user, 'finance.view');
  const [activities, tasks, attachments, dupes, opts, { policiesVersion }] = await Promise.all([
    listActivities({ leadId: lead.id }),
    listTasks({ leadId: lead.id }),
    listAttachments({ leadId: lead.id }),
    findLeadDuplicates(lead),
    canEdit ? bookingFormOptions() : Promise.resolve({ services: [], team: [] }),
    getSettings(),
  ]);
  const wa = whatsappLink(lead.whatsapp ?? lead.phone);
  const today = todayISO();

  return (
    <>
      <PageHeader
        back={conversationBack(sp) ?? { href: '/admin/leads', label: 'Leads' }}
        title={lead.name}
        meta={
          <>
            <span className="tabular text-[13px] text-muted">{lead.reference}</span>
            <Badge tone={LEAD_STATUS_TONES[lead.status]} dot>
              {LEAD_STATUS_LABELS[lead.status]}
            </Badge>
            <span className="text-[13px] text-muted">
              via {LEAD_SOURCE_LABELS[lead.source]} · {formatDateTime(lead.createdAt)}
            </span>
          </>
        }
        actions={
          <>
            {userCan(user, 'messages.send') && lead.status !== 'CONVERTED' && <WhatsAppComposer links={{ leadId: lead.id }} defaultTemplate={lead.status === 'NEW' ? 'lead_first_reply' : 'follow_up'} />}
            <LeadActions
              lead={lead}
              canEdit={canEdit}
              canConfirm={userCan(user, 'bookings.confirm')}
              canProjects={userCan(user, 'projects.edit')}
              services={opts.services}
              team={opts.team}
              existingCustomers={dupes.customers.map((c) => ({ id: c.id, name: c.name, phone: c.phone, email: c.email }))}
              showMoney={showMoney}
              initialConvert={sp.convert === '1'}
              quoteNext={sp.then === 'quotation' ? { chat: chatPhone(sp) } : null}
              canEditServices={userCan(user, 'content.manage')}
            />
          </>
        }
      />

      {lead.status === 'CONVERTED' && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-ok/20 bg-ok-bg px-4 py-3 text-sm text-ok">
          <span>Converted {lead.convertedAt ? formatDateTime(lead.convertedAt) : ''}. Manage the work from its {lead.convertedProjectId ? 'project' : 'booking'}.</span>
          <span className="flex gap-2">
            {lead.convertedBookingId && <LinkButton size="sm" href={`/admin/bookings/${lead.convertedBookingId}`}>Open booking</LinkButton>}
            {lead.convertedProjectId && <LinkButton size="sm" href={`/admin/projects/${lead.convertedProjectId}`}>Open project</LinkButton>}
            {lead.customerId && <LinkButton size="sm" href={`/admin/customers/${lead.customerId}`}>Customer</LinkButton>}
          </span>
        </div>
      )}
      {lead.status === 'LOST' && (
        <div className="mb-5 rounded-xl border border-line bg-surface-2 px-4 py-3 text-sm text-ink-2">
          Marked as lost: <span className="font-medium text-ink">{lead.lostReason}</span>
        </div>
      )}
      {lead.status !== 'CONVERTED' && lead.status !== 'LOST' && (
        <div className="mb-5">
          <StageStepper id={lead.id} status={lead.status} canEdit={canEdit} />
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(320px,380px)] lg:grid-rows-[auto_1fr]">
        <div className="min-w-0 space-y-5 lg:col-start-1 lg:row-start-1">
          <Panel title="Enquiry">
            <KeyValue
              items={[
                { label: 'Occasion', value: lead.eventType },
                { label: 'Event date', value: lead.eventDate ? formatDate(lead.eventDate, 'long') : null },
                { label: 'Service', value: [lead.serviceTitle, lead.packageName].filter(Boolean).join(' · ') || null },
                { label: 'Preferred time', value: lead.preferredTime },
                { label: 'Location', value: lead.location },
                { label: 'People', value: String(lead.peopleCount) },
                ...(showMoney
                  ? [
                      { label: 'Client’s budget', value: lead.estimatedBudget ? money(lead.estimatedBudget) : null },
                      { label: 'Quoted', value: lead.quotedAmount ? money(lead.quotedAmount) : null },
                    ]
                  : []),
                { label: 'Assigned to', value: lead.assignedName ?? 'Unassigned' },
                { label: 'Message', value: lead.message && <span className="whitespace-pre-line">{lead.message}</span>, full: true },
              ]}
            />
          </Panel>
        </div>

        <div className="min-w-0 lg:col-start-1 lg:row-start-2">
          <Panel title="Conversation">
            <Timeline
              items={activities}
              links={{ leadId: lead.id }}
              canWrite={canEdit}
              action={logLeadContactAction}
              hint={lead.status === 'NEW' ? 'Logging a call or WhatsApp moves this lead to Contacted.' : 'Logging a conversation clears today’s follow-up.'}
            />
          </Panel>
        </div>

        <div className="min-w-0 space-y-5 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <Panel title="Contact">
            <ul className="space-y-2 text-sm">
              {lead.phone && (
                <li className="flex items-center gap-2">
                  <Phone className="h-3.5 w-3.5 text-muted" />
                  <a href={`tel:${lead.phone}`} className="hover:underline">{lead.phone}</a>
                </li>
              )}
              {wa && (
                <li className="flex items-center gap-2">
                  <MessageCircle className="h-3.5 w-3.5 text-muted" />
                  <a href={wa} target="_blank" rel="noopener" className="hover:underline">
                    {lead.whatsapp ?? lead.phone} (WhatsApp)
                  </a>
                </li>
              )}
              {lead.email && (
                <li className="flex items-center gap-2">
                  <Mail className="h-3.5 w-3.5 text-muted" />
                  <a href={`mailto:${lead.email}`} className="truncate hover:underline">{lead.email}</a>
                </li>
              )}
              {lead.customerId && (
                <li className="pt-1">
                  <Link href={`/admin/customers/${lead.customerId}`} className="text-[13px] text-accent-ink hover:underline">
                    Existing customer profile →
                  </Link>
                </li>
              )}
            </ul>
          </Panel>

          {(lead.termsVersion !== null || lead.whatsappConsent !== null || lead.photoConsent !== null) && (
            <Panel title="Consent" description="The policy agreed on the booking form, and the client’s choices.">
              <KeyValue
                className="sm:grid-cols-1"
                items={[
                  {
                    label: 'Booking policy',
                    value:
                      lead.termsVersion !== null ? (
                        <>
                          Version {lead.termsVersion}
                          {lead.termsAcceptedAt ? `, agreed ${formatDateTime(lead.termsAcceptedAt)}` : ''}
                          {lead.termsVersion !== policiesVersion && <span className="block text-[13px] text-muted">The policy has changed since: now version {policiesVersion}.</span>}
                        </>
                      ) : (
                        'Not agreed online (added by the team)'
                      ),
                  },
                  {
                    label: 'WhatsApp updates',
                    value: lead.whatsappConsent === 'OPTED_IN' ? 'Yes' : lead.whatsappConsent === 'OPTED_OUT' ? 'Opted out' : lead.termsVersion !== null ? 'No (left unticked)' : 'Not asked',
                  },
                  {
                    label: 'Photos may be shared',
                    value: lead.photoConsent === true ? 'Yes' : lead.photoConsent === false ? 'No' : 'Not asked',
                  },
                ]}
              />
            </Panel>
          )}

          {(dupes.leads.length > 0 || (dupes.customers.length > 0 && !lead.customerId)) && (
            <Panel
              title={
                <span className="inline-flex items-center gap-2 text-warn">
                  <AlertTriangle className="h-4 w-4" /> Possible duplicates
                </span>
              }
              description="Same phone number or email."
            >
              <ul className="space-y-2 text-sm">
                {dupes.customers.map((c) => (
                  <li key={c.id}>
                    <Link href={`/admin/customers/${c.id}`} className="font-medium hover:underline">{c.name}</Link>
                    <span className="text-[13px] text-muted"> · customer</span>
                  </li>
                ))}
                {dupes.leads.map((d) => (
                  <li key={d.id}>
                    <Link href={`/admin/leads/${d.id}`} className="font-medium hover:underline">{d.name}</Link>
                    <span className="text-[13px] text-muted">
                      {' '}
                      · {d.reference} · {LEAD_STATUS_LABELS[d.status]} · {formatDate(d.createdAt.slice(0, 10))}
                    </span>
                  </li>
                ))}
              </ul>
              {dupes.customers.length > 0 && !lead.customerId && <p className="mt-3 text-[13px] text-muted">When you convert, you can attach this lead to the existing customer instead of creating a new one.</p>}
            </Panel>
          )}

          <Panel title="Follow-ups">
            <TasksPanel tasks={tasks} links={{ leadId: lead.id }} canEdit={canEdit} now={new Date().toISOString()} today={today} team={opts.team.map((t) => ({ id: t.id, name: t.name }))} />
          </Panel>

          <Panel title="Files">
            <AttachmentsPanel items={attachments} links={{ leadId: lead.id }} canUpload={canEdit} />
          </Panel>
        </div>
      </div>
    </>
  );
}
