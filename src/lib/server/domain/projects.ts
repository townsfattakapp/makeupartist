import 'server-only';
import type { PoolClient } from 'pg';
import { exec, many, one, tx, type Queryable } from '../db';
import { UserError } from '../errors';
import { audit } from '../security';
import type { SessionUser } from '../auth/session';
import { PROJECT_STATUSES, type CancelledBy, type ProjectStatus, type ProjectType } from '@/lib/constants';
import { can } from '@/lib/permissions';
import { money, todayISO } from '@/lib/format';
import { nextReference } from './settings';
import { addActivity } from './activities';
import { cancellationFor, cancellationSummary, setBookingStatus, settleCancellation, type CancelInput, type CancelResult } from './bookings';
import { policiesForProject, snapshotProjectPolicies } from './charges';
import { enqueueClientMessage } from './outbox';

const COMMITTED: ProjectStatus[] = ['CONFIRMED', 'IN_PROGRESS', 'COMPLETED'];

/** A project has just been confirmed: keep its policies and tell the client once. */
async function onProjectConfirmed(client: Queryable, projectId: string, customerId: string): Promise<void> {
  await snapshotProjectPolicies(projectId, client);
  const last = await one<{ d: string | null }>(`SELECT MAX(event_date) AS d FROM bookings WHERE project_id = $1 AND deleted_at IS NULL`, [projectId], client);
  if (last?.d && last.d < todayISO()) return; // work entered after the event: no message
  await enqueueClientMessage(
    { event: 'BOOKING_CONFIRMED', dedupeKey: `BOOKING_CONFIRMED:project:${projectId}`, links: { projectId, customerId } },
    client,
  );
}

export interface ProjectListRow {
  id: string;
  reference: string;
  title: string;
  type: ProjectType;
  status: ProjectStatus;
  customerId: string;
  customerName: string;
  venue: string | null;
  location: string | null;
  startDate: string | null;
  endDate: string | null;
  sessionCount: number;
  value: number;
  received: number;
  expenses: number;
  createdAt: string;
}

export interface ProjectDetail extends ProjectListRow {
  leadId: string | null;
  agreedAmount: number;
  discountAmount: number;
  instructions: string | null;
  cancelReason: string | null;
  cancelledAt: string | null;
  cancelledBy: CancelledBy | null;
  cancellationCharge: number | null;
  policySnapshot: unknown;
  members: { teamMemberId: string; name: string; role: string | null; fee: number | null; color: string }[];
}

/* eslint-disable @typescript-eslint/no-explicit-any */
const SELECT = `
  SELECT p.*, c.name AS customer_name, vc.start_date, vc.end_date, vc.value, vc.received, vc.direct_expenses,
         (SELECT count(*) FROM bookings b WHERE b.project_id = p.id AND b.deleted_at IS NULL) AS session_count
    FROM projects p
    JOIN customers c ON c.id = p.customer_id
    JOIN v_contracts vc ON vc.kind = 'PROJECT' AND vc.id = p.id`;

function map(r: any): ProjectListRow {
  return {
    id: r.id,
    reference: r.reference,
    title: r.title,
    type: r.type,
    status: r.status,
    customerId: r.customer_id,
    customerName: r.customer_name,
    venue: r.venue,
    location: r.location,
    startDate: r.start_date,
    endDate: r.end_date,
    sessionCount: r.session_count,
    value: r.value,
    received: r.received,
    expenses: r.direct_expenses,
    createdAt: new Date(r.created_at).toISOString(),
  };
}

export async function listProjects(f: { q?: string; status?: string; customerId?: string; upcoming?: boolean }): Promise<ProjectListRow[]> {
  const params: unknown[] = [];
  const where = ['p.deleted_at IS NULL'];
  const add = (v: unknown) => {
    params.push(v);
    return `$${params.length}`;
  };
  if (f.q?.trim()) {
    const like = add(`%${f.q.trim().toLowerCase()}%`);
    where.push(`(lower(p.title) LIKE ${like} OR lower(p.reference) LIKE ${like} OR lower(c.name) LIKE ${like} OR lower(coalesce(p.venue,'')) LIKE ${like})`);
  }
  if (f.status) where.push(`p.status = ${add(f.status)}`);
  if (f.customerId) where.push(`p.customer_id = ${add(f.customerId)}`);
  if (f.upcoming) where.push(`(vc.end_date IS NULL OR vc.end_date >= CURRENT_DATE) AND p.status NOT IN ('COMPLETED','CANCELLED')`);
  const rows = await many(`${SELECT} WHERE ${where.join(' AND ')} ORDER BY vc.start_date ASC NULLS LAST, p.created_at DESC LIMIT 300`, params);
  return rows.map(map);
}

