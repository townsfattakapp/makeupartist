'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { PackagePlus, Pencil, ArrowDownUp } from 'lucide-react';
import { archiveProductAction, recordMovementAction, restoreProductAction, saveProductAction } from './actions';
import { MOVEMENT_KINDS, UNIT_SUGGESTIONS, formatQty, type MovementKind } from './shared';
import { options, type ProductCategory } from '@/lib/constants';
import { money } from '@/lib/format';
import { cn } from '@/lib/cn';
import { Button, Checkbox, Field, FormError, Input, MoneyInput, Select, Textarea, formValues, useAction } from '@/components/admin/forms';
import { ConfirmAction, Dialog } from '@/components/admin/overlay';
import type { ButtonVariant } from '@/components/admin/primitives';

export interface ProductFormValue {
  id: string;
  name: string;
  brand: string | null;
  category: ProductCategory;
  unit: string;
  lowStockThreshold: number;
  purchasePrice: number | null;
  expiryDate: string | null;
  supplier: string | null;
  notes: string | null;
}

/** Add a product (with opening stock) or edit its details. Quantity changes go through stock movements. */
export function ProductDialog({ product, variant }: { product?: ProductFormValue; variant?: ButtonVariant }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const save = useAction(saveProductAction, {
    success: product ? 'Product updated.' : 'Product added.',
    onSuccess: (d) => {
      setOpen(false);
      if (!product) router.push(`/admin/inventory/${d.id}`);
    },
  });
  const [showErrors, setShowErrors] = React.useState(false);
  const fe = showErrors ? save.fieldErrors : {};

  return (
    <>
      <Button type="button" variant={variant ?? (product ? 'secondary' : 'primary')} onClick={() => { setShowErrors(false); setOpen(true); }}>
        {product ? <Pencil className="h-4 w-4" /> : <PackagePlus className="h-4 w-4" />}
        {product ? 'Edit' : 'Add product'}
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={product ? `Edit ${product.name}` : 'Add product'}
        footer={
          <>
            <Button type="button" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="product-form" variant="primary" pending={save.pending}>
              {product ? 'Save changes' : 'Add product'}
            </Button>
          </>
        }
      >
        <form
          id="product-form"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            setShowErrors(true);
            save.run({ ...formValues(e.currentTarget), id: product?.id ?? null });
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Product" name="name" required error={fe.name} className="sm:col-span-2">
              <Input name="name" required maxLength={200} defaultValue={product?.name} placeholder="Studio Fix Fluid NC30" invalid={!!fe.name} autoComplete="off" />
            </Field>
            <Field label="Brand" name="brand" error={fe.brand}>
              <Input name="brand" maxLength={120} defaultValue={product?.brand ?? ''} autoComplete="off" />
            </Field>
            <Field label="Category" name="category" error={fe.category}>
              <Select name="category" defaultValue={product?.category ?? 'FOUNDATION'} options={options.productCategory} />
            </Field>
            <Field label="Unit" name="unit" error={fe.unit} hint="How you count it: pcs, ml, palettes…">
              <Input name="unit" list="unit-suggestions" maxLength={20} defaultValue={product?.unit ?? 'pcs'} />
              <datalist id="unit-suggestions">
                {UNIT_SUGGESTIONS.map((u) => (
                  <option key={u} value={u} />
                ))}
              </datalist>
            </Field>
            <Field label="Alert when at or below" name="lowStockThreshold" error={fe.lowStockThreshold}>
              <Input name="lowStockThreshold" type="number" min={0} step="0.01" defaultValue={product?.lowStockThreshold ?? 1} />
            </Field>
            {!product && (
              <Field label="Opening stock" name="openingStock" error={fe.openingStock} hint="What is on the shelf today.">
                <Input name="openingStock" type="number" min={0} step="0.01" defaultValue={0} />
              </Field>
            )}
            <Field label="Cost per unit" name="purchasePrice" error={fe.purchasePrice} hint="Updated automatically by purchases.">
              <MoneyInput name="purchasePrice" defaultValue={product?.purchasePrice ?? ''} />
            </Field>
            <Field label="Expiry date" name="expiryDate" error={fe.expiryDate}>
              <Input name="expiryDate" type="date" defaultValue={product?.expiryDate ?? ''} />
            </Field>
            <Field label="Supplier" name="supplier" error={fe.supplier}>
              <Input name="supplier" maxLength={200} defaultValue={product?.supplier ?? ''} />
            </Field>
          </div>
          <Field label="Notes" name="notes">
            <Textarea name="notes" rows={2} maxLength={2000} defaultValue={product?.notes ?? ''} placeholder="Shade, where it is kept, reorder link…" />
          </Field>
          <FormError error={showErrors ? save.error : null} />
        </form>
      </Dialog>
    </>
  );
}

