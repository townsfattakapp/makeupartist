import 'server-only';
import { ZodError } from 'zod';

/** An error whose message is safe to show to the person using the app. */
export class UserError extends Error {
  constructor(
    message: string,
    public readonly fieldErrors?: Record<string, string>,
  ) {
    super(message);
    this.name = 'UserError';
  }
}

export class AuthError extends Error {
  constructor(message = 'Please sign in again.') {
    super(message);
    this.name = 'AuthError';
  }
}

export class ForbiddenError extends Error {
  constructor(message = 'Your role does not allow this action.') {
    super(message);
    this.name = 'ForbiddenError';
  }
}

export type { ActionResult } from '@/lib/action-result';

export function zodFieldErrors(err: ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of err.issues) {
    const key = issue.path.join('.') || '_';
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

/** Convert any thrown error into an ActionResult without leaking internals. */
export function toActionError(err: unknown): { ok: false; error: string; fieldErrors?: Record<string, string> } {
  if (err instanceof UserError) return { ok: false, error: err.message, fieldErrors: err.fieldErrors };
  if (err instanceof ZodError) {
    const fieldErrors = zodFieldErrors(err);
    return { ok: false, error: 'Please check the highlighted fields.', fieldErrors };
  }
  if (err instanceof AuthError || err instanceof ForbiddenError) return { ok: false, error: err.message };
  // Postgres constraint violations → friendly messages
  const pgErr = err as { code?: string; constraint?: string };
  if (pgErr?.code === '23505') return { ok: false, error: 'That record already exists.' };
  if (pgErr?.code === '23503') return { ok: false, error: 'This record is linked to other data and cannot be changed that way.' };
  if (pgErr?.code === '23514') return { ok: false, error: 'One of the values is outside the allowed range.' };
  console.error('[action] unexpected error', err);
  return { ok: false, error: 'Something went wrong. Please try again.' };
}