export async function getProject(id: string): Promise<ProjectDetail | null> {
  const r = await one(`${SELECT} WHERE p.id = $1 AND p.deleted_at IS NULL`, [id]);
  if (!r) return null;
  const members = await many(
    `SELECT pm.*, t.name, t.color FROM project_members pm JOIN team_members t ON t.id = pm.team_member_id WHERE pm.project_id = $1 ORDER BY t.name`,
    [id],
  );
  return {
    ...map(r),
    leadId: r.lead_id,
    agreedAmount: r.agreed_amount,
    discountAmount: r.discount_amount,
    instructions: r.instructions,
    cancelReason: r.cancel_reason,
    cancelledAt: r.cancelled_at ? new Date(r.cancelled_at).toISOString() : null,
    cancelledBy: r.cancelled_by ?? null,
    cancellationCharge: r.cancellation_charge ?? null,
    policySnapshot: r.policy_snapshot ?? null,
    members: members.map((m) => ({ teamMemberId: m.team_member_id, name: m.name, role: m.role, fee: m.fee, color: m.color })),
  };
}

export interface ProjectInput {
  title: string;
  customerId: string;
  leadId?: string | null;
  type: ProjectType;
  venue?: string | null;
  location?: string | null;
  agreedAmount: number;
  discountAmount: number;
  status: ProjectStatus;
  instructions?: string | null;
  members: { teamMemberId: string; role?: string | null; fee?: number | null }[];
}

async function writeMembers(client: PoolClient, projectId: string, members: ProjectInput['members']) {
  await client.query(`DELETE FROM project_members WHERE project_id = $1`, [projectId]);
  for (const m of members) {
    await client.query(
      `INSERT INTO project_members (project_id, team_member_id, role, fee) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING`,
      [projectId, m.teamMemberId, m.role ?? null, m.fee ?? null],
    );
  }
}

export async function createProjectInTx(input: ProjectInput, user: SessionUser, client: PoolClient): Promise<string> {
  const reference = await nextReference('P', client);
  const row = await one<{ id: string }>(
    `INSERT INTO projects (reference, title, customer_id, lead_id, type, venue, location, agreed_amount, discount_amount, status, instructions, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
    [
      reference, input.title, input.customerId, input.leadId ?? null, input.type, input.venue ?? null, input.location ?? null,
      input.agreedAmount, input.discountAmount, input.status, input.instructions ?? null, user.id,
    ],
    client,
  );
  await writeMembers(client, row!.id, input.members);
  if (COMMITTED.includes(input.status)) await onProjectConfirmed(client, row!.id, input.customerId);
  await addActivity('SYSTEM', `Project ${reference} created.`, { projectId: row!.id, customerId: input.customerId, leadId: input.leadId }, user, client);
  await audit(user, 'create', 'project', row!.id, `Created project ${reference}`, null, client);
  return row!.id;
}

export async function createProject(input: ProjectInput, user: SessionUser): Promise<string> {
  return tx((client) => createProjectInTx(input, user, client));
}

export async function updateProject(id: string, input: ProjectInput, user: SessionUser): Promise<void> {
  await tx(async (client) => {
    const before = await one(`SELECT * FROM projects WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, [id], client);
    if (!before) throw new UserError('Project not found.');
    if (input.status === 'CANCELLED' && before.status !== 'CANCELLED') {
      throw new UserError('Use “Cancel project” so the sessions are cancelled and the reason is recorded.');
    }
    if (before.status === 'CANCELLED' && input.status !== 'CANCELLED' && !can(user.role, 'bookings.confirm')) {
      throw new UserError('Your role cannot reopen cancelled projects.');
    }
    await client.query(
      `UPDATE projects SET title=$2, customer_id=$3, type=$4, venue=$5, location=$6, agreed_amount=$7, discount_amount=$8,
              status=$9, instructions=$10, updated_at=now(),
              cancelled_at = CASE WHEN $9 = 'CANCELLED' THEN cancelled_at END,
              cancelled_by = CASE WHEN $9 = 'CANCELLED' THEN cancelled_by END,
              cancellation_charge = CASE WHEN $9 = 'CANCELLED' THEN cancellation_charge END
        WHERE id=$1`,
      [id, input.title, input.customerId, input.type, input.venue ?? null, input.location ?? null, input.agreedAmount, input.discountAmount, input.status, input.instructions ?? null],
    );
    if (input.customerId !== before.customer_id) {
      await client.query(`UPDATE bookings SET customer_id = $2 WHERE project_id = $1`, [id, input.customerId]);
    }
    await writeMembers(client, id, input.members);
    if (COMMITTED.includes(input.status) && !COMMITTED.includes(before.status)) await onProjectConfirmed(client, id, input.customerId);
    if (before.status !== input.status) {
      await addActivity('STATUS_CHANGE', `Project moved from ${PROJECT_STATUSES[before.status as ProjectStatus]} to ${PROJECT_STATUSES[input.status]}.`, { projectId: id, customerId: input.customerId }, user, client);
    }
    await audit(user, 'update', 'project', id, `Updated project ${before.reference}`, null, client);
  });
}

