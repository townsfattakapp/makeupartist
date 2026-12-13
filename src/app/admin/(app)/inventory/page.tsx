import Link from 'next/link';
import { requirePageUser, userCan } from '@/lib/server/auth/guard';
import { bookingsForUsage, inventorySummary, listProducts, type Product } from '@/lib/server/domain/inventory';
import { PRODUCT_CATEGORIES, options } from '@/lib/constants';
import { formatDate, money, relativeTime, todayISO } from '@/lib/format';
import { Badge, EmptyState, MobileList, NoAccess, PageHeader, Stat, Table, Tabs, Td, Th } from '@/components/admin/primitives';
import { MovementDialog, ProductDialog } from './InventoryForms';
import { formatQty } from './shared';

export const metadata = { title: 'Inventory' };

const VIEWS = { all: 'All products', low: 'Low stock', expiring: 'Expiring', archived: 'Archived' } as const;
type View = keyof typeof VIEWS;

export default async function InventoryPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requirePageUser();
  if (!userCan(user, 'inventory.view')) return <NoAccess what="inventory" />;
  const sp = await searchParams;
  const view = (sp.view && sp.view in VIEWS ? sp.view : 'all') as View;
  const canManage = userCan(user, 'inventory.manage');
  const showMoney = userCan(user, 'finance.view');
  const today = todayISO();

  const [products, summary, bookings] = await Promise.all([
    listProducts({ q: sp.q, category: sp.category, view: view === 'all' ? undefined : view }),
    inventorySummary(),
    canManage ? bookingsForUsage() : Promise.resolve([]),
  ]);
  const qs = (patch: Record<string, string | undefined>) => {
    const next = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...sp, ...patch })) if (v) next.set(k, v);
    const s = next.toString();
    return `/admin/inventory${s ? `?${s}` : ''}`;
  };
  const hasFilters = !!(sp.q || sp.category);
  const canExpense = userCan(user, 'expenses.manage');

  return (
    <>
      <PageHeader
        title="Inventory"
        description="Kit and product stock. Every change is a dated movement, so the count always has a history."
        actions={canManage && <ProductDialog />}
      />

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Products" value={summary.products} href="/admin/inventory" />
        <Stat label="Low stock" value={summary.lowStock} tone={summary.lowStock ? 'warning' : 'default'} href="/admin/inventory?view=low" hint="At or below their alert level" />
        <Stat
          label="Expiring"
          value={summary.expiringSoon + summary.expired}
          tone={summary.expired ? 'danger' : summary.expiringSoon ? 'warning' : 'default'}
          href="/admin/inventory?view=expiring"
          hint={summary.expired ? `${summary.expired} already expired` : 'Within 60 days'}
        />
        {showMoney ? (
          <Stat label="Stock value at cost" value={money(summary.stockValue)} hint={summary.unpriced ? `${summary.unpriced} without a cost` : undefined} />
        ) : (
          <Stat label="Categories" value={new Set(products.map((p) => p.category)).size} />
        )}
      </div>

      <Tabs active={view} items={(Object.keys(VIEWS) as View[]).map((v) => ({ key: v, label: VIEWS[v], href: qs({ view: v === 'all' ? undefined : v }) }))} />

      <form className="mb-4 flex flex-wrap items-end gap-2" action="/admin/inventory">
        {view !== 'all' && <input type="hidden" name="view" value={view} />}
        <input name="q" defaultValue={sp.q} placeholder="Search product, brand or supplier" aria-label="Search products" className="h-9 min-w-0 basis-full rounded-lg border border-line bg-surface px-3 text-sm sm:basis-auto sm:flex-1 sm:max-w-72" />
        <select name="category" defaultValue={sp.category ?? ''} aria-label="Category" className="h-9 rounded-lg border border-line bg-surface px-2 text-sm">
          <option value="">All categories</option>
          {options.productCategory.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <button className="h-9 rounded-lg bg-ink px-4 text-sm font-medium text-bg">Apply</button>
        {hasFilters && (
          <Link href={qs({ q: undefined, category: undefined })} className="flex h-9 items-center px-2 text-sm text-muted hover:text-ink">
            Clear
          </Link>
        )}
      </form>

      {products.length === 0 ? (
        <EmptyState
          title={hasFilters || view !== 'all' ? 'Nothing matches' : 'No products yet'}
          description={
            hasFilters || view !== 'all'
              ? view === 'low'
                ? 'Nothing is running low.'
                : view === 'expiring'
                  ? 'Nothing expires in the next 60 days.'
                  : 'Try clearing the search or category.'
              : 'Add the products in your kit to track stock, usage on bookings and expiry dates.'
          }
          action={canManage && !hasFilters && view === 'all' ? <ProductDialog /> : undefined}
        />
      ) : (
        <>
          <div className="hidden md:block">
            <Table>
              <thead>
                <tr>
                  <Th>Product</Th>
                  <Th>Category</Th>
                  <Th align="right">In stock</Th>
                  <Th>Expiry</Th>
                  <Th>Last change</Th>
                  {canManage && view !== 'archived' && <Th />}
                </tr>
              </thead>
              <tbody>
                {products.map((p) => (
                  <tr key={p.id} className="group hover:bg-surface-2/50">
                    <Td>
                      <Link href={`/admin/inventory/${p.id}`} className="block">
                        <span className="block font-medium text-ink group-hover:underline">{p.name}</span>
                        {p.brand && <span className="text-[13px] text-muted">{p.brand}</span>}
                      </Link>
                    </Td>
                    <Td className="text-ink-2">{PRODUCT_CATEGORIES[p.category]}</Td>
                    <Td align="right">
                      <StockLevel p={p} />
                    </Td>
                    <Td>
                      <ExpiryBadge p={p} />
                    </Td>
                    <Td className="text-[13px] text-muted">{p.lastMovementAt ? relativeTime(p.lastMovementAt) : '—'}</Td>
                    {canManage && view !== 'archived' && (
                      <Td align="right">
                        <MovementDialog
                          product={p}
                          bookings={bookings}
                          canRecordExpense={canExpense}
                          today={today}
                          size="sm"
                          variant="ghost"
                          label="Update"
                          initialKind={p.isLow ? 'PURCHASE' : 'USED'}
                        />
                      </Td>
                    )}
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
          <div className="md:hidden">
            <MobileList>
              {products.map((p) => (
                <li key={p.id}>
                  <Link href={`/admin/inventory/${p.id}`} className="flex items-start justify-between gap-3 px-4 py-3 active:bg-surface-2">
                    <div className="min-w-0">
                      <div className="truncate font-medium">{p.name}</div>
                      <div className="truncate text-[13px] text-muted">
                        {[p.brand, PRODUCT_CATEGORIES[p.category]].filter(Boolean).join(' · ')}
                      </div>
                      <div className="mt-1">
                        <ExpiryBadge p={p} />
                      </div>
                    </div>
                    <StockLevel p={p} />
                  </Link>
                </li>
              ))}
            </MobileList>
          </div>
        </>
      )}
    </>
  );
}

function StockLevel({ p }: { p: Product }) {
  return (
    <span className="inline-flex flex-col items-end">
      <span className={`tabular font-medium ${p.quantity <= 0 ? 'text-bad' : p.isLow ? 'text-warn' : 'text-ink'}`}>
        {formatQty(p.quantity)} <span className="text-[13px] font-normal text-muted">{p.unit}</span>
      </span>
      {p.isLow && <span className="text-[12px] text-warn">{p.quantity <= 0 ? 'Out of stock' : 'Low'}</span>}
    </span>
  );
}

function ExpiryBadge({ p }: { p: Product }) {
  if (!p.expiryDate) return <span className="text-[13px] text-muted">—</span>;
  if (p.expiry === 'EXPIRED') return <Badge tone="danger">Expired {formatDate(p.expiryDate)}</Badge>;
  if (p.expiry === 'SOON') return <Badge tone="warning">{formatDate(p.expiryDate)}</Badge>;
  return <span className="text-[13px] text-ink-2">{formatDate(p.expiryDate)}</span>;
}
