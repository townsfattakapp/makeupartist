'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Button, Checkbox, Field, FormError, Input, Select, Textarea, formValues, useAction } from '@/components/admin/forms';
import { Panel } from '@/components/admin/primitives';
import { ADULT_AGE, MIN_APPLICANT_AGE, academyOptions, ageOn, type ApplicationSource } from '@/lib/academy';
import { createApplicationAction, updateApplicationAction } from '../actions';
import type { CourseOption, TeamOption } from '../_components/types';

export interface ApplicationFormInitial {
  name?: string;
  phone?: string | null;
  whatsapp?: string | null;
  email?: string | null;
  dateOfBirth?: string | null;
  city?: string | null;
  courseId?: string | null;
  batchId?: string | null;
  preferredStart?: string | null;
  preferredSchedule?: string | null;
  modePreference?: string | null;
  experience?: string | null;
  goal?: string | null;
  heardFrom?: string | null;
  message?: string | null;
  guardianName?: string | null;
  guardianPhone?: string | null;
  guardianConsent?: boolean;
  termsAccepted?: boolean;
  whatsappOptIn?: boolean;
  source?: ApplicationSource;
  assignedTo?: string | null;
}

export function ApplicationForm({
  mode,
  applicationId,
  initial,
  courses,
  team,
  today,
}: {
  mode: 'create' | 'edit';
  applicationId?: string;
  initial: ApplicationFormInitial;
  courses: CourseOption[];
  team: TeamOption[];
  today: string;
}) {
  const router = useRouter();
  const [courseId, setCourseId] = React.useState(initial.courseId ?? '');
  const [dob, setDob] = React.useState(initial.dateOfBirth ?? '');
  const course = courses.find((c) => c.id === courseId);
  const age = dob && dob < today ? ageOn(dob, today) : null;
  const minor = age !== null && age < ADULT_AGE;

  const create = useAction(createApplicationAction, {
    refresh: false,
    success: (d) => (d.duplicate ? `Application ${d.reference} saved. This contact has applied before; check the duplicates panel.` : `Application ${d.reference} saved.`),
    onSuccess: (d) => router.push(`/admin/academy/applications/${d.id}`),
  });
  const update = useAction(updateApplicationAction, { refresh: false, success: 'Application updated.', onSuccess: () => router.push(`/admin/academy/applications/${applicationId}`) });
  const { pending, error, fieldErrors: fe } = mode === 'create' ? create : update;

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = formValues(e.currentTarget);
    if (mode === 'create') create.run(data);
    else update.run({ id: applicationId, data });
  };

  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      <Panel title="Applicant">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" name="name" required error={fe.name} className="sm:col-span-2">
            <Input name="name" defaultValue={initial.name} required maxLength={120} autoComplete="off" invalid={!!fe.name} />
          </Field>
          <Field label="Mobile" name="phone" error={fe.phone}>
            <Input name="phone" type="tel" defaultValue={initial.phone ?? ''} placeholder="+91" invalid={!!fe.phone} />
          </Field>
          <Field label="WhatsApp (if different)" name="whatsapp" error={fe.whatsapp}>
            <Input name="whatsapp" type="tel" defaultValue={initial.whatsapp ?? ''} invalid={!!fe.whatsapp} />
          </Field>
          <Field label="Email" name="email" error={fe.email}>
            <Input name="email" type="email" defaultValue={initial.email ?? ''} invalid={!!fe.email} />
          </Field>
          <Field label="City or area" name="city" error={fe.city}>
            <Input name="city" defaultValue={initial.city ?? ''} maxLength={120} />
          </Field>
          <Field
            label="Date of birth"
            name="dateOfBirth"
            error={fe.dateOfBirth}
            hint={age !== null ? `${age} years old${age < MIN_APPLICANT_AGE ? `, below the website minimum of ${MIN_APPLICANT_AGE}` : minor ? ', needs a parent or guardian’s agreement' : ''}.` : 'Needed to know whether a parent or guardian must agree.'}
          >
            <Input name="dateOfBirth" type="date" max={today} value={dob} onChange={(e) => setDob(e.target.value)} invalid={!!fe.dateOfBirth} />
          </Field>
          <Field label="Source" name="source" error={fe.source}>
            <Select name="source" defaultValue={initial.source ?? 'WALK_IN'} options={academyOptions.source} />
          </Field>
        </div>
        {minor && (
          <div className="mt-5 grid gap-4 rounded-lg border border-warn/30 bg-warn-bg/60 p-4 sm:grid-cols-2">
            <p className="text-sm text-ink sm:col-span-2">Under 18: record a parent or guardian, and confirm they agree.</p>
            <Field label="Parent or guardian’s name" name="guardianName" required error={fe.guardianName}>
              <Input name="guardianName" defaultValue={initial.guardianName ?? ''} maxLength={120} invalid={!!fe.guardianName} />
            </Field>
            <Field label="Their phone" name="guardianPhone" required error={fe.guardianPhone}>
              <Input name="guardianPhone" type="tel" defaultValue={initial.guardianPhone ?? ''} invalid={!!fe.guardianPhone} />
            </Field>
            <div className="sm:col-span-2">
              <Checkbox name="guardianConsent" defaultChecked={initial.guardianConsent} label="The parent or guardian agrees to this application" />
              {fe.guardianConsent && <p className="mt-1 text-[13px] text-bad">{fe.guardianConsent}</p>}
            </div>
          </div>
        )}
      </Panel>

      <Panel title="Course">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Course" name="courseId" error={fe.courseId}>
            <Select name="courseId" value={courseId} onChange={(e) => setCourseId(e.target.value)} placeholder="Not sure yet" options={courses.map((c) => ({ value: c.id, label: c.title }))} />
          </Field>
          <Field label="Preferred batch" name="batchId" error={fe.batchId} hint={course && !course.batches.length ? 'No upcoming batches for this course yet.' : undefined}>
            <Select
              key={courseId}
              name="batchId"
              defaultValue={course?.batches.some((b) => b.id === initial.batchId) ? (initial.batchId ?? '') : ''}
              placeholder={course?.batches.length ? 'Any batch' : 'No batch'}
              disabled={!course?.batches.length}
              options={course?.batches.map((b) => ({ value: b.id, label: b.label })) ?? []}
            />
          </Field>
          <Field label="Wants to start around" name="preferredStart" error={fe.preferredStart}>
            <Input name="preferredStart" type="date" defaultValue={initial.preferredStart ?? ''} />
          </Field>
          <Field label="Schedule" name="preferredSchedule">
            <Select name="preferredSchedule" defaultValue={initial.preferredSchedule ?? ''} placeholder="Not asked" options={academyOptions.schedule} />
          </Field>
          <Field label="Learning mode" name="modePreference">
            <Select name="modePreference" defaultValue={initial.modePreference ?? ''} placeholder="Not asked" options={academyOptions.modePreference} />
          </Field>
          <Field label="Experience" name="experience">
            <Select name="experience" defaultValue={initial.experience ?? ''} placeholder="Not asked" options={academyOptions.experience} />
          </Field>
          <Field label="Goal" name="goal">
            <Select name="goal" defaultValue={initial.goal ?? ''} placeholder="Not asked" options={academyOptions.goal} />
          </Field>
          <Field label="Heard about us from" name="heardFrom">
            <Input name="heardFrom" defaultValue={initial.heardFrom ?? ''} maxLength={100} />
          </Field>
          <Field label="Notes from the conversation" name="message" className="sm:col-span-2">
            <Textarea name="message" defaultValue={initial.message ?? ''} rows={4} maxLength={4000} />
          </Field>
        </div>
      </Panel>

      <Panel title="Consent and ownership">
        <div className="space-y-4">
          <Checkbox
            name="termsAccepted"
            defaultChecked={initial.termsAccepted ?? false}
            label="The applicant agreed to be contacted about the academy"
            description="Ask before saving their details. Website applicants agree on the form."
          />
          <Checkbox name="whatsappOptIn" defaultChecked={initial.whatsappOptIn ?? false} label="They asked for academy updates on WhatsApp" />
          <Field label="Assigned to" name="assignedTo" hint="Who follows up with this applicant." className="sm:max-w-sm">
            <Select name="assignedTo" defaultValue={initial.assignedTo ?? ''} placeholder="Unassigned" options={team.map((t) => ({ value: t.id, label: t.name }))} />
          </Field>
        </div>
      </Panel>

      <FormError error={error} />
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" onClick={() => router.back()}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" pending={pending}>
          {mode === 'create' ? 'Save application' : 'Save changes'}
        </Button>
      </div>
    </form>
  );
}
