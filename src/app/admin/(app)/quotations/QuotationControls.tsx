'use client';

import * as React from 'react';
import Link from 'next/link';
import { Copy, ExternalLink, FilePlus2, Pencil, Send } from 'lucide-react';
import { Button, Field, FormError, Input, MoneyInput, Textarea, useAction } from '@/components/admin/forms';
import { ConfirmAction, Dialog } from '@/components/admin/overlay';
import { Badge } from '@/components/admin/primitives';
import { useToast } from '@/components/admin/toast';
import { WhatsAppComposer } from '@/components/admin/WhatsAppComposer';
import { formatDate, formatDateTime, money } from '@/lib/format';
import { LIVE_STATES, QUOTATION_STATE_LABELS, QUOTATION_STATE_TONES, SENT_VIA_LABELS, type QuotationSentVia, type QuotationState } from '@/lib/quotation';
import { createQuotationAction, markQuotationSentAction, withdrawQuotationAction } from './actions';

export interface CurrentQuotation {
  id: string;
  number: string;
  url: string;
  state: QuotationState;
  total: number;
  validUntil: string | null;
  createdAt: string;
  sentAt: string | null;
  sentVia: QuotationSentVia | null;
}

type Target = { kind: 'BOOKING'; id: string } | { kind: 'PROJECT'; id: string };

/**
 * Make, send and manage the quotation for one booking or project. The document itself is shown
 * below these controls by the page.
 */
