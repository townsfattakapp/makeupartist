import Link from 'next/link';
import { requirePageUser, userCan } from '@/lib/server/auth/guard';
import { Button } from '@/components/admin/forms';
import { EmptyState, LinkButton, MobileList, NoAccess, Pagination, Table, Td, Th } from '@/components/admin/primitives';
import { formatDateTime } from '@/lib/format';
import { SettingsHeader } from '../SettingsHeader';
import { auditFilterOptions, listAuditLog, type AuditRow } from './audit-data';

export const metadata = { title: 'Audit log' };

const ACTION_LABELS: Record<string, string> = {
  create: 'Created',
  update: 'Updated',
  delete: 'Deleted',
  archive: 'Archived',
  status: 'Status change',
  cancel: 'Cancelled',
  reschedule: 'Rescheduled',
  void: 'Voided',
  convert: 'Converted',
  login: 'Signed in',
  login_failed: 'Failed sign-in',
  logout: 'Signed out',
  password_change: 'Password changed',
  password_reset: 'Password reset',
  role_change: 'Role changed',
  deactivate: 'Deactivated',
  reactivate: 'Reactivated',
  sessions_revoked: 'Signed out everywhere',
};

const ENTITY_LABELS: Record<string, string> = {
  booking: 'Booking',
  lead: 'Lead',
  customer: 'Customer',
  project: 'Project',
  payment: 'Payment',
  expense: 'Expense',
  recurring_expense: 'Recurring expense',
  user: 'User',
  settings: 'Settings',
  team_member: 'Team member',
  service: 'Service',
  look: 'Portfolio look',
  testimonial: 'Review',
  faq: 'FAQ',
  message_template: 'Message template',
  product: 'Product',
  file: 'File',
};

const human = (s: string, map: Record<string, string>) => map[s] ?? s.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

/** dailyCapacity → Daily capacity */
const fieldLabel = (k: string) => k.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

const isUuid = (s: string | null) => !!s && /^[0-9a-f-]{36}$/i.test(s);

/** Where an entry's record lives in the admin, when there is a page for it. */
function entityHref(r: AuditRow): string | null {
  if (!isUuid(r.entityId)) return null;
  switch (r.entityType) {
    case 'booking':
      return `/admin/bookings/${r.entityId}`;
    case 'lead':
      return `/admin/leads/${r.entityId}`;
    case 'customer':
      return `/admin/customers/${r.entityId}`;
    case 'project':
      return `/admin/projects/${r.entityId}`;
    case 'payment':
      return `/admin/finance/payments/${r.entityId}/receipt`;
    case 'team_member':
      return `/admin/team/${r.entityId}`;
    case 'user':
      return '/admin/settings/users';
    default:
      return null;
  }
}

function Changes({ changes }: { changes: Record<string, unknown> | null }) {
  if (!changes || !Object.keys(changes).length) return null;
  return (
    <details className="mt-1 text-[13px] text-muted">
      <summary className="cursor-pointer select-none">Details</summary>
      <dl className="mt-1 space-y-0.5">
        {Object.entries(changes).map(([k, v]) => {
          const fromTo = v && typeof v === 'object' && 'from' in (v as object) && 'to' in (v as object) ? (v as { from: unknown; to: unknown }) : null;
          const fmt = (x: unknown) => (x === null || x === undefined || x === '' ? '—' : Array.isArray(x) ? x.join(', ') : typeof x === 'object' ? JSON.stringify(x) : String(x));
          return (
            <div key={k} className="break-words">
              <dt className="inline font-medium text-ink-2">{fieldLabel(k)}: </dt>
              <dd className="inline">{fromTo ? `${fmt(fromTo.from)} → ${fmt(fromTo.to)}` : fmt(v)}</dd>
            </div>
          );
        })}
      </dl>
    </details>
  );
}

