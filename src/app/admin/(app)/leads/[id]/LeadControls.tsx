'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Archive, ArrowRightLeft, Ban, Pencil } from 'lucide-react';
import { archiveLeadAction, convertLeadAction, setLeadStatusAction } from '../actions';
import { LostDialog } from '../LeadBoard';
import {
  BOOKING_STATUS_LABELS,
  LEAD_STATUS_LABELS,
  OPEN_LEAD_STATUSES,
  PRE_CONFIRMATION_STATUSES,
  options,
  type BookingStatus,
  type LeadStatus,
} from '@/lib/constants';
import { cn } from '@/lib/cn';
import { money } from '@/lib/format';
import { Button, Checkbox, Field, FormError, Input, MoneyInput, Segmented, Select, Textarea, formValues, useAction } from '@/components/admin/forms';
import { ConfirmAction, Dialog, Menu, menuItemClass } from '@/components/admin/overlay';
import { Avatar } from '@/components/admin/primitives';
import { AvailabilityHint } from '@/components/admin/AvailabilityHint';
import type { ServiceOption, TeamOption } from '../../bookings/BookingForm';
import { quoteHref } from '../../quotations/links';
import { NoPackagesNote } from '@/components/admin/NoPackagesNote';

/** Clickable pipeline stages for one lead. */
export function StageStepper({ id, status, canEdit }: { id: string; status: LeadStatus; canEdit: boolean }) {
  const move = useAction(setLeadStatusAction, { success: 'Stage updated.' });
  const current = OPEN_LEAD_STATUSES.indexOf(status);
  return (
    <ol className="flex gap-1 overflow-x-auto pb-1" aria-label="Pipeline stage">
      {OPEN_LEAD_STATUSES.map((s, i) => {
        const active = s === status;
        const done = current >= 0 && i < current;
        return (
          <li key={s} className="min-w-0 flex-1">
            <button
              type="button"
              disabled={!canEdit || active || move.pending || current < 0}
              onClick={() => move.run({ id, status: s })}
              aria-current={active ? 'step' : undefined}
              className={cn(
                'w-full rounded-lg border px-2 py-2 text-[13px] whitespace-nowrap transition-colors',
                active && 'border-ink bg-ink font-medium text-bg',
                done && 'border-line bg-accent-soft text-accent-ink',
                !active && !done && 'border-line bg-surface text-muted',
                canEdit && !active && current >= 0 && 'hover:border-line-strong hover:text-ink',
              )}
            >
              {LEAD_STATUS_LABELS[s]}
            </button>
          </li>
        );
      })}
    </ol>
  );
}

