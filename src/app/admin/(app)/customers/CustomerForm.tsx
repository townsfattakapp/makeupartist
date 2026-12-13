'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Pencil, Plus } from 'lucide-react';
import { Button, Field, FormError, Input, Textarea, formValues, useAction } from '@/components/admin/forms';
import { Dialog } from '@/components/admin/overlay';
import { createCustomerAction, updateCustomerAction } from './actions';

export interface CustomerFormValues {
  id?: string;
  name?: string;
  phone?: string | null;
  whatsapp?: string | null;
  email?: string | null;
  city?: string | null;
  address?: string | null;
  source?: string | null;
  skinType?: string | null;
  allergies?: string | null;
  preferences?: string | null;
  notes?: string | null;
}

/** "New customer" / "Edit" button that opens the customer form in a dialog. */
export function CustomerDialogButton({ initial, variant = 'primary' }: { initial?: CustomerFormValues; variant?: 'primary' | 'secondary' }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const editing = !!initial?.id;
  const create = useAction(createCustomerAction, {
    refresh: false,
    success: 'Customer added.',
    onSuccess: (d) => router.push(`/admin/customers/${d.id}`),
  });
  const update = useAction(updateCustomerAction, { success: 'Customer updated.', onSuccess: () => setOpen(false) });
  const { pending, error, fieldErrors } = editing ? update : create;
  const v = initial ?? {};

  return (
    <>
      <Button type="button" variant={variant} onClick={() => setOpen(true)}>
        {editing ? <Pencil className="h-4 w-4" /> : <Plus className="h-4 w-4" />} {editing ? 'Edit' : 'New customer'}
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={editing ? `Edit ${v.name}` : 'New customer'}
        size="lg"
        footer={
          <>
            <Button type="button" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="customer-form" variant="primary" pending={pending}>
              {editing ? 'Save changes' : 'Add customer'}
            </Button>
          </>
        }
      >
        <form
          id="customer-form"
          className="space-y-5"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            const data = formValues(e.currentTarget);
            if (editing) update.run({ id: v.id, data });
            else create.run(data);
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Full name" name="name" required error={fieldErrors.name} className="sm:col-span-2">
              <Input name="name" defaultValue={v.name} required maxLength={200} invalid={!!fieldErrors.name} />
            </Field>
            <Field label="Mobile" name="phone" error={fieldErrors.phone}>
              <Input name="phone" type="tel" defaultValue={v.phone ?? ''} placeholder="+91" />
            </Field>
            <Field label="WhatsApp (if different)" name="whatsapp" error={fieldErrors.whatsapp}>
              <Input name="whatsapp" type="tel" defaultValue={v.whatsapp ?? ''} />
            </Field>
            <Field label="Email" name="email" error={fieldErrors.email}>
              <Input name="email" type="email" defaultValue={v.email ?? ''} />
            </Field>
            <Field label="City" name="city">
              <Input name="city" defaultValue={v.city ?? ''} />
            </Field>
            <Field label="Address" name="address" className="sm:col-span-2">
              <Input name="address" defaultValue={v.address ?? ''} />
            </Field>
            <Field label="How they found you" name="source">
              <Input name="source" defaultValue={v.source ?? ''} placeholder="Instagram, referral from…" />
            </Field>
          </div>
          <div className="grid gap-4 border-t border-line pt-5 sm:grid-cols-2">
            <Field label="Skin type" name="skinType">
              <Input name="skinType" defaultValue={v.skinType ?? ''} placeholder="Combination, sensitive…" />
            </Field>
            <Field label="Allergies or sensitivities" name="allergies" hint="Shown in red on every booking for this client.">
              <Input name="allergies" defaultValue={v.allergies ?? ''} />
            </Field>
            <Field label="Preferences" name="preferences" className="sm:col-span-2">
              <Textarea name="preferences" defaultValue={v.preferences ?? ''} rows={2} placeholder="Prefers matte finish, no false lashes…" />
            </Field>
            <Field label="Private notes" name="notes" className="sm:col-span-2">
              <Textarea name="notes" defaultValue={v.notes ?? ''} rows={2} />
            </Field>
          </div>
          <FormError error={error} />
          {fieldErrors.duplicateId && (
            <Link href={`/admin/customers/${fieldErrors.duplicateId}`} className="text-sm font-medium text-accent-ink hover:underline">
              Open the existing customer →
            </Link>
          )}
        </form>
      </Dialog>
    </>
  );
}
