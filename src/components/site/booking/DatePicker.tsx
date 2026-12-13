'use client';

import * as React from 'react';
import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import { monthGrid } from '@/lib/calendar-layout';
import { addMonths, formatDate, monthLabel } from '@/lib/format';
import { cn } from '@/lib/cn';
import type { AvailabilityPayload, DayState } from './shared';

const WEEKDAYS = [
  ['Mon', 'Monday'],
  ['Tue', 'Tuesday'],
  ['Wed', 'Wednesday'],
  ['Thu', 'Thursday'],
  ['Fri', 'Friday'],
  ['Sat', 'Saturday'],
  ['Sun', 'Sunday'],
];

type MonthData = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; data: AvailabilityPayload; at: number };

/** Availability is live: a month seen more than this long ago is fetched again. */
const STALE_MS = 60_000;

/**
 * Month calendar backed by /api/availability. Dates that cannot be requested are disabled
 * without saying why (we never reveal other clients' bookings).
 */
export function DatePicker({
  value,
  initialMonth,
  onChange,
  invalid,
  onBecameUnavailable,
  describedBy,
}: {
  value: string | null;
  /** Month to open on when nothing is selected (e.g. the month of a date that was just taken). */
  initialMonth?: string | null;
  onChange: (date: string) => void;
  invalid?: boolean;
  onBecameUnavailable?: (date: string) => void;
  describedBy?: string;
}) {
  const [month, setMonth] = React.useState<string>(() => {
    const seed = value ?? initialMonth;
    return seed ? `${seed.slice(0, 7)}-01` : '';
  });
  const [months, setMonths] = React.useState<Record<string, MonthData>>({});
  const [bounds, setBounds] = React.useState<{ minDate: string; maxDate: string } | null>(null);
  const gridRef = React.useRef<HTMLDivElement>(null);
  const reportedRef = React.useRef<string | null>(null);

  // Load a month (whole visible grid, so leading/trailing days have states too).
  const load = React.useCallback(async (m: string, signal?: AbortSignal) => {
    const grid = monthGrid(m);
    setMonths((prev) => ({ ...prev, [m]: { status: 'loading' } }));
    try {
      const res = await fetch(`/api/availability?from=${grid[0]}&to=${grid[grid.length - 1]}`, { signal, cache: 'no-store' });
      const json = (await res.json()) as { ok: true; data: AvailabilityPayload } | { ok: false; error: string };
      if (!json.ok) throw new Error(json.error);
      setBounds({ minDate: json.data.minDate, maxDate: json.data.maxDate });
      setMonths((prev) => ({ ...prev, [m]: { status: 'ready', data: json.data, at: Date.now() } }));
      return json.data;
    } catch (e) {
      if ((e as Error).name === 'AbortError') return null;
      setMonths((prev) => ({ ...prev, [m]: { status: 'error', message: 'We could not load availability. Check your connection and try again.' } }));
      return null;
    }
  }, []);

  // First load: start at the selected month, else the first month a request is possible.
  React.useEffect(() => {
    const ctrl = new AbortController();
    (async () => {
      const today = new Date();
      const start = month || `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-01`;
      const data = await load(start, ctrl.signal);
      if (!month && data) {
        const firstMonth = `${data.minDate.slice(0, 7)}-01`;
        if (firstMonth !== start) {
          setMonth(firstMonth);
          load(firstMonth, ctrl.signal);
        } else setMonth(start);
      } else if (!month) setMonth(start);
    })();
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const showMonth = (m: string) => {
    setMonth(m);
    const seen = months[m];
    if (!seen || seen.status === 'error' || (seen.status === 'ready' && Date.now() - seen.at > STALE_MS)) load(m);
  };

  const current = month ? months[month] : undefined;
  const days = current?.status === 'ready' ? current.data.days : {};

  // If a previously chosen date has since been taken, tell the parent once.
  React.useEffect(() => {
    if (!value || current?.status !== 'ready') return;
    const state = current.data.days[value];
    if (state === 'unavailable' && reportedRef.current !== value) {
      reportedRef.current = value;
      onBecameUnavailable?.(value);
    }
  }, [value, current, onBecameUnavailable]);

  if (!month) {
    return (
      <div className="flex h-[22rem] items-center justify-center rounded-[var(--radius-card)] border border-line bg-surface text-sm text-muted">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> Loading availability…
      </div>
    );
  }

  // Drop whole weeks that fall outside the month (e.g. a 4-week February).
  const grid = monthGrid(month).filter((_, i, all) => all.slice(i - (i % 7), i - (i % 7) + 7).some((d) => d.slice(0, 7) === month.slice(0, 7)));
  const canPrev = !bounds || month > `${bounds.minDate.slice(0, 7)}-01`;
  const canNext = !bounds || month < `${bounds.maxDate.slice(0, 7)}-01`;

  const selectable = (d: string): boolean => {
    const s: DayState | undefined = days[d];
    return d.slice(0, 7) === month.slice(0, 7) && (s === 'available' || s === 'limited');
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const moves: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    if (!(e.key in moves)) return;
    const buttons = Array.from(gridRef.current?.querySelectorAll<HTMLButtonElement>('button[data-date]') ?? []);
    const i = buttons.findIndex((b) => b === document.activeElement);
    if (i < 0) return;
    e.preventDefault();
    const next = buttons[Math.max(0, Math.min(buttons.length - 1, i + moves[e.key]))];
    next?.focus();
  };

  // Roving focus target: the selected date, else the first selectable date in view.
  const focusTarget = grid.find((d) => d === value && d.slice(0, 7) === month.slice(0, 7)) ?? grid.find(selectable) ?? grid.find((d) => d.slice(0, 7) === month.slice(0, 7));

  return (
    <div className={cn('rounded-[var(--radius-card)] border bg-surface p-3 sm:p-5', invalid ? 'border-bad' : 'border-line')}>
      <div className="mb-3 flex items-center justify-between">
        <button
          type="button"
          onClick={() => showMonth(addMonths(month, -1))}
          disabled={!canPrev}
          className="flex h-11 w-11 items-center justify-center rounded-full text-ink-2 hover:bg-surface-2 disabled:opacity-30"
          aria-label="Previous month"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>
        <p className="display text-[1.35rem] text-ink" aria-live="polite">
          {monthLabel(month)}
        </p>
        <button
          type="button"
          onClick={() => showMonth(addMonths(month, 1))}
          disabled={!canNext}
          className="flex h-11 w-11 items-center justify-center rounded-full text-ink-2 hover:bg-surface-2 disabled:opacity-30"
          aria-label="Next month"
        >
          <ChevronRight className="h-5 w-5" />
        </button>
      </div>

      <div className="grid grid-cols-7 text-center" aria-hidden>
        {WEEKDAYS.map(([short]) => (
          <span key={short} className="pb-2 text-[12px] font-medium tracking-[0.12em] text-muted uppercase">
            {short}
          </span>
        ))}
      </div>

      <div className="relative">
        <div ref={gridRef} role="group" aria-label={`Dates in ${monthLabel(month)}`} aria-describedby={describedBy} onKeyDown={onKeyDown} className="grid grid-cols-7 gap-1">
          {grid.map((d) => {
            const inMonth = d.slice(0, 7) === month.slice(0, 7);
            if (!inMonth) return <span key={d} aria-hidden className="aspect-square sm:aspect-auto sm:h-16" />;
            const state = days[d];
            const ok = selectable(d);
            const selected = d === value;
            const label = `${formatDate(d, 'long')}${state === 'limited' ? ', few slots left' : state === 'unavailable' ? ', not available' : ''}${selected ? ', selected' : ''}`;
            return (
              <button
                key={d}
                type="button"
                data-date={d}
                disabled={!ok}
                aria-pressed={selected}
                aria-label={label}
                tabIndex={d === focusTarget ? 0 : -1}
                onClick={() => onChange(d)}
                className={cn(
                  'relative flex aspect-square min-h-11 flex-col items-center justify-center rounded-xl text-[15px] transition-colors sm:aspect-auto sm:h-16',
                  selected
                    ? 'bg-ink text-bg'
                    : ok
                      ? 'text-ink hover:bg-accent-soft'
                      : 'cursor-not-allowed text-muted/50 line-through decoration-line-strong',
                )}
              >
                <span className="tabular">{Number(d.slice(8))}</span>
                {ok && (
                  <span
                    aria-hidden
                    className={cn('mt-1 h-1 w-1 rounded-full', selected ? 'bg-bg' : state === 'limited' ? 'bg-accent' : 'bg-ok')}
                  />
                )}
              </button>
            );
          })}
        </div>
        {current?.status === 'loading' && (
          <div className="absolute inset-0 flex items-center justify-center rounded-xl bg-surface/70 text-sm text-muted">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> Checking availability…
          </div>
        )}
        {current?.status === 'error' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 rounded-xl bg-surface/95 p-4 text-center text-sm text-ink-2" role="alert">
            {current.message}
            <button type="button" onClick={() => load(month)} className="rounded-full border border-line-strong px-4 py-2 text-[13px] font-medium text-ink hover:bg-surface-2">
              Try again
            </button>
          </div>
        )}
      </div>

      <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-1 border-t border-line pt-3 text-[13px] text-muted">
        <li className="flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-ok" aria-hidden /> Available
        </li>
        <li className="flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-accent" aria-hidden /> Few slots left
        </li>
        <li className="flex items-center gap-1.5">
          <span className="text-muted/60 line-through" aria-hidden>
            12
          </span>{' '}
          Not available
        </li>
      </ul>
    </div>
  );
}