/** Record stock coming in, going out, or a physical count. */
export function MovementDialog({
  product,
  bookings,
  canRecordExpense,
  today,
  size = 'md',
  variant = 'primary',
  label = 'Update stock',
  initialKind = 'PURCHASE',
}: {
  product: { id: string; name: string; unit: string; quantity: number; purchasePrice: number | null };
  bookings: { id: string; label: string }[];
  canRecordExpense: boolean;
  today: string;
  size?: 'sm' | 'md';
  variant?: ButtonVariant;
  label?: string;
  initialKind?: MovementKind;
}) {
  const [open, setOpen] = React.useState(false);
  const [kind, setKind] = React.useState<MovementKind>(initialKind);
  const [qty, setQty] = React.useState('');
  const [unitCost, setUnitCost] = React.useState(product.purchasePrice ? String(product.purchasePrice) : '');
  const [asExpense, setAsExpense] = React.useState(false);
  const save = useAction(recordMovementAction, {
    success: (d) => `Stock updated. ${product.name}: ${formatQty(d.quantity)} ${product.unit}.${d.expenseId ? ' Expense recorded.' : ''}`,
    onSuccess: () => {
      setOpen(false);
      setQty('');
      setAsExpense(false);
    },
  });
  const [showErrors, setShowErrors] = React.useState(false);
  const fe = showErrors ? save.fieldErrors : {};
  const n = Number(qty) || 0;
  const after = kind === 'PURCHASE' ? product.quantity + n : kind === 'COUNT' ? n : product.quantity - n;
  const cost = Number(unitCost.replace(/[,₹\s]/g, '')) || 0;

  return (
    <>
      <Button
        type="button"
        size={size}
        variant={variant}
        onClick={() => {
          setShowErrors(false);
          setOpen(true);
        }}
      >
        <ArrowDownUp className="h-3.5 w-3.5" /> {label}
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={`Update stock: ${product.name}`}
        description={`In stock now: ${formatQty(product.quantity)} ${product.unit}`}
        size="sm"
        footer={
          <>
            <Button type="button" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form={`movement-${product.id}`} variant="primary" pending={save.pending} disabled={qty === ''}>
              Save
            </Button>
          </>
        }
      >
        <form
          id={`movement-${product.id}`}
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            setShowErrors(true);
            save.run({ ...formValues(e.currentTarget), productId: product.id, kind, recordExpense: asExpense });
          }}
        >
          <fieldset>
            <legend className="mb-1.5 text-[13px] font-medium text-ink-2">What happened</legend>
            <div className="grid grid-cols-2 gap-1.5">
              {(Object.keys(MOVEMENT_KINDS) as MovementKind[]).map((k) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={kind === k}
                  onClick={() => {
                    setKind(k);
                    setShowErrors(false);
                  }}
                  className={cn(
                    'rounded-lg border px-3 py-2 text-left text-[13px] leading-snug transition-colors',
                    kind === k ? 'border-ink bg-ink text-bg' : 'border-line text-ink-2 hover:border-line-strong',
                  )}
                >
                  {MOVEMENT_KINDS[k]}
                </button>
              ))}
            </div>
          </fieldset>

          <Field
            label={kind === 'COUNT' ? `Counted on the shelf (${product.unit})` : `Quantity (${product.unit})`}
            name="quantity"
            required
            error={fe.quantity}
            hint={qty !== '' ? `Stock after this: ${formatQty(Math.round(after * 100) / 100)} ${product.unit}` : undefined}
          >
            <Input name="quantity" type="number" min={0} step="0.01" required value={qty} onChange={(e) => setQty(e.target.value)} invalid={!!fe.quantity || after < 0} />
          </Field>

          {kind === 'PURCHASE' && (
            <>
              <Field label="Cost per unit" name="unitCost" error={fe.unitCost}>
                <MoneyInput name="unitCost" value={unitCost} onChange={(e) => setUnitCost(e.target.value)} />
              </Field>
              {canRecordExpense && (
                <div className="rounded-lg border border-line p-3">
                  <Checkbox
                    checked={asExpense}
                    onChange={(e) => setAsExpense(e.target.checked)}
                    label={`Also record as an expense${cost && n ? ` (${money(Math.round(cost * n * 100) / 100)})` : ''}`}
                    description="Adds it under Finance → Expenses. Leave unticked if you have already entered this bill there."
                  />
                  {asExpense && (
                    <div className="mt-3 grid grid-cols-2 gap-3">
                      <Field label="Bought on" name="expenseDate">
                        <Input name="expenseDate" type="date" defaultValue={today} max={today} />
                      </Field>
                      <Field label="Paid by" name="paymentMethod">
                        <Select name="paymentMethod" defaultValue="UPI" options={options.paymentMethod} />
                      </Field>
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {kind === 'USED' && (
            <Field label="Booking" name="bookingId" hint={bookings.length ? 'Optional. Bookings from the last three weeks and the next week.' : 'No recent bookings to link.'}>
              <Select name="bookingId" placeholder="Not linked to a booking" options={bookings.map((b) => ({ value: b.id, label: b.label }))} />
            </Field>
          )}

          <Field label="Note" name="note">
            <Input name="note" maxLength={500} placeholder={kind === 'WASTAGE' ? 'Expired, broken…' : kind === 'COUNT' ? 'Monthly count' : 'Optional'} />
          </Field>
          <FormError error={showErrors ? save.error : null} />
        </form>
      </Dialog>
    </>
  );
}

export function ArchiveProduct({ id, name, archived }: { id: string; name: string; archived: boolean }) {
  const router = useRouter();
  if (archived) {
    return (
      <ConfirmAction
        label="Restore"
        title={`Restore ${name}?`}
        description="It will appear in the inventory list again."
        confirmLabel="Restore"
        success="Product restored."
        action={() => restoreProductAction({ id })}
      />
    );
  }
  return (
    <ConfirmAction
      label="Archive"
      variant="ghost"
      title={`Archive ${name}?`}
      description="Use this for products you no longer stock. Its movement history is kept, and you can restore it later."
      confirmLabel="Archive product"
      confirmVariant="danger"
      success="Product archived."
      action={() => archiveProductAction({ id })}
      onDone={() => router.push('/admin/inventory')}
    />
  );
}
