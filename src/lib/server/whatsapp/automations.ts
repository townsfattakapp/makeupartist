import 'server-only';
import { exec, many, one, tx } from '../db';
import type { SessionUser } from '../auth/session';
import { audit } from '../security';
import { UserError } from '../errors';
import { CLIENT_EVENTS, type ClientEvent } from '@/lib/constants';
import { DEFAULT_OFFSETS, OFFSET_RANGES } from './scheduler';

export interface Automation {
  event: ClientEvent;
  label: string;
  when: string;
  timed: boolean;
  enabled: boolean;
  templateKey: string;
  templateName: string | null;
  templateApproved: boolean;
  offsetHours: number | null;
  defaultOffset: number | null;
  range: { min: number; max: number } | null;
  /** Last 30 days. */
  counts: { sent: number; ready: number; skipped: number; failed: number; pending: number };
}

export async function listAutomations(): Promise<Automation[]> {
  const rows = await many(
    `SELECT a.*, t.name AS template_name, t.wa_template_name,
            COALESCE(s.sent, 0) AS sent, COALESCE(s.ready, 0) AS ready, COALESCE(s.skipped, 0) AS skipped,
            COALESCE(s.failed, 0) AS failed, COALESCE(s.pending, 0) AS pending
       FROM message_automations a
       LEFT JOIN message_templates t ON t.key = a.template_key
       LEFT JOIN (
         SELECT event,
                count(*) FILTER (WHERE status = 'SENT')::int AS sent,
                count(*) FILTER (WHERE status = 'READY')::int AS ready,
                count(*) FILTER (WHERE status = 'SKIPPED')::int AS skipped,
                count(*) FILTER (WHERE status = 'FAILED')::int AS failed,
                count(*) FILTER (WHERE status = 'PENDING')::int AS pending
           FROM message_outbox WHERE created_at > now() - interval '30 days' GROUP BY event
       ) s ON s.event = a.event`,
  );
  const order = Object.keys(CLIENT_EVENTS) as ClientEvent[];
  return rows
    .filter((r) => r.event in CLIENT_EVENTS)
    .map((r) => {
      const ev = r.event as ClientEvent;
      const meta = CLIENT_EVENTS[ev];
      const def = (DEFAULT_OFFSETS as Record<string, number>)[ev] ?? null;
      return {
        event: ev,
        label: meta.label,
        when: meta.when,
        timed: meta.timed,
        enabled: r.enabled,
        templateKey: r.template_key,
        templateName: r.template_name,
        templateApproved: !!r.wa_template_name,
        offsetHours: r.offset_hours,
        defaultOffset: def,
        range: (OFFSET_RANGES as Record<string, { min: number; max: number }>)[ev] ?? null,
        counts: { sent: r.sent, ready: r.ready, skipped: r.skipped, failed: r.failed, pending: r.pending },
      };
    })
    .sort((a, b) => order.indexOf(a.event) - order.indexOf(b.event));
}

export async function saveAutomation(
  event: ClientEvent,
  input: { enabled: boolean; templateKey: string; offsetHours: number | null },
  user: SessionUser,
): Promise<void> {
  const range = (OFFSET_RANGES as Record<string, { min: number; max: number }>)[event];
  let offset = input.offsetHours;
  if (!range) offset = null;
  else if (offset !== null && (offset < range.min || offset > range.max)) {
    throw new UserError(`Hours must be between ${range.min} and ${range.max}.`);
  }
  await tx(async (db) => {
    const before = await one(`SELECT * FROM message_automations WHERE event = $1 FOR UPDATE`, [event], db);
    if (!before) throw new UserError('Unknown automation.');
    const tpl = await one(`SELECT key FROM message_templates WHERE key = $1 AND channel = 'WHATSAPP'`, [input.templateKey], db);
    if (!tpl) throw new UserError('Choose an existing WhatsApp template.');
    await exec(
      `UPDATE message_automations SET enabled = $2, template_key = $3, offset_hours = $4, updated_at = now() WHERE event = $1`,
      [event, input.enabled, input.templateKey, offset],
      db,
    );
    await audit(
      user,
      'update',
      'message_automation',
      null,
      `WhatsApp automation “${CLIENT_EVENTS[event].label}”: ${input.enabled ? 'on' : 'off'}, template ${input.templateKey}${offset !== null ? `, ${offset} h` : ''}`,
      { enabled: [before.enabled, input.enabled], template: [before.template_key, input.templateKey], offsetHours: [before.offset_hours, offset] },
      db,
    );
  });
}
