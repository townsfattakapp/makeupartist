'use server';

import { z } from 'zod';
import { exec, one } from '@/lib/server/db';
import { getSessionUser, revokeAllSessions } from '@/lib/server/auth/session';
import { hashPassword, passwordProblems, verifyPassword } from '@/lib/server/auth/password';
import { audit, rateLimit } from '@/lib/server/security';
import type { ActionResult } from '@/lib/action-result';

const schema = z.object({ current: z.string().min(1).max(200), next: z.string().max(200), confirm: z.string().max(200) });

export async function changePasswordAction(input: unknown): Promise<ActionResult<null>> {
  const user = await getSessionUser();
  if (!user) return { ok: false, error: 'Please sign in again.' };
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'Fill in all three fields.' };
  const { current, next, confirm } = parsed.data;
  if (!(await rateLimit(`pw:${user.id}`, 8, 900)).ok) return { ok: false, error: 'Too many attempts. Try again in a few minutes.' };
  const row = await one<{ password_hash: string }>(`SELECT password_hash FROM users WHERE id = $1`, [user.id]);
  if (!row || !(await verifyPassword(current, row.password_hash))) return { ok: false, error: 'Your current password is not correct.', fieldErrors: { current: 'Incorrect password' } };
  const problem = passwordProblems(next);
  if (problem) return { ok: false, error: problem, fieldErrors: { next: problem } };
  if (next !== confirm) return { ok: false, error: 'The new passwords do not match.', fieldErrors: { confirm: 'Does not match' } };
  if (next === current) return { ok: false, error: 'Choose a password you have not used here before.', fieldErrors: { next: 'Same as current' } };
  await exec(`UPDATE users SET password_hash = $2, must_reset_password = false, updated_at = now() WHERE id = $1`, [user.id, await hashPassword(next)]);
  await revokeAllSessions(user.id, user.sessionId);
  await audit(user, 'password_change', 'user', user.id, 'Changed password; other sessions signed out');
  return { ok: true, data: null };
}
