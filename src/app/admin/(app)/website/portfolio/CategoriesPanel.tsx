'use client';

import * as React from 'react';
import { Plus } from 'lucide-react';
import { deleteCategoryAction, saveCategoryAction } from '../actions';
import { Button, Field, FormError, Input, useAction } from '@/components/admin/forms';
import { ConfirmAction, Dialog } from '@/components/admin/overlay';
import { MoveButtons } from '../MoveButtons';

interface Category {
  id: string;
  name: string;
  slug: string;
  displayOrder: number;
  count: number;
}

export function CategoriesPanel({ categories }: { categories: Category[] }) {
  const [editing, setEditing] = React.useState<Category | 'new' | null>(null);
  const current = editing === 'new' ? null : editing;
  // Stable identity: Dialog re-runs its focus effect when onClose changes.
  const closeDialog = React.useCallback(() => setEditing(null), []);
  const [name, setName] = React.useState('');
  const save = useAction(saveCategoryAction, { success: 'Category saved.', onSuccess: () => setEditing(null) });

  const open = (c: Category | 'new') => {
    setName(c === 'new' ? '' : c.name);
    setEditing(c);
  };

  return (
    <div>
      {categories.length === 0 ? (
        <p className="text-sm text-muted">No categories yet.</p>
      ) : (
        <ul className="divide-y divide-line">
          {categories.map((c, i) => (
            <li key={c.id} className="flex items-center gap-2 py-2">
              <MoveButtons kind="categories" id={c.id} first={i === 0} last={i === categories.length - 1} label={c.name} />
              <button type="button" className="min-w-0 flex-1 truncate text-left text-sm text-ink hover:underline" onClick={() => open(c)}>
                {c.name}
              </button>
              <span className="tabular text-[13px] text-muted">{c.count}</span>
            </li>
          ))}
        </ul>
      )}
      <Button type="button" size="sm" className="mt-3" onClick={() => open('new')}>
        <Plus className="h-3.5 w-3.5" /> Add category
      </Button>

      <Dialog
        open={editing !== null}
        onClose={closeDialog}
        title={current ? 'Edit category' : 'New category'}
        size="sm"
        footer={
          <>
            {current && (
              <ConfirmAction
                label="Delete"
                variant="ghost"
                className="sm:mr-auto"
                title={`Delete “${current.name}”?`}
                description={current.count ? `${current.count} look${current.count === 1 ? '' : 's'} will be left without a category. The looks themselves are kept.` : 'No looks use this category.'}
                confirmLabel="Delete category"
                confirmVariant="danger"
                success="Category deleted."
                action={() => deleteCategoryAction({ id: current.id })}
                onDone={() => setEditing(null)}
              />
            )}
            <Button type="button" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button type="submit" form="category-form" variant="primary" pending={save.pending}>
              Save
            </Button>
          </>
        }
      >
        <form
          id="category-form"
          onSubmit={(e) => {
            e.preventDefault();
            save.run({ id: current?.id ?? null, name, displayOrder: current?.displayOrder ?? null });
          }}
          className="space-y-3"
        >
          <Field label="Name" name="category-name" required error={save.fieldErrors.name}>
            <Input name="category-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} required placeholder="Bridal" />
          </Field>
          {current && <p className="text-[13px] text-muted">Renaming also changes the category’s web address, so old links to it stop filtering.</p>}
          <FormError error={save.error} />
        </form>
      </Dialog>
    </div>
  );
}
