// Server-safe admin building blocks (no client state). Keep visual decisions here so every
// screen stays consistent: quiet surfaces, one primary action per view, tabular numbers.
import Link from 'next/link';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from '@/lib/cn';
import type { Tone } from '@/lib/constants';
import { money } from '@/lib/format';

export const buttonStyles = {
  base: 'inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors disabled:opacity-50 disabled:pointer-events-none whitespace-nowrap select-none',
  size: {
    sm: 'h-8 px-3 text-[13px]',
    md: 'h-10 px-4 text-sm',
    icon: 'h-9 w-9',
  },
  variant: {
    primary: 'bg-ink text-bg hover:bg-ink/85',
    secondary: 'bg-surface border border-line text-ink hover:bg-surface-2',
    ghost: 'text-ink-2 hover:bg-surface-2 hover:text-ink',
    danger: 'bg-bad text-white hover:bg-bad/90',
    accent: 'bg-accent text-ink hover:bg-accent/85',
  },
};

export type ButtonVariant = keyof typeof buttonStyles.variant;
export type ButtonSize = keyof typeof buttonStyles.size;

export function buttonClass(variant: ButtonVariant = 'secondary', size: ButtonSize = 'md', className?: string) {
  return cn(buttonStyles.base, buttonStyles.size[size], buttonStyles.variant[variant], className);
}

export function LinkButton({
  variant = 'secondary',
  size = 'md',
  className,
  ...props
}: ComponentProps<typeof Link> & { variant?: ButtonVariant; size?: ButtonSize }) {
  return <Link className={buttonClass(variant, size, className)} {...props} />;
}

const TONES: Record<Tone, string> = {
  neutral: 'bg-neutral-bg text-neutral',
  info: 'bg-info-bg text-info',
  warning: 'bg-warn-bg text-warn',
  success: 'bg-ok-bg text-ok',
  danger: 'bg-bad-bg text-bad',
  accent: 'bg-accent-soft text-accent-ink',
};

export function Badge({ tone = 'neutral', children, className, dot }: { tone?: Tone; children: ReactNode; className?: string; dot?: boolean }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[13px] font-medium leading-5 whitespace-nowrap', TONES[tone], className)}>
      {dot && <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />}
      {children}
    </span>
  );
}

