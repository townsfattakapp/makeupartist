'use client';

import * as React from 'react';
import Link from 'next/link';
import { AlertTriangle, CalendarDays, Clock } from 'lucide-react';
import { setLeadStatusAction } from './actions';
import { LEAD_SOURCE_LABELS, LEAD_STATUS_LABELS, LOST_REASONS, OPEN_LEAD_STATUSES, type LeadSource, type LeadStatus } from '@/lib/constants';
import { formatDate, formatShortDateTime, moneyShort } from '@/lib/format';
import { cn } from '@/lib/cn';
import { Avatar } from '@/components/admin/primitives';
import { Button, Field, FormError, Select, Textarea, useAction } from '@/components/admin/forms';
import { Dialog } from '@/components/admin/overlay';

export interface BoardLead {
  id: string;
  reference: string;
  name: string;
  status: LeadStatus;
  source: LeadSource;
  eventType: string | null;
  eventDate: string | null;
  serviceTitle: string | null;
  estimatedBudget: number | null;
  nextFollowUpAt: string | null;
  assignedName: string | null;
  possibleDuplicate: boolean;
}

/** Pipeline of open leads. Drag cards between stages (desktop) or use the stage tabs (phones). */
export function LeadBoard({ leads, now, canEdit, showMoney }: { leads: BoardLead[]; now: string; canEdit: boolean; showMoney: boolean }) {
  // Local copy for optimistic moves; replaced whenever the server sends a fresh list.
  const [items, setItems] = React.useState(leads);
  const [serverLeads, setServerLeads] = React.useState(leads);
  if (leads !== serverLeads) {
    setServerLeads(leads);
    setItems(leads);
  }
  const [dragId, setDragId] = React.useState<string | null>(null);
  const [over, setOver] = React.useState<LeadStatus | null>(null);
  const [lostFor, setLostFor] = React.useState<BoardLead | null>(null);
  const [mobileStage, setMobileStage] = React.useState<LeadStatus>('NEW');
  const move = useAction(setLeadStatusAction, { onSuccess: () => undefined });
  const nowMs = new Date(now).getTime();

  const moveTo = (lead: BoardLead, status: LeadStatus) => {
    if (lead.status === status) return;
    if (status === 'LOST') return setLostFor(lead);
    const prev = items;
    setItems((xs) => xs.map((x) => (x.id === lead.id ? { ...x, status } : x)));
    move.run({ id: lead.id, status }).then((r) => {
      if (!r.ok) setItems(prev);
    });
  };

  const columns = OPEN_LEAD_STATUSES.map((s) => ({ status: s, leads: items.filter((l) => l.status === s) }));

  const card = (l: BoardLead) => {
    const due = l.nextFollowUpAt ? new Date(l.nextFollowUpAt).getTime() : null;
    const overdue = due !== null && due < nowMs;
    return (
      <li
        key={l.id}
        draggable={canEdit}
        onDragStart={(e) => {
          setDragId(l.id);
          e.dataTransfer.setData('text/plain', l.id);
          e.dataTransfer.effectAllowed = 'move';
        }}
        onDragEnd={() => {
          setDragId(null);
          setOver(null);
        }}
        className={cn(
          'group rounded-xl border border-line bg-surface p-3 shadow-[0_1px_0_rgba(0,0,0,0.02)] transition-shadow hover:border-line-strong',
          canEdit && 'cursor-grab active:cursor-grabbing',
          dragId === l.id && 'opacity-50',
        )}
      >
        <Link href={`/admin/leads/${l.id}`} className="block focus:outline-none" draggable={false}>
          <div className="flex items-start justify-between gap-2">
            <p className="text-sm font-medium text-ink">{l.name}</p>
            {l.assignedName && <Avatar name={l.assignedName} size={22} />}
          </div>
          <p className="mt-0.5 text-[13px] text-muted">
            {[l.eventType ?? l.serviceTitle, LEAD_SOURCE_LABELS[l.source]].filter(Boolean).join(' · ')}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
            {l.eventDate && (
              <span className="inline-flex items-center gap-1 text-ink-2">
                <CalendarDays className="h-3 w-3 text-muted" /> {formatDate(l.eventDate)}
              </span>
            )}
            {showMoney && l.estimatedBudget ? <span className="tabular text-ink-2">{moneyShort(l.estimatedBudget)}</span> : null}
          </div>
          {(l.nextFollowUpAt || l.possibleDuplicate) && (
            <div className="mt-2 flex flex-wrap gap-2 text-[12px]">
              {l.nextFollowUpAt && (
                <span className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5', overdue ? 'bg-bad-bg text-bad' : 'bg-surface-2 text-muted')}>
                  <Clock className="h-3 w-3" /> {overdue ? 'Overdue' : 'Follow up'} {formatShortDateTime(l.nextFollowUpAt)}
                </span>
              )}
              {l.possibleDuplicate && (
                <span className="inline-flex items-center gap-1 rounded-full bg-warn-bg px-2 py-0.5 text-warn">
                  <AlertTriangle className="h-3 w-3" /> Possible duplicate
                </span>
              )}
            </div>
          )}
        </Link>
      </li>
    );
  };

  return (
    <>
      {/* Phones: one stage at a time */}
      <div className="md:hidden">
        <div className="-mx-4 mb-3 flex gap-1.5 overflow-x-auto px-4 pb-1">
          {columns.map((c) => (
            <button
              key={c.status}
              type="button"
              onClick={() => setMobileStage(c.status)}
              className={cn(
                'shrink-0 rounded-full border px-3 py-1.5 text-[13px]',
                mobileStage === c.status ? 'border-ink bg-ink text-bg' : 'border-line bg-surface text-ink-2',
              )}
            >
              {LEAD_STATUS_LABELS[c.status]} <span className="tabular opacity-70">{c.leads.length}</span>
            </button>
          ))}
        </div>
        {columns.find((c) => c.status === mobileStage)!.leads.length === 0 ? (
          <p className="rounded-xl border border-dashed border-line-strong px-4 py-8 text-center text-sm text-muted">No leads at this stage.</p>
        ) : (
          <ul className="space-y-2">{columns.find((c) => c.status === mobileStage)!.leads.map(card)}</ul>
        )}
      </div>

      {/* Desktop: kanban */}
      <div className="hidden gap-3 overflow-x-auto pb-4 md:flex">
        {columns.map((c) => (
          <section
            key={c.status}
            aria-label={LEAD_STATUS_LABELS[c.status]}
            onDragOver={(e) => {
              if (!canEdit || !dragId) return;
              e.preventDefault();
              setOver(c.status);
            }}
            onDragLeave={() => setOver((o) => (o === c.status ? null : o))}
            onDrop={(e) => {
              e.preventDefault();
              const lead = items.find((x) => x.id === e.dataTransfer.getData('text/plain'));
              setOver(null);
              setDragId(null);
              if (lead) moveTo(lead, c.status);
            }}
            className={cn(
              'flex w-64 shrink-0 flex-col rounded-2xl border border-transparent bg-surface-2/60 p-2 transition-colors xl:w-auto xl:min-w-0 xl:flex-1',
              over === c.status && 'border-accent bg-accent-soft/60',
            )}
          >
            <header className="flex items-center justify-between px-1.5 pt-1 pb-2">
              <h2 className="text-[13px] font-medium text-ink">{LEAD_STATUS_LABELS[c.status]}</h2>
              <span className="tabular text-[13px] text-muted">{c.leads.length}</span>
            </header>
            <ul className="min-h-24 space-y-2">{c.leads.map(card)}</ul>
          </section>
        ))}
        {canEdit && (
          <section
            aria-label="Mark as lost"
            onDragOver={(e) => {
              if (!dragId) return;
              e.preventDefault();
              setOver('LOST');
            }}
            onDragLeave={() => setOver((o) => (o === 'LOST' ? null : o))}
            onDrop={(e) => {
              e.preventDefault();
              const lead = items.find((x) => x.id === e.dataTransfer.getData('text/plain'));
              setOver(null);
              setDragId(null);
              if (lead) setLostFor(lead);
            }}
            className={cn(
              'flex w-28 shrink-0 items-center justify-center rounded-2xl border border-dashed border-line-strong p-2 text-center text-[13px] text-muted transition-colors',
              over === 'LOST' && 'border-bad bg-bad-bg text-bad',
              !dragId && 'opacity-60',
            )}
          >
            Drop here to mark as lost
          </section>
        )}
      </div>

      <LostDialog lead={lostFor} onClose={() => setLostFor(null)} onDone={(id) => setItems((xs) => xs.filter((x) => x.id !== id))} />
    </>
  );
}

