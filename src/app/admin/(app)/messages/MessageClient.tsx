'use client';

import * as React from 'react';
import { Search, X } from 'lucide-react';
import { searchCustomersAction } from '@/app/admin/(app)/common-actions';
import { Input } from '@/components/admin/forms';
import { WhatsAppComposer } from '@/components/admin/WhatsAppComposer';

interface Found {
  id: string;
  name: string;
  phone: string | null;
}

/** Find an existing client and open the WhatsApp composer for them. */
export function MessageClient() {
  const [q, setQ] = React.useState('');
  const [results, setResults] = React.useState<Found[]>([]);
  const [searched, setSearched] = React.useState(false);
  const [customer, setCustomer] = React.useState<Found | null>(null);

  const tooShort = q.trim().length < 2;
  React.useEffect(() => {
    if (q.trim().length < 2) return;
    const t = setTimeout(async () => {
      const res = await searchCustomersAction({ q });
      if (res.ok) setResults(res.data.map((c) => ({ id: c.id, name: c.name, phone: c.whatsapp || c.phone })));
      setSearched(true);
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  if (customer) {
    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3 rounded-lg border border-line bg-surface-2 px-3 py-2.5">
          <div className="min-w-0">
            <div className="truncate text-sm font-medium">{customer.name}</div>
            <div className="truncate text-[13px] text-muted">{customer.phone ?? 'No number on file'}</div>
          </div>
          <button type="button" className="rounded-md p-1 text-muted hover:bg-surface-3 hover:text-ink" onClick={() => setCustomer(null)} aria-label="Choose another client">
            <X className="h-4 w-4" />
          </button>
        </div>
        <WhatsAppComposer key={customer.id} links={{ customerId: customer.id }} label={`Message ${customer.name.split(' ')[0]}`} variant="primary" />
      </div>
    );
  }

  return (
    <div>
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a client by name or phone" className="pl-9" aria-label="Find a client" />
      </div>
      {!tooShort && results.length > 0 ? (
        <ul className="mt-2 divide-y divide-line overflow-hidden rounded-lg border border-line">
          {results.map((c) => (
            <li key={c.id}>
              <button type="button" className="flex w-full flex-col px-3 py-2 text-left hover:bg-surface-2" onClick={() => setCustomer(c)}>
                <span className="text-sm font-medium">{c.name}</span>
                <span className="text-[13px] text-muted">{c.phone ?? 'No number on file'}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        !tooShort && searched && <p className="mt-2 text-[13px] text-muted">No clients match. Add them from Customers or Leads first.</p>
      )}
    </div>
  );
}
