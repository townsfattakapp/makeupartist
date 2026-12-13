'use client';

import * as React from 'react';
import { Search, X } from 'lucide-react';
import { Field, Input } from './forms';
import { searchCustomersAction } from '@/app/admin/(app)/common-actions';

export interface PickedCustomer {
  id: string;
  name: string;
  phone: string | null;
  email?: string | null;
}

/**
 * Pick an existing customer by name/phone, or enter a new one. New customers are matched
 * on the server by phone and email, so typing an existing number reuses that record.
 */
export function CustomerPicker({
  value,
  onChange,
  onNewCustomer,
  error,
  disabled,
  initialNew,
}: {
  value: PickedCustomer | null;
  onChange: (c: PickedCustomer | null) => void;
  onNewCustomer: (c: { name: string; phone: string; whatsapp: string; email: string } | null) => void;
  error?: string;
  disabled?: boolean;
  /** Start on "new customer" with these details filled in. */
  initialNew?: { name: string; phone: string } | null;
}) {
  const [q, setQ] = React.useState('');
  const [results, setResults] = React.useState<PickedCustomer[]>([]);
  const [creating, setCreating] = React.useState(!!initialNew && !value);
  const [draft, setDraft] = React.useState({ name: initialNew?.name ?? '', phone: initialNew?.phone ?? '', whatsapp: '', email: '' });

  const shown = q.trim().length < 2 ? [] : results;
  React.useEffect(() => {
    if (q.trim().length < 2) return;
    const t = setTimeout(async () => {
      const res = await searchCustomersAction({ q });
      if (res.ok) setResults(res.data.map((c) => ({ id: c.id, name: c.name, phone: c.phone, email: c.email })));
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  React.useEffect(() => {
    onNewCustomer(creating && draft.name.trim() ? draft : null);
  }, [creating, draft, onNewCustomer]);

  if (value) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-lg border border-line bg-surface-2 px-3 py-2.5">
        <div className="min-w-0">
          <div className="truncate text-sm font-medium">{value.name}</div>
          <div className="truncate text-[13px] text-muted">{[value.phone, value.email].filter(Boolean).join(' · ') || 'No contact details'}</div>
        </div>
        {!disabled && (
          <button type="button" className="rounded-md p-1 text-muted hover:bg-surface-3 hover:text-ink" onClick={() => onChange(null)} aria-label="Change customer">
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
    );
  }

  if (creating) {
    return (
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Full name" name="nc-name" required error={error}>
            <Input
              name="nc-name"
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              autoComplete="off"
              invalid={!!error}
              // Opened with the number already known: the name is what is left to type.
              autoFocus={!!initialNew && !initialNew.name}
            />
          </Field>
          <Field label="Mobile" name="nc-phone">
            <Input name="nc-phone" type="tel" value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} placeholder="+91" />
          </Field>
          <Field label="WhatsApp (if different)" name="nc-wa">
            <Input name="nc-wa" type="tel" value={draft.whatsapp} onChange={(e) => setDraft({ ...draft, whatsapp: e.target.value })} />
          </Field>
          <Field label="Email" name="nc-email">
            <Input name="nc-email" type="email" value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value })} />
          </Field>
        </div>
        <p className="text-[13px] text-muted">If this phone number or email already belongs to a customer, that record is used instead of creating a duplicate.</p>
        <button type="button" className="text-[13px] text-accent-ink underline-offset-2 hover:underline" onClick={() => setCreating(false)}>
          Search existing customers instead
        </button>
      </div>
    );
  }

  return (
    <div>
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, phone or email" className="pl-9" aria-label="Search customers" invalid={!!error} />
      </div>
      {shown.length > 0 && (
        <ul className="mt-2 divide-y divide-line overflow-hidden rounded-lg border border-line">
          {shown.map((c) => (
            <li key={c.id}>
              <button type="button" className="flex w-full flex-col px-3 py-2 text-left hover:bg-surface-2" onClick={() => onChange(c)}>
                <span className="text-sm font-medium">{c.name}</span>
                <span className="text-[13px] text-muted">{[c.phone, c.email].filter(Boolean).join(' · ')}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && <p className="mt-1 text-[13px] text-bad">{error}</p>}
      <button type="button" className="mt-2 text-[13px] text-accent-ink underline-offset-2 hover:underline" onClick={() => setCreating(true)}>
        + New customer
      </button>
    </div>
  );
}
