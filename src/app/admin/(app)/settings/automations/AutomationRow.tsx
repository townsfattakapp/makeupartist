'use client';

import * as React from 'react';
import { saveAutomationAction } from './actions';
import { Button, Checkbox, Field, Input, Select, useAction } from '@/components/admin/forms';
import { Badge } from '@/components/admin/primitives';
import type { ClientEvent } from '@/lib/constants';

export interface AutomationValue {
  event: ClientEvent;
  label: string;
  when: string;
  timed: boolean;
  enabled: boolean;
  templateKey: string;
  templateApproved: boolean;
  offsetHours: number | null;
  defaultOffset: number | null;
  range: { min: number; max: number } | null;
  offsetHint: string | null;
  counts: { sent: number; ready: number; skipped: number; failed: number; pending: number };
}

export function AutomationRow({ a, templates, apiConnected }: { a: AutomationValue; templates: { value: string; label: string; approved: boolean }[]; apiConnected: boolean }) {
  const [enabled, setEnabled] = React.useState(a.enabled);
  const [templateKey, setTemplateKey] = React.useState(a.templateKey);
  const [offset, setOffset] = React.useState(a.offsetHours === null ? '' : String(a.offsetHours));
  const save = useAction(saveAutomationAction, { success: 'Automation saved.' });

  const offsetNum = offset.trim() === '' ? null : Number(offset);
  const offsetBad = offsetNum !== null && (!Number.isInteger(offsetNum) || (a.range && (offsetNum < a.range.min || offsetNum > a.range.max)));
  const dirty = enabled !== a.enabled || templateKey !== a.templateKey || (a.range ? offsetNum !== a.offsetHours : false);
  const tpl = templates.find((t) => t.value === templateKey);
  const missingTemplate = !tpl;
  const total = a.counts.sent + a.counts.ready + a.counts.skipped + a.counts.failed + a.counts.pending;

  return (
    <li className="px-4 py-4 sm:px-5">
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (offsetBad) return;
          save.run({ event: a.event, enabled, templateKey, offsetHours: a.range ? offsetNum : null });
        }}
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <Checkbox checked={enabled} onChange={(e) => setEnabled(e.target.checked)} label={a.label} description={a.when} />
          <div className="flex flex-wrap gap-1.5 sm:justify-end">
            {!enabled ? <Badge>Off</Badge> : apiConnected ? <Badge tone="success">Automatic</Badge> : <Badge tone="info">Ready to send</Badge>}
            {enabled && apiConnected && tpl && !tpl.approved && <Badge tone="warning">Needs Meta template after 24 h</Badge>}
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_12rem]">
          <Field label="Template" name={`tpl-${a.event}`} error={missingTemplate ? 'This template no longer exists. Choose another.' : undefined}>
            <Select
              name={`tpl-${a.event}`}
              value={templateKey}
              onChange={(e) => setTemplateKey(e.target.value)}
              options={[...(missingTemplate ? [{ value: templateKey, label: `${templateKey} (missing)` }] : []), ...templates.map((t) => ({ value: t.value, label: `${t.label}${t.approved ? ' · Meta approved' : ''}` }))]}
            />
          </Field>
          {a.range && (
            <Field
              label="Hours"
              name={`off-${a.event}`}
              error={offsetBad ? `Between ${a.range.min} and ${a.range.max}.` : undefined}
              hint={a.offsetHint ?? undefined}
            >
              <Input
                name={`off-${a.event}`}
                type="number"
                inputMode="numeric"
                step={1}
                min={a.range.min}
                max={a.range.max}
                value={offset}
                placeholder={a.defaultOffset === null ? '' : String(a.defaultOffset)}
                onChange={(e) => setOffset(e.target.value)}
                invalid={!!offsetBad}
              />
            </Field>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[13px] text-muted">
            {total === 0
              ? 'Nothing in the last 30 days.'
              : `Last 30 days: ${[
                  a.counts.sent && `${a.counts.sent} sent`,
                  a.counts.ready && `${a.counts.ready} waiting to send`,
                  a.counts.pending && `${a.counts.pending} queued`,
                  a.counts.skipped && `${a.counts.skipped} skipped`,
                  a.counts.failed && `${a.counts.failed} failed`,
                ]
                  .filter(Boolean)
                  .join(', ')}.`}
          </p>
          <Button type="submit" size="sm" variant={dirty ? 'primary' : 'secondary'} pending={save.pending} disabled={!dirty || !!offsetBad || missingTemplate}>
            Save
          </Button>
        </div>
      </form>
    </li>
  );
}
