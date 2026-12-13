import 'server-only';
import { exec, many, one, type Queryable } from '../db';
import type { TaskType } from '@/lib/constants';
import type { SessionUser } from '../auth/session';

export interface Task {
  id: string;
  type: TaskType;
  title: string;
  notes: string | null;
  dueAt: string;
  durationMinutes: number | null;
  status: 'OPEN' | 'DONE' | 'CANCELLED';
  leadId: string | null;
  customerId: string | null;
  bookingId: string | null;
  projectId: string | null;
  assignedTo: string | null;
  assignedName: string | null;
  contextName: string | null; // lead/customer name for lists
  contextReference: string | null;
  completedAt: string | null;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function map(r: any): Task {
  return {
    id: r.id,
    type: r.type,
    title: r.title,
    notes: r.notes,
    dueAt: new Date(r.due_at).toISOString(),
    durationMinutes: r.duration_minutes,
    status: r.status,
    leadId: r.lead_id,
    customerId: r.customer_id,
    bookingId: r.booking_id,
    projectId: r.project_id,
    assignedTo: r.assigned_to,
    assignedName: r.assigned_name ?? null,
    contextName: r.context_name ?? null,
    contextReference: r.context_reference ?? null,
    completedAt: r.completed_at ? new Date(r.completed_at).toISOString() : null,
  };
}

const SELECT = `
  SELECT t.*, tm.name AS assigned_name,
         COALESCE(l.name, c.name, bc.name, pc.name) AS context_name,
         COALESCE(l.reference, b.reference, p.reference) AS context_reference
    FROM tasks t
    LEFT JOIN team_members tm ON tm.id = t.assigned_to
    LEFT JOIN leads l ON l.id = t.lead_id
    LEFT JOIN customers c ON c.id = t.customer_id
    LEFT JOIN bookings b ON b.id = t.booking_id
    LEFT JOIN customers bc ON bc.id = b.customer_id
    LEFT JOIN projects p ON p.id = t.project_id
    LEFT JOIN customers pc ON pc.id = p.customer_id`;

export interface TaskInput {
  type: TaskType;
  title: string;
  notes?: string | null;
  dueAt: string; // ISO timestamp
  durationMinutes?: number | null;
  leadId?: string | null;
  customerId?: string | null;
  bookingId?: string | null;
  projectId?: string | null;
  assignedTo?: string | null;
}

export async function createTask(input: TaskInput, user: SessionUser | null, db?: Queryable): Promise<string> {
  const row = await one<{ id: string }>(
    `INSERT INTO tasks (type, title, notes, due_at, duration_minutes, lead_id, customer_id, booking_id, project_id, assigned_to, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
    [
      input.type, input.title, input.notes ?? null, input.dueAt, input.durationMinutes ?? null, input.leadId ?? null,
      input.customerId ?? null, input.bookingId ?? null, input.projectId ?? null, input.assignedTo ?? null, user?.id ?? null,
    ],
    db,
  );
  if (input.leadId) await syncLeadFollowUp(input.leadId, db);
  return row!.id;
}

export async function setTaskStatus(id: string, status: 'OPEN' | 'DONE' | 'CANCELLED', db?: Queryable): Promise<void> {
  const row = await one<{ lead_id: string | null }>(
    `UPDATE tasks SET status = $2, completed_at = CASE WHEN $2 = 'DONE' THEN now() ELSE NULL END WHERE id = $1 RETURNING lead_id`,
    [id, status],
    db,
  );
  if (row?.lead_id) await syncLeadFollowUp(row.lead_id, db);
}

/** leads.next_follow_up_at mirrors the earliest open follow-up/consultation task. */
export async function syncLeadFollowUp(leadId: string, db?: Queryable): Promise<void> {
  await exec(
    `UPDATE leads SET next_follow_up_at = (SELECT min(due_at) FROM tasks WHERE lead_id = $1 AND status = 'OPEN'), updated_at = now()
      WHERE id = $1`,
    [leadId],
    db,
  );
}

export async function listTasks(opts: {
  status?: 'OPEN' | 'DONE';
  dueBefore?: string;
  from?: string;
  to?: string;
  leadId?: string;
  bookingId?: string;
  customerId?: string;
  projectId?: string;
  type?: TaskType;
  limit?: number;
}): Promise<Task[]> {
  const params: unknown[] = [];
  const where: string[] = ['1=1'];
  const add = (v: unknown) => {
    params.push(v);
    return `$${params.length}`;
  };
  if (opts.status) where.push(`t.status = ${add(opts.status)}`);
  if (opts.dueBefore) where.push(`t.due_at < ${add(opts.dueBefore)}`);
  if (opts.from) where.push(`t.due_at >= ${add(opts.from)}::date`);
  if (opts.to) where.push(`t.due_at < (${add(opts.to)}::date + 1)`);
  if (opts.leadId) where.push(`t.lead_id = ${add(opts.leadId)}`);
  if (opts.bookingId) where.push(`t.booking_id = ${add(opts.bookingId)}`);
  if (opts.customerId) where.push(`t.customer_id = ${add(opts.customerId)}`);
  if (opts.projectId) where.push(`t.project_id = ${add(opts.projectId)}`);
  if (opts.type) where.push(`t.type = ${add(opts.type)}`);
  const rows = await many(`${SELECT} WHERE ${where.join(' AND ')} ORDER BY t.due_at LIMIT ${add(opts.limit ?? 200)}`, params);
  return rows.map(map);
}
