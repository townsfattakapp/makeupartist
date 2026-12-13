'use client';

import * as React from 'react';
import { Plus } from 'lucide-react';
import { deleteFaqAction, saveFaqAction } from '../actions';
import { Button, Checkbox, Field, FormError, Input, Textarea, formValues, useAction } from '@/components/admin/forms';
import { ConfirmAction, Dialog } from '@/components/admin/overlay';
import { Badge, EmptyState } from '@/components/admin/primitives';
import { MoveButtons } from '../MoveButtons';

interface Faq {
  id: string;
  question: string;
  answer: string;
  category: string;
  displayOrder: number;
  isPublished: boolean;
}

export function FaqManager({ faqs }: { faqs: Faq[] }) {
  const [editing, setEditing] = React.useState<Faq | 'new' | null>(null);
  const current = editing === 'new' ? null : editing;
  // Stable identity: Dialog re-runs its focus effect when onClose changes.
  const closeDialog = React.useCallback(() => setEditing(null), []);
  const save = useAction(saveFaqAction, { success: 'Saved.', onSuccess: () => setEditing(null) });
  const topics = Array.from(new Set(faqs.map((f) => f.category).filter(Boolean)));

  return (
    <>
      <div className="mb-4 flex justify-end">
        <Button type="button" variant="primary" onClick={() => setEditing('new')}>
          <Plus className="h-4 w-4" /> Add question
        </Button>
      </div>
      {faqs.length === 0 ? (
        <EmptyState title="No questions yet" description="Add the questions clients ask most, such as advance payment, travel and trials." />
      ) : (
        <ol className="divide-y divide-line overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface">
          {faqs.map((f, i) => (
            <li key={f.id} className="flex items-start gap-2 px-3 py-3 sm:px-4">
              <MoveButtons kind="faqs" id={f.id} first={i === 0} last={i === faqs.length - 1} label={`question ${i + 1}`} />
              <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setEditing(f)}>
                <span className="block text-sm font-medium text-ink hover:underline">{f.question}</span>
                <span className="mt-0.5 line-clamp-2 block text-[13px] text-muted">{f.answer}</span>
              </button>
              <div className="flex shrink-0 flex-col items-end gap-1">
                {f.isPublished ? <Badge tone="success">Published</Badge> : <Badge>Hidden</Badge>}
                {f.category && <span className="text-[12px] text-muted">{f.category}</span>}
              </div>
            </li>
          ))}
        </ol>
      )}

      <Dialog
        open={editing !== null}
        onClose={closeDialog}
        title={current ? 'Edit question' : 'New question'}
        footer={
          <>
            {current && (
              <ConfirmAction
                label="Delete"
                variant="ghost"
                className="sm:mr-auto"
                title="Delete this question?"
                confirmLabel="Delete"
                confirmVariant="danger"
                success="Question deleted."
                action={() => deleteFaqAction({ id: current.id })}
                onDone={() => setEditing(null)}
              />
            )}
            <Button type="button" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button type="submit" form="faq-form" variant="primary" pending={save.pending}>
              Save
            </Button>
          </>
        }
      >
        <form
          id="faq-form"
          key={current?.id ?? 'new'}
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            save.run({ ...formValues(e.currentTarget), id: current?.id ?? null, displayOrder: current?.displayOrder ?? null });
          }}
        >
          <Field label="Question" name="question" required error={save.fieldErrors.question}>
            <Input name="question" required maxLength={500} defaultValue={current?.question ?? ''} placeholder="How far in advance should I book?" />
          </Field>
          <Field label="Answer" name="answer" required error={save.fieldErrors.answer}>
            <Textarea name="answer" required rows={6} maxLength={4000} defaultValue={current?.answer ?? ''} />
          </Field>
          <Field label="Topic" name="category" required error={save.fieldErrors.category} hint="Groups questions on the FAQ page.">
            <Input name="category" required maxLength={100} list="faq-topics" defaultValue={current?.category ?? topics[0] ?? 'Booking'} />
            <datalist id="faq-topics">
              {topics.map((t) => (
                <option key={t} value={t} />
              ))}
            </datalist>
          </Field>
          <Checkbox name="isPublished" label="Show on the website" defaultChecked={current?.isPublished ?? true} />
          <FormError error={save.error} />
        </form>
      </Dialog>
    </>
  );
}
