'use client';

/**
 * charts.tsx — small, dependency-free SVG charts for the admin (light + dark).
 *
 * PALETTE (validated with the dataviz validator against the admin card surfaces
 * #fffdf9 light / #1b1815 dark; every pair passes CVD + normal-vision floors in both modes):
 *   slot 1  blue    #3a6ea5 / #4f8bd0   → Cash received (money in)
 *   slot 2  bronze  #b07c35 / #c28a3e   → Expenses (money out)
 *   slot 3  berry   #a04f6b / #bb6283   → Booked value (contract value, not cash)
 * Colour follows the entity: keep those meanings on every screen (use the SERIES presets).
 * A single series that is none of these uses slot 1. Never more than three series per chart;
 * status colours (ok/warn/bad) are never used as series colours.
 *
 * COMPONENTS
 * Import SERIES / VIZ_VARS from './chart-series' (server-safe); import the components from here.
 *
 *   <ColumnChart title description? data series format? height? />
 *     Grouped columns over ordered categories (e.g. months). One baseline, one y-axis.
 *     data   = [{ label: 'Apr 26', cashIn: 12000, expenses: 3000 }, …]   one row per x position (keys match series)
 *     series = [SERIES.cash, SERIES.expenses]  or  [{ key, name, slot }]   (1–3)
 *     format = 'money' (default) | 'number'
 *   <BarList title description? data slot? format? showShare? />
 *     Ranked horizontal bars with the value at each bar's end. data = [{ label, value, href? }]
 *   <Sparkline values slot? width? height? label? />
 *     Tiny trend line for stat tiles; last point marked. Decorative unless `label` is given.
 *   <ChartLegend series />   (ColumnChart renders its own legend for 2+ series)
 *
 * Every chart carries a hover/focus tooltip and an accessible table twin ("Show as table"),
 * so no value is reachable only by hovering. Wrap nothing: each component sets its own
 * palette variables (VIZ_VARS) so it works anywhere inside the admin, including `.dark`.
 */

import * as React from 'react';
import Link from 'next/link';
import { cn } from '@/lib/cn';
import { money, moneyShort, number } from '@/lib/format';
import { VIZ_VARS, type SeriesDef, type Slot } from './chart-series';

export type { SeriesDef, Slot } from './chart-series';

export type ChartFormat = 'money' | 'number';

const slotColor = (slot: Slot) => `var(--viz-${slot})`;

function fmt(v: number, format: ChartFormat) {
  return format === 'money' ? money(v) : number(v);
}
function fmtAxis(v: number, format: ChartFormat) {
  if (format === 'money') return moneyShort(v);
  return Math.abs(v) >= 10_000 ? `${Math.round(v / 1000)}K` : number(v);
}

/** Clean tick values covering [min, max] (min ≤ 0 ≤ max). */
function niceTicks(min: number, max: number, count = 4): number[] {
  if (min === 0 && max === 0) return [0, 1];
  const span = max - min;
  const raw = span / count;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => span / s <= count) ?? 10 * pow;
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Math.round(v * 100) / 100);
  return ticks;
}

