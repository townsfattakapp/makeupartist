'use client';

import * as React from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/cn';
import { Button, Field, Textarea, useAction, FormError } from './forms';
import type { ActionResult } from '@/lib/action-result';
import type { ButtonVariant } from './primitives';

/**
 * Modal dialog. Centered on desktop, a bottom sheet on phones.
 * Focus moves into the dialog and Escape closes it.
 */
const subscribeNever = () => () => {};

export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  size?: 'sm' | 'md' | 'lg';
}) {
  const panelRef = React.useRef<HTMLDivElement>(null);
  // False during server rendering and hydration, true in the browser: the portal needs document.body.
  const mounted = React.useSyncExternalStore(subscribeNever, () => true, () => false);
  // Callers pass inline onClose functions; keep the latest in a ref so a parent re-render
  // while the dialog is open does not re-run the focus effect and steal focus.
  const onCloseRef = React.useRef(onClose);
  React.useEffect(() => {
    onCloseRef.current = onClose;
  });

  React.useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    const t = setTimeout(() => {
      // Someone already clicked or tabbed into the dialog: moving focus now would send what they type elsewhere.
      if (panelRef.current?.contains(document.activeElement)) return;
      const first = panelRef.current?.querySelector<HTMLElement>('input:not([type=hidden]),select,textarea,button[data-autofocus]');
      (first ?? panelRef.current)?.focus();
    }, 20);
    return () => {
      clearTimeout(t);
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
      prev?.focus?.();
    };
  }, [open]);

  if (!open || !mounted) return null;
  // Inside the admin shell (not straight on <body>) so the dialog follows its dark theme.
  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-end justify-center sm:items-center sm:p-6" role="presentation">
      <div className="absolute inset-0 bg-black/35 backdrop-blur-[1px]" onClick={onClose} aria-hidden />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className={cn(
          'animate-fade-up relative flex max-h-[92dvh] w-full flex-col rounded-t-2xl border border-line bg-surface shadow-2xl outline-none sm:rounded-2xl',
          size === 'sm' && 'sm:max-w-md',
          size === 'md' && 'sm:max-w-xl',
          size === 'lg' && 'sm:max-w-3xl',
        )}
      >
        <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-ink">{title}</h2>
            {description && <p className="mt-0.5 text-[13px] text-muted">{description}</p>}
          </div>
          <button type="button" onClick={onClose} className="-mr-1 rounded-md p-1 text-muted hover:bg-surface-2 hover:text-ink" aria-label="Close">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex flex-col-reverse gap-2 border-t border-line px-5 py-3 sm:flex-row sm:justify-end">{footer}</div>}
      </div>
    </div>,
    document.getElementById('admin-shell') ?? document.body,
  );
}

/** A button that asks for confirmation (and optionally a reason) before running an action. */
export function ConfirmAction<O>({
  label,
  title,
  description,
  confirmLabel = 'Confirm',
  variant = 'secondary',
  confirmVariant = 'primary',
  size = 'md',
  action,
  reason,
  success,
  onDone,
  className,
}: {
  label: React.ReactNode;
  title: string;
  description?: React.ReactNode;
  confirmLabel?: string;
  variant?: ButtonVariant;
  confirmVariant?: ButtonVariant;
  size?: 'sm' | 'md';
  action: (input: { reason?: string }) => Promise<ActionResult<O>>;
  reason?: { label: string; required?: boolean; placeholder?: string };
  success?: string;
  onDone?: (data: O) => void;
  className?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const [text, setText] = React.useState('');
  const { run, pending, error } = useAction(action, {
    success,
    onSuccess: (d) => {
      setOpen(false);
      setText('');
      onDone?.(d);
    },
  });
  return (
    <>
      <Button type="button" variant={variant} size={size} className={className} onClick={() => setOpen(true)}>
        {label}
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={title}
        description={description}
        size="sm"
        footer={
          <>
            <Button type="button" onClick={() => setOpen(false)}>
              Keep as is
            </Button>
            <Button
              type="button"
              variant={confirmVariant}
              pending={pending}
              disabled={!!reason?.required && !text.trim()}
              onClick={() => run({ reason: text.trim() || undefined })}
            >
              {confirmLabel}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {reason && (
            <Field label={reason.label} name="confirm-reason" required={reason.required}>
              <Textarea name="confirm-reason" value={text} onChange={(e) => setText(e.target.value)} placeholder={reason.placeholder} rows={3} />
            </Field>
          )}
          <FormError error={error} />
          {!reason && !error && <p className="text-sm text-ink-2">This cannot be undone from this screen.</p>}
        </div>
      </Dialog>
    </>
  );
}

/**
 * "More" menu for secondary actions. Items stay mounted while the menu is closed so that
 * dialogs opened from inside it (ConfirmAction, etc.) keep their state.
 */
export function Menu({ label = 'Actions', children, align = 'right' }: { label?: React.ReactNode; children: React.ReactNode; align?: 'left' | 'right' }) {
  const [open, setOpen] = React.useState(false);
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <Button type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {label}
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
          <path d="m6 9 6 6 6-6" />
        </svg>
      </Button>
      <div
        role="menu"
        hidden={!open}
        onClick={(e) => {
          // Close after choosing an item; dialogs it opens are portalled and stay open.
          if ((e.target as HTMLElement).closest('button,a')) setOpen(false);
        }}
        className={cn(
          'absolute z-50 mt-1 min-w-52 rounded-xl border border-line bg-surface p-1 shadow-xl shadow-black/10',
          align === 'right' ? 'right-0' : 'left-0',
        )}
      >
        {children}
      </div>
    </div>
  );
}

/** Class for buttons and links inside a Menu. */
export const menuItemClass =
  'flex w-full items-center justify-start gap-2 rounded-lg px-3 py-2 text-left text-sm text-ink hover:bg-surface-2 disabled:opacity-50 h-auto font-normal border-0 bg-transparent';