export function LostDialog({ lead, onClose, onDone }: { lead: { id: string; name: string } | null; onClose: () => void; onDone?: (id: string) => void }) {
  const [reason, setReason] = React.useState('');
  const [note, setNote] = React.useState('');
  const run = useAction(setLeadStatusAction, {
    success: 'Lead marked as lost. Open follow-ups were cancelled.',
    onSuccess: () => {
      if (lead) onDone?.(lead.id);
      setReason('');
      setNote('');
      onClose();
    },
  });
  return (
    <Dialog
      open={!!lead}
      onClose={onClose}
      title={`Mark ${lead?.name ?? 'lead'} as lost`}
      description="The reason feeds the lost-lead report, so you can see why enquiries don’t convert."
      size="sm"
      footer={
        <>
          <Button type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="danger"
            pending={run.pending}
            disabled={!reason}
            onClick={() => lead && run.run({ id: lead.id, status: 'LOST', lostReason: reason, note: note || undefined })}
          >
            Mark as lost
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Reason" name="lost-reason" required>
          <Select name="lost-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Choose a reason" options={LOST_REASONS.map((r) => ({ value: r, label: r }))} />
        </Field>
        <Field label="Details (optional)" name="lost-note">
          <Textarea name="lost-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Went with an artist closer to the venue" />
        </Field>
        <FormError error={run.error} />
      </div>
    </Dialog>
  );
}
