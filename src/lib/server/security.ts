import 'server-only';
import { exec, one, type Queryable } from './db';
import type { SessionUser } from './auth/session';

/**
 * Fixed-window rate limit stored in Postgres so it holds across serverless instances.
 * Returns ok=false once `limit` hits within `windowSeconds`.
 */
export async function rateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<{ ok: boolean; retryAfterSeconds: number }> {
  const row = await one<{ count: number; window_start: Date }>(
    `INSERT INTO rate_limits (key, window_start, count) VALUES ($1, now(), 1)
     ON CONFLICT (key) DO UPDATE SET
       count = CASE WHEN rate_limits.window_start < now() - make_interval(secs => $2) THEN 1 ELSE rate_limits.count + 1 END,
       window_start = CASE WHEN rate_limits.window_start < now() - make_interval(secs => $2) THEN now() ELSE rate_limits.window_start END
     RETURNING count, window_start`,
    [key.slice(0, 200), windowSeconds],
  );
  const count = row?.count ?? 1;
  const elapsed = row ? (Date.now() - new Date(row.window_start).getTime()) / 1000 : 0;
  return { ok: count <= limit, retryAfterSeconds: Math.max(1, Math.ceil(windowSeconds - elapsed)) };
}

export async function audit(
  user: Pick<SessionUser, 'id' | 'name'> | null,
  action: string,
  entityType: string,
  entityId: string | null,
  summary: string,
  changes?: Record<string, unknown> | null,
  db?: Queryable,
): Promise<void> {
  await exec(
    `INSERT INTO audit_log (user_id, user_name, action, entity_type, entity_id, summary, changes)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [user?.id ?? null, user?.name ?? 'Website', action, entityType, entityId, summary, changes ? JSON.stringify(changes) : null],
    db,
  );
}

/** Same-origin check for Route Handlers that change data (Server Actions do this already). */
export function isSameOrigin(req: Request): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return false;
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host');
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}