/**
 * Cancel a project and every session not yet completed. The cancellation charge and any refund
 * are worked out for the whole project, from the date of its next session.
 */
export async function cancelProject(id: string, input: CancelInput, user: SessionUser): Promise<CancelResult | null> {
  if (!can(user.role, 'bookings.confirm')) throw new UserError('Your role cannot cancel projects.');
  if (!input.reason.trim()) throw new UserError('Give a reason for the cancellation.', { reason: 'Required.' });
  return tx(async (client) => {
    const p = await one(
      `SELECT p.*, c.name AS customer_name FROM projects p JOIN customers c ON c.id = p.customer_id
        WHERE p.id = $1 AND p.deleted_at IS NULL FOR UPDATE OF p`,
      [id],
      client,
    );
    if (!p) throw new UserError('Project not found.');
    if (p.status === 'CANCELLED') return null;
    const { outcome, value, received } = await projectCancellationPreview(id, input.by, client);
    await client.query(`UPDATE tasks SET status = 'CANCELLED' WHERE project_id = $1 AND status = 'OPEN'`, [id]);
    const settled = await settleCancellation(client, {
      target: { projectId: id },
      customerId: p.customer_id,
      customerName: p.customer_name,
      value,
      received,
      outcome,
      input,
      user,
    });
    await client.query(
      `UPDATE projects SET status = 'CANCELLED', cancel_reason = $2, cancelled_at = now(), cancelled_by = $3, cancellation_charge = $4, updated_at = now()
        WHERE id = $1`,
      [id, input.reason.trim(), input.by, settled.charge],
    );
    await client.query(
      `UPDATE bookings SET status = 'CANCELLED', cancelled_at = now(), cancel_reason = $2, cancelled_by = $3, updated_at = now()
        WHERE project_id = $1 AND status NOT IN ('COMPLETED','CANCELLED')`,
      [id, `Project cancelled: ${input.reason.trim()}`, input.by],
    );
    await client.query(`UPDATE tasks SET status = 'CANCELLED' WHERE booking_id IN (SELECT id FROM bookings WHERE project_id = $1) AND status = 'OPEN'`, [id]);
    await addActivity(
      'STATUS_CHANGE',
      `Project ${cancellationSummary(input.by, input.reason.trim(), outcome.explanation, settled, input.overrideNote).replace(/^Cancelled/, 'cancelled')}`,
      { projectId: id, customerId: p.customer_id },
      user,
      client,
      { by: input.by, charge: settled.charge },
    );
    await audit(user, 'cancel', 'project', id, `Cancelled project ${p.reference}: ${input.reason.trim()}`, { by: input.by, charge: settled.charge, refundDue: settled.refundDue }, client);
    await enqueueClientMessage(
      {
        event: 'BOOKING_CANCELLED',
        dedupeKey: `BOOKING_CANCELLED:project:${id}`,
        links: { projectId: id, customerId: p.customer_id },
        vars: { cancellation_charge: money(settled.charge), refund_amount: settled.refundDue > 0 ? money(settled.refundDue) : '' },
      },
      client,
    );
    return { outcome, ...settled };
  });
}