export function LeadActions({
  lead,
  canEdit,
  canConfirm,
  canProjects,
  services,
  team,
  existingCustomers,
  showMoney,
  initialConvert = false,
  quoteNext = null,
  canEditServices = false,
}: {
  lead: {
    id: string;
    reference: string;
    name: string;
    status: LeadStatus;
    customerId: string | null;
    serviceId: string | null;
    packageId: string | null;
    eventType: string | null;
    eventDate: string | null;
    location: string | null;
    peopleCount: number;
    quotedAmount: number | null;
    estimatedBudget: number | null;
    message: string | null;
    assignedTo: string | null;
  };
  canEdit: boolean;
  canConfirm: boolean;
  canProjects: boolean;
  services: ServiceOption[];
  team: TeamOption[];
  existingCustomers: { id: string; name: string; phone: string | null; email: string | null }[];
  showMoney: boolean;
  /** Open the convert dialog straight away. */
  initialConvert?: boolean;
  /** After converting, go straight to making the quotation (back link to the conversation, if any). */
  quoteNext?: { chat: string | null } | null;
  /** Can add packages to services (shown as a link when a service has none). */
  canEditServices?: boolean;
}) {
  const router = useRouter();
  const open = OPEN_LEAD_STATUSES.includes(lead.status);
  const [convertOpen, setConvertOpen] = React.useState(initialConvert && open && canEdit);
  const [lostOpen, setLostOpen] = React.useState(false);
  const reopen = useAction(setLeadStatusAction, { success: 'Lead reopened.' });

  if (!canEdit) return null;
  return (
    <>
      {open && (
        <Button type="button" variant="primary" onClick={() => setConvertOpen(true)}>
          <ArrowRightLeft className="h-4 w-4" /> Convert to booking
        </Button>
      )}
      {lead.status === 'LOST' && (
        <Button type="button" pending={reopen.pending} onClick={() => reopen.run({ id: lead.id, status: 'CONTACTED', note: 'Reopened.' })}>
          Reopen lead
        </Button>
      )}
      <Menu>
        {lead.status !== 'CONVERTED' && (
          <Link href={`/admin/leads/${lead.id}/edit`} className={menuItemClass} role="menuitem">
            <Pencil className="h-4 w-4 text-muted" /> Edit details
          </Link>
        )}
        {open && (
          <button type="button" className={menuItemClass} role="menuitem" onClick={() => setLostOpen(true)}>
            <Ban className="h-4 w-4 text-muted" /> Mark as lost
          </button>
        )}
        <ConfirmAction
          label={<><Archive className="h-4 w-4 text-muted" /> Archive</>}
          variant="ghost"
          className={menuItemClass}
          title={`Archive ${lead.reference}?`}
          description="Archived leads are hidden from the pipeline and lists. Use this for spam or test entries. Use “Mark as lost” for real enquiries so they count in your conversion report."
          confirmLabel="Archive lead"
          confirmVariant="danger"
          success="Lead archived."
          action={() => archiveLeadAction({ id: lead.id })}
          onDone={() => router.push('/admin/leads')}
        />
      </Menu>

      <LostDialog lead={lostOpen ? lead : null} onClose={() => setLostOpen(false)} />
      {convertOpen && (
        <ConvertDialog
          lead={lead}
          onClose={() => setConvertOpen(false)}
          canConfirm={canConfirm}
          canProjects={canProjects}
          services={services}
          team={team}
          existingCustomers={existingCustomers}
          showMoney={showMoney}
          quoteNext={showMoney ? quoteNext : null}
          canEditServices={canEditServices}
        />
      )}
    </>
  );
}

