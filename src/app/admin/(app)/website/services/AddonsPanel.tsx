'use client';

import * as React from 'react';
import { Plus } from 'lucide-react';
import { deleteAddonAction, saveAddonAction } from '../actions';
import { money } from '@/lib/format';
import { Button, Checkbox, Field, FormError, Input, MoneyInput, Select, Textarea, formValues, useAction } from '@/components/admin/forms';
import { ConfirmAction, Dialog } from '@/components/admin/overlay';
import { Badge } from '@/components/admin/primitives';
import { MoveButtons } from '../MoveButtons';

interface AddonRow {
  id: string;
  name: string;
  description: string | null;
  price: number | null;
  serviceId: string | null;
  serviceTitle: string | null;
  displayOrder: number;
  isActive: boolean;
}

export function AddonsPanel({ addons, services }: { addons: AddonRow[]; services: { id: string; title: string }[] }) {
  const [editing, setEditing] = React.useState<AddonRow | 'new' | null>(null);
  const current = editing === 'new' ? null : editing;
  // Stable identity: Dialog re-runs its focus effect when onClose changes.
  const closeDialog = React.useCallback(() => setEditing(null), []);
  const save = useAction(saveAddonAction, { success: 'Add-on saved.', onSuccess: () => setEditing(null) });

  return (
    <div>
      {addons.length === 0 ? (
        <p className="text-sm text-muted">No add-ons yet.</p>
      ) : (
        <ul className="divide-y divide-line">
          {addons.map((a, i) => (
            <li key={a.id} className="flex items-center gap-3 py-2.5">
              <MoveButtons kind="addons" id={a.id} first={i === 0} last={i === addons.length - 1} label={a.name} />
              <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setEditing(a)}>
                <span className="block truncate text-sm text-ink hover:underline">{a.name}</span>
                <span className="block text-[13px] text-muted">{a.serviceTitle ? `Only with ${a.serviceTitle}` : 'Any service'}</span>
              </button>
              {!a.isActive && <Badge>Hidden</Badge>}
              <span className="tabular shrink-0 text-sm text-ink-2">{a.price !== null ? money(a.price) : 'On request'}</span>
            </li>
          ))}
        </ul>
      )}
      <Button type="button" size="sm" className="mt-4" onClick={() => setEditing('new')}>
        <Plus className="h-3.5 w-3.5" /> Add an add-on
      </Button>

      <Dialog
        open={editing !== null}
        onClose={closeDialog}
        title={current ? `Edit ${current.name}` : 'New add-on'}
        size="sm"
        footer={
          <>
            {current && (
              <ConfirmAction
                label="Delete"
                variant="ghost"
                className="sm:mr-auto"
                title={`Delete ${current.name}?`}
                description="Existing bookings keep the charge as entered; it just won't be offered for new bookings."
                confirmLabel="Delete add-on"
                confirmVariant="danger"
                success="Add-on deleted."
                action={() => deleteAddonAction({ id: current.id })}
                onDone={() => setEditing(null)}
              />
            )}
            <Button type="button" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button type="submit" form="addon-form" variant="primary" pending={save.pending}>
              Save
            </Button>
          </>
        }
      >
        <form
          id="addon-form"
          key={current?.id ?? 'new'}
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            save.run({ ...formValues(e.currentTarget), id: current?.id ?? null, displayOrder: current?.displayOrder ?? null });
          }}
        >
          <Field label="Name" name="name" required error={save.fieldErrors.name}>
            <Input name="name" required maxLength={120} defaultValue={current?.name ?? ''} placeholder="Saree draping" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Price" name="price" error={save.fieldErrors.price} hint="Blank = on request">
              <MoneyInput name="price" defaultValue={current?.price ?? ''} />
            </Field>
            <Field label="Offered with" name="serviceId">
              <Select name="serviceId" defaultValue={current?.serviceId ?? ''} placeholder="Any service" options={services.map((s) => ({ value: s.id, label: s.title }))} />
            </Field>
          </div>
          <Field label="Description" name="description">
            <Textarea name="description" rows={2} maxLength={500} defaultValue={current?.description ?? ''} />
          </Field>
          <Checkbox name="isActive" label="Offer this add-on" defaultChecked={current?.isActive ?? true} />
          <FormError error={save.error} />
        </form>
      </Dialog>
    </div>
  );
}
