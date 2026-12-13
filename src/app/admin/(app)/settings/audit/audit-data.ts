import 'server-only';
import { many, one } from '@/lib/server/db';

export interface AuditRow {
  id: number;
  userId: string | null;
  userName: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  summary: string | null;
  changes: Record<string, unknown> | null;
  createdAt: string;
}

export interface AuditFilters {
  entity?: string;
  user?: string;
  action?: string;
  from?: string;
  to?: string;
  q?: string;
  page?: number;
  pageSize?: number;
}

/** Read-only view of the audit log. Dates are studio-local (the pool's session timezone). */
export async function listAuditLog(f: AuditFilters): Promise<{ rows: AuditRow[]; total: number }> {
  const params: unknown[] = [];
  const where: string[] = ['1=1'];
  const add = (v: unknown) => {
    params.push(v);
    return `$${params.length}`;
  };
  if (f.entity) where.push(`a.entity_type = ${add(f.entity)}`);
  if (f.action) where.push(`a.action = ${add(f.action)}`);
  if (f.user === 'system') where.push('a.user_id IS NULL');
  else if (f.user && /^[0-9a-f-]{36}$/i.test(f.user)) where.push(`a.user_id = ${add(f.user)}`);
  if (f.from && /^\d{4}-\d{2}-\d{2}$/.test(f.from)) where.push(`a.created_at >= ${add(f.from)}::date`);
  if (f.to && /^\d{4}-\d{2}-\d{2}$/.test(f.to)) where.push(`a.created_at < ${add(f.to)}::date + 1`);
  if (f.q?.trim()) {
    const like = add(`%${f.q.trim().toLowerCase()}%`);
    where.push(`(lower(coalesce(a.summary,'')) LIKE ${like} OR lower(coalesce(a.user_name,'')) LIKE ${like} OR a.entity_id = ${add(f.q.trim())})`);
  }
  const whereSql = where.join(' AND ');
  const countParams = [...params];
  const pageSize = f.pageSize ?? 50;
  const offset = (Math.max(1, f.page ?? 1) - 1) * pageSize;
  const rows = await many(
    `SELECT a.* FROM audit_log a WHERE ${whereSql} ORDER BY a.created_at DESC, a.id DESC LIMIT ${add(pageSize)} OFFSET ${add(offset)}`,
    params,
  );
  const total = await one<{ n: number }>(`SELECT count(*) AS n FROM audit_log a WHERE ${whereSql}`, countParams);
  return {
    rows: rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      userName: r.user_name,
      action: r.action,
      entityType: r.entity_type,
      entityId: r.entity_id,
      summary: r.summary,
      changes: r.changes,
      createdAt: new Date(r.created_at).toISOString(),
    })),
    total: total?.n ?? 0,
  };
}

/** Values that actually occur in the log, for the filter dropdowns. */
export async function auditFilterOptions(): Promise<{ entities: string[]; actions: string[]; users: { id: string; name: string }[] }> {
  const [entities, actions, users] = await Promise.all([
    many<{ v: string }>(`SELECT DISTINCT entity_type AS v FROM audit_log ORDER BY 1`),
    many<{ v: string }>(`SELECT DISTINCT action AS v FROM audit_log ORDER BY 1`),
    many<{ id: string; name: string }>(
      `SELECT u.id, u.name FROM users u WHERE EXISTS (SELECT 1 FROM audit_log a WHERE a.user_id = u.id) ORDER BY lower(u.name)`,
    ),
  ]);
  return { entities: entities.map((r) => r.v), actions: actions.map((r) => r.v), users };
}