function ConvertDialog({
  lead,
  onClose,
  canConfirm,
  canProjects,
  services,
  team,
  existingCustomers,
  showMoney,
  quoteNext,
  canEditServices,
}: {
  lead: React.ComponentProps<typeof LeadActions>['lead'];
  onClose: () => void;
  canConfirm: boolean;
  canProjects: boolean;
  services: ServiceOption[];
  team: TeamOption[];
  existingCustomers: { id: string; name: string; phone: string | null; email: string | null }[];
  showMoney: boolean;
  quoteNext: { chat: string | null } | null;
  canEditServices: boolean;
}) {
  const router = useRouter();
  const [mode, setMode] = React.useState<'BOOKING' | 'PROJECT'>('BOOKING');
  const [serviceId, setServiceId] = React.useState(lead.serviceId ?? '');
  const service = services.find((s) => s.id === serviceId);
  const [packageId, setPackageId] = React.useState(lead.packageId ?? '');
  const pkg = service?.packages.find((p) => p.id === packageId);
  const [date, setDate] = React.useState(lead.eventDate ?? '');
  const [start, setStart] = React.useState('');
  const [end, setEnd] = React.useState('');
  // Quoting next: "Contacted" until the quotation goes out, which moves it to "Quotation sent".
  const [status, setStatus] = React.useState<BookingStatus>(quoteNext ? 'CONTACTED' : 'QUOTATION_SENT');
  const [priceError, setPriceError] = React.useState<string | null>(null);
  const [assignees, setAssignees] = React.useState<string[]>(lead.assignedTo ? [lead.assignedTo] : team.length === 1 ? [team[0].id] : []);
  const [customerId, setCustomerId] = React.useState(lead.customerId ?? existingCustomers[0]?.id ?? '');
  const suggestedAmount = lead.quotedAmount ?? pkg?.price ?? service?.priceFrom ?? null;

  const convert = useAction(convertLeadAction, {
    refresh: false,
    success: (d) => (d.warnings.length ? `Converted. ${d.warnings.join(' ')}` : 'Lead converted.'),
    onSuccess: (d) =>
      router.push(
        quoteNext
          ? quoteHref(d.bookingId ? { kind: 'BOOKING', id: d.bookingId } : { kind: 'PROJECT', id: d.projectId! }, quoteNext.chat)
          : d.bookingId
            ? `/admin/bookings/${d.bookingId}`
            : `/admin/projects/${d.projectId}`,
      ),
  });
  const fe = convert.fieldErrors;
  const statuses: BookingStatus[] = [...PRE_CONFIRMATION_STATUSES, ...(canConfirm ? (['CONFIRMED'] as BookingStatus[]) : [])];

  return (
    <Dialog
      open
      onClose={onClose}
      title={`Convert ${lead.name}`}
      description="Creates the customer record (or links an existing one) and the booking or project, carrying over everything on this lead."
      size="lg"
      footer={
        <>
          <Button type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="convert-form" variant="primary" pending={convert.pending}>
            {quoteNext ? 'Create and make quotation' : mode === 'BOOKING' ? 'Create booking' : 'Create project'}
          </Button>
        </>
      }
    >
      <form
        id="convert-form"
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          const v = formValues(e.currentTarget);
          // A quotation is made from the price, so ask for it before converting.
          if (quoteNext && !(Number(String(v.amount ?? '').replace(/[,\s₹]/g, '')) > 0)) {
            setPriceError(`Enter the ${mode === 'BOOKING' ? 'price you are quoting' : 'agreed amount'}. The quotation is made from it.`);
            e.currentTarget.querySelector<HTMLInputElement>('input[name="amount"]')?.focus();
            return;
          }
          setPriceError(null);
          convert.run({ ...v, id: lead.id, mode, customerId: customerId || null, assignees, status });
        }}
      >
        {canProjects && (
          <div>
            <Segmented
              value={mode}
              onChange={setMode}
              options={[
                { value: 'BOOKING', label: 'Single booking' },
                { value: 'PROJECT', label: 'Project (wedding, multi-day)' },
              ]}
            />
            <p className="mt-1.5 text-[13px] text-muted">
              {mode === 'BOOKING'
                ? 'One dated appointment.'
                : 'A wedding or multi-session job. You will add each session (haldi, sangeet, wedding…) on the project, and the agreed amount covers them all.'}
            </p>
          </div>
        )}

        {existingCustomers.length > 0 && (
          <div className="rounded-xl border border-warn/30 bg-warn-bg/60 p-3">
            <p className="text-[13px] font-medium text-warn">This contact matches an existing customer</p>
            <div className="mt-2 space-y-1.5">
              {existingCustomers.map((c) => (
                <label key={c.id} className="flex items-center gap-2 text-sm">
                  <input type="radio" name="pick-customer" checked={customerId === c.id} onChange={() => setCustomerId(c.id)} className="accent-[var(--ink)]" />
                  Use {c.name} <span className="text-[13px] text-muted">{[c.phone, c.email].filter(Boolean).join(' · ')}</span>
                </label>
              ))}
              {!lead.customerId && (
                <label className="flex items-center gap-2 text-sm">
                  <input type="radio" name="pick-customer" checked={customerId === ''} onChange={() => setCustomerId('')} className="accent-[var(--ink)]" />
                  Create a new customer
                </label>
              )}
            </div>
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={mode === 'BOOKING' ? 'Booking title' : 'Project title'} name="title" required error={fe.title} className="sm:col-span-2">
            <Input
              name="title"
              required
              defaultValue={mode === 'BOOKING' ? `${lead.eventType ?? service?.title ?? 'Makeup'} · ${lead.name}` : `${lead.name}’s wedding`}
              key={mode}
            />
          </Field>
          <Field label="Service" name="serviceId">
            <Select
              name="serviceId"
              value={serviceId}
              onChange={(e) => {
                setServiceId(e.target.value);
                setPackageId('');
              }}
              placeholder="Choose a service"
              options={services.map((s) => ({ value: s.id, label: s.title }))}
            />
          </Field>
          <Field label="Package" name="packageId">
            <Select
              name="packageId"
              value={packageId}
              onChange={(e) => setPackageId(e.target.value)}
              disabled={!service?.packages.length}
              placeholder={!service ? 'Choose a service first' : service.packages.length ? 'No package' : 'No packages'}
              options={service?.packages.map((p) => ({ value: p.id, label: `${p.name}${p.price ? ` · ${money(p.price)}` : ''}` })) ?? []}
            />
            {service && !service.packages.length && <NoPackagesNote service={service} canEdit={canEditServices} />}
          </Field>
          <Field label={mode === 'BOOKING' ? 'Event date' : 'First event date'} name="eventDate" required error={fe.eventDate}>
            <Input name="eventDate" type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          {mode === 'BOOKING' ? (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Start" name="startTime" error={fe.startTime}>
                <Input name="startTime" type="time" value={start} onChange={(e) => setStart(e.target.value)} step={900} />
              </Field>
              <Field label="Finish" name="endTime" error={fe.endTime}>
                <Input name="endTime" type="time" value={end} onChange={(e) => setEnd(e.target.value)} step={900} />
              </Field>
            </div>
          ) : (
            <Field label="Project type" name="projectType">
              <Select name="projectType" defaultValue="WEDDING" options={options.projectType} />
            </Field>
          )}
          <Field label="Location" name="location">
            <Input name="location" defaultValue={lead.location ?? ''} />
          </Field>
          <Field label="Venue" name="venue">
            <Input name="venue" />
          </Field>
          <Field label="People getting ready" name="peopleCount" error={fe.peopleCount}>
            <Input name="peopleCount" type="number" min={1} max={200} defaultValue={lead.peopleCount} />
          </Field>
          {showMoney ? (
            <Field
              label={mode === 'BOOKING' ? (quoteNext ? 'Price you are quoting' : 'Quoted amount') : 'Agreed amount (whole project)'}
              name="amount"
              required={!!quoteNext}
              error={fe.amount ?? priceError ?? undefined}
              hint={lead.estimatedBudget ? `Client’s budget: ${money(lead.estimatedBudget)}` : undefined}
            >
              <MoneyInput name="amount" key={`${packageId}-${serviceId}`} defaultValue={suggestedAmount ?? ''} invalid={!!(fe.amount ?? priceError)} onChange={() => setPriceError(null)} />
            </Field>
          ) : (
            <input type="hidden" name="amount" value={suggestedAmount ?? 0} />
          )}
          {mode === 'BOOKING' && (
            <Field label="Status" name="status-select" hint={status === 'CONFIRMED' ? 'Confirming holds the date now.' : 'The date is not held until you confirm.'}>
              <Select
                name="status-select"
                value={status}
                onChange={(e) => setStatus(e.target.value as BookingStatus)}
                options={statuses.map((s) => ({ value: s, label: BOOKING_STATUS_LABELS[s] }))}
              />
            </Field>
          )}
          <Field label="Requirements" name="requirements" className="sm:col-span-2">
            <Textarea name="requirements" rows={3} defaultValue={lead.message ?? ''} />
          </Field>
        </div>

        {team.length > 0 && (
          <div>
            <p className="mb-1.5 text-[13px] font-medium text-ink-2">Team</p>
            <div className="flex flex-wrap gap-2">
              {team.map((t) => (
                <Checkbox
                  key={t.id}
                  checked={assignees.includes(t.id)}
                  onChange={(e) => setAssignees((xs) => (e.target.checked ? [...xs, t.id] : xs.filter((x) => x !== t.id)))}
                  className="rounded-lg border border-line px-3 py-2"
                  label={
                    <span className="inline-flex items-center gap-2">
                      <Avatar name={t.name} color={t.color} size={20} /> {t.name}
                    </span>
                  }
                />
              ))}
            </div>
          </div>
        )}

        {mode === 'BOOKING' && date && status === 'CONFIRMED' && <AvailabilityHint date={date} start={start} end={end} assignees={assignees} />}
        <FormError error={convert.error} />
      </form>
    </Dialog>
  );
}
