'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Button, Field, FormError, Input, MoneyInput, Select, Textarea, useAction } from '@/components/admin/forms';
import { Avatar, Panel } from '@/components/admin/primitives';
import { CustomerPicker, type PickedCustomer } from '@/components/admin/CustomerPicker';
import { PROJECT_STATUSES, options, type ProjectStatus, type ProjectType } from '@/lib/constants';
import { money } from '@/lib/format';
import { createProjectAction, updateProjectAction } from './actions';
import type { TeamOption } from '../bookings/BookingForm';

export interface ProjectFormInitial {
  customer: PickedCustomer | null;
  title?: string;
  type?: ProjectType;
  venue?: string | null;
  location?: string | null;
  agreedAmount?: number;
  discountAmount?: number;
  status?: ProjectStatus;
  instructions?: string | null;
  members?: { teamMemberId: string; role: string | null; fee: number | null }[];
}

type Member = { teamMemberId: string; role: string; fee: string };

export function ProjectForm({
  mode,
  projectId,
  initial,
  team,
  showMoney,
  newCustomer: newCustomerDraft,
}: {
  mode: 'create' | 'edit';
  projectId?: string;
  initial: ProjectFormInitial;
  team: TeamOption[];
  showMoney: boolean;
  /** Start with a new customer, filled in (e.g. the number of a WhatsApp conversation). */
  newCustomer?: { name: string; phone: string } | null;
}) {
  const router = useRouter();
  const [customer, setCustomer] = React.useState<PickedCustomer | null>(initial.customer);
  const [newCustomer, setNewCustomer] = React.useState<{ name: string; phone: string; whatsapp: string; email: string } | null>(null);
  const [members, setMembers] = React.useState<Member[]>(
    (initial.members ?? []).map((m) => ({ teamMemberId: m.teamMemberId, role: m.role ?? '', fee: m.fee !== null ? String(m.fee) : '' })),
  );
  const [agreed, setAgreed] = React.useState(initial.agreedAmount !== undefined ? String(initial.agreedAmount) : '');
  const [discount, setDiscount] = React.useState(initial.discountAmount ? String(initial.discountAmount) : '');

  const create = useAction(createProjectAction, { refresh: false, success: 'Project created. Now add its sessions.', onSuccess: (d) => router.push(`/admin/projects/${d.id}`) });
  const update = useAction(updateProjectAction, { refresh: false, success: 'Project updated.', onSuccess: () => router.push(`/admin/projects/${projectId}`) });
  const { pending, error, fieldErrors } = mode === 'create' ? create : update;
  const num = (s: string) => Number(s.replace(/[,₹\s]/g, '')) || 0;

  const toggle = (id: string, on: boolean) =>
    setMembers((xs) => (on ? [...xs, { teamMemberId: id, role: '', fee: '' }] : xs.filter((m) => m.teamMemberId !== id)));

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const data = {
      customerId: customer?.id ?? null,
      newCustomer: customer ? null : newCustomer,
      title: fd.get('title'),
      type: fd.get('type'),
      venue: fd.get('venue'),
      location: fd.get('location'),
      agreedAmount: showMoney ? agreed : String(initial.agreedAmount ?? 0),
      discountAmount: showMoney ? discount : String(initial.discountAmount ?? 0),
      status: fd.get('status'),
      instructions: fd.get('instructions'),
      members: members.map((m) => ({ teamMemberId: m.teamMemberId, role: m.role, fee: showMoney ? m.fee : initial.members?.find((x) => x.teamMemberId === m.teamMemberId)?.fee ?? '' })),
    };
    if (mode === 'create') create.run(data);
    else update.run({ id: projectId, data });
  };

  const statusOptions = (Object.keys(PROJECT_STATUSES) as ProjectStatus[])
    .filter((s) => s !== 'CANCELLED' || initial.status === 'CANCELLED')
    .map((s) => ({ value: s, label: PROJECT_STATUSES[s] }));

  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      <Panel title="Client">
        <CustomerPicker value={customer} onChange={setCustomer} onNewCustomer={setNewCustomer} error={fieldErrors.customerId} initialNew={newCustomerDraft} />
      </Panel>

      <Panel title="Project">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Title" name="title" required error={fieldErrors.title} className="sm:col-span-2">
            <Input name="title" defaultValue={initial.title} required placeholder="Ananya & Rohan’s wedding" invalid={!!fieldErrors.title} />
          </Field>
          <Field label="Type" name="type">
            <Select name="type" defaultValue={initial.type ?? 'WEDDING'} options={options.projectType} />
          </Field>
          <Field label="Status" name="status" hint="Each session holds its date only once it is confirmed.">
            <Select name="status" defaultValue={initial.status ?? 'PLANNING'} options={statusOptions} />
          </Field>
          <Field label="City / location" name="location">
            <Input name="location" defaultValue={initial.location ?? ''} />
          </Field>
          <Field label="Main venue" name="venue">
            <Input name="venue" defaultValue={initial.venue ?? ''} />
          </Field>
          <Field label="Instructions for the team" name="instructions" className="sm:col-span-2">
            <Textarea name="instructions" defaultValue={initial.instructions ?? ''} rows={4} placeholder="Looks per function, family members to get ready, timings…" />
          </Field>
        </div>
      </Panel>

      {showMoney && (
        <Panel title="Contract" description="One agreed amount covers every session in the project. Sessions themselves carry no separate price.">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Agreed amount" name="agreedAmount" error={fieldErrors.agreedAmount}>
              <MoneyInput name="agreedAmount" value={agreed} onChange={(e) => setAgreed(e.target.value)} placeholder="0" />
            </Field>
            <Field label="Discount" name="discountAmount" error={fieldErrors.discountAmount}>
              <MoneyInput name="discountAmount" value={discount} onChange={(e) => setDiscount(e.target.value)} placeholder="0" />
            </Field>
            <div className="flex flex-col justify-end">
              <p className="text-[13px] text-muted">Contract value</p>
              <p className="tabular text-lg font-semibold">{money(Math.max(0, num(agreed) - num(discount)))}</p>
            </div>
          </div>
        </Panel>
      )}

      {team.length > 0 && (
        <Panel title="Team" description="People working this project. Sessions you add later start with this team assigned.">
          <ul className="space-y-2">
            {team.map((t) => {
              const m = members.find((x) => x.teamMemberId === t.id);
              return (
                <li key={t.id} className="rounded-lg border border-line p-3">
                  <label className="flex cursor-pointer items-center gap-3">
                    <input type="checkbox" checked={!!m} onChange={(e) => toggle(t.id, e.target.checked)} className="h-4 w-4 accent-[var(--ink)]" />
                    <Avatar name={t.name} color={t.color} size={24} />
                    <span className="text-sm">{t.name}</span>
                  </label>
                  {m && (
                    <div className="mt-3 grid gap-2 pl-7 sm:grid-cols-2">
                      <Input
                        aria-label={`${t.name} role`}
                        placeholder="Role (e.g. bride, family, hair)"
                        value={m.role}
                        onChange={(e) => setMembers((xs) => xs.map((x) => (x.teamMemberId === t.id ? { ...x, role: e.target.value } : x)))}
                      />
                      {showMoney && (
                        <MoneyInput
                          aria-label={`${t.name} fee`}
                          placeholder="Fee for the project"
                          value={m.fee}
                          onChange={(e) => setMembers((xs) => xs.map((x) => (x.teamMemberId === t.id ? { ...x, fee: e.target.value } : x)))}
                        />
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </Panel>
      )}

      <FormError error={error} />
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" onClick={() => router.back()}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" pending={pending}>
          {mode === 'create' ? 'Create project' : 'Save changes'}
        </Button>
      </div>
    </form>
  );
}
