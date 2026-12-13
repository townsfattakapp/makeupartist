'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { cn } from '@/lib/cn';
import type { ActionResult } from '@/lib/action-result';
import { buttonClass, type ButtonSize, type ButtonVariant } from './primitives';
import { useToast } from './toast';

// ---------------------------------------------------------------------------
// useAction: call a Server Action, surface errors, toast, refresh server data.
// ---------------------------------------------------------------------------

export function useAction<I, O>(
  action: (input: I) => Promise<ActionResult<O>>,
  opts: { success?: string | ((data: O) => string | undefined); onSuccess?: (data: O) => void; refresh?: boolean } = {},
) {
  const router = useRouter();
  const toast = useToast();
  const [pending, startTransition] = React.useTransition();
  const [error, setError] = React.useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>({});
  // Latest options for the async callback, updated after each render (not during it).
  const optsRef = React.useRef(opts);
  React.useEffect(() => {
    optsRef.current = opts;
  });

  const run = React.useCallback(
    (input: I) =>
      new Promise<ActionResult<O>>((resolve) => {
        startTransition(async () => {
          let res: ActionResult<O>;
          try {
            res = await action(input);
          } catch {
            res = { ok: false, error: 'Could not reach the server. Check your connection and try again.' };
          }
          if (res.ok) {
            setError(null);
            setFieldErrors({});
            const msg = typeof optsRef.current.success === 'function' ? optsRef.current.success(res.data) : optsRef.current.success;
            if (msg) toast.success(msg);
            if (optsRef.current.refresh !== false) router.refresh();
            optsRef.current.onSuccess?.(res.data);
          } else {
            setError(res.error);
            setFieldErrors(res.fieldErrors ?? {});
            toast.error(res.error);
          }
          resolve(res);
        });
      }),
    [action, router, toast],
  );

  return { run, pending, error, fieldErrors, setFieldErrors };
}

/** Collect a form's values into a plain object; repeated `name[]` fields become arrays. */
export function formValues(form: HTMLFormElement): Record<string, unknown> {
  const fd = new FormData(form);
  const out: Record<string, unknown> = {};
  for (const [key, value] of fd.entries()) {
    if (value instanceof File) {
      out[key] = value;
      continue;
    }
    if (key.endsWith('[]')) {
      const k = key.slice(0, -2);
      (out[k] = (out[k] as unknown[]) ?? []);
      (out[k] as unknown[]).push(value);
    } else out[key] = value;
  }
  // Unchecked checkboxes are absent from FormData; report them as false.
  form.querySelectorAll<HTMLInputElement>('input[type=checkbox][name]:not([name$="[]"])').forEach((el) => {
    if (!(el.name in out)) out[el.name] = false;
  });
  form.querySelectorAll<HTMLInputElement>('input[type=checkbox][name$="[]"]').forEach((el) => {
    const k = el.name.slice(0, -2);
    if (!(k in out)) out[k] = [];
  });
  return out;
}

// ---------------------------------------------------------------------------
// Fields
// ---------------------------------------------------------------------------

const control =
  'w-full rounded-lg border border-line bg-surface px-3 text-sm text-ink placeholder:text-muted/70 transition-colors hover:border-line-strong focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/10 disabled:opacity-60 aria-[invalid=true]:border-bad';

export function Field({
  label,
  name,
  error,
  hint,
  required,
  children,
  className,
}: {
  label: string;
  name?: string;
  error?: string;
  hint?: React.ReactNode;
  required?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('min-w-0', className)}>
      <label htmlFor={name} className="mb-1.5 block text-[13px] font-medium text-ink-2">
        {label}
        {required && <span className="ml-0.5 text-bad" aria-hidden>*</span>}
      </label>
      {children}
      {error ? (
        <p className="mt-1 text-[13px] text-bad" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="mt-1 text-[13px] text-muted">{hint}</p>
      ) : null}
    </div>
  );
}

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }>(
  function Input({ className, invalid, ...props }, ref) {
    return <input ref={ref} id={props.id ?? props.name} aria-invalid={invalid || undefined} className={cn(control, 'h-10', className)} {...props} />;
  },
);

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean }>(
  function Textarea({ className, invalid, rows = 3, ...props }, ref) {
    return <textarea ref={ref} rows={rows} id={props.id ?? props.name} aria-invalid={invalid || undefined} className={cn(control, 'py-2 leading-relaxed', className)} {...props} />;
  },
);

export const Select = React.forwardRef<
  HTMLSelectElement,
  React.SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean; options?: { value: string; label: string }[]; placeholder?: string }
>(function Select({ className, invalid, options, placeholder, children, ...props }, ref) {
  return (
    <select ref={ref} id={props.id ?? props.name} aria-invalid={invalid || undefined} className={cn(control, 'h-10 pr-8', className)} {...props}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options?.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
      {children}
    </select>
  );
});

export function MoneyInput(props: React.InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }) {
  return (
    <div className="relative">
      <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-muted">₹</span>
      <Input inputMode="decimal" autoComplete="off" {...props} className={cn('tabular pl-7', props.className)} />
    </div>
  );
}

export function Checkbox({ label, description, className, ...props }: React.InputHTMLAttributes<HTMLInputElement> & { label: React.ReactNode; description?: React.ReactNode }) {
  return (
    <label className={cn('flex cursor-pointer items-start gap-2.5 text-sm text-ink', className)}>
      <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 rounded border-line-strong accent-[var(--ink)]" {...props} />
      <span>
        {label}
        {description && <span className="block text-[13px] text-muted">{description}</span>}
      </span>
    </label>
  );
}

export function Button({
  variant = 'secondary',
  size = 'md',
  className,
  pending,
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: ButtonSize; pending?: boolean }) {
  return (
    <button className={buttonClass(variant, size, className)} disabled={pending || props.disabled} aria-busy={pending || undefined} {...props}>
      {pending && <Spinner />}
      {children}
    </button>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <span className={cn('inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-r-transparent', className)} aria-hidden />;
}

export function FormError({ error }: { error?: string | null }) {
  if (!error) return null;
  return (
    <div className="rounded-lg bg-bad-bg px-3 py-2 text-sm text-bad" role="alert">
      {error}
    </div>
  );
}

/** Small segmented control for 2–5 options. */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  name,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
  name?: string;
}) {
  return (
    <div className="inline-flex rounded-lg border border-line bg-surface-2 p-0.5" role="radiogroup">
      {name && <input type="hidden" name={name} value={value} />}
      {options.map((o) => (
        <button
          type="button"
          key={o.value}
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            'rounded-md px-3 py-1.5 text-[13px] transition-colors',
            value === o.value ? 'bg-surface font-medium text-ink shadow-sm' : 'text-muted hover:text-ink',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