export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<{ entity?: string; user?: string; action?: string; from?: string; to?: string; q?: string; page?: string }>;
}) {
  const user = await requirePageUser();
  if (!userCan(user, 'audit.view')) return <NoAccess what="the audit log" />;
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const pageSize = 50;
  const filters = { entity: sp.entity || undefined, user: sp.user || undefined, action: sp.action || undefined, from: sp.from || undefined, to: sp.to || undefined, q: sp.q || undefined };
  const [{ rows, total }, opts] = await Promise.all([listAuditLog({ ...filters, page, pageSize }), auditFilterOptions()]);
  const filtered = Object.values(filters).some(Boolean);

  const hrefFor = (p: number) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(filters)) if (v) qs.set(k, v);
    if (p > 1) qs.set('page', String(p));
    const s = qs.toString();
    return `/admin/settings/audit${s ? `?${s}` : ''}`;
  };

  const selectClass =
    'h-10 w-full rounded-lg border border-line bg-surface px-3 text-sm text-ink hover:border-line-strong focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/10';

  return (
    <div className="max-w-6xl">
      <SettingsHeader role={user.role} active="audit" description="A permanent record of sign-ins and changes to bookings, money, users and settings." />

      <form method="get" className="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-[1.4fr_1fr_1fr_1fr_auto_auto_auto]" role="search" aria-label="Filter the audit log">
        <input name="q" defaultValue={sp.q ?? ''} placeholder="Search summary or name" aria-label="Search" className={`${selectClass} col-span-2 sm:col-span-3 lg:col-span-1`} />
        <select name="entity" defaultValue={sp.entity ?? ''} aria-label="Record type" className={selectClass}>
          <option value="">All records</option>
          {opts.entities.map((e) => (
            <option key={e} value={e}>
              {human(e, ENTITY_LABELS)}
            </option>
          ))}
        </select>
        <select name="action" defaultValue={sp.action ?? ''} aria-label="Action" className={selectClass}>
          <option value="">All actions</option>
          {opts.actions.map((a) => (
            <option key={a} value={a}>
              {human(a, ACTION_LABELS)}
            </option>
          ))}
        </select>
        <select name="user" defaultValue={sp.user ?? ''} aria-label="Person" className={selectClass}>
          <option value="">Everyone</option>
          {opts.users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
          <option value="system">Website and system</option>
        </select>
        <input type="date" name="from" defaultValue={sp.from ?? ''} aria-label="From date" className={selectClass} />
        <input type="date" name="to" defaultValue={sp.to ?? ''} aria-label="To date" className={selectClass} />
        <div className="col-span-2 flex gap-2 sm:col-span-1">
          <Button type="submit" variant="primary" className="flex-1">
            Filter
          </Button>
          {filtered && (
            <LinkButton href="/admin/settings/audit" variant="ghost">
              Clear
            </LinkButton>
          )}
        </div>
      </form>

      <p className="tabular mb-3 text-[13px] text-muted">
        {total.toLocaleString('en-IN')} entr{total === 1 ? 'y' : 'ies'}
        {filtered ? ' match these filters' : ''}
      </p>

      {rows.length === 0 ? (
        <EmptyState title={filtered ? 'Nothing matches these filters' : 'No entries yet'} description={filtered ? 'Try a wider date range or clear the filters.' : undefined} />
      ) : (
        <>
          <div className="hidden md:block">
            <Table>
              <thead>
                <tr>
                  <Th>When</Th>
                  <Th>Who</Th>
                  <Th>Action</Th>
                  <Th>Record</Th>
                  <Th>What happened</Th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const href = entityHref(r);
                  return (
                    <tr key={r.id}>
                      <Td className="tabular whitespace-nowrap text-ink-2">{formatDateTime(r.createdAt)}</Td>
                      <Td className="whitespace-nowrap">{r.userName ?? <span className="text-muted">System</span>}</Td>
                      <Td className="whitespace-nowrap">
                        <span className={r.action === 'login_failed' ? 'text-bad' : ''}>{human(r.action, ACTION_LABELS)}</span>
                      </Td>
                      <Td className="whitespace-nowrap">
                        {href ? (
                          <Link href={href} className="text-accent-ink hover:underline">
                            {human(r.entityType, ENTITY_LABELS)}
                          </Link>
                        ) : (
                          human(r.entityType, ENTITY_LABELS)
                        )}
                      </Td>
                      <Td className="max-w-md last-of-type:border-b">
                        <span className="break-words text-ink">{r.summary ?? '—'}</span>
                        <Changes changes={r.changes} />
                      </Td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          </div>

          <div className="md:hidden">
            <MobileList>
              {rows.map((r) => {
                const href = entityHref(r);
                return (
                  <li key={r.id} className="px-4 py-3">
                    <p className="text-sm break-words text-ink">{r.summary ?? human(r.action, ACTION_LABELS)}</p>
                    <p className="mt-0.5 text-[13px] text-muted">
                      <span className={r.action === 'login_failed' ? 'text-bad' : ''}>{human(r.action, ACTION_LABELS)}</span> ·{' '}
                      {href ? (
                        <Link href={href} className="text-accent-ink">
                          {human(r.entityType, ENTITY_LABELS)}
                        </Link>
                      ) : (
                        human(r.entityType, ENTITY_LABELS)
                      )}{' '}
                      · {r.userName ?? 'System'} · {formatDateTime(r.createdAt)}
                    </p>
                    <Changes changes={r.changes} />
                  </li>
                );
              })}
            </MobileList>
          </div>
          <Pagination page={page} pageSize={pageSize} total={total} hrefFor={hrefFor} />
        </>
      )}
    </div>
  );
}
