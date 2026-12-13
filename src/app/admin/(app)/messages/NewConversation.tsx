'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { PenSquare, Phone, Search } from 'lucide-react';
import { searchCustomersAction } from '@/app/admin/(app)/common-actions';
import { Button, Input } from '@/components/admin/forms';
import { Dialog } from '@/components/admin/overlay';
import { formatPhone, initials, normalizePhone } from '@/lib/format';

interface Found {
  id: string;
  name: string;
  phone: string | null;
}

const threadHref = (phone: string) => `/admin/messages?tab=inbox&phone=${phone}`;

/**
 * Start a conversation: find a client (or type a number) and open their conversation, where the
 * message is written with templates filled in from their record.
 */
export function NewConversation({
  canSearchClients,
  label = 'New message',
  variant = 'primary',
}: {
  canSearchClients: boolean;
  /** Visible text; the button is always announced as "New message". */
  label?: string;
  variant?: 'primary' | 'secondary';
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [q, setQ] = React.useState('');
  const [results, setResults] = React.useState<Found[]>([]);
  const [searched, setSearched] = React.useState(false);

  const query = q.trim();
  const digits = query.replace(/\D/g, '');
  const typedNumber = /^[+\d\s()-]+$/.test(query) && digits.length >= 10 ? normalizePhone(query) : null;

  React.useEffect(() => {
    if (!canSearchClients || query.length < 2) return;
    const t = setTimeout(async () => {
      const res = await searchCustomersAction({ q: query });
      if (res.ok) setResults(res.data.map((c) => ({ id: c.id, name: c.name, phone: c.whatsapp || c.phone })));
      setSearched(true);
    }, 250);
    return () => clearTimeout(t);
  }, [query, canSearchClients]);

  function go(phone: string) {
    setOpen(false);
    setQ('');
    setResults([]);
    setSearched(false);
    router.push(threadHref(phone));
  }

  const shown = query.length >= 2 ? results : [];

  return (
    <>
      <Button type="button" variant={variant} size="sm" onClick={() => setOpen(true)} className="shrink-0" aria-label={label === 'New message' ? undefined : 'New message'}>
        <PenSquare className="h-4 w-4" aria-hidden /> {label}
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="New message"
        description={canSearchClients ? 'Find a client by name or phone, or type a WhatsApp number.' : 'Type the WhatsApp number to message.'}
        size="sm"
      >
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
          <Input
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setSearched(false);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && typedNumber && shown.length === 0) go(typedNumber);
            }}
            placeholder={canSearchClients ? 'Name or phone number' : 'WhatsApp number'}
            className="pl-9"
            aria-label={canSearchClients ? 'Find a client or type a number' : 'WhatsApp number'}
            inputMode={canSearchClients ? 'text' : 'tel'}
          />
        </div>

        <ul className="mt-3 space-y-1" aria-label="Matches">
          {shown.map((c) => {
            const phone = normalizePhone(c.phone);
            return (
              <li key={c.id}>
                <button
                  type="button"
                  disabled={!phone}
                  onClick={() => phone && go(phone)}
                  className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:bg-transparent"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent-soft text-[13px] font-medium text-accent-ink" aria-hidden>
                    {initials(c.name) || '?'}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-ink">{c.name}</span>
                    <span className="tabular block truncate text-[13px] text-muted">{phone ? formatPhone(phone) : 'No number on file'}</span>
                  </span>
                </button>
              </li>
            );
          })}
          {typedNumber && !shown.some((c) => normalizePhone(c.phone) === typedNumber) && (
            <li>
              <button type="button" onClick={() => go(typedNumber)} className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-surface-2">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface-2 text-muted" aria-hidden>
                  <Phone className="h-4 w-4" />
                </span>
                <span className="min-w-0">
                  <span className="tabular block truncate text-sm font-medium text-ink">Message {formatPhone(typedNumber)}</span>
                  <span className="block truncate text-[13px] text-muted">A number that is not saved as a client</span>
                </span>
              </button>
            </li>
          )}
        </ul>
        {canSearchClients && query.length >= 2 && searched && shown.length === 0 && !typedNumber && (
          <p className="mt-1 text-[13px] text-muted">No clients match. Check the spelling, or type their WhatsApp number.</p>
        )}
      </Dialog>
    </>
  );
}
