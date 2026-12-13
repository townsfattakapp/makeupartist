import 'server-only';
import { requirePageUser, userCan } from '@/lib/server/auth/guard';

/** Every website page checks access itself too; layouts alone are not a security boundary. */
export async function contentEditor() {
  const user = await requirePageUser();
  return userCan(user, 'content.manage') ? user : null;
}
