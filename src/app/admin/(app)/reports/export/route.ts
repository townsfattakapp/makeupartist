import type { NextRequest } from 'next/server';
import { getSessionUser } from '@/lib/server/auth/session';
import { can } from '@/lib/permissions';
import { resolvePeriod } from '@/lib/server/domain/reports';
import { getSettings } from '@/lib/server/domain/settings';
import { buildLedger, buildReport, LEDGERS, permissionFor, REPORTS, type Cell, type Column, type LedgerKey, type ReportKey, type ReportTable } from '../definitions';

export const dynamic = 'force-dynamic';

/**
 * CSV export: /admin/reports/export?report=<key>[&table=<id>]&period=…&from=…&to=…
 * Report tables need `reports.view`; payment/expense ledgers and the P&L need `finance.view`.
 */
export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return new Response('Please sign in.', { status: 401 });
  if (user.mustResetPassword) return new Response('Set a new password first.', { status: 403 });
  const sp = req.nextUrl.searchParams;
  const key = sp.get('report') ?? '';
  const permission = permissionFor(key);
  if (!permission) return new Response('Unknown report.', { status: 404 });
  if (!can(user.role, permission)) return new Response('Your role cannot export this report.', { status: 403 });

  const period = resolvePeriod({ period: sp.get('period') ?? undefined, from: sp.get('from') ?? undefined, to: sp.get('to') ?? undefined });
  let tables: ReportTable[];
  if ((LEDGERS as readonly string[]).includes(key)) {
    tables = [await buildLedger(key as LedgerKey, period, Object.fromEntries(sp.entries()))];
  } else {
    const all = await buildReport(key as ReportKey, period);
    const tableId = sp.get('table');
    tables = tableId ? all.filter((t) => t.id === tableId) : all;
    if (tables.length === 0) return new Response('Unknown table.', { status: 404 });
  }

  const settings = await getSettings();
  const lines: string[] = [];
  tables.forEach((t, i) => {
    if (tables.length > 1) {
      if (i > 0) lines.push('');
      lines.push(csvRow([t.title]));
    }
    lines.push(csvRow(t.columns.map((c) => c.label)));
    for (const r of t.rows) lines.push(csvRow(t.columns.map((c) => cell(r[c.key], c))));
    if (t.total) lines.push(csvRow(t.columns.map((c) => cell(t.total![c.key], c))));
  });

  const name = REPORTS.find((r) => r.key === key)?.key ?? key;
  const filename = `${slug(settings.referencePrefix || 'studio')}-${name}${sp.get('table') ? `-${slug(sp.get('table')!)}` : ''}-${period.from}_to_${period.to}.csv`;
  // BOM so spreadsheet apps read ₹ and other non-ASCII characters as UTF-8; CRLF per RFC 4180.
  return new Response(`﻿${lines.join('\r\n')}\r\n`, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

function cell(v: Cell | undefined, c: Column): Cell {
  if (v === null || v === undefined) return '';
  if (c.type === 'money' && typeof v === 'number') return v.toFixed(2);
  return v;
}

/** RFC 4180 quoting plus a guard against spreadsheet formula injection in text cells. */
function csvRow(values: Cell[]): string {
  return values
    .map((v) => {
      if (v === null || v === undefined) return '';
      let s = typeof v === 'number' ? String(v) : v;
      // Text that a spreadsheet would treat as a formula is prefixed with an apostrophe.
      // Plain numbers (including negative refunds) are typed as numbers and never reach here as text.
      if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
      return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    })
    .join(',');
}

function slug(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || 'export';
}
