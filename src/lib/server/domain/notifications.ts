import 'server-only';
import { exec, many, one, type Queryable } from '../db';
import { ROLES, can, type Permission } from '@/lib/permissions';

export interface Notification {
  id: string;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

/** Notify every active staff member whose role has `permission`. */
export async function notifyStaff(
  permission: Permission,
  n: { type: string; title: string; body?: string; link?: string },
  db?: Queryable,
): Promise<void> {
  const roles = ROLES.filter((r) => can(r, permission));
  await exec(
    `INSERT INTO notifications (user_id, type, title, body, link)
     SELECT id, $1, $2, $3, $4 FROM users WHERE is_active AND role = ANY($5::text[])`,
    [n.type, n.title, n.body ?? null, n.link ?? null, roles],
    db,
  );
}

export async function listNotifications(userId: string, limit = 30): Promise<{ items: Notification[]; unread: number }> {
  const [rows, unread] = await Promise.all([
    many(`SELECT * FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2`, [userId, limit]),
    one<{ n: number }>(`SELECT count(*) AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL`, [userId]),
  ]);
  return {
    unread: unread?.n ?? 0,
    items: rows.map((r) => ({
      id: r.id,
      type: r.type,
      title: r.title,
      body: r.body,
      link: r.link,
      readAt: r.read_at ? new Date(r.read_at).toISOString() : null,
      createdAt: new Date(r.created_at).toISOString(),
    })),
  };
}

export async function markNotificationsRead(userId: string, ids?: string[]): Promise<void> {
  if (ids?.length) {
    await exec(`UPDATE notifications SET read_at = now() WHERE user_id = $1 AND id = ANY($2::uuid[]) AND read_at IS NULL`, [userId, ids]);
  } else {
    await exec(`UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL`, [userId]);
  }
}
