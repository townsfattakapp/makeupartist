import { Fragment } from 'react';
import Link from 'next/link';
import { requirePageUser, userCan } from '@/lib/server/auth/guard';
import { TEMPLATE_VARIABLES, listMessages, listTemplates, messageContext, renderTemplate } from '@/lib/server/domain/messages';
import { getSettings } from '@/lib/server/domain/settings';
import { getThread, listConversations, listReady, messageCounts } from '@/lib/server/whatsapp/inbox';
import { whatsappConfig } from '@/lib/server/whatsapp/config';
import { catchUpMessages } from '@/lib/server/whatsapp/catch-up';
import { MESSAGE_STATUS_LABELS } from '@/lib/constants';
import { formatDateTime, normalizePhone, relativeTime } from '@/lib/format';
import { cn } from '@/lib/cn';
import { Badge, EmptyState, NoAccess, PageHeader, Panel, Tabs } from '@/components/admin/primitives';
import { TemplateEditor } from './TemplateEditor';
import { MessageClient } from './MessageClient';
import { ThreadView } from './ThreadView';
import { ReadyList } from './ReadyList';

export const metadata = { title: 'Messages' };

const TABS = { inbox: 'Inbox', ready: 'Ready to send', log: 'Message log', templates: 'Templates' } as const;
type Tab = keyof typeof TABS;
const CHANNEL_LABELS: Record<string, string> = { WHATSAPP: 'WhatsApp', SMS: 'SMS', EMAIL: 'Email' };

export default async function MessagesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requirePageUser();
  const canSend = userCan(user, 'messages.send');
  const canManage = userCan(user, 'templates.manage');
  if (!canSend && !canManage) return <NoAccess what="messages" />;
  const sp = await searchParams;
  const tab = (sp.tab && sp.tab in TABS && (canSend || sp.tab === 'templates') ? sp.tab : canSend ? 'inbox' : 'templates') as Tab;
  const visibleTabs = (Object.keys(TABS) as Tab[]).filter((t) => t === 'templates' || canSend);
  const api = whatsappConfig();
  if (canSend) await catchUpMessages();
  const counts = canSend ? await messageCounts() : { unread: 0, ready: 0 };

  return (
    <>
      <PageHeader
        title="Messages"
        description={
          api.canSend
            ? 'WhatsApp conversations with clients. Booking messages go out automatically to clients who agreed to updates; anything that needs a person waits in “Ready to send”.'
            : 'WhatsApp messages with clients. The WhatsApp Business API is not connected, so messages open in WhatsApp on your phone or computer and you send them.'
        }
        actions={
          <>
            {userCan(user, 'settings.manage') && (
              <Link href="/admin/settings/integrations" className="text-[13px] text-accent-ink hover:underline">
                {api.canSend ? 'WhatsApp connected' : 'Connect WhatsApp'}
              </Link>
            )}
            {tab === 'templates' && canManage ? <NewTemplate /> : null}
          </>
        }
      />
      <Tabs
        active={tab}
        items={visibleTabs.map((t) => ({
          key: t,
          label: TABS[t],
          href: `/admin/messages?tab=${t}`,
          count: t === 'inbox' && counts.unread ? counts.unread : t === 'ready' && counts.ready ? counts.ready : undefined,
        }))}
      />
      {tab === 'inbox' && <Inbox q={sp.q} phone={sp.phone} apiConnected={api.canSend} receiving={api.canReceive} />}
      {tab === 'ready' && <Ready apiConnected={api.canSend} />}
      {tab === 'log' && <Log q={sp.q} />}
      {tab === 'templates' && <Templates canManage={canManage} apiConnected={api.canSend} />}
    </>
  );
}

async function NewTemplate() {
  const settings = await getSettings();
  return <TemplateEditor variables={[...TEMPLATE_VARIABLES]} sample={sampleVars(settings.studioName)} />;
}

