'use server';

import { destroySession, getSessionUser } from '@/lib/server/auth/session';
import { markNotificationsRead } from '@/lib/server/domain/notifications';
import { audit } from '@/lib/server/security';

export async function logoutAction(): Promise<{ ok: true }> {
  const user = await getSessionUser();
  await destroySession();
  if (user) await audit(user, 'logout', 'user', user.id, 'Signed out');
  return { ok: true };
}

export async function markNotificationsReadAction(): Promise<{ ok: true }> {
  const user = await getSessionUser();
  if (user) await markNotificationsRead(user.id);
  return { ok: true };
}
