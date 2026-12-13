'use client';

import * as React from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Button, Input, Select } from '@/components/admin/forms';

type Option = { value: string; label: string };

/**
 * Period filter shown in one row above everything it scopes. Presets apply immediately;
 * a custom range applies on "Apply". Other query parameters on the page are kept.
 */
export function PeriodPicker({ period, from, to, options, children }: { period: string; from: string; to: string; options: readonly Option[]; children?: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [key, setKey] = React.useState(period);
  const [range, setRange] = React.useState({ from, to });
  const [pending, start] = React.useTransition();

  const go = (next: Record<string, string | null>) => {
    const sp = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(next)) {
      if (v === null) sp.delete(k);
      else sp.set(k, v);
    }
    sp.delete('page');
    start(() => router.push(`${pathname}?${sp.toString()}`));
  };

  return (
    <div className="no-print mb-5 flex flex-wrap items-end gap-2" aria-busy={pending || undefined}>
      <label className="sr-only" htmlFor="period">
        Period
      </label>
      <Select
        name="period"
        id="period"
        className="w-auto min-w-44"
        value={key}
        onChange={(e) => {
          setKey(e.target.value);
          if (e.target.value !== 'custom') go({ period: e.target.value, from: null, to: null });
        }}
        options={[...options]}
      />
      {key === 'custom' && (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            go({ period: 'custom', from: range.from, to: range.to });
          }}
        >
          <Input type="date" aria-label="From" name="from" className="w-auto" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} required />
          <span className="pb-2.5 text-sm text-muted">to</span>
          <Input type="date" aria-label="To" name="to" className="w-auto" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} required />
          <Button type="submit" pending={pending}>
            Apply
          </Button>
        </form>
      )}
      {children}
    </div>
  );
}
