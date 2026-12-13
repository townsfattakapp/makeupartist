'use client';

import * as React from 'react';
import Link from 'next/link';
import { ExternalLink, Send } from 'lucide-react';
import { readyOpenedAction, readySendAction, readySkipAction } from './actions';
import { Button, useAction } from '@/components/admin/forms';
import { Badge, buttonClass } from '@/components/admin/primitives';
import { formatDateTime } from '@/lib/format';

interface Item {
  id: string;
  label: string;
  name: string | null;
  phone: string | null;
  body: string;
  reason: string | null;
  missing: string[];
  url: string | null;
  createdAt: string;
  links: { leadId: string | null; customerId: string | null; bookingId: string | null; projectId: string | null; academyApplicationId: string | null };
  reference: string | null;
}

export function ReadyList({ items, apiConnected }: { items: Item[]; apiConnected: boolean }) {
  return (
    <ul className="space-y-3">
      {items.map((item) => (
        <ReadyRow key={item.id} item={item} apiConnected={apiConnected} />
      ))}
    </ul>
  );
}

function ReadyRow({ item, apiConnected }: { item: Item; apiConnected: boolean }) {
  const opened = useAction(readyOpenedAction, { success: 'Marked as sent from WhatsApp.' });
  const sent = useAction(readySendAction, { success: 'Sent on WhatsApp.' });
  const skipped = useAction(readySkipAction, { success: 'Skipped.' });
  const busy = opened.pending || sent.pending || skipped.pending;
  const href = item.links.bookingId
    ? `/admin/bookings/${item.links.bookingId}`
    : item.links.projectId
      ? `/admin/projects/${item.links.projectId}`
      : item.links.leadId
        ? `/admin/leads/${item.links.leadId}`
        : item.links.customerId
          ? `/admin/customers/${item.links.customerId}`
          : item.links.academyApplicationId
            ? `/admin/academy/applications/${item.links.academyApplicationId}`
            : null;

  return (
    <li className="rounded-[var(--radius-card)] border border-line bg-surface p-4">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <div className="min-w-0">
          <p className="text-sm font-medium text-ink">
            {item.name ?? 'Unknown client'}
            {item.phone && <span className="tabular ml-2 text-[13px] font-normal text-muted">+{item.phone}</span>}
          </p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[13px] text-muted">
            <Badge tone="info">{item.label}</Badge>
            {href && item.reference && (
              <Link href={href} className="text-accent-ink hover:underline">
                {item.reference}
              </Link>
            )}
            <span>{formatDateTime(item.createdAt)}</span>
          </p>
        </div>
      </div>
      <p className="mt-3 rounded-lg bg-surface-2 px-3 py-2 text-[13px] leading-relaxed whitespace-pre-line text-ink-2">{item.body}</p>
      {item.reason && <p className="mt-2 text-[13px] text-muted">Why it is waiting: {item.reason}</p>}
      {item.missing.length > 0 && (
        <p className="mt-1 text-[13px] text-warn">
          Missing details: {item.missing.join(', ')}. Add them to the record and the text updates here, or edit the text in WhatsApp before sending.
        </p>
      )}
      <div className="mt-3 flex flex-wrap justify-end gap-2">
        <Button variant="ghost" size="sm" pending={skipped.pending} disabled={busy} onClick={() => skipped.run({ id: item.id })}>
          Skip
        </Button>
        {apiConnected && item.phone && item.missing.length === 0 && (
          <Button variant="secondary" size="sm" pending={sent.pending} disabled={busy} onClick={() => sent.run({ id: item.id })}>
            <Send className="h-4 w-4" aria-hidden /> Send now
          </Button>
        )}
        {item.url ? (
          <a
            href={item.url}
            target="_blank"
            rel="noopener noreferrer"
            aria-disabled={busy || undefined}
            onClick={() => opened.run({ id: item.id, body: item.body })}
            className={buttonClass('primary', 'sm')}
          >
            <ExternalLink className="h-4 w-4" aria-hidden /> Open in WhatsApp
          </a>
        ) : (
          <span className="text-[13px] text-muted">No WhatsApp number on the record.</span>
        )}
      </div>
    </li>
  );
}
