'use client';

import * as React from 'react';
import { loginAction } from './actions';

export function LoginForm({ next }: { next: string }) {
  const [error, setError] = React.useState<string | null>(null);
  const [pending, startTransition] = React.useTransition();

  return (
    <form
      className="mt-8 space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        startTransition(async () => {
          const res = await loginAction({ email: String(fd.get('email') || ''), password: String(fd.get('password') || '') });
          if (!res.ok) return setError(res.error);
          window.location.href = res.data.mustReset ? '/admin/account?reset=1' : next;
        });
      }}
    >
      <div>
        <label htmlFor="email" className="mb-1.5 block text-[13px] font-medium text-ink-2">
          Email
        </label>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="username"
          required
          className="h-11 w-full rounded-lg border border-line bg-surface px-3 text-sm focus:border-ink focus:ring-2 focus:ring-ink/10 focus:outline-none"
        />
      </div>
      <div>
        <label htmlFor="password" className="mb-1.5 block text-[13px] font-medium text-ink-2">
          Password
        </label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          className="h-11 w-full rounded-lg border border-line bg-surface px-3 text-sm focus:border-ink focus:ring-2 focus:ring-ink/10 focus:outline-none"
        />
      </div>
      {error && (
        <p className="rounded-lg bg-bad-bg px-3 py-2 text-sm text-bad" role="alert">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="h-11 w-full rounded-lg bg-ink text-sm font-medium text-bg transition-colors hover:bg-ink/85 disabled:opacity-60"
      >
        {pending ? 'Signing in…' : 'Sign in'}
      </button>
    </form>
  );
}
