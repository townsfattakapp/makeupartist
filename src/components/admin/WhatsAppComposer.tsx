'use client';

import * as React from 'react';
import { MessageCircle, Send } from 'lucide-react';
import { Button, Field, Input, Textarea, useAction, FormError } from './forms';
import { Dialog } from './overlay';
import { openWhatsAppAction, prepareMessagesAction, sendWhatsAppAction } from '@/app/admin/(app)/messages/actions';
import { whatsappLink } from '@/lib/format';

type Links = { leadId?: string; customerId?: string; bookingId?: string; projectId?: string; quotationId?: string };
type Prepared = Extract<Awaited<ReturnType<typeof prepareMessagesAction>>, { ok: true }>['data'];

/**
 * Pick a template, edit the text, then send it. With the WhatsApp Business API connected it is
 * sent from the studio's number (free text within 24 hours of the client's last message, an
 * approved template otherwise). Without it, WhatsApp opens with the text filled in and the
 * message is logged as "prepared": only the person sending it knows if it went out.
 */
export function WhatsAppComposer({
  links,
  defaultTemplate,
  label = 'WhatsApp',
  size = 'md',
  variant = 'secondary',
  autoOpen = false,
}: {
  links: Links;
  defaultTemplate?: string;
  label?: string;
  size?: 'sm' | 'md';
  variant?: 'secondary' | 'ghost' | 'primary';
  /** Open the message as soon as this becomes true (once), as if the button was pressed. */
  autoOpen?: boolean;
}) {
  const [open, setOpen] = React.useState(false);
  const [data, setData] = React.useState<Prepared | null>(null);
  const [templateKey, setTemplateKey] = React.useState<string>('');
  const [body, setBody] = React.useState('');
  const [to, setTo] = React.useState('');
  const [loadError, setLoadError] = React.useState<string | null>(null);

  const log = useAction(openWhatsAppAction, { refresh: true, onSuccess: () => setOpen(false) });
  const send = useAction(sendWhatsAppAction, {
    refresh: true,
    success: (r) => (r.mode === 'template' ? 'Approved template sent on WhatsApp.' : 'Sent on WhatsApp.'),
    onSuccess: () => setOpen(false),
  });
  const [linkError, setLinkError] = React.useState<string | null>(null);

  // Open WhatsApp synchronously inside the click (popup blockers), then log it.
  const openAndLog = () => {
    const url = whatsappLink(to, body);
    if (!url) return setLinkError('That phone number cannot be used for WhatsApp.');
    setLinkError(null);
    window.open(url, '_blank', 'noopener');
    log.run({ ...links, to, body, templateKey: templateKey || null });
  };

  const load = async () => {
    setOpen(true);
    if (data) return;
    const res = await prepareMessagesAction(links);
    if (!res.ok) return setLoadError(res.error);
    setData(res.data);
    setTo(res.data.to ?? '');
    const initial = res.data.templates.find((t) => t.key === defaultTemplate) ?? null;
    if (initial) {
      setTemplateKey(initial.key);
      setBody(initial.body);
    }
  };

  const opened = React.useRef(false);
  React.useEffect(() => {
    if (!autoOpen || opened.current) return;
    opened.current = true;
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- open once, when asked
  }, [autoOpen]);

  const reach = data?.reach;
  const api = !!reach?.apiConnected;
  const optedOut = reach?.consent === 'OPTED_OUT';
  const selected = data?.templates.find((t) => t.key === templateKey) ?? null;
  // Outside the 24-hour window only an approved template can go through the API, unchanged.
  const templateOnly = api && !reach?.inWindow;
  // Outside the window WhatsApp also needs the client's recorded agreement (business-initiated message).
  const noConsent = api && !reach?.inWindow && reach?.consent !== 'OPTED_IN';
  const canApiSend = api && !optedOut && !!to.trim() && (reach?.inWindow ? !!body.trim() : !noConsent && !!selected?.approved);
  const apiHint = !api
    ? null
    : optedOut
      ? 'This client replied STOP. Messages through the API are blocked; only contact them if they asked you to.'
      : reach?.inWindow
        ? 'The client wrote in the last 24 hours, so this text is sent as written from the studio number.'
        : 'More than 24 hours since the client last wrote: WhatsApp only allows a Meta-approved template, sent exactly as approved. Edits below are not sent through the API.';

  return (
    <>
      <Button type="button" size={size} variant={variant} onClick={load}>
        <MessageCircle className="h-4 w-4" /> {label}
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Send on WhatsApp"
        description={api ? 'Choose a template, adjust the text, then send it from the studio’s WhatsApp number.' : 'Choose a template, adjust the text, then send it from WhatsApp.'}
        footer={
          <>
            <Button type="button" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="button" variant={api ? 'secondary' : 'primary'} pending={log.pending} disabled={!body.trim() || !to.trim()} onClick={openAndLog}>
              Open in WhatsApp
            </Button>
            {api && (
              <Button
                type="button"
                variant="primary"
                pending={send.pending}
                disabled={!canApiSend}
                onClick={() => send.run({ ...links, to, body: templateOnly ? '' : body, templateKey: templateKey || null })}
              >
                <Send className="h-4 w-4" /> Send now
              </Button>
            )}
          </>
        }
      >
        {loadError ? (
          <FormError error={loadError} />
        ) : !data ? (
          <p className="text-sm text-muted">Loading templates…</p>
        ) : (
          <div className="space-y-4">
            {apiHint && <p className={`rounded-lg px-3 py-2 text-[13px] ${optedOut ? 'bg-bad-bg text-bad' : 'bg-surface-2 text-ink-2'}`}>{apiHint}</p>}
            {noConsent && !optedOut && (
              <p className="text-[13px] text-muted">
                This client has not agreed to WhatsApp updates, so the studio number cannot start a conversation with them. Use “Open in WhatsApp”, or record their agreement in
                Messages → Inbox when they give it.
              </p>
            )}
            <Field label="To" name="wa-to" hint={!data.to ? 'No phone number on file. Enter one to continue.' : undefined}>
              <Input name="wa-to" type="tel" value={to} onChange={(e) => setTo(e.target.value)} />
            </Field>
            <div>
              <div className="mb-1.5 text-[13px] font-medium text-ink-2">Template</div>
              <div className="flex flex-wrap gap-1.5">
                {data.templates.map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => {
                      setTemplateKey(t.key);
                      setBody(t.body);
                    }}
                    className={`rounded-full border px-3 py-1 text-[13px] ${templateKey === t.key ? 'border-ink bg-ink text-bg' : 'border-line hover:border-line-strong'}`}
                  >
                    {t.name}
                    {api && t.approved && <span className={`ml-1.5 ${templateKey === t.key ? 'text-bg/80' : 'text-ok'}`}>· Approved</span>}
                  </button>
                ))}
              </div>
            </div>
            <Field label="Message" name="wa-body" hint="Words in [brackets] had no value on this record; edit them before sending.">
              <Textarea name="wa-body" value={body} onChange={(e) => setBody(e.target.value)} rows={6} />
            </Field>
            <FormError error={linkError ?? send.error ?? log.error} />
          </div>
        )}
      </Dialog>
    </>
  );
}