export function QuotationControls({
  target,
  customerId,
  current,
  stale,
  blocked,
  total,
  defaults,
  canSend,
  today,
  fixHref,
  guide = false,
}: {
  target: Target;
  customerId: string;
  current: CurrentQuotation | null;
  stale: boolean;
  blocked: string | null;
  total: number;
  defaults: { validUntil: string | null; advance: number; advancePercent: number; validityDays: number | null };
  canSend: boolean;
  today: string;
  /** Where to add the missing price or session when the quotation is blocked. */
  fixHref?: string;
  /** Arrived to quote this booking (from a conversation): open the next step straight away. */
  guide?: boolean;
}) {
  const toast = useToast();
  const live = !!current && LIVE_STATES.includes(current.state);
  // Guided: make the quotation if there is none to send, or open the message if there is.
  const needsNew = !current || current.state === 'WITHDRAWN' || ((stale || current.state === 'EXPIRED') && live);
  const [creating, setCreating] = React.useState(guide && !blocked && needsNew);
  const [sendNow] = React.useState(guide && !blocked && !needsNew && canSend && current?.state === 'CURRENT' ? current.id : null);
  // The quotation just made: its message opens as soon as the page shows it.
  const [justMade, setJustMade] = React.useState<string | null>(null);
  const markSent = useAction(markQuotationSentAction, { success: 'Marked as sent.' });

  const copy = async () => {
    if (!current) return;
    try {
      await navigator.clipboard.writeText(current.url);
      toast.success('Link copied. Paste it into a message to the client.');
    } catch {
      toast.error('Could not copy. Open the client page and copy its address instead.');
    }
  };

  const links = target.kind === 'BOOKING' ? { bookingId: target.id, customerId } : { projectId: target.id, customerId };

  return (
    <div className="space-y-4 rounded-[var(--radius-card)] border border-line bg-surface p-4 sm:p-5">
      {blocked ? (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-ink-2">{blocked}</p>
          {fixHref && (
            <Link href={fixHref} className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg border border-line bg-surface px-4 text-sm font-medium hover:bg-surface-2">
              <Pencil className="h-4 w-4" /> {target.kind === 'BOOKING' ? 'Edit booking' : 'Open project'}
            </Link>
          )}
        </div>
      ) : !current ? (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="max-w-xl text-sm text-ink-2">
            No quotation yet. Check the draft below; when it looks right, make the quotation, then send it to the client. Making it does not reserve the date.
          </p>
          <Button type="button" variant="primary" onClick={() => setCreating(true)}>
            <FilePlus2 className="h-4 w-4" /> Make quotation
          </Button>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <span className="tabular font-semibold">{current.number}</span>
            <Badge tone={QUOTATION_STATE_TONES[current.state]} dot>
              {QUOTATION_STATE_LABELS[current.state]}
            </Badge>
            <span className="tabular text-sm">{money(current.total)}</span>
            <span className="text-[13px] text-muted">
              Made {formatDateTime(current.createdAt)} ·{' '}
              {current.sentAt && current.sentVia ? `${SENT_VIA_LABELS[current.sentVia]} ${formatDateTime(current.sentAt)}` : 'Not sent yet'}
              {current.validUntil ? ` · Price holds until ${formatDate(current.validUntil)}` : ''}
            </span>
          </div>

          {stale && live && (
            <p className="rounded-lg bg-warn-bg px-3 py-2 text-[13px] text-warn">
              The {target.kind === 'BOOKING' ? 'booking' : 'project'} changed after {current.number} was made (its price, items or dates). The client still has the old version. Make a new quotation to send
              the new details.
            </p>
          )}
          {current.state === 'EXPIRED' && (
            <p className="rounded-lg bg-warn-bg px-3 py-2 text-[13px] text-warn">
              The price held until {formatDate(current.validUntil)}. If the date is still free, make a new quotation with a new end date.
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            {canSend && live && current.state !== 'EXPIRED' && (
              <WhatsAppComposer
                key={current.id}
                links={{ ...links, quotationId: current.id }}
                defaultTemplate="quotation"
                label="Send on WhatsApp"
                variant={stale ? 'secondary' : 'primary'}
                autoOpen={justMade === current.id || sendNow === current.id}
              />
            )}
            <Button type="button" onClick={copy}>
              <Copy className="h-4 w-4" /> Copy client link
            </Button>
            <a href={current.url} target="_blank" rel="noopener noreferrer" className="inline-flex h-10 items-center gap-2 rounded-lg border border-line bg-surface px-4 text-sm font-medium hover:bg-surface-2">
              <ExternalLink className="h-4 w-4" /> Client page
            </a>
            {live && !current.sentAt && (
              <Button type="button" pending={markSent.pending} onClick={() => markSent.run({ id: current.id })}>
                <Send className="h-4 w-4" /> Mark as sent
              </Button>
            )}
            <Button type="button" variant={stale || current.state === 'EXPIRED' ? 'primary' : 'secondary'} onClick={() => setCreating(true)}>
              <FilePlus2 className="h-4 w-4" /> New quotation
            </Button>
            {current.state !== 'WITHDRAWN' && (
              <ConfirmAction
                label="Withdraw"
                variant="ghost"
                title={`Withdraw ${current.number}?`}
                description="The client’s link will say this quotation no longer applies. The booking itself does not change."
                confirmLabel="Withdraw quotation"
                confirmVariant="danger"
                reason={{ label: 'Reason (only the team sees this)', placeholder: 'e.g. Price agreed differently on the phone' }}
                action={(i) => withdrawQuotationAction({ id: current.id, reason: i.reason })}
                success="Quotation withdrawn."
              />
            )}
          </div>
          {markSent.error && <FormError error={markSent.error} />}
        </>
      )}

      <CreateDialog
        open={creating}
        onClose={() => setCreating(false)}
        target={target}
        total={total}
        defaults={defaults}
        today={today}
        replaces={current && current.state !== 'WITHDRAWN' ? current.number : null}
        onMade={canSend ? setJustMade : undefined}
      />
    </div>
  );
}

function CreateDialog({
  open,
  onClose,
  target,
  total,
  defaults,
  today,
  replaces,
  onMade,
}: {
  open: boolean;
  onClose: () => void;
  target: Target;
  total: number;
  defaults: { validUntil: string | null; advance: number; advancePercent: number; validityDays: number | null };
  today: string;
  replaces: string | null;
  onMade?: (id: string) => void;
}) {
  const noun = target.kind === 'BOOKING' ? 'booking' : 'project';
  const create = useAction(createQuotationAction, {
    success: (r) => (onMade ? `Quotation ${r.number} made. Check the message, then send it.` : `Quotation ${r.number} made. Send it to the client next.`),
    onSuccess: (r) => {
      onClose();
      onMade?.(r.id);
    },
  });
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    create.run({ target, validUntil: f.get('validUntil'), advance: f.get('advance'), note: f.get('note') });
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={replaces ? 'New quotation' : 'Make quotation'}
      description={
        replaces
          ? `Made from the ${noun} as it is now, at ${money(total)}. It replaces ${replaces}: the client’s old link will point to the new one.`
          : `Made from the ${noun} as it is now, at ${money(total)}. The client sees exactly this version, even if the ${noun} changes later.`
      }
      footer={
        <>
          <Button type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="quotation-form" variant="primary" pending={create.pending}>
            {replaces ? 'Make new quotation' : 'Make quotation'}
          </Button>
        </>
      }
    >
      <form id="quotation-form" onSubmit={submit} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Price holds until"
            name="validUntil"
            error={create.fieldErrors.validUntil}
            hint={defaults.validityDays !== null ? `Your policy: ${defaults.validityDays} days. Clear it to state no end date.` : 'Optional. Leave blank to state no end date.'}
          >
            <Input name="validUntil" type="date" min={today} defaultValue={defaults.validUntil ?? ''} invalid={!!create.fieldErrors.validUntil} />
          </Field>
          <Field
            label="Advance to reserve the date"
            name="advance"
            error={create.fieldErrors.advance}
            hint={defaults.advancePercent > 0 ? `${defaults.advancePercent}% of the total is ${money(defaults.advance)}. Enter 0 for none.` : 'Enter 0 for none.'}
          >
            <MoneyInput name="advance" defaultValue={String(defaults.advance)} invalid={!!create.fieldErrors.advance} />
          </Field>
        </div>
        <Field
          label="Note for the client"
          name="note"
          hint="Optional, shown on the quotation. Add anything your policies leave to the quotation, such as when the balance is due or travel."
        >
          <Textarea name="note" rows={4} maxLength={2000} />
        </Field>
        <FormError error={create.error} />
      </form>
    </Dialog>
  );
}
