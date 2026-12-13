'use client';

import * as React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, Check, Loader2, Minus, Plus } from 'lucide-react';
import { submitBookingRequest } from '@/app/(site)/book/actions';
import { cn } from '@/lib/cn';
import { glassMotion } from '@/components/site/styles';
import { formatDate, formatTime, money, whatsappLink } from '@/lib/format';
import { DatePicker } from './DatePicker';
import {
  EMPTY_ANSWERS,
  HEARD_FROM_OPTIONS,
  MAX_PEOPLE,
  PHONE_HINT,
  UNSURE,
  computeEstimate,
  isValidEmail,
  isValidPhone,
  packagePriceLabel,
  priceLabel,
  timeLabel,
  timeSlots,
  type Answers,
  type BookingConfig,
  type CatalogService,
} from './shared';

// ---------------------------------------------------------------------------
// Steps
// ---------------------------------------------------------------------------

const STEPS = [
  { id: 'service', title: 'Which service would you like?', short: 'Service' },
  { id: 'package', title: 'Choose a package', short: 'Package' },
  { id: 'addons', title: 'Anything to add?', short: 'Add-ons' },
  { id: 'event', title: 'About the occasion', short: 'Occasion' },
  { id: 'date', title: 'Choose your date', short: 'Date' },
  { id: 'time', title: 'What time works?', short: 'Time' },
  { id: 'location', title: 'Where will we meet you?', short: 'Location' },
  { id: 'contact', title: 'How can we reach you?', short: 'Contact' },
  { id: 'review', title: 'Review your request', short: 'Review' },
] as const;
type StepId = (typeof STEPS)[number]['id'];

const FIELD_STEP: Record<string, StepId> = {
  serviceId: 'service',
  packageId: 'package',
  addonIds: 'addons',
  eventType: 'event',
  peopleCount: 'event',
  date: 'date',
  time: 'time',
  timeMode: 'time',
  locationType: 'location',
  venue: 'location',
  area: 'location',
  name: 'contact',
  phone: 'contact',
  whatsapp: 'contact',
  email: 'contact',
  notes: 'contact',
  heardFrom: 'contact',
  consent: 'contact',
  whatsappUpdates: 'contact',
  photoConsent: 'contact',
};

const STORAGE_KEY = 'booking-request-v2';
// Saved by the previous form, whose agreement said less. Its answers are kept, its agreement is not.
const LEGACY_STORAGE_KEY = 'booking-request-v1';

type Errors = Record<string, string>;

function validateStep(step: StepId, a: Answers, service: CatalogService | undefined, config: BookingConfig): Errors {
  const e: Errors = {};
  switch (step) {
    case 'service':
      if (!service) e.serviceId = 'Choose a service to continue.';
      break;
    case 'package':
      if (!a.packageId) e.packageId = 'Choose a package, or “Not sure yet”.';
      break;
    case 'event':
      if (!a.eventType) e.eventType = 'Choose the type of occasion.';
      if (!Number.isInteger(a.peopleCount) || a.peopleCount < 1) e.peopleCount = 'At least one person.';
      else if (a.peopleCount > MAX_PEOPLE) e.peopleCount = `For more than ${MAX_PEOPLE} people, please mention it in your notes and choose ${MAX_PEOPLE}.`;
      break;
    case 'date':
      if (!a.date) e.date = 'Choose a date to continue.';
      break;
    case 'time':
      if (!a.time && !a.flexible) e.time = 'Choose a time, or tick “My timing is flexible”.';
      break;
    case 'location':
      if (!a.locationType) e.locationType = 'Tell us where the makeup will happen.';
      if (a.locationType === 'ON_LOCATION' && a.area.trim().length < 2) e.area = 'Enter the area or city.';
      if (a.locationType === 'STUDIO' && !config.hasStudio) e.locationType = 'Tell us where the makeup will happen.';
      break;
    case 'contact':
      if (a.name.trim().length < 2) e.name = 'Enter your name.';
      if (!a.phone.trim()) e.phone = 'Enter your mobile number.';
      else if (!isValidPhone(a.phone)) e.phone = PHONE_HINT;
      if (!a.whatsappSame && a.whatsapp.trim() && !isValidPhone(a.whatsapp)) e.whatsapp = PHONE_HINT;
      if (a.email.trim() && !isValidEmail(a.email)) e.email = 'Enter a valid email address, or leave it blank.';
      if (!a.consent) e.consent = 'Please confirm you have read the booking policy and terms, so we can reply to your request.';
      break;
  }
  return e;
}

// ---------------------------------------------------------------------------

