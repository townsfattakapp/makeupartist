'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { deleteLookAction, saveLookAction } from '../actions';
import { Button, Checkbox, Field, FormError, Input, Segmented, Select, Textarea, formValues, useAction } from '@/components/admin/forms';
import { ConfirmAction } from '@/components/admin/overlay';
import { Panel } from '@/components/admin/primitives';
import { MediaListPicker, MediaPicker } from '@/components/admin/MediaPicker';
import { useScrollToError } from '../useScrollToError';

type Status = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';

export interface LookFormInitial {
  id: string | null;
  title: string;
  slug: string;
  categoryId: string | null;
  serviceId: string | null;
  eventDate: string | null;
  excerpt: string;
  description: string;
  primaryImageUrl: string | null;
  galleryUrls: string[];
  beforeImageUrl: string | null;
  afterImageUrl: string | null;
  productsUsed: string[];
  keyTechniques: string[];
  isFeatured: boolean;
  status: Status;
  displayOrder: number | null;
}

export function LookForm({
  initial,
  categories,
  services,
}: {
  initial: LookFormInitial;
  categories: { id: string; name: string }[];
  services: { id: string; title: string }[];
}) {
  const router = useRouter();
  const [status, setStatus] = React.useState<Status>(initial.status);
  const [cover, setCover] = React.useState(initial.primaryImageUrl);
  // The domain stores the cover as the first gallery image when no gallery is given; show only the extras here.
  const [gallery, setGallery] = React.useState(initial.galleryUrls.filter((u) => u !== initial.primaryImageUrl));
  const [before, setBefore] = React.useState(initial.beforeImageUrl);
  const [after, setAfter] = React.useState(initial.afterImageUrl);
  const save = useAction(saveLookAction, {
    success: () => (status === 'PUBLISHED' ? 'Look saved and published.' : 'Look saved.'),
    onSuccess: (d) => {
      if (!initial.id) router.push(`/admin/website/portfolio/${d.id}`);
    },
  });
  const fe = save.fieldErrors;
  useScrollToError(fe);
  const pairIncomplete = !!before !== !!after;

  return (
    <form
      className="space-y-5 pb-24"
      onSubmit={(e) => {
        e.preventDefault();
        save.run({
          ...formValues(e.currentTarget),
          id: initial.id,
          status,
          primaryImageUrl: cover ?? '',
          galleryUrls: cover ? [cover, ...gallery] : gallery,
          beforeImageUrl: before,
          afterImageUrl: after,
          displayOrder: initial.displayOrder,
        });
      }}
    >
      <Panel title="Photos" description="Upload your own photographs, or choose from the media library.">
        <div className="grid gap-6 lg:grid-cols-[auto_1fr]">
          <Field label="Cover photo" required error={fe.primaryImageUrl}>
            <MediaPicker value={cover} onChange={setCover} emptyLabel="Required" />
          </Field>
          <Field label="More photos from this look" error={fe.galleryUrls}>
            <MediaListPicker values={gallery} onChange={setGallery} max={29} />
          </Field>
        </div>
      </Panel>

      <Panel title="Before and after" description="Optional. Both photos must show the same client from the same session, and you need their permission to publish them.">
        <div className="grid gap-6 sm:grid-cols-2">
          <Field label="Before" error={fe.beforeImageUrl}>
            <MediaPicker value={before} onChange={setBefore} />
          </Field>
          <Field label="After" error={fe.afterImageUrl}>
            <MediaPicker value={after} onChange={setAfter} />
          </Field>
        </div>
        {pairIncomplete && <p className="mt-3 text-[13px] text-warn">Add both photos, or remove the one you added. A comparison needs a pair.</p>}
      </Panel>

      <Panel title="Details">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Title" name="title" required error={fe.title}>
            <Input name="title" required maxLength={200} defaultValue={initial.title} placeholder="Soft glam for a winter wedding" />
          </Field>
          <Field label="Web address" name="slug" error={fe.slug} hint="Leave blank to use the title.">
            <div className="flex items-center rounded-lg border border-line bg-surface-2 pl-3 text-sm text-muted focus-within:border-ink">
              /portfolio/
              <Input name="slug" defaultValue={initial.slug} maxLength={200} className="rounded-l-none border-0 bg-surface pl-1 focus:ring-0" />
            </div>
          </Field>
          <Field label="Category" name="categoryId">
            <Select name="categoryId" defaultValue={initial.categoryId ?? ''} placeholder="No category" options={categories.map((c) => ({ value: c.id, label: c.name }))} />
          </Field>
          <Field label="Service" name="serviceId" hint="Links the look to a service page.">
            <Select name="serviceId" defaultValue={initial.serviceId ?? ''} placeholder="None" options={services.map((s) => ({ value: s.id, label: s.title }))} />
          </Field>
          <Field label="Event date" name="eventDate" error={fe.eventDate}>
            <Input name="eventDate" type="date" defaultValue={initial.eventDate ?? ''} />
          </Field>
          <div className="hidden sm:block" />
          <Field label="Summary" name="excerpt" error={fe.excerpt} className="sm:col-span-2" hint="One line shown under the photo.">
            <Input name="excerpt" maxLength={400} defaultValue={initial.excerpt} />
          </Field>
          <Field label="The story" name="description" error={fe.description} className="sm:col-span-2">
            <Textarea name="description" rows={5} maxLength={6000} defaultValue={initial.description} />
          </Field>
          <Field label="Products used" name="productsUsed" hint="One per line.">
            <Textarea name="productsUsed" rows={4} defaultValue={initial.productsUsed.join('\n')} />
          </Field>
          <Field label="Techniques" name="keyTechniques" hint="One per line.">
            <Textarea name="keyTechniques" rows={4} defaultValue={initial.keyTechniques.join('\n')} />
          </Field>
        </div>
      </Panel>

      <Panel title="Visibility">
        <div className="space-y-4">
          <Segmented<Status>
            value={status}
            onChange={setStatus}
            options={[
              { value: 'DRAFT', label: 'Draft' },
              { value: 'PUBLISHED', label: 'Published' },
              { value: 'ARCHIVED', label: 'Archived' },
            ]}
          />
          <p className="text-[13px] text-muted">
            {status === 'PUBLISHED' ? 'Visible in the public portfolio.' : status === 'DRAFT' ? 'Saved but not shown on the website.' : 'Hidden from the website and kept for your records.'}
          </p>
          <Checkbox name="isFeatured" defaultChecked={initial.isFeatured} label="Feature on the home page" />
        </div>
      </Panel>

      <div className="sticky bottom-16 z-20 flex flex-wrap items-center justify-end gap-3 rounded-xl border border-line bg-surface/95 px-4 py-3 shadow-lg shadow-black/5 backdrop-blur lg:bottom-4">
        {initial.id && (
          <ConfirmAction
            label="Delete"
            variant="ghost"
            className="mr-auto"
            title={`Delete “${initial.title}”?`}
            description="The look is removed from the website and from this list. The photos stay in the media library."
            confirmLabel="Delete look"
            confirmVariant="danger"
            success="Look deleted."
            action={() => deleteLookAction({ id: initial.id! })}
            onDone={() => router.push('/admin/website/portfolio')}
          />
        )}
        <div className="min-w-0 flex-1">
          <FormError error={save.error} />
        </div>
        <Button type="submit" variant="primary" pending={save.pending} disabled={pairIncomplete}>
          Save look
        </Button>
      </div>
    </form>
  );
}
