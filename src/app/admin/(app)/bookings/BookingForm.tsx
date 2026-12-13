'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Plus, Trash2 } from 'lucide-react';
import { Button, Checkbox, Field, FormError, Input, MoneyInput, Select, Textarea, useAction } from '@/components/admin/forms';
import { Avatar, Badge } from '@/components/admin/primitives';
import { CustomerPicker, type PickedCustomer } from '@/components/admin/CustomerPicker';
import { AvailabilityHint } from '@/components/admin/AvailabilityHint';
import { BOOKING_STATUS_LABELS, BLOCKING_BOOKING_STATUSES, EVENT_TYPES, PRE_CONFIRMATION_STATUSES, type BookingStatus } from '@/lib/constants';
import { money, minutesOf, timeFromMinutes } from '@/lib/format';
import { createBookingAction, updateBookingAction } from './actions';
import { quoteHref } from '../quotations/links';
import { NoPackagesNote } from '@/components/admin/NoPackagesNote';

export interface ServiceOption {
  id: string;
  title: string;
  category: string;
  priceFrom: number | null;
  durationMinutes: number;
  packages: { id: string; name: string; price: number | null; durationMinutes: number | null }[];
  addons: { id: string; name: string; price: number | null }[];
}

export interface TeamOption {
  id: string;
  name: string;
  color: string;
  roleTitle: string;
}

export interface BookingFormInitial {
  customer: PickedCustomer | null;
  projectId?: string | null;
  leadId?: string | null;
  serviceId?: string | null;
  packageId?: string | null;
  title?: string;
  eventType?: string | null;
  eventDate?: string;
  startTime?: string | null;
  endTime?: string | null;
  location?: string | null;
  venue?: string | null;
  peopleCount?: number;
  quotedAmount?: number;
  discountAmount?: number;
  status?: BookingStatus;
  requirements?: string | null;
  internalNotes?: string | null;
  travelBufferMinutes?: number | null;
  assignees?: string[];
  /** Lines edited on this form (add-ons and other charges), with their ids when editing. */
  items?: { id?: string; description: string; quantity: number; unitPrice: number; addonId?: string | null }[];
  /** Charges added from the booking page (overtime, travel, date-change fees…): shown, not edited here. */
  fixedItems?: { id: string; label: string; description: string; quantity: number; unitPrice: number }[];
}

interface Item {
  key: number;
  id?: string;
  description: string;
  quantity: number;
  unitPrice: string;
  addonId: string | null;
}

