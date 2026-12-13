import Link from 'next/link';
import type { ReactNode } from 'react';
import { Search } from 'lucide-react';
import { requirePageUser, userCan } from '@/lib/server/auth/guard';
import { listCustomers } from '@/lib/server/domain/customers';
import { listLeads } from '@/lib/server/domain/leads';
import { listBookings, scopeForUser } from '@/lib/server/domain/bookings';
import { listProjects } from '@/lib/server/domain/projects';
import { listPayments } from '@/lib/server/domain/finance';
import { BOOKING_STATUS_LABELS, BOOKING_STATUS_TONES, LEAD_STATUS_LABELS, LEAD_STATUS_TONES, PROJECT_STATUSES, PROJECT_STATUS_TONES } from '@/lib/constants';
import { formatDate, money } from '@/lib/format';
import { Badge, PageHeader } from '@/components/admin/primitives';

export const metadata = { title: 'Search' };

const LIMIT = 6;

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const user = await requirePageUser();
  const q = ((await searchParams).q ?? '').trim().slice(0, 100);
  const enc = encodeURIComponent(q);

  const canCustomers = userCan(user, 'customers.view');
  const canLeads = userCan(user, 'leads.view');
  const canBookings = userCan(user, 'bookings.view') || userCan(user, 'bookings.view_own');
  const canProjects = userCan(user, 'projects.view');
  const canPayments = userCan(user, 'finance.view');

  const ready = q.length >= 2;
  const [customers, leads, bookings, projects, payments] = ready
    ? await Promise.all([
        canCustomers ? listCustomers({ q, pageSize: LIMIT }) : null,
        canLeads ? listLeads({ q, pageSize: LIMIT, sort: 'created_desc' }) : null,
        canBookings ? listBookings(scopeForUser(user, { q, pageSize: LIMIT, sort: 'date_desc' })) : null,
        canProjects ? listProjects({ q }) : null,
        canPayments ? listPayments({ q, limit: LIMIT, includeVoided: true }) : null,
      ])
    : [null, null, null, null, null];

  const total =
    (customers?.total ?? 0) + (leads?.total ?? 0) + (bookings?.total ?? 0) + (projects?.length ?? 0) + (payments?.length ?? 0);

  return (
    <>
      <PageHeader title="Search" description="Names, phone numbers, emails and references (KP-L…, KP-B…, KP-P…, receipts)." />
      <form action="/admin/search" className="relative mb-6 max-w-xl" role="search">
        <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
        <input
          name="q"
          defaultValue={q}
          autoFocus={!q}
          placeholder="Search name, phone or reference"
          className="h-11 w-full rounded-xl border border-line bg-surface pr-3 pl-9 text-[15px]"
          aria-label="Search"
        />
      </form>

      {!ready ? (
        <p className="text-sm text-muted">{q ? 'Type at least 2 characters.' : 'Start typing to search across the studio.'}</p>
      ) : total === 0 ? (
        <p className="text-sm text-muted">Nothing matches “{q}”.</p>
      ) : (
        <div className="grid gap-5 lg:grid-cols-2">
          {customers && customers.total > 0 && (
            <Group title="Customers" count={customers.total} more={`/admin/customers?q=${enc}`}>
              {customers.rows.map((c) => (
                <Row key={c.id} href={`/admin/customers/${c.id}`} title={c.name} meta={[c.phone, c.email].filter(Boolean).join(' · ')} />
              ))}
            </Group>
          )}
          {leads && leads.total > 0 && (
            <Group title="Leads" count={leads.total} more={`/admin/leads?view=list&q=${enc}`}>
              {leads.rows.map((l) => (
                <Row
                  key={l.id}
                  href={`/admin/leads/${l.id}`}
                  title={l.name}
                  meta={[l.reference, l.serviceTitle ?? l.eventType, l.eventDate ? formatDate(l.eventDate) : null].filter(Boolean).join(' · ')}
                  badge={<Badge tone={LEAD_STATUS_TONES[l.status]}>{LEAD_STATUS_LABELS[l.status]}</Badge>}
                />
              ))}
            </Group>
          )}
          {bookings && bookings.total > 0 && (
            <Group title="Bookings" count={bookings.total} more={`/admin/bookings?view=all&q=${enc}`}>
              {bookings.rows.map((b) => (
                <Row
                  key={b.id}
                  href={`/admin/bookings/${b.id}`}
                  title={`${b.customerName} · ${b.title}`}
                  meta={[b.reference, formatDate(b.eventDate), b.location].filter(Boolean).join(' · ')}
                  badge={<Badge tone={BOOKING_STATUS_TONES[b.status]}>{BOOKING_STATUS_LABELS[b.status]}</Badge>}
                />
              ))}
            </Group>
          )}
          {projects && projects.length > 0 && (
            <Group title="Projects" count={projects.length} more={`/admin/projects?view=all&q=${enc}`}>
              {projects.slice(0, LIMIT).map((p) => (
                <Row
                  key={p.id}
                  href={`/admin/projects/${p.id}`}
                  title={p.title}
                  meta={[p.reference, p.customerName, p.startDate ? formatDate(p.startDate) : null].filter(Boolean).join(' · ')}
                  badge={<Badge tone={PROJECT_STATUS_TONES[p.status]}>{PROJECT_STATUSES[p.status]}</Badge>}
                />
              ))}
            </Group>
          )}
          {payments && payments.length > 0 && (
            <Group title="Payments" count={payments.length}>
              {payments.map((p) => (
                <Row
                  key={p.id}
                  href={`/admin/finance/payments/${p.id}/receipt`}
                  title={`${p.receiptNumber} · ${money(p.amount)}`}
                  meta={[p.customerName, formatDate(p.paidOn), p.bookingReference ?? p.projectReference].filter(Boolean).join(' · ')}
                  badge={p.voidedAt ? <Badge tone="danger">Void</Badge> : undefined}
                />
              ))}
            </Group>
          )}
        </div>
      )}
    </>
  );
}

function Group({ title, count, more, children }: { title: string; count: number; more?: string; children: ReactNode }) {
  return (
    <section className="rounded-[var(--radius-card)] border border-line bg-surface">
      <div className="flex items-center justify-between border-b border-line px-4 py-2.5 sm:px-5">
        <h2 className="text-[13px] font-medium tracking-wide text-muted uppercase">
          {title} <span className="tabular normal-case">({count})</span>
        </h2>
        {more && count > LIMIT && (
          <Link href={more} className="text-[13px] text-accent-ink hover:underline">
            See all
          </Link>
        )}
      </div>
      <ul className="divide-y divide-line">{children}</ul>
    </section>
  );
}

function Row({ href, title, meta, badge }: { href: string; title: string; meta: string; badge?: ReactNode }) {
  return (
    <li>
      <Link href={href} className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-surface-2/60 sm:px-5">
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium text-ink">{title}</span>
          {meta && <span className="block truncate text-[13px] text-muted">{meta}</span>}
        </span>
        {badge}
      </Link>
    </li>
  );
}
