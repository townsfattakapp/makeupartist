import Link from 'next/link';
import { requirePageUser, userCan } from '@/lib/server/auth/guard';
import { listCustomers } from '@/lib/server/domain/customers';
import { EmptyState, MobileList, Money, NoAccess, PageHeader, Pagination, Table, Td, Th } from '@/components/admin/primitives';
import { formatDate } from '@/lib/format';
import { CustomerDialogButton } from './CustomerForm';

export const metadata = { title: 'Customers' };

export default async function CustomersPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requirePageUser();
  if (!userCan(user, 'customers.view')) return <NoAccess what="customers" />;
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const { rows, total } = await listCustomers({ q: sp.q, page, pageSize: 25 });
  const showMoney = userCan(user, 'finance.view');
  const canEdit = userCan(user, 'customers.edit');

  return (
    <>
      <PageHeader
        title="Customers"
        description="Everyone who has booked or been converted from a lead. Contact details are matched so the same person is never added twice."
        actions={canEdit && <CustomerDialogButton />}
      />
      <form className="mb-4 flex gap-2" action="/admin/customers">
        <input name="q" defaultValue={sp.q} placeholder="Search name, phone, email or city" className="h-9 w-full rounded-lg border border-line bg-surface px-3 text-sm sm:w-80" aria-label="Search customers" />
        <button className="h-9 rounded-lg bg-ink px-4 text-sm font-medium text-bg">Search</button>
        {sp.q && (
          <Link href="/admin/customers" className="flex h-9 items-center px-2 text-sm text-muted hover:text-ink">
            Clear
          </Link>
        )}
      </form>

      {rows.length === 0 ? (
        <EmptyState
          title={sp.q ? 'No customers match' : 'No customers yet'}
          description={sp.q ? 'Try a different spelling or the last digits of their phone number.' : 'Customers are created when you convert a lead or add a booking.'}
        />
      ) : (
        <>
          <div className="hidden md:block">
            <Table>
              <thead>
                <tr>
                  <Th>Name</Th>
                  <Th>Contact</Th>
                  <Th>City</Th>
                  <Th align="right">Bookings</Th>
                  <Th>Next event</Th>
                  <Th>Last event</Th>
                  {showMoney && <Th align="right">Paid to date</Th>}
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={c.id} className="hover:bg-surface-2/50">
                    <Td>
                      <Link href={`/admin/customers/${c.id}`} className="font-medium text-ink hover:underline">
                        {c.name}
                      </Link>
                      {c.allergies && <div className="text-[13px] text-bad">Allergy noted</div>}
                    </Td>
                    <Td>
                      <div>{c.phone ?? <span className="text-muted">—</span>}</div>
                      {c.email && <div className="text-[13px] text-muted">{c.email}</div>}
                    </Td>
                    <Td>{c.city ?? <span className="text-muted">—</span>}</Td>
                    <Td align="right">
                      {c.bookingCount}
                      {c.upcomingCount > 0 && <span className="ml-1 text-[13px] text-ok">({c.upcomingCount} upcoming)</span>}
                    </Td>
                    <Td>{c.nextEventDate ? formatDate(c.nextEventDate) : <span className="text-muted">—</span>}</Td>
                    <Td>{c.lastEventDate ? formatDate(c.lastEventDate) : <span className="text-muted">—</span>}</Td>
                    {showMoney && (
                      <Td align="right">
                        <Money value={c.totalPaid} />
                      </Td>
                    )}
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
          <div className="md:hidden">
            <MobileList>
              {rows.map((c) => (
                <li key={c.id}>
                  <Link href={`/admin/customers/${c.id}`} className="flex items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <p className="font-medium text-ink">{c.name}</p>
                      <p className="truncate text-[13px] text-muted">{[c.phone, c.city].filter(Boolean).join(' · ') || 'No contact details'}</p>
                    </div>
                    <div className="shrink-0 text-right text-[13px] text-muted">
                      {c.nextEventDate ? <span className="text-ok">Next {formatDate(c.nextEventDate)}</span> : `${c.bookingCount} booking${c.bookingCount === 1 ? '' : 's'}`}
                    </div>
                  </Link>
                </li>
              ))}
            </MobileList>
          </div>
          <Pagination
            page={page}
            pageSize={25}
            total={total}
            hrefFor={(p) => `/admin/customers?${new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), page: String(p) }).toString()}`}
          />
        </>
      )}
    </>
  );
}
