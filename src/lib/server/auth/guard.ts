import 'server-only';
import { redirect } from 'next/navigation';
import type { ZodType } from 'zod';
import { can, type Permission } from '@/lib/permissions';
import { AuthError, ForbiddenError, toActionError, type ActionResult } from '../errors';
import { getSessionUser, type SessionUser } from './session';

/** For admin pages: returns the user or redirects to the login screen. */
export async function requirePageUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect('/admin/login');
  if (user.mustResetPassword) redirect('/admin/account?reset=1');
  return user;
}

/** For server code paths: throws instead of redirecting. */
export async function requireUser(permission?: Permission | Permission[]): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) throw new AuthError();
  if (user.mustResetPassword) throw new ForbiddenError('Please set a new password first.');
  if (permission) {
    const list = Array.isArray(permission) ? permission : [permission];
    if (!list.some((p) => can(user.role, p))) throw new ForbiddenError();
  }
  return user;
}

export function userCan(user: Pick<SessionUser, 'role'>, permission: Permission): boolean {
  return can(user.role, permission);
}

/**
 * Wraps a Server Action body: authenticates, authorises, validates input with zod and
 * converts every failure into a uniform ActionResult. `permission` may be a list (any of).
 */
export function action<S extends ZodType, R>(
  permission: Permission | Permission[],
  schema: S,
  fn: (input: S['_output'], user: SessionUser) => Promise<R>,
) {
  return async (raw: unknown): Promise<ActionResult<R>> => {
    try {
      const user = await requireUser(permission);
      const input = schema.parse(raw instanceof FormData ? formDataToObject(raw) : raw);
      const data = await fn(input, user);
      return { ok: true, data };
    } catch (err) {
      return toActionError(err);
    }
  };
}

export function formDataToObject(fd: FormData): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of fd.entries()) {
    if (key.startsWith('$ACTION')) continue;
    if (key.endsWith('[]')) {
      const k = key.slice(0, -2);
      const list = out[k] as unknown[] | undefined;
      if (list) list.push(value);
      else out[k] = [value];
    } else {
      out[key] = value;
    }
  }
  return out;
}
