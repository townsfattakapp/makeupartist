'use client';

import * as React from 'react';
import { Search, X } from 'lucide-react';
import { searchContractsAction } from '../actions';
import { formatDate, money } from '@/lib/format';
import { cn } from '@/lib/cn';

export interface PickedContract {
  kind: 'BOOKING' | 'PROJECT';
  id: string;
  reference: string;
  title: string;
  customerName: string;
  startDate: string | null;
  value: number;
  received: number;
  balance: number;
}

/**
 * Search bookings and projects by reference, client name, title or phone. With an empty
 * search it lists contracts that still have a balance to collect.
 */
export function ContractPicker({ value, onChange, label = 'Booking or project' }: { value: PickedContract | null; onChange: (c: PickedContract | null) => void; label?: string }) {
  const [q, setQ] = React.useState('');
  const [results, setResults] = React.useState<PickedContract[] | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (value) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      const res = await searchContractsAction({ q });
      if (cancelled) return;
      setLoading(false);
      if (res.ok) {
        setResults(res.data);
        setError(null);
      } else setError(res.error);
    }, q ? 250 : 0);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [q, value]);

  if (value) {
    return (
      <div>
        <div className="mb-1.5 text-[13px] font-medium text-ink-2">{label}</div>
        <div className="flex items-start justify-between gap-3 rounded-lg border border-line bg-surface-2/50 px-3 py-2.5">
          <div className="min-w-0 text-sm">
            <p className="truncate text-ink">
              <span className="tabular text-muted">{value.reference}</span> · {value.customerName}
            </p>
            <p className="truncate text-[13px] text-muted">
              {value.title}
              {value.startDate ? ` · ${formatDate(value.startDate)}` : ''} · Balance {money(value.balance)}
            </p>
          </div>
          <button type="button" className="rounded p-1 text-muted hover:bg-surface-2 hover:text-ink" onClick={() => { setLoading(true); onChange(null); }} aria-label="Choose a different booking or project">
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div>
      <label htmlFor="contract-q" className="mb-1.5 block text-[13px] font-medium text-ink-2">
        {label}
      </label>
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted" />
        <input
          id="contract-q"
          type="search"
          autoComplete="off"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setLoading(true);
          }}
          placeholder="Reference, client name or phone"
          className="h-10 w-full rounded-lg border border-line bg-surface pr-3 pl-9 text-sm text-ink placeholder:text-muted/70 hover:border-line-strong focus:border-ink focus:ring-2 focus:ring-ink/10 focus:outline-none"
        />
      </div>
      {!q && <p className="mt-2 text-[13px] text-muted">Showing bookings and projects with a balance due.</p>}
      {error && <p className="mt-2 text-[13px] text-bad">{error}</p>}
      <ul className={cn('mt-2 max-h-64 divide-y divide-line overflow-y-auto rounded-lg border border-line', loading && 'opacity-60')}>
        {results?.length === 0 && <li className="px-3 py-3 text-[13px] text-muted">{q ? 'No matching bookings or projects.' : 'Nothing has a balance due.'}</li>}
        {results?.map((c) => (
          <li key={`${c.kind}-${c.id}`}>
            <button type="button" className="flex w-full items-start justify-between gap-3 px-3 py-2.5 text-left hover:bg-surface-2" onClick={() => onChange(c)}>
              <span className="min-w-0">
                <span className="block truncate text-sm text-ink">
                  <span className="tabular text-muted">{c.reference}</span> · {c.customerName}
                </span>
                <span className="block truncate text-[13px] text-muted">
                  {c.kind === 'PROJECT' ? 'Project · ' : ''}
                  {c.title}
                  {c.startDate ? ` · ${formatDate(c.startDate)}` : ''}
                </span>
              </span>
              <span className="shrink-0 text-right text-[13px]">
                <span className="tabular block text-ink">{money(c.balance)}</span>
                <span className="block text-muted">due</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