export function PageHeader({
  title,
  description,
  actions,
  back,
  meta,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  back?: { href: string; label: string };
  meta?: ReactNode;
}) {
  return (
    <header className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {back && (
          <Link href={back.href} className="mb-2 inline-flex items-center gap-1 text-[13px] text-muted hover:text-ink">
            <span aria-hidden>←</span> {back.label}
          </Link>
        )}
        <h1 className="text-[22px] font-semibold tracking-tight text-ink sm:text-2xl">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-sm text-muted">{description}</p>}
        {meta && <div className="mt-2 flex flex-wrap items-center gap-2">{meta}</div>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

export function Panel({
  title,
  description,
  actions,
  children,
  className,
  bodyClassName,
  id,
}: {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  id?: string;
}) {
  return (
    <section id={id} className={cn('rounded-[var(--radius-card)] border border-line bg-surface', className)}>
      {(title || actions) && (
        <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
          <div className="min-w-0">
            {title && <h2 className="text-[15px] font-semibold text-ink">{title}</h2>}
            {description && <p className="mt-0.5 text-[13px] text-muted">{description}</p>}
          </div>
          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={cn('p-4 sm:p-5', bodyClassName)}>{children}</div>
    </section>
  );
}

export function Stat({
  label,
  value,
  hint,
  href,
  tone,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  href?: string;
  tone?: 'default' | 'warning' | 'danger' | 'success';
}) {
  const body = (
    <>
      <div className="text-[13px] text-muted">{label}</div>
      <div
        className={cn(
          'mt-1 text-[22px] font-semibold tracking-tight',
          tone === 'warning' && 'text-warn',
          tone === 'danger' && 'text-bad',
          tone === 'success' && 'text-ok',
        )}
      >
        {value}
      </div>
      {hint && <div className="mt-1 text-[13px] text-muted">{hint}</div>}
    </>
  );
  const cls = 'block rounded-[var(--radius-card)] border border-line bg-surface px-4 py-3.5';
  return href ? (
    <Link href={href} className={cn(cls, 'transition-colors hover:border-line-strong')}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

export function EmptyState({ title, description, action, className }: { title: string; description?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-col items-center justify-center rounded-[var(--radius-card)] border border-dashed border-line-strong px-6 py-12 text-center', className)}>
      <p className="text-[15px] font-medium text-ink">{title}</p>
      {description && <p className="mt-1 max-w-sm text-sm text-muted">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function KeyValue({ items, className }: { items: { label: string; value: ReactNode; full?: boolean }[]; className?: string }) {
  return (
    <dl className={cn('grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2', className)}>
      {items.map((item) => (
        <div key={item.label} className={cn('min-w-0', item.full && 'sm:col-span-2')}>
          <dt className="text-[13px] text-muted">{item.label}</dt>
          <dd className="mt-0.5 text-sm text-ink break-words">{item.value || <span className="text-muted">—</span>}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Money({ value, className, muted }: { value: number | null | undefined; className?: string; muted?: boolean }) {
  return <span className={cn('tabular', muted && 'text-muted', className)}>{value === null || value === undefined ? '—' : money(value)}</span>;
}

export function Avatar({ name, color, size = 28 }: { name: string; color?: string; size?: number }) {
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-full text-[12px] font-semibold text-white"
      style={{ width: size, height: size, background: color || '#7A4E3A' }}
      title={name}
      aria-hidden
    >
      {letters}
    </span>
  );
}

/** Link-based tabs for server-rendered sections. */
export function Tabs({ items, active }: { items: { href: string; label: string; count?: number; key: string }[]; active: string }) {
  return (
    <nav className="-mx-1 mb-5 flex gap-1 overflow-x-auto border-b border-line px-1" aria-label="Sections">
      {items.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          className={cn(
            '-mb-px inline-flex items-center gap-2 border-b-2 px-3 py-2.5 text-sm whitespace-nowrap transition-colors',
            t.key === active ? 'border-ink font-medium text-ink' : 'border-transparent text-muted hover:text-ink',
          )}
          aria-current={t.key === active ? 'page' : undefined}
        >
          {t.label}
          {t.count !== undefined && <span className="tabular rounded-full bg-surface-2 px-1.5 text-[12px] text-muted">{t.count}</span>}
        </Link>
      ))}
    </nav>
  );
}

// ---- Tables: real tables on desktop, stacked rows on phones ------------------

export function Table({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn('overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface', className)}>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm [&_tbody_tr:last-child_td]:border-b-0">{children}</table>
      </div>
    </div>
  );
}

export function Th({ children, className, align }: { children?: ReactNode; className?: string; align?: 'right' | 'left' }) {
  return (
    <th
      scope="col"
      className={cn(
        'border-b border-line bg-surface-2/60 px-4 py-2.5 text-left text-[13px] font-medium text-muted whitespace-nowrap',
        align === 'right' && 'text-right',
        className,
      )}
    >
      {children}
    </th>
  );
}

export function Td({ children, className, align }: { children?: ReactNode; className?: string; align?: 'right' | 'left' }) {
  return <td className={cn('border-b border-line px-4 py-3 align-top', align === 'right' && 'text-right tabular', className)}>{children}</td>;
}

export function MobileList({ children }: { children: ReactNode }) {
  return <ul className="divide-y divide-line overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface">{children}</ul>;
}

export function Pagination({ page, pageSize, total, hrefFor }: { page: number; pageSize: number; total: number; hrefFor: (p: number) => string }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  return (
    <div className="mt-4 flex items-center justify-between text-sm text-muted">
      <span className="tabular">
        {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} of {total}
      </span>
      <div className="flex gap-2">
        {page > 1 && <LinkButton size="sm" href={hrefFor(page - 1)}>Previous</LinkButton>}
        {page < pages && <LinkButton size="sm" href={hrefFor(page + 1)}>Next</LinkButton>}
      </div>
    </div>
  );
}

export function NoAccess({ what = 'this page' }: { what?: string }) {
  return (
    <EmptyState
      title="You don’t have access"
      description={`Your role does not include ${what}. Ask the studio owner if you need it.`}
      action={<LinkButton href="/admin">Back to overview</LinkButton>}
    />
  );
}

export function Section({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mb-6">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-[13px] font-medium tracking-wide text-muted uppercase">{title}</h3>
        {aside}
      </div>
      {children}
    </div>
  );
}
