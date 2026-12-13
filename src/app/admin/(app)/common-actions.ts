'use server';

import { z } from 'zod';
import { action, requireUser } from '@/lib/server/auth/guard';
import { addActivity } from '@/lib/server/domain/activities';
import { createTask, setTaskStatus } from '@/lib/server/domain/tasks';
import { searchCustomers } from '@/lib/server/domain/customers';
import { attachFile, storeFile } from '@/lib/server/domain/files';
import { toActionError } from '@/lib/server/errors';
import { optStr, optUuid, reqStr } from '@/lib/server/validation';
import { TASK_TYPES } from '@/lib/constants';
import type { ActionResult } from '@/lib/action-result';
import { one } from '@/lib/server/db';

const links = {
  leadId: optUuid.optional(),
  customerId: optUuid.optional(),
  bookingId: optUuid.optional(),
  projectId: optUuid.optional(),
};

/** Permission needed to write on the timeline of whatever the note is attached to. */
function notePermission(l: { leadId?: string | null; bookingId?: string | null; projectId?: string | null }) {
  if (l.leadId) return 'leads.edit' as const;
  if (l.bookingId) return 'bookings.edit' as const;
  if (l.projectId) return 'projects.edit' as const;
  return 'customers.edit' as const;
}

export async function addNoteAction(raw: unknown): Promise<ActionResult<null>> {
  const schema = z.object({
    ...links,
    type: z.enum(['NOTE', 'CALL', 'WHATSAPP', 'EMAIL', 'SMS', 'MEETING']),
    body: reqStr('Note', 4000),
  });
  try {
    const input = schema.parse(raw);
    const user = await requireUser(notePermission(input));
    await addActivity(input.type, input.body, input, user);
    return { ok: true, data: null };
  } catch (err) {
    return toActionError(err);
  }
}

export const createTaskAction = action(
  ['leads.edit', 'bookings.edit', 'projects.edit', 'customers.edit', 'payments.record'],
  z.object({
    ...links,
    type: z.enum(Object.keys(TASK_TYPES) as [keyof typeof TASK_TYPES, ...(keyof typeof TASK_TYPES)[]]),
    title: reqStr('Title', 200),
    notes: optStr(2000),
    dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a date.'),
    dueTime: z.string().regex(/^\d{2}:\d{2}$/).optional().default('10:00'),
    durationMinutes: z.coerce.number().int().min(0).max(1440).optional(),
    assignedTo: optUuid.optional(),
  }),
  async (input, user) => {
    // Interpret the date/time in the studio's timezone.
    const row = await one<{ ts: Date }>(`SELECT ($1::date + $2::time)::timestamp AT TIME ZONE current_setting('TimeZone') AS ts`, [input.dueDate, input.dueTime]);
    return createTask({ ...input, dueAt: row!.ts.toISOString(), durationMinutes: input.durationMinutes || null }, user);
  },
);

export const setTaskStatusAction = action(
  ['leads.edit', 'bookings.edit', 'projects.edit', 'customers.edit', 'payments.record'],
  z.object({ id: z.uuid(), status: z.enum(['OPEN', 'DONE', 'CANCELLED']) }),
  async (input) => {
    await setTaskStatus(input.id, input.status);
    return null;
  },
);

export const searchCustomersAction = action('customers.view', z.object({ q: z.string().max(100) }), async ({ q }) =>
  q.trim().length < 2 ? [] : searchCustomers(q),
);

/** Upload a private reference image or document and attach it to a record. */
export async function uploadAttachmentAction(fd: FormData): Promise<ActionResult<{ id: string }>> {
  try {
    const l = z.object(links).parse({
      leadId: fd.get('leadId') || null,
      customerId: fd.get('customerId') || null,
      bookingId: fd.get('bookingId') || null,
      projectId: fd.get('projectId') || null,
    });
    const user = await requireUser(notePermission(l));
    const file = fd.get('file');
    if (!(file instanceof File)) return { ok: false, error: 'Choose a file to upload.' };
    const stored = await storeFile(file, file.type === 'application/pdf' ? 'DOCUMENT' : 'REFERENCE', { user });
    await attachFile(stored.id, l, String(fd.get('label') || '') || null, user);
    return { ok: true, data: { id: stored.id } };
  } catch (err) {
    return toActionError(err);
  }
}
