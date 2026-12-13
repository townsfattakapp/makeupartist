'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertCircle, ArrowLeft, Check, CheckCheck, Clock, ExternalLink, FileText, Send } from 'lucide-react';
import { markSeenAction, openWhatsAppAction, recordConsentAction, replyAction } from './actions';
import { ConfirmAction } from '@/components/admin/overlay';
import { Button, Textarea, useAction } from '@/components/admin/forms';
import { Badge } from '@/components/admin/primitives';
import { formatDateTime, whatsappLink } from '@/lib/format';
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
  createdByName: string | null;
  provider: string;
  error: string | null;
  createdAt: string;
}

interface ThreadProps {
  phone: string;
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

interface TemplateOption {
  key: string;
  name: string;
  body: string;
  approved: boolean;
}

export function ThreadView({ thread, apiConnected, templates, backHref }: { thread: ThreadProps; apiConnected: boolean; templates: TemplateOption[]; backHref: string }) {
  const router = useRouter();
  const seen = useAction(markSeenAction, { refresh: false });
  const hasUnseen = thread.messages.some((m) => m.direction === 'IN');
  const lastId = thread.messages.at(-1)?.id;

  // Opening a conversation marks the client's messages as seen; refresh only if something changed.
  React.useEffect(() => {
    if (!hasUnseen) return;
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

  const title = thread.name ?? `+${thread.phone}`;
  const recordHref = thread.customerId
    ? `/admin/customers/${thread.customerId}`
    : thread.leadId
      ? `/admin/leads/${thread.leadId}`
      : thread.academyApplicationId
        ? `/admin/academy/applications/${thread.academyApplicationId}`
        : null;

  return (
    <section className="flex min-h-[28rem] flex-col overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line px-4 py-3">
        <Link href={backHref} className="-ml-1 rounded-md p-1 text-muted hover:text-ink lg:hidden" aria-label="Back to conversations">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[15px] font-semibold text-ink">{title}</h2>
          <p className="tabular text-[13px] text-muted">
            +{thread.phone}
            {recordHref && (
              <>
                {' · '}
                <Link href={recordHref} className="text-accent-ink hover:underline">
                  {thread.customerId ? 'Client record' : thread.leadId ? 'Enquiry' : 'Academy application'}
                </Link>
              </>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {thread.consent === 'OPTED_OUT' ? (
            <Badge tone="danger">Opted out of WhatsApp</Badge>
          ) : thread.consent === 'OPTED_IN' ? (
            <Badge tone="success">Agreed to WhatsApp updates</Badge>
          ) : (
            <Badge>No WhatsApp consent recorded</Badge>
          )}
          {(thread.customerId || thread.leadId) && <ConsentControl thread={thread} />}
        </div>
      </header>

      <ol ref={list} className="flex-1 space-y-2 overflow-y-auto bg-surface-2/60 px-3 py-4 sm:px-4" style={{ maxHeight: '60vh' }} aria-label="Conversation">
        {thread.messages.length === 0 && <li className="py-8 text-center text-sm text-muted">No messages with this number yet.</li>}
        {thread.messages.map((m) => (
          <Bubble key={m.id} m={m} />
        ))}
      </ol>

      <Reply thread={thread} apiConnected={apiConnected} templates={templates} />
    </section>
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
  return (
    <li className={cn('flex', out ? 'justify-end' : 'justify-start')}>
      <div
        className={cn(
          'max-w-[85%] rounded-2xl px-3.5 py-2 text-sm shadow-[0_1px_0_rgba(0,0,0,0.04)] sm:max-w-[75%]',
          out ? 'rounded-br-md bg-accent-soft text-ink' : 'rounded-bl-md border border-line bg-surface text-ink',
          m.status === 'FAILED' && 'border border-bad/40',
        )}
      >
        {m.messageType !== 'text' && m.messageType !== 'template' && (
          <p className="mb-1 flex items-center gap-1 text-[12px] font-medium tracking-wide text-muted uppercase">
            <FileText className="h-3.5 w-3.5" aria-hidden />
            {m.messageType}
          </p>
        )}
        <p className="break-words whitespace-pre-line">{m.body}</p>
        <p className={cn('mt-1 flex flex-wrap items-center justify-end gap-x-1.5 text-[12px]', m.status === 'FAILED' ? 'text-bad' : 'text-muted')}>
          {out && m.templateKey && <span className="font-mono">{m.templateKey}</span>}
          {out && (m.createdByName ? <span>{m.createdByName}</span> : m.provider === 'WHATSAPP_API' ? <span>Automatic</span> : null)}
          <time dateTime={m.createdAt}>{formatDateTime(m.createdAt)}</time>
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
  return (
    <span className="inline-flex items-center gap-0.5" title={label}>
      {icon}
      <span className="sr-only sm:not-sr-only">{label}</span>
    </span>
  );
}

function Reply({ thread, apiConnected, templates }: { thread: ThreadProps; apiConnected: boolean; templates: TemplateOption[] }) {
  const [body, setBody] = React.useState('');
  const [templateKey, setTemplateKey] = React.useState<string | null>(null);
  // The window is re-checked in the browser so a page left open past the deadline switches to templates.
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);
  const inWindow = insideServiceWindow(thread.lastInboundAt, new Date(now));
  const optedOut = thread.consent === 'OPTED_OUT';
  const send = useAction(replyAction, {
    success: 'Sent on WhatsApp.',
    onSuccess: () => {
      setBody('');
      setTemplateKey(null);
    },
  });
  const open = useAction(openWhatsAppAction, { success: 'Logged. Finish sending in WhatsApp.', onSuccess: () => setBody('') });

  const approved = templates.filter((t) => t.approved);
  const chosen = templates.find((t) => t.key === templateKey) ?? null;
  const links = { customerId: thread.customerId ?? undefined, leadId: thread.leadId ?? undefined };

  function openInWhatsApp() {
    const text = body.trim();
    if (!text) return;
    const url = whatsappLink(thread.phone, text);
    if (!url) return;
    // Open first so the browser treats it as a direct click, then record it.
    window.open(url, '_blank', 'noopener');
    open.run({ ...links, to: thread.phone, body: text, templateKey: templateKey ?? undefined });
  }

  if (optedOut) {
    return (
      <div className="border-t border-line px-4 py-3 text-[13px] text-muted">
        This client has opted out of WhatsApp messages. They can send START to opt back in. Contact them another way if you must reach them.
      </div>
    );
  }

  // API connected, outside the 24-hour window: WhatsApp only accepts approved templates, and only
  // to clients who agreed to WhatsApp updates.
  if (apiConnected && !inWindow && thread.consent !== 'OPTED_IN') {
    return (
      <div className="border-t border-line px-4 py-3 text-[13px] text-muted">
        {thread.lastInboundAt ? 'More than 24 hours since the client last wrote' : 'The client has not written to the studio number'}, and they have not agreed to WhatsApp updates, so the
        studio number cannot message them first. If they told you they want updates, use “Record agreement” above, or{' '}
        <a href={whatsappLink(thread.phone) ?? '#'} target="_blank" rel="noopener noreferrer" className="text-accent-ink hover:underline">
          open the chat in WhatsApp
        </a>
        .
      </div>
    );
  }
  if (apiConnected && !inWindow) {
    return (
      <div className="space-y-3 border-t border-line px-4 py-3">
        <p className="text-[13px] text-muted">
          {thread.lastInboundAt
            ? 'More than 24 hours since the client last wrote, so WhatsApp only allows an approved template. Free text opens again when they reply.'
            : 'The client has not written to the studio number yet, so WhatsApp only allows an approved template.'}
        </p>
        {approved.length ? (
          <>
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Approved templates">
              {approved.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  role="radio"
                  aria-checked={templateKey === t.key}
                  onClick={() => setTemplateKey(t.key)}
                  className={cn(
                    'rounded-full border px-3 py-1 text-[13px] transition-colors',
                    templateKey === t.key ? 'border-ink bg-ink text-bg' : 'border-line bg-surface text-ink-2 hover:border-line-strong',
                  )}
                >
                  {t.name}
                </button>
              ))}
            </div>
            {chosen && <p className="rounded-lg bg-surface-2 px-3 py-2 text-[13px] whitespace-pre-line text-ink-2">{chosen.body}</p>}
            <div className="flex flex-wrap justify-end gap-2">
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
            No template has a Meta-approved name yet. Add one under the Templates tab, or{' '}
            <a href={whatsappLink(thread.phone) ?? '#'} target="_blank" rel="noopener noreferrer" className="text-accent-ink hover:underline">
              open the chat in WhatsApp
            </a>
            .
          </p>
        )}
      </div>
    );
  }

  return (
    <form
      className="space-y-2 border-t border-line px-4 py-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (apiConnected) {
          if (body.trim()) send.run({ phone: thread.phone, body: body.trim(), templateKey: templateKey ?? undefined, customerId: links.customerId, leadId: links.leadId });
        } else openInWhatsApp();
      }}
    >
      {templates.length > 0 && (
        <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1" aria-label="Insert a template">
          {templates.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => {
                setBody(t.body);
                setTemplateKey(t.key);
              }}
              className="shrink-0 rounded-full border border-line bg-surface px-3 py-1 text-[13px] text-ink-2 hover:border-line-strong"
            >
              {t.name}
            </button>
          ))}
        </div>
      )}
      <Textarea
        value={body}
        onChange={(e) => {
          setBody(e.target.value);
          if (!e.target.value) setTemplateKey(null);
        }}
        rows={3}
        maxLength={4000}
        placeholder={apiConnected ? 'Write a reply' : 'Write a message, then open it in WhatsApp'}
        aria-label="Reply"
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) e.currentTarget.form?.requestSubmit();
        }}
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[12px] text-muted">
          {apiConnected
            ? `Free text allowed until ${formatDateTime(serviceWindowEnds(thread.lastInboundAt))}.`
            : 'WhatsApp opens with this text on your device. Press send there.'}
        </p>
        <div className="flex gap-2">
          {apiConnected ? (
            <Button type="submit" variant="primary" pending={send.pending} disabled={!body.trim()}>
              <Send className="h-4 w-4" aria-hidden /> Send
            </Button>
          ) : (
            <Button type="submit" variant="primary" pending={open.pending} disabled={!body.trim()}>
              <ExternalLink className="h-4 w-4" aria-hidden /> Open in WhatsApp
            </Button>
          )}
        </div>
      </div>
    </form>
  );
}
