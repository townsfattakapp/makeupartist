'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertCircle, ArrowLeft, CalendarPlus, Check, CheckCheck, ChevronRight, Clock, ExternalLink, FileText, Layers, Phone, Send, UserRound } from 'lucide-react';
import { markSeenAction, openWhatsAppAction, recordConsentAction, replyAction } from './actions';
import { ConfirmAction, Dialog } from '@/components/admin/overlay';
import { Badge } from '@/components/admin/primitives';
import { Button, useAction } from '@/components/admin/forms';
import { clockTime, dayHeading, formatDateTime, initials, studioDay, todayISO, whatsappLink } from '@/lib/format';
import { cn } from '@/lib/cn';
import { insideServiceWindow, serviceWindowEnds } from '@/lib/whatsapp';

interface ThreadMessage {
  id: string;
  direction: 'IN' | 'OUT';
  status: string;
  statusLabel: string;
  body: string;
  messageType: string;
  templateKey: string | null;
  templateName: string | null;
  about: { label: string; href: string } | null;
  createdByName: string | null;
  provider: string;
  error: string | null;
  createdAt: string;
}

interface ThreadProps {
  phone: string;
  phoneLabel: string;
  name: string | null;
  customerId: string | null;
  leadId: string | null;
  academyApplicationId: string | null;
  consent: string | null;
  lastInboundAt: string | null;
  inWindow: boolean;
  windowEndsAt: string | null;
  messages: ThreadMessage[];
}

/** What the Quotation button offers for this person (see quoteChoices in page.tsx). */
export interface QuoteChoices {
  /** Open bookings and projects of the client, each linking to its quotation. */
  targets: {
    key: string;
    kind: 'BOOKING' | 'PROJECT';
    title: string;
    detail: string;
    quotation: { label: string; tone: 'success' | 'warning' | 'neutral' | 'danger' | 'info' } | null;
    href: string;
  }[];
  newBooking: string | null;
  newProject: string | null;
  /** An open enquiry: convert it, then quote. */
  convertLead: string | null;
}

interface TemplateOption {
  key: string;
  name: string;
  body: string;
  approved: boolean;
}

