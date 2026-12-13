'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Button, Checkbox, Field, FormError, Input, MoneyInput, Select, Textarea, formValues, useAction } from '@/components/admin/forms';
import { Panel } from '@/components/admin/primitives';
import { MediaPicker } from '@/components/admin/MediaPicker';
import { academyOptions, type CourseLevel, type CourseMode } from '@/lib/academy';
import { saveCourseAction } from '../actions';

export interface CourseFormInitial {
  title?: string;
  slug?: string;
  level?: CourseLevel;
  mode?: CourseMode;
  summary?: string;
  curriculum?: string[];
  durationText?: string | null;
  fee?: number | null;
  kitIncluded?: string | null;
  certificate?: string | null;
  imageUrl?: string | null;
  isPublished?: boolean;
  displayOrder?: number | null;
}

export function CourseForm({
  courseId,
  initial,
  showMoney,
  pricesHidden = false,
}: {
  courseId?: string;
  initial: CourseFormInitial;
  showMoney: boolean;
  pricesHidden?: boolean;
}) {
  const router = useRouter();
  const [imageUrl, setImageUrl] = React.useState<string | null>(initial.imageUrl ?? null);
  const save = useAction(saveCourseAction, {
    refresh: !!courseId,
    success: courseId ? 'Course saved.' : 'Course added.',
    onSuccess: (d) => {
      if (!courseId) router.push(`/admin/academy/courses/${d.id}`);
    },
  });
  const fe = save.fieldErrors;
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    save.run({ id: courseId ?? null, data: { ...formValues(e.currentTarget), imageUrl } });
  };

  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      <Panel title="Course">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Title" name="title" required error={fe.title} className="sm:col-span-2">
            <Input name="title" defaultValue={initial.title} maxLength={150} invalid={!!fe.title} />
          </Field>
          <Field label="Level" name="level" error={fe.level}>
            <Select name="level" defaultValue={initial.level ?? 'BEGINNER'} options={academyOptions.level} />
          </Field>
          <Field label="Taught" name="mode" error={fe.mode}>
            <Select name="mode" defaultValue={initial.mode ?? 'IN_STUDIO'} options={academyOptions.mode} />
          </Field>
          <Field label="Duration" name="durationText" hint="As students should read it, e.g. “12 classes over 4 weeks”." error={fe.durationText}>
            <Input name="durationText" defaultValue={initial.durationText ?? ''} maxLength={120} />
          </Field>
          {showMoney ? (
            <Field label="Fee" name="fee" hint={pricesHidden ? 'Prices are hidden on the website (Website → Services), so it shows “Fee on request”.' : 'Leave blank to show “Fee on request”.'} error={fe.fee}>
              <MoneyInput name="fee" defaultValue={initial.fee ?? ''} invalid={!!fe.fee} />
            </Field>
          ) : (
            <div />
          )}
          <Field label="Summary" name="summary" required error={fe.summary} className="sm:col-span-2">
            <Textarea name="summary" defaultValue={initial.summary ?? ''} rows={4} maxLength={3000} invalid={!!fe.summary} />
          </Field>
          <Field label="What students will learn" name="curriculum" hint="One topic per line." error={fe.curriculum} className="sm:col-span-2">
            <Textarea name="curriculum" defaultValue={(initial.curriculum ?? []).join('\n')} rows={6} />
          </Field>
          <Field label="Kit" name="kitIncluded" hint="Only if a kit is included or required. Leave blank to hide." error={fe.kitIncluded}>
            <Input name="kitIncluded" defaultValue={initial.kitIncluded ?? ''} maxLength={500} />
          </Field>
          <Field label="Certificate" name="certificate" hint="Only if one is given. Leave blank to hide." error={fe.certificate}>
            <Input name="certificate" defaultValue={initial.certificate ?? ''} maxLength={300} />
          </Field>
        </div>
      </Panel>

      <Panel title="On the website">
        <div className="grid gap-5 sm:grid-cols-[12rem_1fr]">
          <Field label="Image" name="imageUrl" error={fe.imageUrl}>
            <MediaPicker value={imageUrl} onChange={setImageUrl} />
          </Field>
          <div className="space-y-4">
            <Checkbox name="isPublished" defaultChecked={initial.isPublished ?? false} label="Show on the academy page" description="Hidden courses can still have batches and students." />
            <Field label="Web address" name="slug" hint="Used in links such as /academy?course=bridal-basics. Leave blank to use the title." error={fe.slug}>
              <Input name="slug" defaultValue={initial.slug ?? ''} maxLength={120} invalid={!!fe.slug} />
            </Field>
            <Field label="Order" name="displayOrder" hint="Lower numbers appear first." error={fe.displayOrder} className="sm:max-w-[10rem]">
              <Input name="displayOrder" type="number" min={0} defaultValue={initial.displayOrder ?? ''} />
            </Field>
          </div>
        </div>
      </Panel>

      <FormError error={save.error} />
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" onClick={() => router.push('/admin/academy/courses')}>
          {courseId ? 'Back' : 'Cancel'}
        </Button>
        <Button type="submit" variant="primary" pending={save.pending}>
          {courseId ? 'Save course' : 'Add course'}
        </Button>
      </div>
    </form>
  );
}
