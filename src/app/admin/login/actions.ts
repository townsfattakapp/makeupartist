'use server';

import { z } from 'zod';
import { one } from '@/lib/server/db';
import { verifyPassword } from '@/lib/server/auth/password';
import { clientIp, createSession } from '@/lib/server/auth/session';
import { audit, rateLimit } from '@/lib/server/security';
import type { ActionResult } from '@/lib/action-result';

const schema = z.object({
  email: z.string().trim().toLowerCase().min(3).max(200),
  password: z.string().min(1).max(200),
});

// Constant-time-ish response for unknown emails: verify against a dummy hash.
const DUMMY_HASH = 'scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$' + 'A'.repeat(86) + '==';

export async function loginAction(input: { email: string; password: string }): Promise<ActionResult<{ mustReset: boolean }>> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'Enter your email and password.' };
  const { email, password } = parsed.data;

  const ip = await clientIp();
  const [byIp, byEmail] = await Promise.all([rateLimit(`login:ip:${ip}`, 20, 900), rateLimit(`login:email:${email}`, 6, 900)]);
  if (!byIp.ok || !byEmail.ok) {
    const mins = Math.ceil(Math.max(byIp.retryAfterSeconds, byEmail.retryAfterSeconds) / 60);
    return { ok: false, error: `Too many attempts. Please wait ${mins} minute${mins === 1 ? '' : 's'} and try again.` };
  }

  const user = await one<{ id: string; name: string; password_hash: string; is_active: boolean; must_reset_password: boolean }>(
    `SELECT id, name, password_hash, is_active, must_reset_password FROM users WHERE email = $1`,
    [email],
  );
  const valid = await verifyPassword(password, user?.password_hash ?? DUMMY_HASH);
  if (!user || !valid || !user.is_active) {
    await audit(null, 'login_failed', 'user', user?.id ?? null, `Failed sign-in for ${email}`, { ip });
    return { ok: false, error: 'That email and password do not match an active account.' };
  }
  await createSession(user.id);
  await audit({ id: user.id, name: user.name }, 'login', 'user', user.id, 'Signed in', { ip });
  return { ok: true, data: { mustReset: user.must_reset_password } };
}