function useWidth<T extends HTMLElement>() {
  const ref = React.useRef<T>(null);
  const [width, setWidth] = React.useState(0);
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const ro = new ResizeObserver((entries) => setWidth(Math.floor(entries[0].contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

/** Column with a 4px rounded data end and a square end on the baseline (grows up or down). */
function columnPath(x: number, w: number, base: number, end: number) {
  const h = Math.abs(base - end);
  if (h < 0.5) return '';
  const r = Math.min(4, w / 2, h);
  if (end < base) {
    return `M${x},${base}V${end + r}A${r},${r} 0 0 1 ${x + r},${end}H${x + w - r}A${r},${r} 0 0 1 ${x + w},${end + r}V${base}Z`;
  }
  return `M${x},${base}V${end - r}A${r},${r} 0 0 0 ${x + r},${end}H${x + w - r}A${r},${r} 0 0 0 ${x + w},${end - r}V${base}Z`;
}

export function ChartLegend({ series, className }: { series: readonly SeriesDef[]; className?: string }) {
  return (
    <ul className={cn('flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-ink-2', VIZ_VARS, className)}>
      {series.map((s) => (
        <li key={s.key} className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-[3px]" style={{ background: slotColor(s.slot) }} aria-hidden />
          {s.name}
        </li>
      ))}
    </ul>
  );
}

function TableTwin({ caption, head, rows }: { caption: string; head: string[]; rows: (string | number)[][] }) {
  return (
    <details className="mt-3 text-[13px] text-muted">
      <summary className="cursor-pointer select-none hover:text-ink">Show as table</summary>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full border-collapse text-[13px]">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr>
              {head.map((h, i) => (
                <th key={i} scope="col" className={cn('border-b border-line py-1.5 pr-3 font-medium text-muted', i > 0 ? 'text-right' : 'text-left')}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                {r.map((c, j) =>
                  j === 0 ? (
                    <th key={j} scope="row" className="border-b border-line py-1.5 pr-3 text-left font-normal text-ink-2">
                      {c}
                    </th>
                  ) : (
                    <td key={j} className="tabular border-b border-line py-1.5 pr-3 text-right text-ink">
                      {c}
                    </td>
                  ),
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

// ---------------------------------------------------------------------------
// ColumnChart
// ---------------------------------------------------------------------------

/** One x position: a label plus numeric fields named by each series' `key`. */
type Row = { label: string };

export function ColumnChart({
  title,
  description,
  data,
  series,
  format = 'money',
  height = 220,
  emptyText = 'Nothing recorded in this period.',
  className,
}: {
  title: string;
  description?: string;
  data: readonly Row[];
  series: readonly SeriesDef[];
  format?: ChartFormat;
  height?: number;
  emptyText?: string;
  className?: string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = React.useState<number | null>(null);
  const id = React.useId();
  const val = (row: Row, key: string) => Number((row as Record<string, unknown>)[key] ?? 0) || 0;

  const values = data.flatMap((row) => series.map((s) => val(row, s.key)));
  const ticks = niceTicks(Math.min(0, ...values), Math.max(0, ...values));
  const yMin = ticks[0];
  const yMax = ticks[ticks.length - 1];
  const axisW = Math.max(36, ...ticks.map((t) => fmtAxis(t, format).length * 6.6 + 10));
  const m = { top: 10, right: 4, bottom: 26, left: axisW };
  const plotW = Math.max(0, width - m.left - m.right);
  const plotH = height - m.top - m.bottom;
  const y = (v: number) => m.top + ((yMax - v) / (yMax - yMin || 1)) * plotH;
  const band = data.length ? plotW / data.length : 0;
  const gap = 2;
  const barW = Math.max(2, Math.min(24, (band * 0.72 - gap * (series.length - 1)) / series.length));
  const groupW = barW * series.length + gap * (series.length - 1);
  const labelEvery = Math.max(1, Math.ceil((data.length * 46) / Math.max(1, plotW)));
  const empty = values.every((v) => v === 0);

  const tip = active !== null ? data[active] : null;
  const tipX = active !== null ? m.left + band * active + band / 2 : 0;

  return (
    <figure className={cn(VIZ_VARS, 'min-w-0', className)} aria-labelledby={`${id}-t`} aria-describedby={description ? `${id}-d` : undefined}>
      <figcaption className="mb-3 flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div>
          <div id={`${id}-t`} className="text-[14px] font-medium text-ink">
            {title}
          </div>
          {description && (
            <p id={`${id}-d`} className="mt-0.5 text-[13px] text-muted">
              {description}
            </p>
          )}
        </div>
        {series.length > 1 && <ChartLegend series={series} />}
      </figcaption>

      <div ref={ref} className="relative w-full" style={{ height }} onPointerLeave={() => setActive(null)}>
        {width > 0 && (
          <svg width={width} height={height} role="img" aria-label={empty ? `${title}. ${emptyText}` : `${title}. Values are listed in the table below the chart.`} className="block overflow-visible">
            {ticks.map((t) => (
              <g key={t}>
                <line x1={m.left} x2={width - m.right} y1={y(t)} y2={y(t)} stroke={t === 0 ? 'var(--line-strong)' : 'var(--line)'} strokeWidth={1} shapeRendering="crispEdges" />
                <text x={m.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="tabular fill-[var(--muted)] text-[12px]">
                  {fmtAxis(t, format)}
                </text>
              </g>
            ))}
            {data.map((row, i) => {
              const x0 = m.left + band * i + (band - groupW) / 2;
              return (
                <g key={i}>
                  {active === i && <rect x={m.left + band * i + 1} y={m.top} width={Math.max(0, band - 2)} height={plotH} rx={6} fill="var(--surface-2)" />}
                  {series.map((s, k) => (
                    <path key={s.key} d={columnPath(x0 + k * (barW + gap), barW, y(0), y(val(row, s.key)))} fill={slotColor(s.slot)} />
                  ))}
                  {i % labelEvery === 0 && (
                    <text x={m.left + band * i + band / 2} y={height - 8} textAnchor="middle" className="fill-[var(--muted)] text-[12px]">
                      {row.label}
                    </text>
                  )}
                  <rect
                    x={m.left + band * i}
                    y={m.top}
                    width={band}
                    height={plotH}
                    fill="transparent"
                    tabIndex={0}
                    role="graphics-symbol"
                    aria-label={`${row.label}: ${series.map((s) => `${s.name} ${fmt(val(row, s.key), format)}`).join(', ')}`}
                    className="cursor-default outline-none focus-visible:stroke-[var(--focus)] focus-visible:stroke-2"
                    onPointerEnter={() => setActive(i)}
                    onFocus={() => setActive(i)}
                    onBlur={() => setActive(null)}
                  />
                </g>
              );
            })}
          </svg>
        )}
        {empty && width > 0 && (
          <p className="pointer-events-none absolute inset-x-0 top-1/3 text-center text-[13px] text-muted">{emptyText}</p>
        )}
        {tip && (
          <div
            className="pointer-events-none absolute top-0 z-10 min-w-40 rounded-lg border border-line bg-surface px-3 py-2 text-[13px] shadow-lg shadow-black/10"
            // Beside the hovered band (never over it): to its right on the left half, to its left otherwise.
            style={tipX < width / 2 ? { left: tipX + Math.max(band / 2, 8) + 6 } : { left: tipX - Math.max(band / 2, 8) - 6, transform: 'translateX(-100%)' }}
            role="status"
          >
            <div className="mb-1 text-muted">{tip.label}</div>
            {series.map((s) => (
              <div key={s.key} className="flex items-center justify-between gap-4">
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-ink-2">
                  <span className="inline-block h-0.5 w-3 rounded-full" style={{ background: slotColor(s.slot) }} aria-hidden />
                  {s.name}
                </span>
                <span className="tabular font-semibold text-ink">{fmt(val(tip, s.key), format)}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {!empty && (
        <TableTwin
          caption={title}
          head={['', ...series.map((s) => s.name)]}
          rows={data.map((row) => [row.label, ...series.map((s) => fmt(val(row, s.key), format))])}
        />
      )}
    </figure>
  );
}

// ---------------------------------------------------------------------------
// BarList — ranked horizontal bars (categories without a natural order)
// ---------------------------------------------------------------------------

export function BarList({
  title,
  description,
  data,
  slot = 1,
  format = 'money',
  showShare = true,
  emptyText = 'Nothing recorded in this period.',
  className,
}: {
  title: string;
  description?: string;
  data: { label: string; value: number; href?: string }[];
  slot?: Slot;
  format?: ChartFormat;
  showShare?: boolean;
  emptyText?: string;
  className?: string;
}) {
  const id = React.useId();
  const max = Math.max(0, ...data.map((d) => d.value));
  const total = data.reduce((s, d) => s + Math.max(0, d.value), 0);
  return (
    <figure className={cn(VIZ_VARS, 'min-w-0', className)} aria-labelledby={`${id}-t`}>
      <figcaption className="mb-3">
        <div id={`${id}-t`} className="text-[14px] font-medium text-ink">
          {title}
        </div>
        {description && <p className="mt-0.5 text-[13px] text-muted">{description}</p>}
      </figcaption>
      {data.length === 0 ? (
        <p className="text-[13px] text-muted">{emptyText}</p>
      ) : (
        <ul className="space-y-2.5">
          {data.map((d) => {
            const pct = max > 0 ? Math.max(0, d.value) / max : 0;
            const share = total > 0 ? Math.round((Math.max(0, d.value) / total) * 100) : 0;
            const label = d.href ? (
              <Link href={d.href} className="truncate hover:underline">
                {d.label}
              </Link>
            ) : (
              <span className="truncate">{d.label}</span>
            );
            return (
              <li key={d.label} className="group" title={`${d.label}: ${fmt(d.value, format)}${showShare ? ` (${share}%)` : ''}`}>
                <div className="flex items-baseline justify-between gap-3 text-[13px]">
                  <span className="min-w-0 truncate text-ink-2">{label}</span>
                  <span className="shrink-0 text-ink">
                    <span className="tabular font-medium">{fmt(d.value, format)}</span>
                    {showShare && <span className="tabular ml-1.5 text-[13px] text-muted">{share}%</span>}
                  </span>
                </div>
                <div className="mt-1 h-2 w-full" aria-hidden>
                  <div
                    className="h-full rounded-r-[4px] transition-[filter] group-hover:brightness-110"
                    style={{ width: `${pct * 100}%`, minWidth: d.value > 0 ? 3 : 0, background: slotColor(slot) }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {data.length > 0 && (
        <TableTwin
          caption={title}
          head={['', format === 'money' ? 'Amount' : 'Count', ...(showShare ? ['Share'] : [])]}
          rows={data.map((d) => [d.label, fmt(d.value, format), ...(showShare ? [`${total > 0 ? Math.round((Math.max(0, d.value) / total) * 100) : 0}%`] : [])])}
        />
      )}
    </figure>
  );
}

// ---------------------------------------------------------------------------
// Sparkline
// ---------------------------------------------------------------------------

export function Sparkline({ values, slot = 1, width = 96, height = 28, label }: { values: number[]; slot?: Slot; width?: number; height?: number; label?: string }) {
  if (values.length < 2) return null;
  const pad = 5;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const x = (i: number) => pad + (i / (values.length - 1)) * (width - pad * 2);
  const y = (v: number) => pad + (max === min ? (height - pad * 2) / 2 : ((max - v) / (max - min)) * (height - pad * 2));
  const d = values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  const last = values.length - 1;
  return (
    <svg
      width={width}
      height={height}
      className={cn(VIZ_VARS, 'block overflow-visible')}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <path d={d} fill="none" stroke={slotColor(slot)} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={x(last)} cy={y(values[last])} r={4} fill={slotColor(slot)} stroke="var(--surface)" strokeWidth={2} />
    </svg>
  );
}
