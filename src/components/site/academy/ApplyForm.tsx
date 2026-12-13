'use client';

import * as React from 'react';
import Link from 'next/link';
import { Check, Loader2 } from 'lucide-react';
import { submitAcademyApplication } from '@/app/(site)/academy/actions';
import { cn } from '@/lib/cn';
import { glassMotion } from '@/components/site/styles';
import { whatsappLink } from '@/lib/format';
import {
  EXPERIENCE_LEVELS,
  LEARNING_GOALS,
  MIN_APPLICANT_AGE,
  MODE_PREFERENCES,
  SCHEDULE_PREFERENCES,
  ageOn,
  seatsLabel,
} from '@/lib/academy';
import { HEARD_FROM_OPTIONS, MIN_FILL_MS, PHONE_HINT, isValidPhone } from '@/components/site/booking/shared';
import { NOT_SURE, type ApplyConfig, type ApplyCourse } from './shared';

type Errors = Record<string, string>;

interface Answers {
  name: string;
  phone: string;
  whatsappSame: boolean;
  whatsapp: string;
  email: string;
  city: string;
  dateOfBirth: string;
  guardianName: string;
  guardianPhone: string;
  guardianConsent: boolean;
  courseId: string;
  batchId: string;
  preferredSchedule: string;
  modePreference: string;
  experience: string;
  goal: string;
  heardFrom: string;
  message: string;
  consent: boolean;
  whatsappUpdates: boolean;
  website: string;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validate(a: Answers, today: string): Errors {
  const e: Errors = {};
  if (a.name.trim().length < 2) e.name = 'Enter your name.';
  if (!isValidPhone(a.phone)) e.phone = PHONE_HINT;
  if (!a.whatsappSame && a.whatsapp.trim() && !isValidPhone(a.whatsapp)) e.whatsapp = PHONE_HINT;
  if (a.email.trim() && !EMAIL.test(a.email.trim())) e.email = 'Enter a valid email address.';
  if (!a.dateOfBirth) e.dateOfBirth = 'Enter your date of birth.';
  else if (a.dateOfBirth >= today || ageOn(a.dateOfBirth, today) > 100) e.dateOfBirth = 'Enter a valid date of birth.';
  else {
    const age = ageOn(a.dateOfBirth, today);
    if (age < MIN_APPLICANT_AGE) e.dateOfBirth = `Applicants must be at least ${MIN_APPLICANT_AGE}. A parent or guardian is welcome to contact us directly.`;
    else if (age < 18) {
      if (a.guardianName.trim().length < 2) e.guardianName = 'Enter the name of a parent or guardian.';
      if (!isValidPhone(a.guardianPhone)) e.guardianPhone = 'Enter a phone number for the parent or guardian.';
      if (!a.guardianConsent) e.guardianConsent = 'A parent or guardian must agree for applicants under 18.';
    }
  }
  if (!a.courseId) e.courseId = 'Choose a course, or “Not sure yet”.';
  if (!a.consent) e.consent = 'Please agree to the privacy notice so we can contact you about your application.';
  return e;
}

export function ApplyForm({
  courses,
  config,
  today,
  preset,
}: {
  courses: ApplyCourse[];
  config: ApplyConfig;
  today: string;
  preset: { courseId: string | null; batchId: string | null };
}) {
  const interestOnly = courses.length === 0;
  const [a, setA] = React.useState<Answers>(() => ({
    name: '',
    phone: '',
    whatsappSame: true,
    whatsapp: '',
    email: '',
    city: '',
    dateOfBirth: '',
    guardianName: '',
    guardianPhone: '',
    guardianConsent: false,
    courseId: interestOnly ? NOT_SURE : (preset.courseId ?? ''),
    batchId: preset.batchId ?? '',
    preferredSchedule: '',
    modePreference: '',
    experience: '',
    goal: '',
    heardFrom: '',
    message: '',
    consent: false,
    whatsappUpdates: false,
    website: '',
  }));
  const [errors, setErrors] = React.useState<Errors>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [announce, setAnnounce] = React.useState('');
  const [pending, startTransition] = React.useTransition();
  const [sent, setSent] = React.useState<string | null>(null);
  const startedAt = React.useRef(0);
  const headingRef = React.useRef<HTMLHeadingElement>(null);

  React.useEffect(() => {
    startedAt.current = Date.now();
  }, []);

  const set = <K extends keyof Answers>(key: K, value: Answers[K]) => {
    setA((prev) => {
      const next = { ...prev, [key]: value };
      if (key === 'courseId') next.batchId = '';
      return next;
    });
    if (errors[key as string]) {
      setErrors((prev) => {
        const rest = { ...prev };
        delete rest[key as string];
        return rest;
      });
    }
  };

  const age = a.dateOfBirth && a.dateOfBirth < today ? ageOn(a.dateOfBirth, today) : null;
  const minor = age !== null && age >= MIN_APPLICANT_AGE && age < 18;
  const course = courses.find((c) => c.id === a.courseId);

  const showErrors = (e: Errors) => {
    setErrors(e);
    const list = Object.values(e);
    setAnnounce(list.length === 1 ? list[0] : `Please fix ${list.length} answers: ${list.join(' ')}`);
    requestAnimationFrame(() => {
      const first = Object.keys(e)[0];
      const el = document.querySelector<HTMLElement>(`[data-field="${first}"] input, [data-field="${first}"] select, [data-field="${first}"] textarea`);
      el?.focus();
      el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    });
  };

  const submit = (ev: React.FormEvent) => {
    ev.preventDefault();
    const e = validate(a, today);
    if (Object.keys(e).length) return showErrors(e);
    setFormError(null);
    // People who fill the form very quickly still get through: wait out the bot timer quietly.
    const wait = Math.max(0, MIN_FILL_MS - (Date.now() - startedAt.current));
    startTransition(async () => {
      if (wait) await new Promise((r) => setTimeout(r, wait));
      const res = await submitAcademyApplication({
        ...a,
        feePolicySeen: !!config.feePolicy && a.consent,
        startedAt: startedAt.current,
      } as Parameters<typeof submitAcademyApplication>[0]).catch(() => ({ ok: false as const, error: 'Could not reach us. Check your connection and try again.' }));
      if (res.ok) {
        setSent(res.data.reference);
        return;
      }
      setFormError(res.error);
      if ('fieldErrors' in res && res.fieldErrors && Object.keys(res.fieldErrors).length) showErrors(res.fieldErrors);
      else setAnnounce(res.error);
    });
  };

  if (sent) return <Confirmation reference={sent} config={config} interestOnly={interestOnly || a.courseId === NOT_SURE} headingRef={headingRef} />;

  return (
    <form onSubmit={submit} noValidate className="space-y-12" aria-describedby={formError ? 'apply-error' : undefined}>
      <p className="sr-only" aria-live="polite">
        {announce}
      </p>

      <Section title="About you" step={1}>
        <Field name="name" label="Full name" error={errors.name}>
          {(p) => <input {...p} type="text" value={a.name} onChange={(e) => set('name', e.target.value)} autoComplete="name" maxLength={120} className={inputClass(p['aria-invalid'])} />}
        </Field>
        <Field name="phone" label="Mobile number" hint="We will call or message you on this number." error={errors.phone}>
          {(p) => <input {...p} type="tel" inputMode="tel" value={a.phone} onChange={(e) => set('phone', e.target.value)} autoComplete="tel" maxLength={20} className={inputClass(p['aria-invalid'])} />}
        </Field>
        <div className="space-y-3">
          <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[15px] text-ink">
            <input type="checkbox" checked={a.whatsappSame} onChange={(e) => set('whatsappSame', e.target.checked)} className="h-5 w-5 accent-[var(--ink)]" />
            This number is on WhatsApp
          </label>
          {!a.whatsappSame && (
            <Field name="whatsapp" label="WhatsApp number" optional error={errors.whatsapp}>
              {(p) => <input {...p} type="tel" inputMode="tel" value={a.whatsapp} onChange={(e) => set('whatsapp', e.target.value)} maxLength={20} className={inputClass(p['aria-invalid'])} />}
            </Field>
          )}
        </div>
        <div className="grid gap-6 sm:grid-cols-2">
          <Field name="email" label="Email" optional error={errors.email}>
            {(p) => <input {...p} type="email" inputMode="email" value={a.email} onChange={(e) => set('email', e.target.value)} autoComplete="email" maxLength={200} className={inputClass(p['aria-invalid'])} />}
          </Field>
          <Field name="city" label="City or area" optional error={errors.city}>
            {(p) => <input {...p} type="text" value={a.city} onChange={(e) => set('city', e.target.value)} autoComplete="address-level2" maxLength={120} className={inputClass(p['aria-invalid'])} />}
          </Field>
        </div>
        <Field name="dateOfBirth" label="Date of birth" hint="Students under 18 need a parent or guardian’s agreement." error={errors.dateOfBirth}>
          {(p) => (
            <input {...p} type="date" value={a.dateOfBirth} max={today} onChange={(e) => set('dateOfBirth', e.target.value)} autoComplete="bday" className={cn(inputClass(p['aria-invalid']), 'max-w-xs')} />
          )}
        </Field>

        {minor && (
          <div className="space-y-6 rounded-[var(--radius-card)] border border-line bg-surface-2/60 p-5 sm:p-6">
            <div>
              <p className="text-[15px] font-medium text-ink">Parent or guardian</p>
              <p className="mt-1 text-[13px] text-muted">You are under 18, so we need a parent or guardian’s name, number and agreement. We will speak with them before you join a batch.</p>
            </div>
            <div className="grid gap-6 sm:grid-cols-2">
              <Field name="guardianName" label="Parent or guardian’s name" error={errors.guardianName}>
                {(p) => <input {...p} type="text" value={a.guardianName} onChange={(e) => set('guardianName', e.target.value)} maxLength={120} className={inputClass(p['aria-invalid'])} />}
              </Field>
              <Field name="guardianPhone" label="Their mobile number" error={errors.guardianPhone}>
                {(p) => <input {...p} type="tel" inputMode="tel" value={a.guardianPhone} onChange={(e) => set('guardianPhone', e.target.value)} maxLength={20} className={inputClass(p['aria-invalid'])} />}
              </Field>
            </div>
            <CheckField
              name="guardianConsent"
              checked={a.guardianConsent}
              onChange={(v) => set('guardianConsent', v)}
              error={errors.guardianConsent}
              label="My parent or guardian knows about this application and agrees to it."
            />
          </div>
        )}
      </Section>

      {!interestOnly && (
        <Section title="Course" step={2}>
          <fieldset data-field="courseId" aria-describedby={errors.courseId ? 'f-courseId-error' : undefined}>
            <legend className="text-[14px] font-medium text-ink">Which course are you interested in?</legend>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {courses.map((c) => (
                <Choice key={c.id} name="course" checked={a.courseId === c.id} onChange={() => set('courseId', c.id)}>
                  <span className="text-[15px] font-medium text-ink">{c.title}</span>
                  <span className="mt-0.5 block text-[13px] text-muted">
                    {c.batches.length ? `${c.batches.length} upcoming batch${c.batches.length === 1 ? '' : 'es'}` : 'Dates to be announced'}
                  </span>
                </Choice>
              ))}
              <Choice name="course" checked={a.courseId === NOT_SURE} onChange={() => set('courseId', NOT_SURE)}>
                <span className="text-[15px] font-medium text-ink">Not sure yet</span>
                <span className="mt-0.5 block text-[13px] text-muted">We will help you choose.</span>
              </Choice>
            </div>
            <FieldError id="f-courseId-error" message={errors.courseId} />
          </fieldset>

          {course && course.batches.length > 0 && (
            <fieldset data-field="batchId">
              <legend className="text-[14px] font-medium text-ink">
                Preferred batch <span className="font-normal text-muted">(optional)</span>
              </legend>
              <div className="mt-3 grid gap-3">
                {course.batches.map((b) => (
                  <Choice key={b.id} name="batch" checked={a.batchId === b.id} onChange={() => set('batchId', b.id)}>
                    {b.label && <span className="block text-[15px] font-medium text-ink">{b.label}</span>}
                    <span className={cn('block text-[14px]', b.label ? 'text-ink-2' : 'font-medium text-ink')}>{b.schedule}</span>
                    <span className={cn('mt-0.5 block text-[13px]', b.seatsLeft > 0 ? 'text-muted' : 'text-warn')}>
                      {b.seatsLeft > 0 ? seatsLabel(b.seatsLeft) : 'Batch full – join the waitlist'}
                    </span>
                  </Choice>
                ))}
                <Choice name="batch" checked={a.batchId === ''} onChange={() => set('batchId', '')}>
                  <span className="text-[15px] font-medium text-ink">Any batch, or a later one</span>
                </Choice>
              </div>
            </fieldset>
          )}
        </Section>
      )}

      <Section title={interestOnly ? 'What you would like to learn' : 'Your preferences'} step={interestOnly ? 2 : 3}>
        <Pills name="preferredSchedule" label="When suits you?" value={a.preferredSchedule} onChange={(v) => set('preferredSchedule', v)} options={SCHEDULE_PREFERENCES} />
        <Pills name="modePreference" label="How would you like to learn?" value={a.modePreference} onChange={(v) => set('modePreference', v)} options={MODE_PREFERENCES} />
        <Pills name="experience" label="Your experience with makeup" value={a.experience} onChange={(v) => set('experience', v)} options={EXPERIENCE_LEVELS} />
        <Pills name="goal" label="What is the course for?" value={a.goal} onChange={(v) => set('goal', v)} options={LEARNING_GOALS} />
        <Field name="heardFrom" label="How did you hear about us?" optional error={errors.heardFrom}>
          {(p) => (
            <select {...p} value={a.heardFrom} onChange={(e) => set('heardFrom', e.target.value)} className={cn(inputClass(p['aria-invalid']), 'max-w-sm')}>
              <option value="">Choose one</option>
              {HEARD_FROM_OPTIONS.map((h) => (
                <option key={h} value={h}>
                  {h}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field name="message" label="Anything you would like us to know?" optional hint="What you hope to learn, questions about the course, or times that do not work for you." error={errors.message}>
          {(p) => <textarea {...p} value={a.message} onChange={(e) => set('message', e.target.value)} rows={4} maxLength={2000} className={cn(inputClass(p['aria-invalid']), 'h-auto py-3 leading-relaxed')} />}
        </Field>
      </Section>

      <fieldset className="space-y-1 border-t border-line pt-8">
        <legend className="sr-only">Agreement and choices</legend>
        {config.feePolicy && (
          <details className="group mb-4 rounded-[var(--radius-card)] border border-line bg-surface px-5 py-4">
            <summary className="cursor-pointer text-[15px] font-medium text-ink marker:text-muted">Fees, payment and refunds</summary>
            <p className="mt-3 text-[14px] leading-relaxed whitespace-pre-line text-ink-2">{config.feePolicy}</p>
          </details>
        )}
        <CheckField
          name="consent"
          checked={a.consent}
          onChange={(v) => set('consent', v)}
          error={errors.consent}
          label={
            <>
              I agree to {config.studioName} keeping these details to contact me about the academy, as described in the{' '}
              <Link href="/privacy" target="_blank" className="text-accent-ink underline underline-offset-2">
                privacy notice
              </Link>
              {config.feePolicy ? ', and I have read the fees, payment and refunds policy above' : ''}.
            </>
          }
        />
        <label className="flex cursor-pointer items-start gap-3 py-2 text-[15px] leading-snug text-ink">
          <input type="checkbox" checked={a.whatsappUpdates} onChange={(e) => set('whatsappUpdates', e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--ink)]" />
          <span>
            Send me academy updates on WhatsApp <span className="text-muted">(optional)</span>
            <span className="mt-0.5 block text-[13px] text-muted">New batches and replies about your application. Reply STOP at any time.</span>
          </span>
        </label>
      </fieldset>

      {/* Bot trap: hidden from people and assistive technology. */}
      <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label>
          Website
          <input type="text" tabIndex={-1} autoComplete="off" value={a.website} onChange={(e) => set('website', e.target.value)} />
        </label>
      </div>

      <div className="space-y-4">
        {formError && (
          <p id="apply-error" role="alert" className="rounded-xl border border-bad/25 bg-bad-bg px-4 py-3 text-[14px] text-bad">
            {formError}
          </p>
        )}
        <button
          type="submit"
          disabled={pending}
          className={`glass-btn glass-btn-tint ${glassMotion} inline-flex h-12 w-full items-center justify-center gap-2 rounded-full px-8 text-[15px] font-medium disabled:opacity-70 disabled:active:scale-100 sm:w-auto`}
        >
          {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          {interestOnly ? 'Register my interest' : 'Send my application'}
        </button>
        <p className="text-[13px] text-muted">Sending this does not reserve a seat. We will talk with you first.</p>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Building blocks
// ---------------------------------------------------------------------------

const inputClass = (invalid?: boolean) =>
  cn(
    'h-12 w-full rounded-xl border bg-surface px-4 text-[16px] text-ink placeholder:text-muted/70 focus:border-accent-ink focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-0',
    invalid ? 'border-bad' : 'border-line-strong',
  );

function Section({ title, step, children }: { title: string; step: number; children: React.ReactNode }) {
  return (
    <section aria-labelledby={`apply-s${step}`} className="space-y-6">
      <h2 id={`apply-s${step}`} className="flex items-baseline gap-3 border-b border-line pb-3 text-ink">
        <span className="tabular text-[13px] text-accent-ink">{String(step).padStart(2, '0')}</span>
        <span className="display text-[1.6rem] leading-tight sm:text-[1.8rem]">{title}</span>
      </h2>
      {children}
    </section>
  );
}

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
  children: (p: { id: string; name: string; 'aria-describedby': string | undefined; 'aria-invalid': boolean | undefined }) => React.ReactNode;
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
      <div className="mt-2">{children({ id, name, 'aria-describedby': describedBy, 'aria-invalid': error ? true : undefined })}</div>
      <FieldError id={`${id}-error`} message={error} />
    </div>
  );
}

function CheckField({ name, checked, onChange, error, label }: { name: string; checked: boolean; onChange: (v: boolean) => void; error?: string; label: React.ReactNode }) {
  return (
    <div data-field={name}>
      <label className="flex cursor-pointer items-start gap-3 py-2 text-[15px] leading-snug text-ink">
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          aria-describedby={error ? `f-${name}-error` : undefined}
          aria-invalid={error ? true : undefined}
          className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--ink)]"
        />
        <span>{label}</span>
      </label>
      <FieldError id={`f-${name}-error`} message={error} />
    </div>
  );
}

/** A card that behaves as a radio (native input underneath for keyboard and assistive tech). */
function Choice({ name, checked, onChange, children }: { name: string; checked: boolean; onChange: () => void; children: React.ReactNode }) {
  return (
    <label
      className={cn(
        'relative flex cursor-pointer items-start gap-4 rounded-[var(--radius-card)] border bg-surface p-4 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus',
        checked ? 'border-ink shadow-[0_0_0_1px_var(--ink)]' : 'border-line hover:border-line-strong',
      )}
    >
      <input type="radio" name={name} checked={checked} onChange={onChange} className="sr-only" />
      <span className="min-w-0 flex-1">{children}</span>
      <span aria-hidden className={cn('flex h-6 w-6 shrink-0 items-center justify-center rounded-full border', checked ? 'border-ink bg-ink text-bg' : 'border-line-strong bg-surface')}>
        {checked && <Check className="h-3.5 w-3.5" strokeWidth={2.5} />}
      </span>
    </label>
  );
}

function Pills({ name, label, value, onChange, options }: { name: string; label: string; value: string; onChange: (v: string) => void; options: Record<string, string> }) {
  return (
    <fieldset data-field={name}>
      <legend className="text-[14px] font-medium text-ink">
        {label} <span className="font-normal text-muted">(optional)</span>
      </legend>
      <div className="mt-3 flex flex-wrap gap-2">
        {Object.entries(options).map(([k, text]) => (
          <label
            key={k}
            className={cn(
              'inline-flex min-h-11 cursor-pointer items-center rounded-full border px-4 text-[15px] transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus',
              value === k ? 'border-ink bg-ink text-bg' : 'border-line-strong bg-surface text-ink hover:border-ink',
            )}
          >
            <input type="radio" name={name} value={k} checked={value === k} onChange={() => onChange(k)} onClick={() => value === k && onChange('')} className="sr-only" />
            {text}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Confirmation({
  reference,
  config,
  interestOnly,
  headingRef,
}: {
  reference: string;
  config: ApplyConfig;
  interestOnly: boolean;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
}) {
  React.useEffect(() => {
    headingRef.current?.focus();
    headingRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [headingRef]);
  const wa = config.whatsapp ? whatsappLink(config.whatsapp, `Hello, I have just sent academy application ${reference}.`) : null;
  return (
    <section className="animate-fade-up" aria-labelledby="sent-heading">
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-ink text-bg">
        <Check className="h-5 w-5" strokeWidth={2.25} aria-hidden />
      </div>
      <h2 id="sent-heading" ref={headingRef} tabIndex={-1} className="display mt-6 text-[2.2rem] leading-tight text-ink outline-none sm:text-[2.6rem]">
        Thank you. {interestOnly ? 'We have your details.' : 'Your application is with us.'}
      </h2>
      <div className="mt-6 inline-flex flex-col rounded-[var(--radius-card)] border border-line bg-surface px-5 py-4">
        <span className="text-[13px] tracking-[0.14em] text-muted uppercase">Your reference</span>
        <span className="tabular mt-1 text-[1.6rem] font-medium tracking-wide text-ink">{reference}</span>
      </div>

      <h3 className="mt-10 text-[15px] font-medium text-ink">What happens next</h3>
      <ol className="mt-3 space-y-3 text-[15px] leading-relaxed text-ink-2">
        <li className="flex gap-3">
          <span className="tabular text-accent-ink">1.</span>
          <span>
            {interestOnly
              ? 'We will contact you when batches open, by WhatsApp or phone.'
              : `We will contact you within ${config.responseTimeHours} hours, by WhatsApp or phone, to talk through the course.`}
          </span>
        </li>
        <li className="flex gap-3">
          <span className="tabular text-accent-ink">2.</span>
          <span>We will answer your questions and confirm the batch, timings and fee with you.</span>
        </li>
        <li className="flex gap-3">
          <span className="tabular text-accent-ink">3.</span>
          <span>Your seat is confirmed only when we enrol you. An application on its own does not reserve a seat.</span>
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
      </div>
    </section>
  );
}
