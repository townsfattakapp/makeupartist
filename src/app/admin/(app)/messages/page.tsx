import { Fragment } from 'react';
import Link from 'next/link';
import { requirePageUser, userCan } from '@/lib/server/auth/guard';
import { TEMPLATE_VARIABLES, listMessages, listTemplates, messageContext, renderTemplate } from '@/lib/server/domain/messages';
import { getSettings } from '@/lib/server/domain/settings';
import { getLead } from '@/lib/server/domain/leads';
import { openQuoteTargets } from '@/lib/server/domain/quotations';
import { getThread, listConversations, listReady, messageCounts } from '@/lib/server/whatsapp/inbox';
import { whatsappConfig } from '@/lib/server/whatsapp/config';
import { catchUpMessages } from '@/lib/server/whatsapp/catch-up';
import { BOOKING_STATUS_LABELS, MESSAGE_STATUS_LABELS, OPEN_LEAD_STATUSES, PROJECT_STATUSES, type BookingStatus, type ProjectStatus } from '@/lib/constants';
import { formatDate, formatDateTime, formatPhone, initials, listTime, normalizePhone } from '@/lib/format';
import { quotationBadge } from '@/lib/quotation';
import { cn } from '@/lib/cn';
import { AlertCircle, Check, CheckCheck, Clock, ExternalLink, Info, MessagesSquare, Phone, Search, X } from 'lucide-react';
import { Badge, EmptyState, NoAccess, PageHeader, Tabs } from '@/components/admin/primitives';
import type { SessionUser } from '@/lib/server/auth/session';
import { TemplateEditor } from './TemplateEditor';
import { NewConversation } from './NewConversation';
import { ThreadView, type QuoteChoices } from './ThreadView';
import { quoteHref } from '../quotations/links';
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
            ? 'WhatsApp messages with your clients. Booking messages go out on their own; anything that needs you waits in “Ready to send”.'
            : 'WhatsApp messages with your clients, kept in one place.'
        }
        actions={
          <>
            <ConnectionStatus connected={api.canSend} canManage={userCan(user, 'settings.manage')} />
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
      {tab === 'inbox' && (
        <Inbox
          q={sp.q}
          phone={sp.phone}
          unreadOnly={sp.show === 'unread'}
          unreadCount={counts.unread}
          apiConnected={api.canSend}
          receiving={api.canReceive}
          user={user}
        />
      )}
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

/** Whether messages go out from the studio number, or open in WhatsApp on this device. */
function ConnectionStatus({ connected, canManage }: { connected: boolean; canManage: boolean }) {
  const text = connected ? 'Studio number connected' : 'Messages open in WhatsApp';
  const cls = 'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-line bg-surface px-2.5 py-1 text-[12px] text-ink-2';
  const dot = <span className={cn('h-2 w-2 rounded-full', connected ? 'bg-ok' : 'bg-line-strong')} aria-hidden />;
  if (!canManage) {
    return (
      <span className={cls}>
        {dot}
        {text}
      </span>
    );
  }
  return (
    <Link href="/admin/settings/integrations" className={cn(cls, 'hover:border-line-strong hover:text-ink')} title={connected ? 'WhatsApp settings' : 'Connect the studio’s WhatsApp number'}>
      {dot}
      {text}
      {!connected && <span className="text-accent-ink">· Connect</span>}
    </Link>
  );
}

const inboxHref = (o: { q?: string; unreadOnly?: boolean; phone?: string }) => {
  const p = new URLSearchParams({ tab: 'inbox' });
  if (o.unreadOnly) p.set('show', 'unread');
  if (o.q) p.set('q', o.q);
  if (o.phone) p.set('phone', o.phone);
  return `/admin/messages?${p}`;
};

function LastStatus({ status }: { status: string }) {
  const cls = 'h-3.5 w-3.5 shrink-0';
  const label = MESSAGE_STATUS_LABELS[status as keyof typeof MESSAGE_STATUS_LABELS] ?? status;
  const icon =
    status === 'READ' ? (
      <CheckCheck className={cn(cls, 'text-info')} />
    ) : status === 'DELIVERED' ? (
      <CheckCheck className={cls} />
    ) : status === 'SENT' ? (
      <Check className={cls} />
    ) : status === 'FAILED' ? (
      <AlertCircle className={cn(cls, 'text-bad')} />
    ) : status === 'PREPARED' ? (
      <ExternalLink className={cls} />
    ) : (
      <Clock className={cls} />
    );
  return (
    <span className="inline-flex text-muted" title={label}>
      {icon}
      <span className="sr-only">{label}</span>
    </span>
  );
}

/**
 * What the Quotation button in a conversation offers: the client's open bookings and projects,
 * or a new one for them; for an open enquiry, converting it. Null when it should not show.
 */
async function quoteChoices(
  thread: { phone: string; name: string | null; customerId: string | null; leadId: string | null; academyApplicationId: string | null },
  user: SessionUser,
): Promise<QuoteChoices | null> {
  if (!userCan(user, 'finance.view')) return null;
  const bookings = userCan(user, 'bookings.edit');
  const projects = userCan(user, 'projects.edit');
  if (!bookings && !projects) return null;
  const chat = encodeURIComponent(thread.phone);

  if (thread.customerId) {
    const targets = (await openQuoteTargets(thread.customerId)).filter((t) => (t.kind === 'BOOKING' ? bookings : projects));
    return {
      targets: targets.map((t) => {
        const badge = t.latest ? quotationBadge(t.latest, false) : null;
        return {
          key: t.id,
          kind: t.kind,
          title: t.title,
          detail: [
            t.reference,
            t.date ? formatDate(t.date) : t.kind === 'PROJECT' ? 'No sessions yet' : null,
            t.kind === 'BOOKING' ? BOOKING_STATUS_LABELS[t.status as BookingStatus] : PROJECT_STATUSES[t.status as ProjectStatus],
          ]
            .filter(Boolean)
            .join(' · '),
          quotation: t.latest && badge ? { label: `${t.latest.number}: ${badge.label}`, tone: badge.tone } : null,
          href: quoteHref(t, thread.phone),
        };
      }),
      newBooking: bookings ? `/admin/bookings/new?customer=${thread.customerId}&then=quotation&chat=${chat}` : null,
      newProject: projects ? `/admin/projects/new?customer=${thread.customerId}&chat=${chat}` : null,
      convertLead: null,
    };
  }

  // An open enquiry becomes the booking (or project), carrying over what the client asked for.
  if (thread.leadId && userCan(user, 'leads.edit')) {
    const lead = await getLead(thread.leadId);
    if (lead && OPEN_LEAD_STATUSES.includes(lead.status)) {
      return { targets: [], newBooking: null, newProject: null, convertLead: `/admin/leads/${lead.id}?convert=1&then=quotation&chat=${chat}` };
    }
  }
  // Someone applying to the academy is not a makeup client.
  if (thread.academyApplicationId && !thread.leadId) return null;

  const who = `phone=${chat}${thread.name ? `&name=${encodeURIComponent(thread.name)}` : ''}`;
  return {
    targets: [],
    newBooking: bookings ? `/admin/bookings/new?${who}&then=quotation&chat=${chat}` : null,
    newProject: projects ? `/admin/projects/new?${who}&chat=${chat}` : null,
    convertLead: null,
  };
}

async function Inbox({
  q,
  phone: rawPhone,
  unreadOnly,
  unreadCount,
  apiConnected,
  receiving,
  user,
}: {
  q?: string;
  phone?: string;
  unreadOnly: boolean;
  unreadCount: number;
  apiConnected: boolean;
  receiving: boolean;
  user: SessionUser;
}) {
  const phone = normalizePhone(rawPhone);
  const [conversations, thread] = await Promise.all([listConversations({ q, unreadOnly }), phone ? getThread(phone) : Promise.resolve(null)]);
  // Looked up alongside the templates.
  const quotePromise = thread ? quoteChoices(thread, user) : Promise.resolve(null);
  const [allTemplates, ctx] = thread
    ? await Promise.all([listTemplates(), messageContext({ customerId: thread.customerId, leadId: thread.leadId, academyApplicationId: thread.academyApplicationId })])
    : [[], null];
  // Active WhatsApp templates, filled in from this person's record, for the reply box.
  const templates = ctx
    ? allTemplates
        .filter((t) => t.isActive && t.channel === 'WHATSAPP')
        .map((t) => ({ key: t.key, name: t.name, body: renderTemplate(t.body, ctx.vars), approved: !!t.waTemplateName }))
    : [];
  // Names for the template keys shown in the conversation (inactive templates included).
  const templateNames: Record<string, string> = Object.fromEntries(allTemplates.map((t) => [t.key, t.name]));
  const canSearchClients = userCan(user, 'customers.view');
  const canConnect = userCan(user, 'settings.manage');
  const quote = await quotePromise;

  return (
    <div
      className={cn(
        'overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface lg:grid lg:h-[calc(100dvh-16.5rem)] lg:min-h-[32rem] lg:grid-cols-[minmax(300px,360px)_minmax(0,1fr)]',
        // On phones an open conversation takes the whole screen between the top bar and the bottom tabs.
        thread &&
          'max-lg:fixed max-lg:inset-x-0 max-lg:top-14 max-lg:bottom-[calc(3.5rem+env(safe-area-inset-bottom))] max-lg:z-30 max-lg:flex max-lg:flex-col max-lg:rounded-none max-lg:border-0',
      )}
    >
      <aside className={cn('flex min-h-0 flex-col lg:border-r lg:border-line', thread && 'max-lg:hidden')} aria-label="Conversations">
        <div className="space-y-3 border-b border-line p-3">
          <div className="flex items-center gap-2">
            <form action="/admin/messages" role="search" className="relative min-w-0 flex-1">
              <input type="hidden" name="tab" value="inbox" />
              {unreadOnly && <input type="hidden" name="show" value="unread" />}
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
              <input
                name="q"
                type="search"
                defaultValue={q}
                placeholder="Search name or number"
                aria-label="Search conversations"
                className="h-9 w-full rounded-lg border border-line bg-surface-2/50 pr-8 pl-8 text-sm placeholder:text-muted focus:bg-surface"
              />
              {q && (
                <Link href={inboxHref({ unreadOnly })} className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded-md p-1 text-muted hover:text-ink" aria-label="Clear search">
                  <X className="h-4 w-4" />
                </Link>
              )}
            </form>
            <NewConversation canSearchClients={canSearchClients} label="New" />
          </div>
          <nav className="flex gap-1" aria-label="Show">
            {[
              { key: 'all', label: 'All', active: !unreadOnly, href: inboxHref({ q }) },
              { key: 'unread', label: 'Unread', active: unreadOnly, href: inboxHref({ q, unreadOnly: true }), count: unreadCount },
            ].map((f) => (
              <Link
                key={f.key}
                href={f.href}
                aria-current={f.active ? 'page' : undefined}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[13px] transition-colors',
                  f.active ? 'bg-ink text-bg' : 'text-muted hover:bg-surface-2 hover:text-ink',
                )}
              >
                {f.label}
                {!!f.count && <span className={cn('tabular text-[12px]', f.active ? 'text-bg/80' : 'text-ink')}>{f.count}</span>}
              </Link>
            ))}
          </nav>
        </div>

        {!receiving && (
          <p className="flex gap-2 border-b border-line bg-surface-2/50 px-4 py-2.5 text-[12px] leading-relaxed text-muted">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
            <span>
              Client replies arrive in WhatsApp on your phone, not here.
              {canConnect && (
                <>
                  {' '}
                  <Link href="/admin/settings/integrations" className="text-accent-ink hover:underline">
                    Connect the studio number
                  </Link>{' '}
                  to see them here.
                </>
              )}
            </span>
          </p>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto">
          {conversations.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <p className="text-[15px] font-medium text-ink">{q ? 'No conversations match' : unreadOnly ? 'Nothing unread' : 'No conversations yet'}</p>
              <p className="mx-auto mt-1 max-w-xs text-sm text-muted">
                {q
                  ? 'Try a different name or number.'
                  : unreadOnly
                    ? 'You are all caught up.'
                    : receiving
                      ? 'Messages to the studio’s WhatsApp number appear here, along with everything the team sends.'
                      : 'When you message a client from here, the conversation is kept in this list.'}
              </p>
              {!q && !unreadOnly && (
                <div className="mt-4">
                  <NewConversation canSearchClients={canSearchClients} label="Message a client" variant="secondary" />
                </div>
              )}
            </div>
          ) : (
            <ul className="divide-y divide-line">
              {conversations.map((c) => {
                const active = phone === c.phone;
                const name = c.name ?? formatPhone(c.phone);
                return (
                  <li key={c.phone}>
                    <Link
                      href={inboxHref({ q, unreadOnly, phone: c.phone })}
                      className={cn('relative flex gap-3 px-4 py-3 transition-colors hover:bg-surface-2/70', active && 'bg-surface-2')}
                      aria-current={active ? 'page' : undefined}
                    >
                      {active && <span className="absolute inset-y-2 left-0 w-0.5 rounded-full bg-ink" aria-hidden />}
                      <span
                        className={cn(
                          'flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[13px] font-medium',
                          c.name ? 'bg-accent-soft text-accent-ink' : 'bg-surface-2 text-muted',
                        )}
                        aria-hidden
                      >
                        {c.name ? initials(c.name) || '?' : <Phone className="h-4 w-4" />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline justify-between gap-2">
                          <span className={cn('truncate text-[14px] text-ink', c.unseen ? 'font-semibold' : 'font-medium', !c.name && 'tabular')}>{name}</span>
                          <time dateTime={c.lastAt} className={cn('shrink-0 text-[12px]', c.unseen ? 'font-medium text-ink' : 'text-muted')}>
                            {listTime(c.lastAt)}
                          </time>
                        </span>
                        <span className="mt-0.5 flex items-center justify-between gap-2">
                          <span className={cn('flex min-w-0 items-center gap-1 text-[13px]', c.unseen ? 'text-ink' : 'text-muted')}>
                            {c.lastDirection === 'OUT' && <LastStatus status={c.lastStatus} />}
                            <span className="truncate">
                              {c.lastDirection === 'OUT' && 'You: '}
                              {c.lastBody}
                            </span>
                          </span>
                          {c.unseen > 0 && (
                            <span className="tabular flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-ink px-1.5 text-[11px] font-semibold text-bg">
                              <span className="sr-only">Unread: </span>
                              {c.unseen}
                            </span>
                          )}
                        </span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </aside>

      <div className={cn('flex min-h-0 flex-1 flex-col', !thread && 'max-lg:hidden')}>
        {thread ? (
          <ThreadView
            key={thread.phone}
            thread={{
              ...thread,
              phoneLabel: formatPhone(thread.phone),
              messages: thread.messages.map((m) => ({
                ...m,
                statusLabel: MESSAGE_STATUS_LABELS[m.status] ?? m.status,
                templateName: m.templateKey ? (templateNames[m.templateKey] ?? null) : null,
                about: m.bookingId
                  ? { label: m.bookingReference ?? 'Booking', href: `/admin/bookings/${m.bookingId}` }
                  : m.projectId
                    ? { label: m.projectReference ?? 'Project', href: `/admin/projects/${m.projectId}` }
                    : m.leadId && m.leadReference
                      ? { label: m.leadReference, href: `/admin/leads/${m.leadId}` }
                      : null,
              })),
            }}
            apiConnected={apiConnected}
            templates={templates}
            backHref={inboxHref({ q, unreadOnly })}
            quote={quote}
          />
        ) : (
          <div className="flex h-full flex-col items-center justify-center px-6 py-16 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-surface-2 text-muted" aria-hidden>
              <MessagesSquare className="h-6 w-6" />
            </span>
            <p className="mt-3 text-[15px] font-medium text-ink">Choose a conversation</p>
            <p className="mt-1 max-w-xs text-sm text-muted">Pick someone on the left to see your messages and write to them, or start a new message.</p>
            <div className="mt-4">
              <NewConversation canSearchClients={canSearchClients} label="New message" variant="secondary" />
            </div>
          </div>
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
