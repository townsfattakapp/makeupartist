import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requirePageUser, userCan } from '@/lib/server/auth/guard';
import { bookingsForUsage, getProduct, listMovements } from '@/lib/server/domain/inventory';
import { PRODUCT_CATEGORIES } from '@/lib/constants';
import { formatDate, formatDateTime, money, todayISO } from '@/lib/format';
import { cn } from '@/lib/cn';
import { Badge, KeyValue, NoAccess, PageHeader, Panel, Stat } from '@/components/admin/primitives';
import { ArchiveProduct, MovementDialog, ProductDialog } from '../InventoryForms';
import { formatQty } from '../shared';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const p = /^[0-9a-f-]{36}$/i.test(id) ? await getProduct(id) : null;
  return { title: p?.name ?? 'Product' };
}

function movementLabel(type: 'IN' | 'OUT' | 'ADJUST', note: string | null, bookingReference: string | null) {
  if (type === 'IN') return note === 'Opening stock' ? 'Opening stock' : 'Received';
  if (type === 'ADJUST') return 'Stock count';
  if (note?.startsWith('Wastage')) return 'Wastage';
  return bookingReference ? 'Used on booking' : 'Used';
}

export default async function ProductPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePageUser();
  if (!userCan(user, 'inventory.view')) return <NoAccess what="inventory" />;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const p = await getProduct(id);
  if (!p) notFound();

  const canManage = userCan(user, 'inventory.manage');
  const showMoney = userCan(user, 'finance.view');
  const seeBookings = userCan(user, 'bookings.view');
  const [movements, bookings] = await Promise.all([listMovements(p.id), canManage && !p.archived ? bookingsForUsage() : Promise.resolve([])]);
  const today = todayISO();

  return (
    <>
      <PageHeader
        back={{ href: '/admin/inventory', label: 'Inventory' }}
        title={p.name}
        meta={
          <>
            <span className="text-[13px] text-muted">{[p.brand, PRODUCT_CATEGORIES[p.category]].filter(Boolean).join(' · ')}</span>
            {p.archived && <Badge>Archived</Badge>}
            {!p.archived && p.isLow && <Badge tone="warning">{p.quantity <= 0 ? 'Out of stock' : 'Low stock'}</Badge>}
            {p.expiry === 'EXPIRED' && <Badge tone="danger">Expired</Badge>}
            {p.expiry === 'SOON' && <Badge tone="warning">Expires {formatDate(p.expiryDate)}</Badge>}
          </>
        }
        actions={
          canManage && (
            <>
              {!p.archived && (
                <MovementDialog product={p} bookings={bookings} canRecordExpense={userCan(user, 'expenses.manage')} today={today} initialKind={p.isLow ? 'PURCHASE' : 'USED'} />
              )}
              {!p.archived && <ProductDialog product={p} />}
              <ArchiveProduct id={p.id} name={p.name} archived={p.archived} />
            </>
          )
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="In stock" value={`${formatQty(p.quantity)} ${p.unit}`} tone={p.quantity <= 0 ? 'danger' : p.isLow ? 'warning' : 'default'} />
        <Stat label="Alert level" value={`${formatQty(p.lowStockThreshold)} ${p.unit}`} hint="Flagged as low at or below this" />
        <Stat label="Cost per unit" value={p.purchasePrice !== null ? money(p.purchasePrice) : '—'} hint="Latest purchase" />
        {showMoney ? (
          <Stat label="Value at cost" value={p.purchasePrice !== null ? money(Math.max(0, p.quantity) * p.purchasePrice) : '—'} />
        ) : (
          <Stat label="Expiry" value={p.expiryDate ? formatDate(p.expiryDate) : '—'} />
        )}
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(280px,340px)]">
        <Panel title="Stock history" description="Newest first. The balance column is the stock after each change.">
          {movements.length === 0 ? (
            <p className="text-sm text-muted">No stock movements yet.</p>
          ) : (
            <ol className="divide-y divide-line">
              {(() => {
                // Walk back from the current quantity to show the balance after each movement.
                let balance = p.quantity;
                return movements.map((m) => {
                  const delta = m.type === 'OUT' ? -m.quantity : m.quantity;
                  const after = balance;
                  balance = Math.round((balance - delta) * 100) / 100;
                  return (
                    <li key={m.id} className="flex items-start justify-between gap-3 py-2.5">
                      <div className="min-w-0">
                        <p className="text-sm text-ink">
                          {movementLabel(m.type, m.note, m.bookingReference)}
                          {m.bookingId &&
                            (seeBookings ? (
                              <>
                                {' '}
                                <Link href={`/admin/bookings/${m.bookingId}`} className="text-accent-ink hover:underline">
                                  {m.bookingReference}
                                </Link>
                                {m.customerName ? <span className="text-muted"> · {m.customerName}</span> : null}
                              </>
                            ) : (
                              <span className="text-muted"> {m.bookingReference}</span>
                            ))}
                        </p>
                        <p className="text-[13px] text-muted">
                          {formatDateTime(m.createdAt)}
                          {m.createdByName ? ` · ${m.createdByName}` : ''}
                          {m.unitCost !== null && m.type === 'IN' ? ` · ${money(m.unitCost)} each` : ''}
                          {m.expenseId ? ' · Recorded as expense' : ''}
                        </p>
                        {m.note && m.note !== 'Opening stock' && <p className="mt-0.5 text-[13px] text-ink-2">{m.note}</p>}
                      </div>
                      <div className="shrink-0 text-right">
                        <p className={cn('tabular text-sm font-medium', delta > 0 ? 'text-ok' : 'text-bad')}>
                          {delta > 0 ? '+' : '−'}
                          {formatQty(Math.abs(delta))}
                        </p>
                        <p className="tabular text-[13px] text-muted">
                          {formatQty(after)} {p.unit}
                        </p>
                      </div>
                    </li>
                  );
                });
              })()}
            </ol>
          )}
          {movements.length >= 100 && <p className="mt-3 text-[13px] text-muted">Showing the latest 100 changes.</p>}
        </Panel>

        <Panel title="Details">
          <KeyValue
            className="sm:grid-cols-1"
            items={[
              { label: 'Category', value: PRODUCT_CATEGORIES[p.category] },
              { label: 'Brand', value: p.brand },
              { label: 'Unit', value: p.unit },
              { label: 'Expiry date', value: p.expiryDate ? formatDate(p.expiryDate, 'long') : null },
              { label: 'Supplier', value: p.supplier },
              { label: 'Notes', value: p.notes && <span className="whitespace-pre-line">{p.notes}</span> },
            ]}
          />
        </Panel>
      </div>
    </>
  );
}
