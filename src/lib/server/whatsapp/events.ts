import 'server-only';
import { exec, getPool, many, type Queryable } from '../db';

// Health record of the WhatsApp connection (webhook calls, rejected calls, scheduler runs),
// shown in Settings → Integrations. Old rows are removed by the scheduler.

export async function logIntegrationEvent(kind: string, detail: string | null, db: Queryable = getPool()): Promise<void> {
  await exec(`INSERT INTO integration_events (provider, kind, detail) VALUES ('whatsapp', $1, $2)`, [kind, detail?.slice(0, 500) ?? null], db);
}

/** The most recent event of each kind. */
export async function latestIntegrationEvents(): Promise<Record<string, { at: string; detail: string | null }>> {
  const rows = await many<{ kind: string; detail: string | null; created_at: Date }>(
    `SELECT DISTINCT ON (kind) kind, detail, created_at FROM integration_events WHERE provider = 'whatsapp' ORDER BY kind, created_at DESC`,
  );
  return Object.fromEntries(rows.map((r) => [r.kind, { at: new Date(r.created_at).toISOString(), detail: r.detail }]));
}
