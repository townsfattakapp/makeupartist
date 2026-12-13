'use client';

import * as React from 'react';
import { Plus, ShieldCheck, Star } from 'lucide-react';
import { deleteTestimonialAction, saveTestimonialAction } from '../actions';
import { EVENT_TYPES } from '@/lib/constants';
import { formatDate } from '@/lib/format';
import { Button, Checkbox, Field, FormError, Input, Select, Textarea, formValues, useAction } from '@/components/admin/forms';
import { ConfirmAction, Dialog } from '@/components/admin/overlay';
import { Badge, EmptyState } from '@/components/admin/primitives';
import { MoveButtons } from '../MoveButtons';

interface Review {
  id: string;
  clientName: string;
  eventType: string;
  quote: string;
  location: string | null;
  rating: number | null;
  source: string | null;
  reviewDate: string | null;
  consentObtained: boolean;
  isPublished: boolean;
  isFeatured: boolean;
  displayOrder: number;
}

export function ReviewsManager({ reviews }: { reviews: Review[] }) {
  const [editing, setEditing] = React.useState<Review | 'new' | null>(null);
  const current = editing === 'new' ? null : editing;
  // Stable identity: Dialog re-runs its focus effect when onClose changes.
  const closeDialog = React.useCallback(() => setEditing(null), []);
  const [consent, setConsent] = React.useState(false);
  const [publish, setPublish] = React.useState(false);
  const save = useAction(saveTestimonialAction, { success: 'Review saved.', onSuccess: () => setEditing(null) });

  const open = (r: Review | 'new') => {
    setConsent(r === 'new' ? false : r.consentObtained);
    setPublish(r === 'new' ? false : r.isPublished);
    setEditing(r);
  };
  const occasions = current && !EVENT_TYPES.includes(current.eventType) ? [current.eventType, ...EVENT_TYPES] : EVENT_TYPES;

  return (
    <>
      <div className="mb-4 flex justify-end">
        <Button type="button" variant="primary" onClick={() => open('new')}>
          <Plus className="h-4 w-4" /> Add review
        </Button>
      </div>

      {reviews.length === 0 ? (
        <EmptyState
          title="No reviews yet"
          description="Copy in feedback clients have sent you (Google, WhatsApp, Instagram) and note where it came from. Ask their permission before publishing."
        />
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {reviews.map((r, i) => {
            const live = r.isPublished && r.consentObtained;
            return (
              <li key={r.id} className="flex flex-col rounded-[var(--radius-card)] border border-line bg-surface p-4">
                <div className="mb-2 flex flex-wrap items-center gap-1.5">
                  {live ? <Badge tone="success">On the website</Badge> : <Badge>Not shown</Badge>}
                  {r.consentObtained ? (
                    <Badge tone="info">
                      <ShieldCheck className="h-3 w-3" /> Consent recorded
                    </Badge>
                  ) : (
                    <Badge tone="warning">No consent yet</Badge>
                  )}
                  {r.isFeatured && live && <Badge tone="accent">Home page</Badge>}
                </div>
                <button type="button" onClick={() => open(r)} className="flex-1 text-left">
                  <p className="line-clamp-4 text-sm text-ink">“{r.quote}”</p>
                  <p className="mt-2 text-[13px] font-medium text-ink">{r.clientName}</p>
                  <p className="text-[13px] text-muted">
                    {[r.eventType, r.location, r.reviewDate ? formatDate(r.reviewDate) : null, r.source].filter(Boolean).join(' · ')}
                  </p>
                </button>
                <div className="mt-3 flex items-center justify-between border-t border-line pt-2">
                  <span className="flex items-center gap-0.5 text-accent-ink" aria-label={r.rating ? `${r.rating} out of 5` : 'No rating'}>
                    {r.rating ? Array.from({ length: r.rating }, (_, k) => <Star key={k} className="h-3.5 w-3.5 fill-current" />) : <span className="text-[13px] text-muted">No rating</span>}
                  </span>
                  <MoveButtons kind="testimonials" id={r.id} first={i === 0} last={i === reviews.length - 1} label={`review from ${r.clientName}`} />
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <Dialog
        open={editing !== null}
        onClose={closeDialog}
        title={current ? `Review from ${current.clientName}` : 'Add review'}
        footer={
          <>
            {current && (
              <ConfirmAction
                label="Delete"
                variant="ghost"
                className="sm:mr-auto"
                title="Delete this review?"
                description="It is removed from the website and from this list."
                confirmLabel="Delete review"
                confirmVariant="danger"
                success="Review deleted."
                action={() => deleteTestimonialAction({ id: current.id })}
                onDone={() => setEditing(null)}
              />
            )}
            <Button type="button" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button type="submit" form="review-form" variant="primary" pending={save.pending}>
              Save review
            </Button>
          </>
        }
      >
        <form
          id="review-form"
          key={current?.id ?? 'new'}
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            save.run({ ...formValues(e.currentTarget), id: current?.id ?? null, consentObtained: consent, isPublished: consent && publish, displayOrder: current?.displayOrder ?? null });
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Client name" name="clientName" required error={save.fieldErrors.clientName} hint="As they agreed to be named, e.g. “Priya S.”">
              <Input name="clientName" required maxLength={120} defaultValue={current?.clientName ?? ''} />
            </Field>
            <Field label="Occasion" name="eventType" required error={save.fieldErrors.eventType}>
              <Select name="eventType" required defaultValue={current?.eventType ?? ''} placeholder="Choose…" options={occasions.map((o) => ({ value: o, label: o }))} />
            </Field>
          </div>
          <Field label="What they said" name="quote" required error={save.fieldErrors.quote} hint="Use their words. Shorten only with their agreement.">
            <Textarea name="quote" required rows={5} maxLength={2000} defaultValue={current?.quote ?? ''} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Where it came from" name="source" error={save.fieldErrors.source}>
              <Input name="source" maxLength={120} defaultValue={current?.source ?? ''} placeholder="Google review, WhatsApp message…" />
            </Field>
            <Field label="Date received" name="reviewDate" error={save.fieldErrors.reviewDate}>
              <Input name="reviewDate" type="date" defaultValue={current?.reviewDate ?? ''} />
            </Field>
            <Field label="Client’s city" name="location" error={save.fieldErrors.location}>
              <Input name="location" maxLength={100} defaultValue={current?.location ?? ''} />
            </Field>
            <Field label="Star rating" name="rating" error={save.fieldErrors.rating} hint="Only if the client gave one.">
              <Select
                name="rating"
                defaultValue={current?.rating ? String(current.rating) : ''}
                placeholder="No rating"
                options={[5, 4, 3, 2, 1].map((n) => ({ value: String(n), label: `${n} star${n === 1 ? '' : 's'}` }))}
              />
            </Field>
          </div>
          <div className="space-y-3 rounded-xl border border-line bg-surface-2/50 p-3">
            <Checkbox
              label="The client has agreed to this review being published"
              description="Keep their message or note when and how they agreed."
              checked={consent}
              onChange={(e) => {
                setConsent(e.target.checked);
                if (!e.target.checked) setPublish(false);
              }}
            />
            <Checkbox
              label="Show on the website"
              description={consent ? undefined : 'Available once consent is recorded.'}
              checked={consent && publish}
              disabled={!consent}
              onChange={(e) => setPublish(e.target.checked)}
            />
            <Checkbox name="isFeatured" label="Feature on the home page" defaultChecked={current?.isFeatured ?? false} />
            {save.fieldErrors.consentObtained && <p className="text-[13px] text-bad">{save.fieldErrors.consentObtained}</p>}
          </div>
          <FormError error={save.error} />
        </form>
      </Dialog>
    </>
  );
}