/** Example values for the template preview only. Never stored or sent. */
function sampleVars(studioName: string): Record<string, string> {
  return {
    customer_name: 'Priya',
    studio_name: studioName,
    studio_phone: '+91 98xxx xxxxx',
    reference: 'KP-B27-0042',
    service: 'Bridal makeup',
    event_date: 'Sunday, 14 February 2027',
    event_time: '6:00 am – 9:00 am',
    location: 'Bandra, Mumbai',
    amount: '₹45,000',
    balance: '₹31,500',
    advance_amount: '₹13,500',
    balance_due_date: 'Friday, 12 February 2027',
    receipt_number: 'KP-R27-0007',
    payment_amount: '₹13,500',
    charge_description: 'Overtime (1 hour)',
    charge_amount: '₹2,000',
    previous_date: 'Saturday, 6 February 2027',
    cancellation_charge: '₹13,500',
    refund_amount: '₹0',
    quotation_number: 'KP-B27-0042-Q1',
    quotation_link: 'https://example.com/quote/…',
    valid_until: 'Sunday, 24 January 2027',
    reschedule_fee: '₹1,500',
    task_date: '12 February 2027',
    course: 'Professional makeup course',
  };
}

// ---- Inbox --------------------------------------------------------------------------

async function Inbox({ q, phone: rawPhone, apiConnected, receiving }: { q?: string; phone?: string; apiConnected: boolean; receiving: boolean }) {
  const phone = normalizePhone(rawPhone);
  const [conversations, thread] = await Promise.all([listConversations({ q }), phone ? getThread(phone) : Promise.resolve(null)]);
  const templates = thread
    ? await (async () => {
        const [all, ctx] = await Promise.all([listTemplates(true), messageContext({ customerId: thread.customerId, leadId: thread.leadId, academyApplicationId: thread.academyApplicationId })]);
        return all.filter((t) => t.channel === 'WHATSAPP').map((t) => ({ key: t.key, name: t.name, body: renderTemplate(t.body, ctx.vars), approved: !!t.waTemplateName }));
      })()
    : [];

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(280px,340px)_minmax(0,1fr)]">
      <div className={cn('min-w-0 space-y-4', thread && 'hidden lg:block')}>
        <form className="flex gap-2" action="/admin/messages">
          <input type="hidden" name="tab" value="inbox" />
          <input name="q" defaultValue={q} placeholder="Search name or number" aria-label="Search conversations" className="h-9 min-w-0 flex-1 rounded-lg border border-line bg-surface px-3 text-sm" />
          <button className="h-9 rounded-lg bg-ink px-4 text-sm font-medium text-bg">Search</button>
        </form>
        {conversations.length === 0 ? (
          <EmptyState
            title={q ? 'No conversations match' : 'No conversations yet'}
            description={
              q
                ? 'Try a different name or number.'
                : receiving
                  ? 'Client messages to the studio’s WhatsApp number appear here, along with everything the team sends.'
                  : 'Messages the team sends appear here. Connect the WhatsApp Business API to receive client replies too.'
            }
          />
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface">
            {conversations.map((c) => (
              <li key={c.phone}>
                <Link
                  href={`/admin/messages?tab=inbox&phone=${c.phone}${q ? `&q=${encodeURIComponent(q)}` : ''}`}
                  className={cn('block px-4 py-3 hover:bg-surface-2', phone === c.phone && 'bg-surface-2')}
                  aria-current={phone === c.phone ? 'page' : undefined}
                >
                  <div className="flex items-baseline justify-between gap-3">
                    <p className={cn('truncate text-sm', c.unseen ? 'font-semibold text-ink' : 'font-medium text-ink')}>{c.name ?? `+${c.phone}`}</p>
                    <span className="shrink-0 text-[12px] text-muted">{relativeTime(c.lastAt)}</span>
                  </div>
                  <div className="mt-0.5 flex items-center justify-between gap-3">
                    <p className="line-clamp-1 text-[13px] text-ink-2">
                      {c.lastDirection === 'OUT' && <span className="text-muted">You: </span>}
                      {c.lastBody}
                    </p>
                    {c.unseen > 0 && (
                      <span className="tabular flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-ink px-1.5 text-[12px] font-semibold text-bg">{c.unseen}</span>
                    )}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
        <Panel title="Message a client" description={apiConnected ? 'Send from the studio number, or open WhatsApp.' : 'Opens WhatsApp with a template filled in from their record.'}>
          <MessageClient />
        </Panel>
      </div>
      <div className={cn('min-w-0', !thread && 'hidden lg:block')}>
        {thread ? (
          <ThreadView
            key={thread.phone}
            thread={{ ...thread, messages: thread.messages.map((m) => ({ ...m, statusLabel: MESSAGE_STATUS_LABELS[m.status] ?? m.status })) }}
            apiConnected={apiConnected}
            templates={templates}
            backHref={`/admin/messages?tab=inbox${q ? `&q=${encodeURIComponent(q)}` : ''}`}
          />
        ) : (
          <EmptyState title="Choose a conversation" description="Pick a client on the left to see the whole conversation and reply." className="h-full min-h-64" />
        )}
      </div>
    </div>
  );
}

// ---- Ready to send ----------------------------------------------------------------------

async function Ready({ apiConnected }: { apiConnected: boolean }) {
  const items = await listReady(60);
  if (!items.length) {
    return (
      <EmptyState
        title="Nothing waiting"
        description={
          apiConnected
            ? 'Booking messages that cannot go out automatically (for example, the client has not agreed to WhatsApp updates) wait here for one-tap sending.'
            : 'Booking confirmations, receipts and reminders wait here for one-tap sending until the WhatsApp Business API is connected.'
        }
      />
    );
  }
  return (
    <div className="space-y-3">
      <p className="text-[13px] text-muted">
        Each message is filled in from the client’s record now. “Open in WhatsApp” opens it on this device for you to send; it is then marked as done here.
      </p>
      <ReadyList items={items} apiConnected={apiConnected} />
    </div>
  );
}

// ---- Log ----------------------------------------------------------------------------------

async function Log({ q }: { q?: string }) {
  const messages = await listMessages({ q, limit: 200 });
  return (
    <div className="min-w-0">
      <form className="mb-4 flex gap-2" action="/admin/messages">
        <input type="hidden" name="tab" value="log" />
        <input name="q" defaultValue={q} placeholder="Search client, number, reference or text" aria-label="Search messages" className="h-9 min-w-0 flex-1 rounded-lg border border-line bg-surface px-3 text-sm sm:max-w-80" />
        <button className="h-9 rounded-lg bg-ink px-4 text-sm font-medium text-bg">Search</button>
        {q && (
          <Link href="/admin/messages?tab=log" className="flex h-9 items-center px-2 text-sm text-muted hover:text-ink">
            Clear
          </Link>
        )}
      </form>
      {messages.length === 0 ? (
        <EmptyState
          title={q ? 'No messages match' : 'No messages yet'}
          description={q ? 'Try a different name, number or reference.' : 'Use the WhatsApp button on a lead, booking or project. Every message sent, received or opened is recorded here.'}
        />
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface">
          {messages.map((m) => {
            const ref = m.bookingId
              ? { href: `/admin/bookings/${m.bookingId}`, label: m.bookingReference }
              : m.projectId
                ? { href: `/admin/projects/${m.projectId}`, label: m.projectReference }
                : m.leadId
                  ? { href: `/admin/leads/${m.leadId}`, label: m.leadReference }
                  : null;
            const who = m.customerName ?? m.leadName;
            return (
              <li key={m.id} className="px-4 py-3 sm:px-5">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <p className="text-sm font-medium text-ink">
                    <span className="mr-1.5 text-[13px] font-normal text-muted">{m.direction === 'IN' ? 'From' : 'To'}</span>
                    {who ? (
                      m.customerId ? (
                        <Link href={`/admin/customers/${m.customerId}`} className="hover:underline">
                          {who}
                        </Link>
                      ) : (
                        who
                      )
                    ) : (
                      m.toAddress
                    )}
                    {who && <span className="tabular ml-2 text-[13px] font-normal text-muted">{m.toAddress}</span>}
                  </p>
                  <p className="text-[13px] text-muted">{formatDateTime(m.createdAt)}</p>
                </div>
                <p className="mt-1 line-clamp-3 text-[13px] whitespace-pre-line text-ink-2">{m.body}</p>
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[13px] text-muted">
                  <Badge tone={m.status === 'FAILED' ? 'danger' : m.status === 'PREPARED' ? 'neutral' : m.status === 'RECEIVED' ? 'info' : 'success'}>
                    {m.status === 'PREPARED' ? `Opened in ${CHANNEL_LABELS[m.channel] ?? m.channel}` : MESSAGE_STATUS_LABELS[m.status] ?? m.status}
                  </Badge>
                  {m.templateKey && <span className="font-mono">{m.templateKey}</span>}
                  {ref?.label && (
                    <Link href={ref.href} className="text-accent-ink hover:underline">
                      {ref.label}
                    </Link>
                  )}
                  {m.createdByName ? <span>by {m.createdByName}</span> : m.direction === 'OUT' && m.provider === 'WHATSAPP_API' ? <span>sent automatically</span> : null}
                  {m.phone && (
                    <Link href={`/admin/messages?tab=inbox&phone=${m.phone}`} className="hover:text-ink hover:underline">
                      Conversation
                    </Link>
                  )}
                </div>
                {m.error && <p className="mt-1 text-[13px] text-bad">{m.error}</p>}
              </li>
            );
          })}
        </ul>
      )}
      {messages.some((m) => m.status === 'PREPARED') && (
        <p className="mt-3 text-[13px] text-muted">
          “Opened in WhatsApp” means WhatsApp was opened with this text on a team member’s device. Whether it was sent is only known on that device.
        </p>
      )}
    </div>
  );
}

// ---- Templates --------------------------------------------------------------------------

async function Templates({ canManage, apiConnected }: { canManage: boolean; apiConnected: boolean }) {
  const [templates, settings] = await Promise.all([listTemplates(), getSettings()]);
  const sample = sampleVars(settings.studioName);
  if (templates.length === 0) {
    return <EmptyState title="No templates yet" description="Templates keep replies consistent and save typing." action={canManage ? <TemplateEditor variables={[...TEMPLATE_VARIABLES]} sample={sample} /> : undefined} />;
  }
  return (
    <>
      {apiConnected && (
        <p className="mb-4 max-w-3xl text-[13px] text-muted">
          To reach a client more than 24 hours after their last message, WhatsApp needs a matching template approved by Meta. Open a template, use “Copy for Meta” to
          submit the text in WhatsApp Manager, then enter the approved template name here.
        </p>
      )}
      <ul className="grid gap-3 md:grid-cols-2">
        {templates.map((t) => (
          <li key={t.id} className={`flex flex-col rounded-[var(--radius-card)] border border-line bg-surface p-4 ${t.isActive ? '' : 'opacity-70'}`}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-medium text-ink">{t.name}</p>
                <p className="font-mono text-[12px] text-muted">{t.key}</p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                {!t.isActive && <Badge>Inactive</Badge>}
                {t.channel === 'WHATSAPP' && t.waTemplateName && <Badge tone="success">Meta approved</Badge>}
                <Badge tone={t.channel === 'WHATSAPP' ? 'info' : 'neutral'}>{CHANNEL_LABELS[t.channel]}</Badge>
              </div>
            </div>
            <p className="mt-3 line-clamp-5 flex-1 text-[13px] leading-relaxed whitespace-pre-line text-ink-2">
              {t.body.split(/(\{\{\s*[a-z_]+\s*\}\})/g).map((part, i) =>
                /^\{\{/.test(part) ? (
                  <span key={i} className="rounded bg-accent-soft px-1 font-mono text-[12px] text-accent-ink">
                    {part.replace(/[{}\s]/g, '')}
                  </span>
                ) : (
                  <Fragment key={i}>{part}</Fragment>
                ),
              )}
            </p>
            {t.waTemplateName && (
              <p className="mt-2 text-[12px] text-muted">
                Meta template <span className="font-mono">{t.waTemplateName}</span> ({t.waLanguage})
              </p>
            )}
            {canManage && (
              <div className="mt-3 flex justify-end border-t border-line pt-2">
                <TemplateEditor template={t} variables={[...TEMPLATE_VARIABLES]} sample={sample} />
              </div>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