export function BookingFlow({
  catalog,
  config,
  preset,
}: {
  catalog: CatalogService[];
  config: BookingConfig;
  preset: { serviceId: string; packageId: string | null } | null;
}) {
  const [answers, setAnswers] = React.useState<Answers>(() =>
    preset
      ? { ...EMPTY_ANSWERS, serviceId: preset.serviceId, packageId: preset.packageId, eventType: defaultEventType(catalog.find((s) => s.id === preset.serviceId), config) }
      : EMPTY_ANSWERS,
  );
  const [step, setStep] = React.useState<StepId>('service');
  const [errors, setErrors] = React.useState<Errors>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [announce, setAnnounce] = React.useState('');
  const [sent, setSent] = React.useState<{ reference: string; date: string | null } | null>(null);
  const [pending, startTransition] = React.useTransition();
  const [hydrated, setHydrated] = React.useState(false);
  const [dateHint, setDateHint] = React.useState<string | null>(null);
  const startedAt = React.useRef<number>(0);
  const honeypot = React.useRef<HTMLInputElement>(null);
  const headingRef = React.useRef<HTMLHeadingElement>(null);
  const topRef = React.useRef<HTMLDivElement>(null);
  const moved = React.useRef(false);
  const answersRef = React.useRef(answers);
  React.useEffect(() => {
    answersRef.current = answers;
  }, [answers]);

  const service = catalog.find((s) => s.id === answers.serviceId);
  const visible = React.useMemo(
    () =>
      STEPS.filter((s) => {
        if (s.id === 'package') return service ? service.packages.length > 0 : catalog.some((c) => c.packages.length > 0);
        if (s.id === 'addons') return service ? service.addons.length > 0 : catalog.some((c) => c.addons.length > 0);
        return true;
      }),
    [service, catalog],
  );
  const index = Math.max(0, visible.findIndex((s) => s.id === step));
  const current = visible[index] ?? visible[0];

  const firstIncomplete = React.useCallback(
    (a: Answers, steps = visible): StepId => {
      const svc = catalog.find((s) => s.id === a.serviceId);
      for (const s of steps) {
        if (s.id === 'review') return 'review';
        if (Object.keys(validateStep(s.id, a, svc, config)).length) return s.id;
      }
      return 'review';
    },
    [catalog, config, visible],
  );

  /** Never land on a step whose earlier answers are missing. */
  const clampStep = React.useCallback(
    (wanted: StepId, a: Answers): StepId => {
      const svc = catalog.find((s) => s.id === a.serviceId);
      const steps = STEPS.filter((s) => (s.id === 'package' ? !!svc?.packages.length : s.id === 'addons' ? !!svc?.addons.length : true));
      const stop = firstIncomplete(a, steps);
      const wi = steps.findIndex((s) => s.id === wanted);
      const si = steps.findIndex((s) => s.id === stop);
      if (wi < 0) return stop;
      return wi <= si ? wanted : stop;
    },
    [catalog, firstIncomplete],
  );

  // Restore progress from this browser tab (and apply ?service= deep links).
  React.useEffect(() => {
    let restored: Answers = answers;
    let restoredStep: StepId | null = null;
    try {
      let raw = sessionStorage.getItem(STORAGE_KEY);
      let legacy = false;
      if (!raw) {
        raw = sessionStorage.getItem(LEGACY_STORAGE_KEY);
        legacy = !!raw;
        if (legacy) sessionStorage.removeItem(LEGACY_STORAGE_KEY);
      }
      if (raw) {
        const saved = JSON.parse(raw) as { answers?: Partial<Answers>; step?: string; startedAt?: number };
        const merged: Answers = { ...EMPTY_ANSWERS, ...(saved.answers ?? {}) };
        const svc = catalog.find((s) => s.id === merged.serviceId);
        merged.serviceId = svc?.id ?? null;
        if (merged.packageId !== UNSURE && !svc?.packages.some((p) => p.id === merged.packageId)) merged.packageId = null;
        merged.addonIds = Array.isArray(merged.addonIds) ? merged.addonIds.filter((id) => svc?.addons.some((x) => x.id === id)) : [];
        merged.peopleCount = Math.min(MAX_PEOPLE, Math.max(1, Math.round(Number(merged.peopleCount) || 1)));
        if (merged.date && !/^\d{4}-\d{2}-\d{2}$/.test(merged.date)) merged.date = null;
        // Agreement and choices are only ever restored as explicit `true`, and never from the old form.
        merged.consent = !legacy && merged.consent === true;
        merged.whatsappUpdates = !legacy && merged.whatsappUpdates === true;
        merged.photoConsent = !legacy && merged.photoConsent === true;
        if (preset && preset.serviceId !== merged.serviceId) {
          merged.serviceId = preset.serviceId;
          merged.packageId = preset.packageId;
          merged.addonIds = [];
          merged.eventType = defaultEventType(catalog.find((s) => s.id === preset.serviceId), config) || merged.eventType;
        } else if (preset?.packageId) merged.packageId = preset.packageId;
        restored = merged;
        restoredStep = (STEPS.find((s) => s.id === saved.step)?.id as StepId) ?? null;
        if (saved.startedAt && Number.isFinite(saved.startedAt)) startedAt.current = saved.startedAt;
      }
    } catch {
      // Unreadable storage: start fresh.
    }
    if (!startedAt.current) startedAt.current = Date.now();
    const fromUrl = new URLSearchParams(window.location.search).get('step');
    let initial: StepId = restoredStep ?? 'service';
    if (fromUrl && STEPS.some((s) => s.id === fromUrl)) initial = fromUrl as StepId;
    else if (!restoredStep && preset) {
      // Came from a service page: the service question is already answered.
      const svc = catalog.find((s) => s.id === preset.serviceId);
      initial = svc?.packages.length && !preset.packageId ? 'package' : svc?.addons.length ? 'addons' : 'event';
    }
    // Reading sessionStorage is only possible after mount, so this effect syncs once from it.
    /* eslint-disable react-hooks/set-state-in-effect */
    setAnswers(restored);
    setStep(clampStep(initial, restored));
    setHydrated(true);
    /* eslint-enable react-hooks/set-state-in-effect */
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Save progress.
  React.useEffect(() => {
    if (!hydrated || sent) return;
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ answers, step, startedAt: startedAt.current }));
    } catch {
      // Storage full or disabled: the flow still works, it just won't survive a refresh.
    }
  }, [answers, step, hydrated, sent]);

  // Browser back/forward moves between steps.
  React.useEffect(() => {
    const onPop = () => {
      const s = new URLSearchParams(window.location.search).get('step');
      if (s && STEPS.some((x) => x.id === s)) {
        moved.current = true;
        setErrors({});
        setFormError(null);
        setStep((prev) => (prev === s ? prev : clampStep(s as StepId, answersRef.current)));
      }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [clampStep]);

  // Move focus to the new step's heading so screen readers and keyboards follow along.
  React.useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    headingRef.current?.focus({ preventScroll: true });
    const top = topRef.current?.getBoundingClientRect().top ?? 0;
    if (top < 0 || top > window.innerHeight * 0.5) topRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [step, sent]);

  const set = <K extends keyof Answers>(key: K, value: Answers[K]) => {
    setAnswers((a) => ({ ...a, [key]: value }));
    if (errors[key as string])
      setErrors((prev) => {
        const rest = { ...prev };
        delete rest[key as string];
        return rest;
      });
  };

  const goTo = (target: StepId, push = true) => {
    moved.current = true;
    setErrors({});
    setFormError(null);
    setAnnounce('');
    setStep(target);
    if (push) {
      const url = new URL(window.location.href);
      url.search = `?step=${target}`;
      window.history.pushState(null, '', url);
    }
  };

  const showErrors = (e: Errors) => {
    setErrors(e);
    const list = Object.values(e);
    setAnnounce(list.length === 1 ? list[0] : `Please fix ${list.length} answers: ${list.join(' ')}`);
    requestAnimationFrame(() => {
      const first = Object.keys(e)[0];
      const el = document.querySelector<HTMLElement>(`[data-field="${first}"] input, [data-field="${first}"] select, [data-field="${first}"] textarea, [data-field="${first}"] button:not([disabled])`);
      el?.focus();
    });
  };

  const next = () => {
    const e = validateStep(current.id, answers, service, config);
    if (Object.keys(e).length) return showErrors(e);
    const n = visible[index + 1];
    if (n) goTo(n.id);
  };
  const back = () => {
    const p = visible[index - 1];
    if (p) goTo(p.id);
  };

  const submit = () => {
    // Re-validate everything before sending.
    for (const s of visible) {
      const e = validateStep(s.id, answers, service, config);
      if (Object.keys(e).length) {
        goTo(s.id);
        setTimeout(() => showErrors(e), 0);
        return;
      }
    }
    setFormError(null);
    startTransition(async () => {
      const res = await submitBookingRequest({
        serviceId: answers.serviceId ?? '',
        packageId: answers.packageId,
        addonIds: answers.addonIds,
        eventType: answers.eventType,
        peopleCount: answers.peopleCount,
        date: answers.date ?? '',
        timeMode: answers.timeMode,
        time: answers.time,
        flexible: answers.flexible,
        locationType: answers.locationType ?? 'ON_LOCATION',
        venue: answers.locationType === 'ON_LOCATION' ? answers.venue : '',
        area: answers.locationType === 'ON_LOCATION' ? answers.area : '',
        name: answers.name,
        phone: answers.phone,
        whatsappSame: answers.whatsappSame,
        whatsapp: answers.whatsappSame ? '' : answers.whatsapp,
        email: answers.email.trim(),
        notes: answers.notes,
        heardFrom: answers.heardFrom,
        consent: answers.consent as true,
        whatsappUpdates: answers.whatsappUpdates,
        photoConsent: answers.photoConsent,
        website: honeypot.current?.value ?? '',
        startedAt: startedAt.current,
      }).catch(() => ({ ok: false as const, error: 'We could not reach the studio. Check your connection and try again.' }));

      if (res.ok) {
        try {
          sessionStorage.removeItem(STORAGE_KEY);
        } catch {}
        moved.current = true;
        setSent({ reference: res.data.reference, date: answers.date });
        window.history.replaceState(null, '', '/book');
        return;
      }
      const fe = 'fieldErrors' in res && res.fieldErrors ? res.fieldErrors : null;
      if (fe && Object.keys(fe).length) {
        if (fe.date) {
          setDateHint(answers.date);
          set('date', null);
        }
        const target = visible.find((s) => Object.keys(fe).some((k) => FIELD_STEP[k] === s.id));
        if (target && target.id !== 'review') {
          goTo(target.id);
          setTimeout(() => {
            setFormError(res.error);
            showErrors(Object.fromEntries(Object.entries(fe).filter(([k]) => FIELD_STEP[k] === target.id)));
          }, 0);
          return;
        }
      }
      setFormError(res.error);
      setAnnounce(res.error);
    });
  };

  // ---------------------------------------------------------------------------

  if (sent) return <Confirmation reference={sent.reference} date={sent.date} config={config} headingRef={headingRef} />;

  const progress = ((index + 1) / visible.length) * 100;

  return (
    <div ref={topRef} className="scroll-mt-24">
      <p className="sr-only" aria-live="assertive" data-announcer>
        {announce}
      </p>

      {/* Progress */}
      <div className="mb-8">
        <div className="flex items-baseline justify-between text-[13px]">
          <span className="text-ink-2">
            Step <span className="tabular font-medium text-ink">{index + 1}</span> of <span className="tabular">{visible.length}</span>
          </span>
          <span className="text-muted">{current.short}</span>
        </div>
        <div className="mt-2 h-[3px] overflow-hidden rounded-full bg-line" role="progressbar" aria-valuemin={1} aria-valuemax={visible.length} aria-valuenow={index + 1} aria-label="Booking request progress">
          <div className="h-full rounded-full bg-accent transition-[width] duration-500 ease-[var(--ease-out-soft)]" style={{ width: `${progress}%` }} />
        </div>
      </div>

      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (current.id === 'review') submit();
          else next();
        }}
      >
        {/* Honeypot: stays mounted for the whole form, hidden from people and assistive tech; bots tend to fill it. */}
        <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
          <label>
            Website
            <input ref={honeypot} type="text" name="website" tabIndex={-1} autoComplete="off" defaultValue="" />
          </label>
        </div>

        <h2 ref={headingRef} tabIndex={-1} className="display text-[1.9rem] leading-tight text-ink outline-none sm:text-[2.3rem]">
          {current.title}
        </h2>

        {formError && (
          <p role="alert" className="mt-4 rounded-xl border border-bad/30 bg-bad-bg px-4 py-3 text-[14px] text-bad">
            {formError}
          </p>
        )}

        <div className={cn('mt-6 min-h-[18rem] transition-opacity', hydrated ? 'opacity-100' : 'opacity-0')}>
          {current.id === 'service' && (
            <ServiceStep
              catalog={catalog}
              value={answers.serviceId}
              error={errors.serviceId}
              onChange={(id) => {
                setAnswers((a) => (a.serviceId === id ? a : { ...a, serviceId: id, packageId: null, addonIds: [], eventType: a.eventType || defaultEventType(catalog.find((s) => s.id === id), config) }));
                setErrors({});
              }}
            />
          )}
          {current.id === 'package' && service && <PackageStep service={service} value={answers.packageId} error={errors.packageId} onChange={(v) => set('packageId', v)} />}
          {current.id === 'addons' && service && (
            <AddonsStep service={service} value={answers.addonIds} onChange={(ids) => set('addonIds', ids)} />
          )}
          {current.id === 'event' && <EventStep answers={answers} config={config} errors={errors} set={set} />}
          {current.id === 'date' && (
            <div data-field="date">
              <DatePicker
                value={answers.date}
                initialMonth={dateHint}
                onChange={(d) => set('date', d)}
                invalid={!!errors.date}
                describedBy="date-help"
                onBecameUnavailable={(d) => {
                  setDateHint(d);
                  set('date', null);
                  showErrors({ date: 'The date you chose is no longer available. Please choose another.' });
                }}
              />
              <p id="date-help" className="mt-3 text-[13px] leading-relaxed text-muted">
                {answers.date ? (
                  <>
                    You chose <span className="font-medium text-ink">{formatDate(answers.date, 'long')}</span>.{' '}
                  </>
                ) : null}
                Availability is live, but a date is only reserved once your booking is confirmed and the advance is received.
              </p>
              <FieldError id="date-error" message={errors.date} />
            </div>
          )}
          {current.id === 'time' && <TimeStep answers={answers} config={config} errors={errors} set={set} />}
          {current.id === 'location' && <LocationStep answers={answers} config={config} errors={errors} set={set} />}
          {current.id === 'contact' && <ContactStep answers={answers} errors={errors} set={set} />}
          {current.id === 'review' && <ReviewStep answers={answers} service={service} config={config} onEdit={(s) => goTo(s)} visible={visible.map((v) => v.id)} />}
        </div>

        {/* Navigation: sticky on phones, inline on larger screens */}
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-bg/95 px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur sm:static sm:z-auto sm:mt-10 sm:border-0 sm:bg-transparent sm:p-0 sm:backdrop-blur-none">
          <div className="mx-auto flex max-w-3xl items-center justify-between gap-3">
            {index > 0 ? (
              <button type="button" onClick={back} className="inline-flex h-12 items-center gap-2 rounded-full px-4 text-[15px] text-ink-2 hover:bg-surface-2 hover:text-ink">
                <ArrowLeft className="h-4 w-4" aria-hidden /> Back
              </button>
            ) : (
              <span />
            )}
            <button
              type="submit"
              disabled={pending || !hydrated}
              className={`glass-btn glass-btn-tint ${glassMotion} inline-flex h-12 min-w-[9.5rem] items-center justify-center gap-2 rounded-full px-7 text-[15px] font-medium disabled:opacity-60 disabled:active:scale-100`}
            >
              {current.id === 'review' ? (
                pending ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Sending…
                  </>
                ) : (
                  'Send request'
                )
              ) : (
                <>
                  Continue <ArrowRight className="h-4 w-4" aria-hidden />
                </>
              )}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

