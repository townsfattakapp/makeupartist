import 'server-only';
import { exec, many, type Queryable } from '../db';
import type { ActivityType } from '@/lib/constants';
import type { SessionUser } from '../auth/session';

export interface Activity {
  id: string;
  type: ActivityType;
  body: string;
  meta: Record<string, unknown> | null;
  leadId: string | null;
  customerId: string | null;
  bookingId: string | null;
  projectId: string | null;
  createdByName: string | null;
  createdAt: string;
}

export interface ActivityLinks {
  leadId?: string | null;
  customerId?: string | null;
  bookingId?: string | null;
  projectId?: string | null;
  /** Academy applications keep their own history (academy_application_events). */
  academyApplicationId?: string | null;
}

const ACADEMY_EVENT_TYPES = new Set(['NOTE', 'CALL', 'WHATSAPP', 'EMAIL', 'MEETING', 'STATUS_CHANGE', 'SYSTEM']);

/** An entry in an academy application's history, for activity written outside the academy module. */
export async function addAcademyApplicationEvent(
  applicationId: string,
  type: ActivityType,
  body: string,
  by: { id: string | null; name: string },
  db?: Queryable,
): Promise<void> {
  await exec(
    `INSERT INTO academy_application_events (application_id, type, body, created_by, created_by_name) VALUES ($1, $2, $3, $4, $5)`,
    [applicationId, ACADEMY_EVENT_TYPES.has(type) ? type : 'SYSTEM', body, by.id, by.name],
    db,
  );
}

/** True when an activity belongs only to an academy application (nothing for the client timeline). */
export function academyOnly(links: ActivityLinks): boolean {
  return !!links.academyApplicationId && !links.leadId && !links.customerId && !links.bookingId && !links.projectId;
}

export async function addActivity(
  type: ActivityType,
  body: string,
  links: ActivityLinks,
  user: Pick<SessionUser, 'id' | 'name'> | null,
  db?: Queryable,
  meta?: Record<string, unknown>,
): Promise<void> {
  if (links.academyApplicationId) {
    await addAcademyApplicationEvent(links.academyApplicationId, type, body, { id: user?.id ?? null, name: user?.name ?? 'Website' }, db);
    if (academyOnly(links)) return;
  }
  await exec(
    `INSERT INTO activities (type, body, meta, lead_id, customer_id, booking_id, project_id, created_by, created_by_name)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      type,
      body,
      meta ? JSON.stringify(meta) : null,
      links.leadId ?? null,
      links.customerId ?? null,
      links.bookingId ?? null,
      links.projectId ?? null,
      user?.id ?? null,
      user?.name ?? 'Website',
    ],
    db,
  );
}

/** Timeline for any combination of links (OR). */
export async function listActivities(links: ActivityLinks, limit = 100): Promise<Activity[]> {
  const rows = await many(
    `SELECT * FROM activities
      WHERE ($1::uuid IS NOT NULL AND lead_id = $1) OR ($2::uuid IS NOT NULL AND customer_id = $2)
         OR ($3::uuid IS NOT NULL AND booking_id = $3) OR ($4::uuid IS NOT NULL AND project_id = $4)
      ORDER BY created_at DESC LIMIT $5`,
    [links.leadId ?? null, links.customerId ?? null, links.bookingId ?? null, links.projectId ?? null, limit],
  );
  return rows.map((r) => ({
    id: r.id,
    type: r.type,
    body: r.body,
    meta: r.meta,
    leadId: r.lead_id,
    customerId: r.customer_id,
    bookingId: r.booking_id,
    projectId: r.project_id,
    createdByName: r.created_by_name,
    createdAt: new Date(r.created_at).toISOString(),
  }));
}