/** What cancelling the project today would mean, for the dialog and for cancelProject itself. */
export async function projectCancellationPreview(id: string, by: CancelledBy, db?: Queryable) {
  const p = await one(`SELECT status, policy_snapshot FROM projects WHERE id = $1`, [id], db);
  const vc = await one<{ value: number; received: number }>(`SELECT value, received FROM v_contracts WHERE kind = 'PROJECT' AND id = $1`, [id], db);
  // The next session still to happen; if every session is past, the last one.
  const next = await one<{ d: string | null }>(
    `SELECT COALESCE(
        (SELECT MIN(event_date) FROM bookings WHERE project_id = $1 AND deleted_at IS NULL AND status NOT IN ('COMPLETED','CANCELLED') AND event_date >= $2),
        (SELECT MAX(event_date) FROM bookings WHERE project_id = $1 AND deleted_at IS NULL)) AS d`,
    [id, todayISO()],
    db,
  );
  const confirmed = await one<{ n: number }>(`SELECT count(*) AS n FROM bookings WHERE project_id = $1 AND confirmed_at IS NOT NULL`, [id], db);
  const policy = await policiesForProject(id, db);
  const value = vc?.value ?? 0;
  const received = vc?.received ?? 0;
  const eventDate = next?.d ?? todayISO();
  const wasConfirmed = COMMITTED.includes(p?.status) || !!p?.policy_snapshot || (confirmed?.n ?? 0) > 0;
  const outcome = cancellationFor({ value, received, eventDate, by, wasConfirmed, policy });
  return { outcome, value, received, eventDate, wasConfirmed, policy };
}

/**
 * Confirm every unconfirmed session. Each one runs through the same locked availability
 * check as a single booking; sessions that clash are reported and left unconfirmed.
 */
export async function confirmProjectSessions(id: string, user: SessionUser): Promise<{ confirmed: number; failed: { reference: string; reason: string }[] }> {
  const sessions = await many<{ id: string; reference: string }>(
    `SELECT id, reference FROM bookings WHERE project_id = $1 AND deleted_at IS NULL
        AND status IN ('INQUIRY','CONTACTED','CONSULTATION_SCHEDULED','QUOTATION_SENT','AWAITING_ADVANCE') ORDER BY event_date, start_time`,
    [id],
  );
  let confirmed = 0;
  const failed: { reference: string; reason: string }[] = [];
  for (const s of sessions) {
    try {
      await setBookingStatus(s.id, 'CONFIRMED', 'Confirmed with the project.', user);
      confirmed++;
    } catch (err) {
      failed.push({ reference: s.reference, reason: err instanceof Error ? err.message : 'Could not confirm' });
    }
  }
  if (confirmed > 0) {
    await tx(async (client) => {
      const updated = await one<{ customer_id: string }>(
        `UPDATE projects SET status = 'CONFIRMED', updated_at = now() WHERE id = $1 AND status = 'PLANNING' RETURNING customer_id`,
        [id],
        client,
      );
      if (updated) await onProjectConfirmed(client, id, updated.customer_id);
    });
  }
  return { confirmed, failed };
}

export async function archiveProject(id: string, user: SessionUser): Promise<void> {
  const paid = await one<{ n: number }>(`SELECT count(*) AS n FROM payments WHERE project_id = $1 AND voided_at IS NULL`, [id]);
  if ((paid?.n ?? 0) > 0) throw new UserError('This project has payments recorded. Cancel it instead.');
  await exec(`UPDATE projects SET deleted_at = now() WHERE id = $1`, [id]);
  await exec(`UPDATE bookings SET deleted_at = now() WHERE project_id = $1`, [id]);
  await audit(user, 'delete', 'project', id, 'Deleted project');
}
