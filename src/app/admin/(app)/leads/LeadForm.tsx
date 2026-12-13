'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Button, Field, FormError, Input, MoneyInput, Select, Textarea, formValues, useAction } from '@/components/admin/forms';
import { Panel } from '@/components/admin/primitives';
import { EVENT_TYPES, options, type LeadSource } from '@/lib/constants';
import { createLeadAction, updateLeadAction } from './actions';
import type { ServiceOption, TeamOption } from '../bookings/BookingForm';
import { NoPackagesNote } from '@/components/admin/NoPackagesNote';

export interface LeadFormInitial {
  name?: string;
  phone?: string | null;
  whatsapp?: string | null;
  email?: string | null;
  source?: LeadSource;
  serviceId?: string | null;
  packageId?: string | null;
  eventType?: string | null;
  eventDate?: string | null;
  preferredTime?: string | null;
  location?: string | null;
  peopleCount?: number;
  estimatedBudget?: number | null;
  quotedAmount?: number | null;
  message?: string | null;
  assignedTo?: string | null;
}

export function LeadForm({
  mode,
  leadId,
  initial,
  services,
  team,
  showMoney,
  canEditServices = false,
}: {
  mode: 'create' | 'edit';
  leadId?: string;
  initial: LeadFormInitial;
  services: ServiceOption[];
  team: TeamOption[];
  showMoney: boolean;
  /** Can add packages to services (shown as a link when a service has none). */
  canEditServices?: boolean;
}) {
  const router = useRouter();
  const [serviceId, setServiceId] = React.useState(initial.serviceId ?? '');
  const service = services.find((s) => s.id === serviceId);

  const create = useAction(createLeadAction, {
    refresh: false,
    success: (d) => (d.duplicate ? `Lead ${d.reference} saved. This contact has enquired before; check the duplicates panel.` : `Lead ${d.reference} saved.`),
    onSuccess: (d) => router.push(`/admin/leads/${d.id}`),
  });
  const update = useAction(updateLeadAction, { refresh: false, success: 'Lead updated.', onSuccess: () => router.push(`/admin/leads/${leadId}`) });
  const { pending, error, fieldErrors } = mode === 'create' ? create : update;

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = formValues(e.currentTarget);
    if (mode === 'create') create.run(data);
    else update.run({ id: leadId, data });
  };

  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      <Panel title="Contact">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" name="name" required error={fieldErrors.name} className="sm:col-span-2">
            <Input name="name" defaultValue={initial.name} required maxLength={200} autoComplete="off" invalid={!!fieldErrors.name} />
          </Field>
          <Field label="Mobile" name="phone" error={fieldErrors.phone}>
            <Input name="phone" type="tel" defaultValue={initial.phone ?? ''} placeholder="+91" invalid={!!fieldErrors.phone} />
          </Field>
          <Field label="WhatsApp (if different)" name="whatsapp" error={fieldErrors.whatsapp}>
            <Input name="whatsapp" type="tel" defaultValue={initial.whatsapp ?? ''} />
          </Field>
          <Field label="Email" name="email" error={fieldErrors.email}>
            <Input name="email" type="email" defaultValue={initial.email ?? ''} />
          </Field>
          <Field label="Source" name="source" error={fieldErrors.source}>
            <Select name="source" defaultValue={initial.source ?? 'INSTAGRAM'} options={options.leadSource} />
          </Field>
        </div>
      </Panel>

      <Panel title="What they asked for">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Service" name="serviceId">
            <Select name="serviceId" value={serviceId} onChange={(e) => setServiceId(e.target.value)} placeholder="Not decided yet" options={services.map((s) => ({ value: s.id, label: s.title }))} />
          </Field>
          <Field label="Package" name="packageId">
            <Select
              key={serviceId}
              name="packageId"
              defaultValue={service?.packages.some((p) => p.id === initial.packageId) ? initial.packageId ?? '' : ''}
              placeholder={!service ? 'Choose a service first' : service.packages.length ? 'Not decided yet' : 'No packages'}
              disabled={!service?.packages.length}
              options={service?.packages.map((p) => ({ value: p.id, label: p.name })) ?? []}
            />
            {service && !service.packages.length && <NoPackagesNote service={service} canEdit={canEditServices} />}
          </Field>
          <Field label="Occasion" name="eventType">
            <Select name="eventType" defaultValue={initial.eventType ?? ''} placeholder="Choose an occasion" options={EVENT_TYPES.map((t) => ({ value: t, label: t }))} />
          </Field>
          <Field label="Event date" name="eventDate" error={fieldErrors.eventDate}>
            <Input name="eventDate" type="date" defaultValue={initial.eventDate ?? ''} />
          </Field>
          <Field label="Preferred time" name="preferredTime" hint="As the client described it, e.g. “ready by 7 am”.">
            <Input name="preferredTime" defaultValue={initial.preferredTime ?? ''} maxLength={100} />
          </Field>
          <Field label="Location" name="location">
            <Input name="location" defaultValue={initial.location ?? ''} placeholder="City or venue" maxLength={300} />
          </Field>
          <Field label="People getting ready" name="peopleCount" error={fieldErrors.peopleCount}>
            <Input name="peopleCount" type="number" min={1} max={200} defaultValue={initial.peopleCount ?? 1} />
          </Field>
          <Field label="Client’s budget" name="estimatedBudget" error={fieldErrors.estimatedBudget}>
            <MoneyInput name="estimatedBudget" defaultValue={initial.estimatedBudget ?? ''} placeholder="If they mentioned one" />
          </Field>
          {showMoney && (
            <Field label="Amount quoted" name="quotedAmount" error={fieldErrors.quotedAmount} hint="What you have quoted so far, if anything.">
              <MoneyInput name="quotedAmount" defaultValue={initial.quotedAmount ?? ''} />
            </Field>
          )}
          <Field label="Message / requirements" name="message" className="sm:col-span-2">
            <Textarea name="message" defaultValue={initial.message ?? ''} rows={4} maxLength={4000} />
          </Field>
        </div>
      </Panel>

      <Panel title="Ownership">
        <Field label="Assigned to" name="assignedTo" hint="Who replies to this lead." className="sm:max-w-sm">
          <Select name="assignedTo" defaultValue={initial.assignedTo ?? ''} placeholder="Unassigned" options={team.map((t) => ({ value: t.id, label: t.name }))} />
        </Field>
      </Panel>

      <FormError error={error} />
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" onClick={() => router.back()}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" pending={pending}>
          {mode === 'create' ? 'Save lead' : 'Save changes'}
        </Button>
      </div>
    </form>
  );
}