function defaultEventType(service: CatalogService | undefined, config: BookingConfig): string {
  if (!service) return '';
  const cat = service.category.toLowerCase();
  return config.eventTypes.find((t) => t.toLowerCase() === cat || t.toLowerCase().startsWith(cat)) ?? '';
}

// ---------------------------------------------------------------------------
// Form building blocks
// ---------------------------------------------------------------------------

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className="mt-2 text-[13px] font-medium text-bad">
      {message}
    </p>
  );
}

function Field({
  name,
  label,
  hint,
  error,
  optional,
  children,
}: {
  name: string;
  label: string;
  hint?: React.ReactNode;
  error?: string;
  optional?: boolean;
  children: (ids: { id: string; describedBy: string | undefined; invalid: boolean }) => React.ReactNode;
}) {
  const id = `f-${name}`;
  const describedBy = [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(' ') || undefined;
  return (
    <div data-field={name}>
      <label htmlFor={id} className="block text-[14px] font-medium text-ink">
        {label}
        {optional && <span className="ml-1.5 font-normal text-muted">(optional)</span>}
      </label>
      {hint && (
        <p id={`${id}-hint`} className="mt-1 text-[13px] text-muted">
          {hint}
        </p>
      )}
      <div className="mt-2">{children({ id, describedBy, invalid: !!error })}</div>
      <FieldError id={`${id}-error`} message={error} />
    </div>
  );
}

const inputClass = (invalid: boolean) =>
  cn(
    'h-12 w-full rounded-xl border bg-surface px-4 text-[16px] text-ink placeholder:text-muted/70 focus:border-accent-ink focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-0',
    invalid ? 'border-bad' : 'border-line-strong',
  );

/** A card that behaves as a radio or checkbox (native input underneath for keyboard and AT). */
function ChoiceCard({
  type,
  name,
  checked,
  onChange,
  children,
  className,
  describedBy,
}: {
  type: 'radio' | 'checkbox';
  name: string;
  checked: boolean;
  onChange: () => void;
  children: React.ReactNode;
  className?: string;
  describedBy?: string;
}) {
  return (
    <label
      className={cn(
        'relative flex cursor-pointer items-start gap-4 rounded-[var(--radius-card)] border bg-surface p-4 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus sm:p-5',
        checked ? 'border-ink shadow-[0_0_0_1px_var(--ink)]' : 'border-line hover:border-line-strong',
        className,
      )}
    >
      <input type={type} name={name} checked={checked} onChange={onChange} className="sr-only" aria-describedby={describedBy} />
      {children}
      <span
        aria-hidden
        className={cn(
          'ml-auto flex h-6 w-6 shrink-0 items-center justify-center border transition-colors',
          type === 'radio' ? 'rounded-full' : 'rounded-md',
          checked ? 'border-ink bg-ink text-bg' : 'border-line-strong bg-surface',
        )}
      >
        {checked && <Check className="h-3.5 w-3.5" strokeWidth={2.5} />}
      </span>
    </label>
  );
}

// ---------------------------------------------------------------------------
// Steps
// ---------------------------------------------------------------------------

function ServiceStep({ catalog, value, error, onChange }: { catalog: CatalogService[]; value: string | null; error?: string; onChange: (id: string) => void }) {
  return (
    <fieldset data-field="serviceId" aria-describedby={error ? 'service-error' : undefined}>
      <legend className="sr-only">Service</legend>
      <div className="grid gap-3 sm:grid-cols-2">
        {catalog.map((s) => (
          <ChoiceCard key={s.id} type="radio" name="service" checked={value === s.id} onChange={() => onChange(s.id)}>
            {s.imageUrl && (
              <span className="relative h-16 w-14 shrink-0 overflow-hidden rounded-lg bg-surface-2">
                <Image src={s.imageUrl} alt="" fill sizes="56px" className="object-cover" />
              </span>
            )}
            <span className="min-w-0">
              <span className="block text-[16px] font-medium text-ink">{s.title}</span>
              {s.shortDescription && <span className="mt-0.5 line-clamp-2 block text-[13px] leading-snug text-muted">{s.shortDescription}</span>}
              <span className="mt-1.5 block text-[13px] text-accent-ink">{priceLabel(s.priceFrom, s.priceType)}</span>
            </span>
          </ChoiceCard>
        ))}
      </div>
      <FieldError id="service-error" message={error} />
    </fieldset>
  );
}

function PackageStep({ service, value, error, onChange }: { service: CatalogService; value: string | null; error?: string; onChange: (v: string) => void }) {
  return (
    <fieldset data-field="packageId" aria-describedby={error ? 'package-error' : undefined}>
      <legend className="mb-4 text-[15px] text-ink-2">
        Packages for <span className="font-medium text-ink">{service.title}</span>. Not sure? We can help you choose.
      </legend>
      <div className="grid gap-3">
        {service.packages.map((p) => (
          <ChoiceCard key={p.id} type="radio" name="package" checked={value === p.id} onChange={() => onChange(p.id)}>
            <span className="min-w-0">
              <span className="flex flex-wrap items-baseline gap-x-3">
                <span className="text-[16px] font-medium text-ink">{p.name}</span>
                <span className="text-[14px] text-accent-ink">{packagePriceLabel(p)}</span>
              </span>
              {p.description && <span className="mt-1 block text-[13px] leading-snug text-muted">{p.description}</span>}
              {p.inclusions.length > 0 && (
                <ul className="mt-2 space-y-1 text-[13px] text-ink-2">
                  {p.inclusions.slice(0, 6).map((inc) => (
                    <li key={inc} className="flex gap-2">
                      <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent-ink" aria-hidden /> {inc}
                    </li>
                  ))}
                </ul>
              )}
            </span>
          </ChoiceCard>
        ))}
        <ChoiceCard type="radio" name="package" checked={value === UNSURE} onChange={() => onChange(UNSURE)}>
          <span>
            <span className="block text-[16px] font-medium text-ink">Not sure yet</span>
            <span className="mt-0.5 block text-[13px] text-muted">We will suggest the right package when we reply.</span>
          </span>
        </ChoiceCard>
      </div>
      <FieldError id="package-error" message={error} />
    </fieldset>
  );
}

function AddonsStep({ service, value, onChange }: { service: CatalogService; value: string[]; onChange: (ids: string[]) => void }) {
  return (
    <fieldset>
      <legend className="mb-4 text-[15px] text-ink-2">Optional extras. Choose any, or continue without.</legend>
      <div className="grid gap-3 sm:grid-cols-2">
        {service.addons.map((a) => {
          const on = value.includes(a.id);
          return (
            <ChoiceCard key={a.id} type="checkbox" name="addons" checked={on} onChange={() => onChange(on ? value.filter((x) => x !== a.id) : [...value, a.id])}>
              <span className="min-w-0">
                <span className="block text-[15px] font-medium text-ink">{a.name}</span>
                {a.description && <span className="mt-0.5 block text-[13px] leading-snug text-muted">{a.description}</span>}
                <span className="mt-1 block text-[13px] text-accent-ink">{a.price === null ? 'Price on request' : `+ ${money(a.price)}`}</span>
              </span>
            </ChoiceCard>
          );
        })}
      </div>
    </fieldset>
  );
}

type StepProps = {
  answers: Answers;
  config: BookingConfig;
  errors: Errors;
  set: <K extends keyof Answers>(key: K, value: Answers[K]) => void;
};

function EventStep({ answers, config, errors, set }: StepProps) {
  return (
    <div className="space-y-8">
      <fieldset data-field="eventType" aria-describedby={errors.eventType ? 'eventType-error' : undefined}>
        <legend className="text-[14px] font-medium text-ink">What is the occasion?</legend>
        <div className="mt-3 flex flex-wrap gap-2">
          {config.eventTypes.map((t) => {
            const on = answers.eventType === t;
            return (
              <label
                key={t}
                className={cn(
                  'inline-flex min-h-11 cursor-pointer items-center rounded-full border px-4 text-[14px] transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus',
                  on ? 'border-ink bg-ink text-bg' : 'border-line-strong bg-surface text-ink hover:border-ink',
                )}
              >
                <input type="radio" name="eventType" value={t} checked={on} onChange={() => set('eventType', t)} className="sr-only" />
                {t}
              </label>
            );
          })}
        </div>
        <FieldError id="eventType-error" message={errors.eventType} />
      </fieldset>

      <Field name="peopleCount" label="How many people need makeup?" hint="Including you. Tell us more about the group in your notes later." error={errors.peopleCount}>
        {({ id, describedBy, invalid }) => (
          <div className="inline-flex items-center rounded-full border border-line-strong bg-surface">
            <button
              type="button"
              onClick={() => set('peopleCount', Math.max(1, answers.peopleCount - 1))}
              disabled={answers.peopleCount <= 1}
              className="flex h-12 w-12 items-center justify-center rounded-full text-ink hover:bg-surface-2 disabled:opacity-30"
              aria-label="One fewer person"
            >
              <Minus className="h-4 w-4" />
            </button>
            <input
              id={id}
              type="number"
              inputMode="numeric"
              min={1}
              max={MAX_PEOPLE}
              value={answers.peopleCount}
              onChange={(e) => set('peopleCount', Math.round(Number(e.target.value) || 0))}
              aria-describedby={describedBy}
              aria-invalid={invalid}
              className="tabular h-12 w-16 border-0 bg-transparent text-center text-[18px] font-medium text-ink [appearance:textfield] focus:outline-none [&::-webkit-inner-spin-button]:appearance-none"
            />
            <button
              type="button"
              onClick={() => set('peopleCount', Math.min(MAX_PEOPLE, answers.peopleCount + 1))}
              disabled={answers.peopleCount >= MAX_PEOPLE}
              className="flex h-12 w-12 items-center justify-center rounded-full text-ink hover:bg-surface-2 disabled:opacity-30"
              aria-label="One more person"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
        )}
      </Field>
    </div>
  );
}

function TimeStep({ answers, config, errors, set }: StepProps) {
  const slots = timeSlots(config.earliestStart, config.latestStart);
  return (
    <div className="space-y-7">
      <fieldset>
        <legend className="text-[14px] font-medium text-ink">Is this when you need to be ready, or when we should start?</legend>
        <div className="mt-3 inline-flex rounded-full border border-line-strong bg-surface p-1">
          {(
            [
              ['READY_BY', 'Ready by'],
              ['START_AT', 'Start at'],
            ] as const
          ).map(([v, label]) => (
            <label
              key={v}
              className={cn(
                'inline-flex h-10 cursor-pointer items-center rounded-full px-5 text-[14px] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-focus',
                answers.timeMode === v ? 'bg-ink text-bg' : 'text-ink-2 hover:text-ink',
              )}
            >
              <input type="radio" name="timeMode" value={v} checked={answers.timeMode === v} onChange={() => set('timeMode', v)} className="sr-only" />
              {label}
            </label>
          ))}
        </div>
      </fieldset>

      <Field
        name="time"
        label={answers.timeMode === 'READY_BY' ? 'Ready by' : 'Start at'}
        hint={`Appointments run between ${formatTime(config.earliestStart)} and ${formatTime(config.latestStart)}. Bridal looks usually take 2 to 3 hours.`}
        error={errors.time}
      >
        {({ id, describedBy, invalid }) => (
          <select id={id} value={answers.time} onChange={(e) => set('time', e.target.value)} aria-describedby={describedBy} aria-invalid={invalid} className={cn(inputClass(invalid), 'max-w-xs')}>
            <option value="">Choose a time</option>
            {slots.map((t) => (
              <option key={t} value={t}>
                {formatTime(t)}
              </option>
            ))}
          </select>
        )}
      </Field>

      <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[15px] text-ink">
        <input type="checkbox" checked={answers.flexible} onChange={(e) => set('flexible', e.target.checked)} className="h-5 w-5 accent-[var(--ink)]" />
        My timing is flexible
      </label>
    </div>
  );
}

function LocationStep({ answers, config, errors, set }: StepProps) {
  // Without a studio address there is only one answer, so don't ask the question.
  React.useEffect(() => {
    if (!config.hasStudio && answers.locationType !== 'ON_LOCATION') set('locationType', 'ON_LOCATION');
  }, [config.hasStudio, answers.locationType, set]);

  const areas = config.serviceAreas.filter(Boolean);
  return (
    <div className="space-y-7">
      {config.hasStudio && (
        <fieldset data-field="locationType" aria-describedby={errors.locationType ? 'locationType-error' : undefined}>
          <legend className="sr-only">Location</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <ChoiceCard type="radio" name="locationType" checked={answers.locationType === 'STUDIO'} onChange={() => set('locationType', 'STUDIO')}>
              <span>
                <span className="block text-[16px] font-medium text-ink">At the studio</span>
                {config.studioArea && <span className="mt-0.5 block text-[13px] text-muted">{config.studioArea}</span>}
              </span>
            </ChoiceCard>
            <ChoiceCard type="radio" name="locationType" checked={answers.locationType === 'ON_LOCATION'} onChange={() => set('locationType', 'ON_LOCATION')}>
              <span>
                <span className="block text-[16px] font-medium text-ink">At my venue or home</span>
                <span className="mt-0.5 block text-[13px] text-muted">We come to you. Travel is quoted separately.</span>
              </span>
            </ChoiceCard>
          </div>
          <FieldError id="locationType-error" message={errors.locationType} />
        </fieldset>
      )}

      {answers.locationType === 'ON_LOCATION' && (
        <>
          <Field name="area" label="Area and city" hint={areas.length ? `We regularly work in ${areas.join(', ')}.` : undefined} error={errors.area}>
            {({ id, describedBy, invalid }) => (
              <input id={id} value={answers.area} onChange={(e) => set('area', e.target.value)} autoComplete="address-level2" maxLength={120} placeholder="e.g. Bandra, Mumbai" aria-describedby={describedBy} aria-invalid={invalid} className={inputClass(invalid)} />
            )}
          </Field>
          <Field name="venue" label="Venue or address" optional error={errors.venue}>
            {({ id, describedBy, invalid }) => (
              <input id={id} value={answers.venue} onChange={(e) => set('venue', e.target.value)} maxLength={200} placeholder="Hotel, banquet hall or home" aria-describedby={describedBy} aria-invalid={invalid} className={inputClass(invalid)} />
            )}
          </Field>
        </>
      )}
    </div>
  );
}

function ContactStep({ answers, errors, set }: Omit<StepProps, 'config'>) {
  return (
    <div className="space-y-6">
      <Field name="name" label="Your name" error={errors.name}>
        {({ id, describedBy, invalid }) => (
          <input id={id} value={answers.name} onChange={(e) => set('name', e.target.value)} autoComplete="name" maxLength={120} aria-describedby={describedBy} aria-invalid={invalid} className={inputClass(invalid)} />
        )}
      </Field>
      <Field name="phone" label="Mobile number" error={errors.phone}>
        {({ id, describedBy, invalid }) => (
          <input id={id} type="tel" inputMode="tel" value={answers.phone} onChange={(e) => set('phone', e.target.value)} autoComplete="tel" maxLength={20} placeholder="98xxxxxxxx" aria-describedby={describedBy} aria-invalid={invalid} className={inputClass(invalid)} />
        )}
      </Field>
      <div className="space-y-3">
        <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[15px] text-ink">
          <input type="checkbox" checked={answers.whatsappSame} onChange={(e) => set('whatsappSame', e.target.checked)} className="h-5 w-5 accent-[var(--ink)]" />
          This number is on WhatsApp
        </label>
        {!answers.whatsappSame && (
          <Field name="whatsapp" label="WhatsApp number" optional error={errors.whatsapp}>
            {({ id, describedBy, invalid }) => (
              <input id={id} type="tel" inputMode="tel" value={answers.whatsapp} onChange={(e) => set('whatsapp', e.target.value)} maxLength={20} aria-describedby={describedBy} aria-invalid={invalid} className={inputClass(invalid)} />
            )}
          </Field>
        )}
      </div>
      <Field name="email" label="Email" optional error={errors.email}>
        {({ id, describedBy, invalid }) => (
          <input id={id} type="email" inputMode="email" value={answers.email} onChange={(e) => set('email', e.target.value)} autoComplete="email" maxLength={200} aria-describedby={describedBy} aria-invalid={invalid} className={inputClass(invalid)} />
        )}
      </Field>
      <Field name="heardFrom" label="How did you hear about us?" optional error={errors.heardFrom}>
        {({ id, describedBy, invalid }) => (
          <select id={id} value={answers.heardFrom} onChange={(e) => set('heardFrom', e.target.value)} aria-describedby={describedBy} className={cn(inputClass(invalid), 'max-w-sm')}>
            <option value="">Choose one</option>
            {HEARD_FROM_OPTIONS.map((h) => (
              <option key={h} value={h}>
                {h}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field name="notes" label="Anything else we should know?" optional hint="Skin concerns, allergies, the look you have in mind, or the timings of other events." error={errors.notes}>
        {({ id, describedBy, invalid }) => (
          <textarea id={id} value={answers.notes} onChange={(e) => set('notes', e.target.value)} rows={4} maxLength={2000} aria-describedby={describedBy} aria-invalid={invalid} className={cn(inputClass(invalid), 'h-auto py-3 leading-relaxed')} />
        )}
      </Field>

      <fieldset className="space-y-1 border-t border-line pt-6">
        <legend className="sr-only">Agreement and choices</legend>
        <div data-field="consent">
          <label className="flex cursor-pointer items-start gap-3 py-2 text-[15px] leading-snug text-ink">
            <input
              type="checkbox"
              checked={answers.consent}
              onChange={(e) => set('consent', e.target.checked)}
              aria-describedby={errors.consent ? 'consent-error' : undefined}
              aria-invalid={!!errors.consent}
              className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--ink)]"
            />
            <span>
              I have read the{' '}
              <Link href="/policies" target="_blank" className="text-accent-ink underline underline-offset-2">
                booking &amp; cancellation policy
              </Link>{' '}
              and{' '}
              <Link href="/terms" target="_blank" className="text-accent-ink underline underline-offset-2">
                terms
              </Link>
              , and agree to be contacted about this request (
              <Link href="/privacy" target="_blank" className="text-accent-ink underline underline-offset-2">
                privacy notice
              </Link>
              ).
            </span>
          </label>
          <FieldError id="consent-error" message={errors.consent} />
        </div>
        <label data-field="whatsappUpdates" className="flex cursor-pointer items-start gap-3 py-2 text-[15px] leading-snug text-ink">
          <input type="checkbox" checked={answers.whatsappUpdates} onChange={(e) => set('whatsappUpdates', e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--ink)]" />
          <span>
            Send me updates about my booking on WhatsApp <span className="text-muted">(optional)</span>
            <span className="mt-0.5 block text-[13px] text-muted">Confirmations, reminders and receipts. Reply STOP at any time.</span>
          </span>
        </label>
        <label data-field="photoConsent" className="flex cursor-pointer items-start gap-3 py-2 text-[15px] leading-snug text-ink">
          <input type="checkbox" checked={answers.photoConsent} onChange={(e) => set('photoConsent', e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--ink)]" />
          <span>
            You may share photos of my look on your website and social media <span className="text-muted">(optional)</span>
            <span className="mt-0.5 block text-[13px] text-muted">Saying no changes nothing about your booking. You can change your mind later.</span>
          </span>
        </label>
      </fieldset>
    </div>
  );
}

function ReviewStep({
  answers,
  service,
  config,
  onEdit,
  visible,
}: {
  answers: Answers;
  service: CatalogService | undefined;
  config: BookingConfig;
  onEdit: (s: StepId) => void;
  visible: StepId[];
}) {
  const pkg = service?.packages.find((p) => p.id === answers.packageId);
  const addons = service?.addons.filter((a) => answers.addonIds.includes(a.id)) ?? [];
  const estimate = computeEstimate(service, answers);

  const rows: { step: StepId; label: string; value: React.ReactNode }[] = [
    { step: 'service', label: 'Service', value: service?.title },
    ...(visible.includes('package') ? [{ step: 'package' as StepId, label: 'Package', value: pkg ? pkg.name : 'Not sure yet' }] : []),
    ...(visible.includes('addons') ? [{ step: 'addons' as StepId, label: 'Add-ons', value: addons.length ? addons.map((a) => a.name).join(', ') : 'None' }] : []),
    { step: 'event', label: 'Occasion', value: `${answers.eventType} · ${answers.peopleCount} ${answers.peopleCount === 1 ? 'person' : 'people'}` },
    { step: 'date', label: 'Date', value: answers.date ? formatDate(answers.date, 'long') : '' },
    { step: 'time', label: 'Time', value: timeLabel(answers) },
    {
      step: 'location',
      label: 'Location',
      value: answers.locationType === 'STUDIO' ? `At the studio${config.studioArea ? `, ${config.studioArea}` : ''}` : [answers.venue, answers.area].filter(Boolean).join(', '),
    },
    {
      step: 'contact',
      label: 'Contact',
      value: (
        <>
          {answers.name}
          <br />
          {answers.phone}
          {!answers.whatsappSame && answers.whatsapp ? ` · WhatsApp ${answers.whatsapp}` : answers.whatsappSame ? ' (WhatsApp)' : ''}
          {answers.email && (
            <>
              <br />
              {answers.email}
            </>
          )}
        </>
      ),
    },
    ...(answers.notes.trim() ? [{ step: 'contact' as StepId, label: 'Notes', value: <span className="whitespace-pre-line">{answers.notes.trim()}</span> }] : []),
    {
      step: 'contact',
      label: 'Your choices',
      value: (
        <>
          WhatsApp updates: {answers.whatsappUpdates ? 'yes' : 'no'}
          <br />
          Photos may be shared: {answers.photoConsent ? 'yes' : 'no'}
        </>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <dl className="divide-y divide-line rounded-[var(--radius-card)] border border-line bg-surface">
        {rows.map((r, i) => (
          <div key={`${r.label}-${i}`} className="grid grid-cols-[6.5rem_1fr_auto] items-start gap-3 px-4 py-3.5 sm:grid-cols-[9rem_1fr_auto] sm:px-5">
            <dt className="text-[13px] text-muted">{r.label}</dt>
            <dd className="min-w-0 text-[15px] break-words text-ink">{r.value}</dd>
            <button type="button" onClick={() => onEdit(r.step)} className="-my-1 rounded-full px-2 py-1 text-[13px] text-accent-ink underline-offset-2 hover:underline" aria-label={`Edit ${r.label.toLowerCase()}`}>
              Edit
            </button>
          </div>
        ))}
      </dl>

      {estimate && (
        <div className="rounded-[var(--radius-card)] bg-accent-soft/60 px-5 py-4">
          <p className="text-[13px] text-ink-2">Estimated from</p>
          <p className="display mt-1 text-[2rem] leading-none text-ink">{money(estimate.amount)}</p>
          <ul className="mt-2 space-y-0.5 text-[13px] text-ink-2">
            {estimate.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
            <li>This is an estimate, not a quote. We will confirm the final price when we reply.</li>
          </ul>
        </div>
      )}

      {config.policyNotes.length > 0 && (
        <section aria-labelledby="good-to-know" className="rounded-[var(--radius-card)] border border-line bg-surface px-5 py-4">
          <h3 id="good-to-know" className="text-[15px] font-medium text-ink">
            Good to know
          </h3>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-[14px] leading-relaxed text-ink-2 marker:text-muted">
            {config.policyNotes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
          <p className="mt-3 text-[14px]">
            <Link href="/policies" target="_blank" className="text-accent-ink underline underline-offset-2">
              Read the full booking &amp; cancellation policy
            </Link>
          </p>
        </section>
      )}

      <p className="border-l-2 border-accent pl-4 text-[14px] leading-relaxed text-ink-2">
        This is a request, not a confirmed booking. Your date is not reserved until {config.studioName} confirms it
        {config.advancePercent > 0 ? ` and the ${config.advancePercent}% advance is received` : ''}. We usually reply within {config.responseTimeHours} hours.
      </p>
    </div>
  );
}

function Confirmation({
  reference,
  date,
  config,
  headingRef,
}: {
  reference: string;
  date: string | null;
  config: BookingConfig;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
}) {
  React.useEffect(() => {
    headingRef.current?.focus();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [headingRef]);
  const wa = config.whatsapp ? whatsappLink(config.whatsapp, `Hello, I have just sent booking request ${reference}${date ? ` for ${formatDate(date, 'long')}` : ''}.`) : null;
  return (
    <section className="animate-fade-up" aria-labelledby="sent-heading">
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-ink text-bg">
        <Check className="h-5 w-5" strokeWidth={2.25} aria-hidden />
      </div>
      <h2 id="sent-heading" ref={headingRef} tabIndex={-1} className="display mt-6 text-[2.2rem] leading-tight text-ink outline-none sm:text-[2.8rem]">
        Thank you. Your request is with us.
      </h2>
      <div className="mt-6 inline-flex flex-col rounded-[var(--radius-card)] border border-line bg-surface px-5 py-4">
        <span className="text-[13px] tracking-[0.14em] text-muted uppercase">Your reference</span>
        <span className="tabular mt-1 text-[1.6rem] font-medium tracking-wide text-ink">{reference}</span>
      </div>

      <h3 className="mt-10 text-[15px] font-medium text-ink">What happens next</h3>
      <ol className="mt-3 space-y-3 text-[15px] leading-relaxed text-ink-2">
        <li className="flex gap-3">
          <span className="tabular text-accent-ink">1.</span>
          <span>We check the details and reply within {config.responseTimeHours} hours, by WhatsApp or phone.</span>
        </li>
        <li className="flex gap-3">
          <span className="tabular text-accent-ink">2.</span>
          <span>We confirm the price, the timings and whether a trial or consultation would help.</span>
        </li>
        <li className="flex gap-3">
          <span className="tabular text-accent-ink">3.</span>
          <span>
            Your date is reserved once you confirm{config.advancePercent > 0 ? ` and the ${config.advancePercent}% advance is received` : ' and we confirm it in writing'}. Until then{date ? ` ${formatDate(date, 'long')}` : ' the date'} is not held.
          </span>
        </li>
      </ol>

      <div className="mt-10 flex flex-wrap gap-3">
        {wa && (
          <a href={wa} target="_blank" rel="noopener noreferrer" className={`glass-btn glass-btn-tint ${glassMotion} inline-flex h-12 items-center rounded-full px-6 text-[15px] font-medium`}>
            Message us on WhatsApp
          </a>
        )}
        <Link href="/portfolio" className={`glass-btn glass-btn-clear ${glassMotion} inline-flex h-12 items-center rounded-full px-6 text-[15px]`}>
          See the portfolio
        </Link>
        <Link href="/" className="inline-flex h-12 items-center rounded-full px-4 text-[15px] text-ink-2 hover:text-ink">
          Back to home
        </Link>
      </div>
    </section>
  );
}