export function ThreadView({
  thread,
  apiConnected,
  templates,
  backHref,
  quote,
}: {
  thread: ThreadProps;
  apiConnected: boolean;
  templates: TemplateOption[];
  backHref: string;
  quote: QuoteChoices | null;
}) {
  const router = useRouter();
  const seen = useAction(markSeenAction, { refresh: false });
  const hasInbound = thread.messages.some((m) => m.direction === 'IN');
  const lastId = thread.messages.at(-1)?.id;

  // Opening a conversation marks the client's messages as seen; refresh only if something changed.
  React.useEffect(() => {
    if (!hasInbound) return;
    seen.run({ phone: thread.phone }).then((res) => {
      if (res.ok && res.data > 0) router.refresh();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once per conversation and newest message
  }, [thread.phone, lastId]);

  // Newest message in view, scrolling only the conversation (not the page).
  const list = React.useRef<HTMLOListElement>(null);
  React.useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [lastId]);

  const record = thread.customerId
    ? { href: `/admin/customers/${thread.customerId}`, label: 'Client record', kind: 'Client' }
    : thread.leadId
      ? { href: `/admin/leads/${thread.leadId}`, label: 'Enquiry', kind: 'Enquiry' }
      : thread.academyApplicationId
        ? { href: `/admin/academy/applications/${thread.academyApplicationId}`, label: 'Academy application', kind: 'Academy' }
        : null;
  const chat = whatsappLink(thread.phone);

  // Day headings between messages, in the studio's timezone.
  const today = todayISO();
  const items: ({ kind: 'day'; day: string } | { kind: 'msg'; m: ThreadMessage })[] = [];
  let lastDay = '';
  for (const m of thread.messages) {
    const day = studioDay(m.createdAt);
    if (day !== lastDay) items.push({ kind: 'day', day });
    items.push({ kind: 'msg', m });
    lastDay = day;
  }

  return (
    <section className="flex h-full min-h-0 flex-col bg-surface" aria-label={`Conversation with ${thread.name ?? thread.phoneLabel}`}>
      <header className="flex shrink-0 items-center gap-2 border-b border-line px-3 py-2.5 sm:gap-3 sm:px-4">
        <Link href={backHref} className="-ml-1 rounded-md p-1.5 text-muted hover:bg-surface-2 hover:text-ink lg:hidden" aria-label="Back to conversations">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <span
          className={cn(
            'flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[13px] font-medium',
            // Room for the buttons on phones.
            quote && 'max-sm:hidden',
            thread.name ? 'bg-accent-soft text-accent-ink' : 'bg-surface-2 text-muted',
          )}
          aria-hidden
        >
          {thread.name ? initials(thread.name) || '?' : <Phone className="h-4 w-4" />}
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[15px] font-semibold text-ink">{thread.name ?? thread.phoneLabel}</h2>
          <p className="truncate text-[12px] text-muted">
            {thread.name && <span className="tabular">{thread.phoneLabel}</span>}
            {thread.name && ' · '}
            {record ? record.kind : 'Not saved in your records'}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {quote && <QuoteButton quote={quote} who={thread.name ?? thread.phoneLabel} />}
          {record && (
            <Link
              href={record.href}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-[13px] text-ink-2 hover:bg-surface-2 hover:text-ink"
              title={`Open the ${record.label.toLowerCase()}`}
            >
              <UserRound className="h-4 w-4" aria-hidden />
              <span className="hidden sm:inline">{record.label}</span>
              <span className="sr-only sm:hidden">{record.label}</span>
            </Link>
          )}
          {chat && (
            <a
              href={chat}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-[13px] text-ink-2 hover:bg-surface-2 hover:text-ink"
              title="Open this chat in WhatsApp"
            >
              <ExternalLink className="h-4 w-4" aria-hidden />
              <span className="hidden sm:inline">WhatsApp</span>
              <span className="sr-only sm:hidden">Open this chat in WhatsApp</span>
            </a>
          )}
        </div>
      </header>

      <ConsentBar thread={thread} />

      <ol ref={list} className="min-h-0 flex-1 space-y-1.5 overflow-y-auto bg-surface-2/50 px-3 py-4 sm:px-5" aria-label="Messages">
        {thread.messages.length === 0 && (
          <li className="mx-auto max-w-xs py-10 text-center text-sm text-muted">No messages with {thread.name ?? 'this number'} yet. Write the first one below.</li>
        )}
        {items.map((it) =>
          it.kind === 'day' ? (
            <li key={`d-${it.day}`} className="flex justify-center pt-3 pb-1 first:pt-0">
              <span className="rounded-full border border-line bg-surface px-3 py-0.5 text-[12px] text-muted">{dayHeading(it.day, today)}</span>
            </li>
          ) : (
            <Bubble key={it.m.id} m={it.m} />
          ),
        )}
      </ol>

      <Reply thread={thread} apiConnected={apiConnected} templates={templates} />
    </section>
  );
}

/** Whether the client agreed to WhatsApp updates, and the way to record what they told you. */
function ConsentBar({ thread }: { thread: ThreadProps }) {
  const canRecord = !!(thread.customerId || thread.leadId);
  const state =
    thread.consent === 'OPTED_OUT'
      ? { dot: 'bg-bad', text: 'Opted out of WhatsApp messages' }
      : thread.consent === 'OPTED_IN'
        ? { dot: 'bg-ok', text: 'Agreed to WhatsApp updates' }
        : { dot: 'bg-line-strong', text: 'No WhatsApp agreement recorded' };
  return (
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-line px-4 py-1.5 text-[12px] text-muted">
      <span className="inline-flex items-center gap-1.5">
        <span className={cn('h-2 w-2 rounded-full', state.dot)} aria-hidden />
        {state.text}
      </span>
      {canRecord && <ConsentControl thread={thread} />}
    </div>
  );
}

/** Record the client's decision when they give it outside WhatsApp (in person, on a call). */
function ConsentControl({ thread }: { thread: ThreadProps }) {
  const ids = { phone: thread.phone, customerId: thread.customerId ?? undefined, leadId: thread.leadId ?? undefined };
  if (thread.consent === 'OPTED_IN') {
    return (
      <ConfirmAction
        label="Record opt-out"
        size="sm"
        variant="ghost"
        title="Record that the client does not want WhatsApp messages?"
        description="No automatic messages will be sent to this number, and any waiting ones are skipped. The client can opt back in by sending START."
        confirmLabel="Record opt-out"
        confirmVariant="primary"
        success="Opt-out recorded."
        action={() => recordConsentAction({ ...ids, consent: 'OPTED_OUT' })}
      />
    );
  }
  return (
    <ConfirmAction
      label={thread.consent === 'OPTED_OUT' ? 'Client asked to opt back in' : 'Record agreement'}
      size="sm"
      variant="ghost"
      title="Record that the client agreed to WhatsApp updates?"
      description={
        thread.consent === 'OPTED_OUT'
          ? 'Only if the client asked you directly to receive WhatsApp updates again. Booking messages will then go to this number automatically.'
          : 'Only if the client told you they want booking updates on WhatsApp from the studio. Booking messages will then go to this number automatically.'
      }
      confirmLabel="Record agreement"
      success="Agreement recorded."
      action={() => recordConsentAction({ ...ids, consent: 'OPTED_IN' })}
    />
  );
}

function Bubble({ m }: { m: ThreadMessage }) {
  const out = m.direction === 'OUT';
  const failed = m.status === 'FAILED';
  const who = out ? (m.createdByName ?? (m.provider === 'WHATSAPP_API' ? 'Sent automatically' : null)) : null;
  return (
    <li className={cn('flex', out ? 'justify-end' : 'justify-start')}>
      <div
        className={cn(
          'max-w-[85%] rounded-2xl px-3.5 py-2 text-[14px] leading-relaxed sm:max-w-[70%]',
          out ? 'rounded-br-md bg-accent-soft text-ink' : 'rounded-bl-md border border-line bg-surface text-ink',
          failed && 'ring-1 ring-bad/50',
        )}
      >
        {(m.templateName || m.templateKey || (m.messageType !== 'text' && m.messageType !== 'template')) && (
          <p className="mb-1 flex items-center gap-1 text-[12px] font-medium text-muted">
            <FileText className="h-3.5 w-3.5" aria-hidden />
            {m.messageType !== 'text' && m.messageType !== 'template' ? <span className="capitalize">{m.messageType}</span> : (m.templateName ?? 'Template')}
          </p>
        )}
        <p className="break-words whitespace-pre-line">{m.body}</p>
        <p className={cn('mt-1 flex flex-wrap items-center justify-end gap-x-1.5 gap-y-0.5 text-[12px]', failed ? 'text-bad' : 'text-muted')}>
          {m.about && (
            <Link href={m.about.href} className="tabular underline-offset-2 hover:text-ink hover:underline">
              {m.about.label}
            </Link>
          )}
          {who && <span>{who}</span>}
          <time dateTime={m.createdAt} title={formatDateTime(m.createdAt)}>
            {clockTime(m.createdAt)}
          </time>
          {out && <StatusIcon status={m.status} label={m.statusLabel} />}
        </p>
        {m.error && <p className="mt-1 text-[12px] text-bad">{m.error}</p>}
      </div>
    </li>
  );
}

function StatusIcon({ status, label }: { status: string; label: string }) {
  const cls = 'h-3.5 w-3.5';
  const icon =
    status === 'READ' ? (
      <CheckCheck className={cn(cls, 'text-info')} />
    ) : status === 'DELIVERED' ? (
      <CheckCheck className={cls} />
    ) : status === 'SENT' ? (
      <Check className={cls} />
    ) : status === 'FAILED' ? (
      <AlertCircle className={cls} />
    ) : status === 'PREPARED' ? (
      <ExternalLink className={cls} />
    ) : (
      <Clock className={cls} />
    );
  // Ticks speak for themselves; the states that need a word say it.
  const spoken = status === 'PREPARED' || status === 'FAILED' || status === 'QUEUED';
  return (
    <span className="inline-flex items-center gap-0.5" title={label}>
      {icon}
      <span className={spoken ? '' : 'sr-only'}>{label}</span>
    </span>
  );
}

function TemplateSelect({ templates, value, onPick, label }: { templates: TemplateOption[]; value: string | null; onPick: (t: TemplateOption | null) => void; label: string }) {
  return (
    <label className="relative inline-flex max-w-full items-center">
      <span className="sr-only">{label}</span>
      <FileText className="pointer-events-none absolute left-2.5 h-4 w-4 text-muted" aria-hidden />
      <select
        value={value ?? ''}
        onChange={(e) => onPick(templates.find((t) => t.key === e.target.value) ?? null)}
        className="h-8 max-w-full truncate rounded-lg border border-line bg-surface pr-7 pl-8 text-[13px] text-ink-2 hover:border-line-strong"
      >
        <option value="">{label}</option>
        {templates.map((t) => (
          <option key={t.key} value={t.key}>
            {t.name}
          </option>
        ))}
      </select>
    </label>
  );
}

function Reply({ thread, apiConnected, templates }: { thread: ThreadProps; apiConnected: boolean; templates: TemplateOption[] }) {
  const [body, setBody] = React.useState('');
  const [templateKey, setTemplateKey] = React.useState<string | null>(null);
  const box = React.useRef<HTMLTextAreaElement>(null);
  // The window is re-checked in the browser so a page left open past the deadline switches to templates.
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);
  // The box grows with the text, up to about eight lines.
  React.useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 208)}px`;
  }, [body]);

  const inWindow = insideServiceWindow(thread.lastInboundAt, new Date(now));
  const optedOut = thread.consent === 'OPTED_OUT';
  const send = useAction(replyAction, {
    success: 'Sent on WhatsApp.',
    onSuccess: () => {
      setBody('');
      setTemplateKey(null);
    },
  });
  const open = useAction(openWhatsAppAction, {
    success: 'Kept here. Press send in WhatsApp to deliver it.',
    onSuccess: () => {
      setBody('');
      setTemplateKey(null);
    },
  });

  const approved = templates.filter((t) => t.approved);
  const chosen = templates.find((t) => t.key === templateKey) ?? null;
  const links = { customerId: thread.customerId ?? undefined, leadId: thread.leadId ?? undefined };
  const chat = whatsappLink(thread.phone);
  const firstName = thread.name?.split(' ')[0] ?? null;

  function openInWhatsApp() {
    const text = body.trim();
    if (!text) return;
    const url = whatsappLink(thread.phone, text);
    if (!url) return;
    // Open first so the browser treats it as a direct click, then record it.
    window.open(url, '_blank', 'noopener');
    open.run({ ...links, to: thread.phone, body: text, templateKey: templateKey ?? undefined });
  }

  const note = (children: React.ReactNode) => <div className="shrink-0 border-t border-line bg-surface px-4 py-3 text-[13px] leading-relaxed text-muted">{children}</div>;

  if (optedOut) {
    return note('This client opted out of WhatsApp messages, so nothing can be sent from here. They can send START to opt back in. Reach them another way if you must.');
  }

  // API connected, outside the 24-hour window: WhatsApp only accepts approved templates, and only
  // to clients who agreed to WhatsApp updates.
  if (apiConnected && !inWindow && thread.consent !== 'OPTED_IN') {
    return note(
      <>
        {thread.lastInboundAt ? 'It is more than 24 hours since the client last wrote' : 'The client has not written to the studio number'}, and they have not agreed to WhatsApp updates,
        so the studio number cannot message them first. If they told you they want updates, use “Record agreement” above, or{' '}
        {chat ? (
          <a href={chat} target="_blank" rel="noopener noreferrer" className="text-accent-ink hover:underline">
            open the chat in WhatsApp
          </a>
        ) : (
          'message them from your phone'
        )}
        .
      </>,
    );
  }

  if (apiConnected && !inWindow) {
    return (
      <div className="shrink-0 space-y-2.5 border-t border-line bg-surface px-3 py-3 sm:px-4">
        <p className="text-[13px] text-muted">
          {thread.lastInboundAt
            ? 'More than 24 hours since the client last wrote, so WhatsApp only allows an approved template. You can write freely again once they reply.'
            : 'The client has not written to the studio number yet, so WhatsApp only allows an approved template.'}
        </p>
        {approved.length ? (
          <>
            <TemplateSelect templates={approved} value={templateKey} onPick={(t) => setTemplateKey(t?.key ?? null)} label="Choose an approved template" />
            {chosen && <p className="max-h-40 overflow-y-auto rounded-lg bg-surface-2 px-3 py-2 text-[13px] whitespace-pre-line text-ink-2">{chosen.body}</p>}
            <div className="flex justify-end">
              <Button
                variant="primary"
                pending={send.pending}
                disabled={!chosen}
                onClick={() => chosen && send.run({ phone: thread.phone, templateKey: chosen.key, customerId: links.customerId, leadId: links.leadId })}
              >
                <Send className="h-4 w-4" aria-hidden /> Send template
              </Button>
            </div>
          </>
        ) : (
          <p className="text-[13px] text-ink-2">
            No template has a Meta-approved name yet. Add one under Templates, or{' '}
            {chat ? (
              <a href={chat} target="_blank" rel="noopener noreferrer" className="text-accent-ink hover:underline">
                open the chat in WhatsApp
              </a>
            ) : (
              'message them from your phone'
            )}
            .
          </p>
        )}
        {send.error && <p className="text-[13px] text-bad">{send.error}</p>}
      </div>
    );
  }

  const pending = apiConnected ? send.pending : open.pending;
  const error = apiConnected ? send.error : open.error;
  return (
    <form
      className="shrink-0 space-y-2 border-t border-line bg-surface px-3 py-3 sm:px-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (apiConnected) {
          if (body.trim()) send.run({ phone: thread.phone, body: body.trim(), templateKey: templateKey ?? undefined, customerId: links.customerId, leadId: links.leadId });
        } else openInWhatsApp();
      }}
    >
      {templates.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <TemplateSelect
            templates={templates}
            value={templateKey}
            label="Use a template"
            onPick={(t) => {
              setTemplateKey(t?.key ?? null);
              if (t) setBody(t.body);
              box.current?.focus({ preventScroll: true });
            }}
          />
          {apiConnected && <p className="text-[12px] text-muted">You can write freely until {formatDateTime(serviceWindowEnds(thread.lastInboundAt))}.</p>}
        </div>
      )}
      <div className="flex items-end gap-2">
        <textarea
          ref={box}
          value={body}
          onChange={(e) => {
            setBody(e.target.value);
            if (!e.target.value) setTemplateKey(null);
          }}
          rows={1}
          maxLength={4000}
          placeholder={firstName ? `Write to ${firstName}` : 'Write a message'}
          aria-label="Message"
          className="min-h-11 flex-1 resize-none rounded-xl border border-line bg-surface-2/40 px-3.5 py-2.5 text-[14px] leading-relaxed text-ink placeholder:text-muted focus:bg-surface"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) e.currentTarget.form?.requestSubmit();
          }}
        />
        <Button type="submit" variant="primary" pending={pending} disabled={pending || !body.trim()} className="h-11 shrink-0" aria-label={apiConnected ? 'Send' : 'Open in WhatsApp'}>
          {apiConnected ? <Send className="h-4 w-4" aria-hidden /> : <ExternalLink className="h-4 w-4" aria-hidden />}
          <span className="hidden sm:inline">{apiConnected ? 'Send' : 'Open in WhatsApp'}</span>
        </Button>
      </div>
      {error && <p className="text-[13px] text-bad">{error}</p>}
      <p className="text-[12px] text-muted">
        {apiConnected ? 'Sends from the studio number.' : 'WhatsApp opens with this message on your device. Press send there; it is kept here.'}
        <span className="hidden lg:inline"> Ctrl + Enter to {apiConnected ? 'send' : 'open'}.</span>
      </p>
    </form>
  );
}

const quoteButtonClass =
  'inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-surface px-2 text-[13px] font-medium text-ink hover:border-line-strong hover:bg-surface-2 sm:px-2.5';

/**
 * Quotation: for an enquiry it opens the conversion straight away; otherwise it asks what the
 * quotation is for, an open booking or project, or a new one.
 */
function QuoteButton({ quote, who }: { quote: QuoteChoices; who: string }) {
  const [open, setOpen] = React.useState(false);
  // "Quote" on phones leaves room for the person's name.
  const label = (
    <>
      <FileText className="h-4 w-4" aria-hidden />
      <span className="sm:hidden">Quote</span>
      <span className="max-sm:hidden">Quotation</span>
    </>
  );
  if (quote.convertLead) {
    return (
      <Link href={quote.convertLead} className={quoteButtonClass} title="Turn this enquiry into a booking and send its quotation">
        {label}
      </Link>
    );
  }
  const hasNew = !!(quote.newBooking || quote.newProject);
  return (
    <>
      <button type="button" className={quoteButtonClass} onClick={() => setOpen(true)} aria-haspopup="dialog">
        {label}
      </button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Send a quotation"
        description={`For ${who}. Choose what it is for: you check the price, then send it on WhatsApp.`}
      >
        <div className="space-y-5">
          {quote.targets.length > 0 && (
            <section aria-labelledby="quote-open">
              <h3 id="quote-open" className="mb-2 text-[13px] font-medium text-muted">
                Their bookings
              </h3>
              <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line">
                {quote.targets.map((t) => (
                  <li key={t.key}>
                    <Link href={t.href} className="flex items-center gap-3 px-3 py-3 hover:bg-surface-2">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-ink">{t.title}</span>
                        <span className="block truncate text-[13px] text-muted">
                          {t.kind === 'PROJECT' && 'Project · '}
                          {t.detail}
                        </span>
                      </span>
                      {t.quotation ? <Badge tone={t.quotation.tone}>{t.quotation.label}</Badge> : <Badge tone="neutral">No quotation yet</Badge>}
                      <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {hasNew && (
            <section aria-labelledby={quote.targets.length ? 'quote-new' : undefined}>
              {quote.targets.length > 0 && (
                <h3 id="quote-new" className="mb-2 text-[13px] font-medium text-muted">
                  Or something new
                </h3>
              )}
              <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line">
                {quote.newBooking && (
                  <li>
                    <Link href={quote.newBooking} className="flex items-center gap-3 px-3 py-3 hover:bg-surface-2">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent-ink" aria-hidden>
                        <CalendarPlus className="h-4 w-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium text-ink">One event</span>
                        <span className="block text-[13px] text-muted">Enter the date and price. The quotation is then ready to send.</span>
                      </span>
                      <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden />
                    </Link>
                  </li>
                )}
                {quote.newProject && (
                  <li>
                    <Link href={quote.newProject} className="flex items-center gap-3 px-3 py-3 hover:bg-surface-2">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface-2 text-ink-2" aria-hidden>
                        <Layers className="h-4 w-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium text-ink">Wedding or several events</span>
                        <span className="block text-[13px] text-muted">One price for all sessions (haldi, sangeet, wedding). Add the sessions, then make the quotation.</span>
                      </span>
                      <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden />
                    </Link>
                  </li>
                )}
              </ul>
            </section>
          )}
        </div>
      </Dialog>
    </>
  );
}