export function BookingForm({
  mode,
  bookingId,
  initial,
  services,
  team,
  canConfirm,
  showMoney,
  project,
  defaultBufferMinutes,
  newCustomer: newCustomerDraft,
  quoteNext,
  canEditServices = false,
}: {
  mode: 'create' | 'edit';
  bookingId?: string;
  initial: BookingFormInitial;
  services: ServiceOption[];
  team: TeamOption[];
  canConfirm: boolean;
  showMoney: boolean;
  project?: { id: string; reference: string; title: string } | null;
  defaultBufferMinutes: number;
  /** Start with a new customer, filled in (e.g. the number of a WhatsApp conversation). */
  newCustomer?: { name: string; phone: string } | null;
  /** After saving, go straight to making the quotation (back link to the conversation, if any). */
  quoteNext?: { chat: string | null } | null;
  /** Can add packages to services (shown as a link when a service has none). */
  canEditServices?: boolean;
}) {
  const router = useRouter();
  const [priceError, setPriceError] = React.useState<string | null>(null);
  const [customer, setCustomer] = React.useState<PickedCustomer | null>(initial.customer);
  const [newCustomer, setNewCustomer] = React.useState<{ name: string; phone: string; whatsapp: string; email: string } | null>(null);
  const [serviceId, setServiceId] = React.useState(initial.serviceId ?? '');
  const [packageId, setPackageId] = React.useState(initial.packageId ?? '');
  const [title, setTitle] = React.useState(initial.title ?? '');
  const [eventType, setEventType] = React.useState(initial.eventType ?? '');
  const [date, setDate] = React.useState(initial.eventDate ?? '');
  const [start, setStart] = React.useState(initial.startTime ?? '');
  const [end, setEnd] = React.useState(initial.endTime ?? '');
  const [endTouched, setEndTouched] = React.useState(!!initial.endTime);
  const [location, setLocation] = React.useState(initial.location ?? '');
  const [venue, setVenue] = React.useState(initial.venue ?? '');
  const [people, setPeople] = React.useState(String(initial.peopleCount ?? 1));
  const [quoted, setQuoted] = React.useState(initial.quotedAmount ? String(initial.quotedAmount) : '');
  const [discount, setDiscount] = React.useState(initial.discountAmount ? String(initial.discountAmount) : '');
  const [status, setStatus] = React.useState<BookingStatus>(initial.status ?? 'QUOTATION_SENT');
  const [requirements, setRequirements] = React.useState(initial.requirements ?? '');
  const [internalNotes, setInternalNotes] = React.useState(initial.internalNotes ?? '');
  const [buffer, setBuffer] = React.useState(initial.travelBufferMinutes != null ? String(initial.travelBufferMinutes) : '');
  const [assignees, setAssignees] = React.useState<string[]>(initial.assignees ?? []);
  const [items, setItems] = React.useState<Item[]>(() =>
    (initial.items ?? []).map((i, idx) => ({ key: idx + 1, id: i.id, description: i.description, quantity: i.quantity, unitPrice: String(i.unitPrice), addonId: i.addonId ?? null })),
  );
  // Next key for added line items (existing items use 1…n).
  const keyRef = React.useRef((initial.items?.length ?? 0) + 1);

  const service = services.find((s) => s.id === serviceId) ?? null;
  const pkg = service?.packages.find((p) => p.id === packageId) ?? null;
  const inProject = !!(project || initial.projectId);

  const durationFor = (s: ServiceOption | null, p: ServiceOption['packages'][number] | null) => p?.durationMinutes ?? s?.durationMinutes ?? null;

  const pickService = (id: string) => {
    setServiceId(id);
    setPackageId('');
    const s = services.find((x) => x.id === id) ?? null;
    if (s) {
      if (!title || services.some((x) => x.title === title)) setTitle(s.title);
      if (!inProject && s.priceFrom && !quoted) setQuoted(String(s.priceFrom));
      if (!eventType) {
        const match = EVENT_TYPES.find((t) => s.category.toLowerCase().startsWith(t.toLowerCase().slice(0, 5)));
        if (match) setEventType(match);
      }
      if (start && !endTouched && s.durationMinutes) setEnd(timeFromMinutes(minutesOf(start) + s.durationMinutes));
    }
  };

  const pickPackage = (id: string) => {
    setPackageId(id);
    const p = service?.packages.find((x) => x.id === id) ?? null;
    if (p) {
      if (!inProject && p.price != null) setQuoted(String(p.price));
      if (service) setTitle(`${service.title} — ${p.name}`);
      const d = durationFor(service, p);
      if (start && !endTouched && d) setEnd(timeFromMinutes(minutesOf(start) + d));
    }
  };

  const onStart = (v: string) => {
    setStart(v);
    const d = durationFor(service, pkg);
    if (v && !endTouched && d) setEnd(timeFromMinutes(minutesOf(v) + d));
  };

  const toggleAddon = (addon: ServiceOption['addons'][number], on: boolean) => {
    setItems((prev) =>
      on
        ? [...prev, { key: keyRef.current++, description: addon.name, quantity: 1, unitPrice: String(addon.price ?? 0), addonId: addon.id }]
        : prev.filter((i) => i.addonId !== addon.id),
    );
  };

  const num = (v: string) => Number(v.replace(/[,\s₹]/g, '')) || 0;
  const fixedItems = initial.fixedItems ?? [];
  const itemsTotal = items.reduce((s, i) => s + i.quantity * num(i.unitPrice), 0) + fixedItems.reduce((s, i) => s + i.quantity * i.unitPrice, 0);
  const total = num(quoted) + itemsTotal - num(discount);

  const statusOptions: BookingStatus[] = [
    ...PRE_CONFIRMATION_STATUSES,
    ...(canConfirm ? (['CONFIRMED'] as BookingStatus[]) : []),
    ...(mode === 'edit' && !PRE_CONFIRMATION_STATUSES.includes(initial.status as BookingStatus) && initial.status !== 'CONFIRMED' && initial.status ? [initial.status] : []),
  ];

  const create = useAction(createBookingAction, {
    success: (d) =>
      d.warnings.length ? `Booking ${d.reference} saved. Note: ${d.warnings.join(' ')}` : quoteNext ? `Booking ${d.reference} saved. Now make its quotation.` : `Booking ${d.reference} saved.`,
    onSuccess: (d) => router.push(quoteNext ? quoteHref({ kind: 'BOOKING', id: d.id }, quoteNext.chat) : `/admin/bookings/${d.id}`),
    refresh: false,
  });
  const update = useAction(updateBookingAction, {
    success: 'Booking updated.',
    onSuccess: () => router.push(`/admin/bookings/${bookingId}`),
    refresh: false,
  });
  const { pending, error, fieldErrors } = mode === 'create' ? create : update;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    // A quotation is made from the price, so ask for it before saving.
    if (quoteNext && showMoney && !inProject && !(total > 0)) {
      setPriceError('Enter the price you are quoting. The quotation is made from it.');
      document.getElementsByName('quotedAmount')[0]?.focus();
      return;
    }
    setPriceError(null);
    const data = {
      customerId: customer?.id ?? null,
      newCustomer: customer ? null : newCustomer,
      projectId: project?.id ?? initial.projectId ?? null,
      leadId: initial.leadId ?? null,
      serviceId: serviceId || null,
      packageId: packageId || null,
      title: title || service?.title || '',
      eventType: eventType || null,
      eventDate: date,
      startTime: start || null,
      endTime: end || null,
      location,
      venue,
      peopleCount: people,
      quotedAmount: inProject ? 0 : quoted,
      discountAmount: inProject ? 0 : discount,
      status,
      requirements,
      internalNotes,
      travelBufferMinutes: buffer,
      assignees,
      items: items.filter((i) => i.description.trim()).map((i) => ({ id: i.id, description: i.description, quantity: i.quantity, unitPrice: i.unitPrice, addonId: i.addonId })),
    };
    if (mode === 'create') create.run(data);
    else update.run({ id: bookingId!, data });
  };

  const willHold = BLOCKING_BOOKING_STATUSES.includes(status);

  return (
    <form onSubmit={submit} className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]" noValidate>
      <div className="space-y-6">
        <FormSection title="Customer">
          <CustomerPicker
            value={customer}
            onChange={setCustomer}
            onNewCustomer={setNewCustomer}
            error={fieldErrors.customerId}
            disabled={mode === 'edit' && inProject}
            initialNew={newCustomerDraft}
          />
        </FormSection>

        <FormSection title="Service">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Service" name="serviceId">
              <Select name="serviceId" value={serviceId} onChange={(e) => pickService(e.target.value)} placeholder="Choose a service">
                {services.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Occasion" name="eventType">
              <Select name="eventType" value={eventType} onChange={(e) => setEventType(e.target.value)} placeholder="Choose an occasion">
                {EVENT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          {service && service.packages.length === 0 && <NoPackagesNote service={service} canEdit={canEditServices} />}
          {service && service.packages.length > 0 && (
            <fieldset className="mt-4">
              <legend className="mb-2 text-[13px] font-medium text-ink-2">Package</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {service.packages.map((p) => (
                  <label key={p.id} className={`flex cursor-pointer items-center justify-between gap-3 rounded-lg border px-3 py-2.5 text-sm ${packageId === p.id ? 'border-ink bg-surface-2' : 'border-line hover:border-line-strong'}`}>
                    <span className="flex items-center gap-2">
                      <input type="radio" name="packageId" checked={packageId === p.id} onChange={() => pickPackage(p.id)} className="accent-[var(--ink)]" />
                      {p.name}
                    </span>
                    {showMoney && <span className="tabular text-muted">{p.price != null ? money(p.price) : 'On request'}</span>}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <Field label="Title shown on the calendar" name="title" className="mt-4" error={fieldErrors.title}>
            <Input name="title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Bridal makeup" invalid={!!fieldErrors.title} />
          </Field>
        </FormSection>

        <FormSection title="When & where">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Date" name="eventDate" required error={fieldErrors.eventDate}>
              <Input type="date" name="eventDate" value={date} onChange={(e) => setDate(e.target.value)} invalid={!!fieldErrors.eventDate} required />
            </Field>
            <Field label="Start" name="startTime" error={fieldErrors.startTime} hint={willHold ? 'Needed to confirm' : undefined}>
              <Input type="time" name="startTime" value={start} onChange={(e) => onStart(e.target.value)} step={900} />
            </Field>
            <Field label="Finish" name="endTime" error={fieldErrors.endTime}>
              <Input
                type="time"
                name="endTime"
                value={end}
                onChange={(e) => {
                  setEnd(e.target.value);
                  setEndTouched(true);
                }}
                step={900}
                invalid={!!fieldErrors.endTime}
              />
            </Field>
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <Field label="Location / city" name="location">
              <Input name="location" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="e.g. Bandra, Mumbai" />
            </Field>
            <Field label="Venue or address" name="venue">
              <Input name="venue" value={venue} onChange={(e) => setVenue(e.target.value)} placeholder="Hotel, home or studio" />
            </Field>
            <Field label="People getting ready" name="peopleCount" error={fieldErrors.peopleCount}>
              <Input type="number" min={1} max={200} name="peopleCount" value={people} onChange={(e) => setPeople(e.target.value)} />
            </Field>
            <Field label="Travel buffer (minutes)" name="travelBufferMinutes" hint={`Leave blank for the studio default (${defaultBufferMinutes} min).`}>
              <Input type="number" min={0} max={600} name="travelBufferMinutes" value={buffer} onChange={(e) => setBuffer(e.target.value)} placeholder={String(defaultBufferMinutes)} />
            </Field>
          </div>
        </FormSection>

        <FormSection title="Team">
          {team.length === 0 ? (
            <p className="text-sm text-muted">Add team members in Team to assign artists.</p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {team.map((t) => (
                <label key={t.id} className={`flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5 text-sm ${assignees.includes(t.id) ? 'border-ink bg-surface-2' : 'border-line hover:border-line-strong'}`}>
                  <input
                    type="checkbox"
                    checked={assignees.includes(t.id)}
                    onChange={(e) => setAssignees((prev) => (e.target.checked ? [...prev, t.id] : prev.filter((x) => x !== t.id)))}
                    className="accent-[var(--ink)]"
                  />
                  <Avatar name={t.name} color={t.color} size={24} />
                  <span>{t.name}</span>
                </label>
              ))}
            </div>
          )}
        </FormSection>

        {showMoney && (
          <FormSection title="Price">
            {inProject ? (
              <p className="text-sm text-muted">This session belongs to a project; the price and payments are managed on the project. Extra charges added here count towards the project total.</p>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field
                  label={quoteNext ? 'Price you are quoting' : 'Quoted amount'}
                  name="quotedAmount"
                  required={!!quoteNext}
                  error={fieldErrors.quotedAmount ?? priceError ?? undefined}
                  hint={quoteNext ? 'The quotation is made from this, with any extras and discount below.' : undefined}
                >
                  <MoneyInput
                    name="quotedAmount"
                    value={quoted}
                    onChange={(e) => {
                      setQuoted(e.target.value);
                      setPriceError(null);
                    }}
                    placeholder="0"
                    invalid={!!(fieldErrors.quotedAmount ?? priceError)}
                  />
                </Field>
                <Field label="Discount" name="discountAmount" error={fieldErrors.discountAmount}>
                  <MoneyInput name="discountAmount" value={discount} onChange={(e) => setDiscount(e.target.value)} placeholder="0" invalid={!!fieldErrors.discountAmount} />
                </Field>
              </div>
            )}
            {service && service.addons.length > 0 && (
              <div className="mt-4">
                <div className="mb-2 text-[13px] font-medium text-ink-2">Add-ons</div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {service.addons.map((a) => (
                    <Checkbox
                      key={a.id}
                      checked={items.some((i) => i.addonId === a.id)}
                      onChange={(e) => toggleAddon(a, e.target.checked)}
                      label={
                        <span className="flex w-full justify-between gap-2">
                          {a.name} <span className="tabular text-muted">{a.price != null ? money(a.price) : ''}</span>
                        </span>
                      }
                    />
                  ))}
                </div>
              </div>
            )}
            <div className="mt-4">
              <div className="mb-2 text-[13px] font-medium text-ink-2">Extra charges</div>
              {fixedItems.length > 0 && (
                <ul className="mb-3 space-y-1 rounded-lg bg-surface-2/60 px-3 py-2 text-sm">
                  {fixedItems.map((f) => (
                    <li key={f.id} className="flex justify-between gap-3">
                      <span className="min-w-0 text-ink-2">
                        <span className="text-muted">{f.label}:</span> {f.description}
                        {f.quantity > 1 ? ` × ${f.quantity}` : ''}
                      </span>
                      <span className="tabular shrink-0">{money(f.quantity * f.unitPrice)}</span>
                    </li>
                  ))}
                  <li className="pt-1 text-[13px] text-muted">Added on the booking page; change or remove them there.</li>
                </ul>
              )}
              {items.length > 0 && (
                <ul className="mb-2 space-y-2">
                  {items.map((it) => (
                    <li key={it.key} className="grid grid-cols-[1fr_64px_110px_36px] items-center gap-2">
                      <Input aria-label="Description" value={it.description} onChange={(e) => setItems((p) => p.map((x) => (x.key === it.key ? { ...x, description: e.target.value } : x)))} placeholder="e.g. Travel to Lonavala" />
                      <Input aria-label="Quantity" type="number" min={1} value={it.quantity} onChange={(e) => setItems((p) => p.map((x) => (x.key === it.key ? { ...x, quantity: Math.max(1, Number(e.target.value) || 1) } : x)))} />
                      <MoneyInput aria-label="Price" value={it.unitPrice} onChange={(e) => setItems((p) => p.map((x) => (x.key === it.key ? { ...x, unitPrice: e.target.value } : x)))} />
                      <button type="button" className="rounded-lg p-2 text-muted hover:bg-surface-2 hover:text-bad" onClick={() => setItems((p) => p.filter((x) => x.key !== it.key))} aria-label="Remove charge">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <Button type="button" size="sm" variant="ghost" onClick={() => setItems((p) => [...p, { key: keyRef.current++, description: '', quantity: 1, unitPrice: '', addonId: null }])}>
                <Plus className="h-4 w-4" /> Add a charge
              </Button>
            </div>
          </FormSection>
        )}

        <FormSection title="Notes">
          <div className="grid gap-4">
            <Field label="Customer requirements" name="requirements" hint="Look, outfit colours, skin concerns, allergies.">
              <Textarea name="requirements" value={requirements} onChange={(e) => setRequirements(e.target.value)} rows={3} />
            </Field>
            <Field label="Internal notes" name="internalNotes" hint="Only visible to the team.">
              <Textarea name="internalNotes" value={internalNotes} onChange={(e) => setInternalNotes(e.target.value)} rows={2} />
            </Field>
          </div>
        </FormSection>
      </div>

      {/* Summary column */}
      <aside className="space-y-4 lg:sticky lg:top-20 lg:self-start">
        <div className="rounded-[var(--radius-card)] border border-line bg-surface p-4">
          {project && (
            <p className="mb-3 text-[13px] text-muted">
              Session of project <span className="font-medium text-ink">{project.reference}</span> · {project.title}
            </p>
          )}
          <Field label="Status" name="status">
            <Select name="status" value={status} onChange={(e) => setStatus(e.target.value as BookingStatus)}>
              {statusOptions.map((s) => (
                <option key={s} value={s}>
                  {BOOKING_STATUS_LABELS[s]}
                </option>
              ))}
            </Select>
          </Field>
          <p className="mt-2 text-[13px] text-muted">
            {willHold ? 'This booking will hold the date. Overlaps and capacity are checked when you save.' : 'This booking does not hold the date until it is confirmed.'}
          </p>
          {date && <AvailabilityHint bookingId={bookingId} date={date} start={start} end={end} assignees={assignees} />}
          {showMoney && !inProject && (
            <dl className="mt-4 space-y-1.5 border-t border-line pt-3 text-sm">
              <div className="flex justify-between"><dt className="text-muted">Quoted</dt><dd className="tabular">{money(num(quoted))}</dd></div>
              {itemsTotal > 0 && <div className="flex justify-between"><dt className="text-muted">Extras</dt><dd className="tabular">{money(itemsTotal)}</dd></div>}
              {num(discount) > 0 && <div className="flex justify-between"><dt className="text-muted">Discount</dt><dd className="tabular">−{money(num(discount))}</dd></div>}
              <div className="flex justify-between border-t border-line pt-1.5 font-medium"><dt>Total</dt><dd className="tabular">{money(total)}</dd></div>
            </dl>
          )}
          <FormError error={error} />
          <div className="mt-4 flex gap-2">
            <Button type="submit" variant="primary" pending={pending} className="flex-1">
              {mode === 'create' ? (quoteNext ? 'Save and make quotation' : 'Save booking') : 'Save changes'}
            </Button>
            <Button type="button" onClick={() => router.back()}>
              Cancel
            </Button>
          </div>
        </div>
        {assignees.length === 0 && team.length > 0 && <Badge tone="warning">No artist assigned yet</Badge>}
      </aside>
    </form>
  );
}

function FormSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-[var(--radius-card)] border border-line bg-surface p-4 sm:p-5">
      <h2 className="mb-4 text-[15px] font-semibold">{title}</h2>
      {children}
    </section>
  );
}
