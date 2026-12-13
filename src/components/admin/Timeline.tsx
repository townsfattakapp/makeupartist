'use client';

import * as React from 'react';
import { Banknote, CircleDot, FileText, MessageCircle, Phone, Repeat, StickyNote, Users } from 'lucide-react';
import { addNoteAction } from '@/app/admin/(app)/common-actions';
import { ACTIVITY_TYPES, type ActivityType } from '@/lib/constants';
import { formatDateTime } from '@/lib/format';
import { cn } from '@/lib/cn';
import type { ActionResult } from '@/lib/action-result';
import { Button, Segmented, Textarea, useAction } from './forms';

export interface TimelineItem {
  id: string;
  type: ActivityType;
  body: string;
  createdByName: string | null;
  createdAt: string;
}

type Links = { leadId?: string; customerId?: string; bookingId?: string; projectId?: string };

const ICONS: Partial<Record<ActivityType, React.ComponentType<{ className?: string }>>> = {
  NOTE: StickyNote,
  CALL: Phone,
  WHATSAPP: MessageCircle,
  MEETING: Users,
  PAYMENT: Banknote,
  STATUS_CHANGE: Repeat,
  QUOTATION: FileText,
};

const NOTE_TYPES = [
  { value: 'NOTE', label: 'Note' },
  { value: 'CALL', label: 'Call' },
  { value: 'WHATSAPP', label: 'WhatsApp' },
  { value: 'MEETING', label: 'Meeting' },
] as const;
type NoteType = (typeof NOTE_TYPES)[number]['value'];

/** Activity history with a composer for notes and logged conversations. */
export function Timeline({
  items,
  links,
  canWrite,
  emptyText = 'Nothing has been logged yet.',
  action = addNoteAction,
  hint,
}: {
  items: TimelineItem[];
  links: Links;
  canWrite: boolean;
  emptyText?: string;
  /** Server Action that records the entry; receives { ...links, type, body }. Defaults to a plain note. */
  action?: (input: Links & { type: NoteType; body: string }) => Promise<ActionResult<unknown>>;
  hint?: React.ReactNode;
}) {
  const [type, setType] = React.useState<NoteType>('NOTE');
  const [body, setBody] = React.useState('');
  const { run, pending, error } = useAction(action, { onSuccess: () => setBody('') });

  return (
    <div>
      {canWrite && (
        <form
          className="mb-5 rounded-xl border border-line bg-surface-2/40 p-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (body.trim()) run({ ...links, type, body });
          }}
        >
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <Segmented value={type} onChange={setType} options={[...NOTE_TYPES]} />
          </div>
          <Textarea
            name="timeline-body"
            aria-label="Note"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={type === 'NOTE' ? 'Add a note for the team…' : `What was discussed on the ${ACTIVITY_TYPES[type].toLowerCase()}?`}
            rows={2}
            invalid={!!error}
          />
          {error && <p className="mt-1 text-[13px] text-bad">{error}</p>}
          <div className="mt-2 flex items-center justify-between gap-3">
            <p className="text-[13px] text-muted">{hint}</p>
            <Button type="submit" size="sm" variant="primary" pending={pending} disabled={!body.trim()}>
              Save
            </Button>
          </div>
        </form>
      )}
      {items.length === 0 ? (
        <p className="text-sm text-muted">{emptyText}</p>
      ) : (
        <ol className="relative space-y-4 before:absolute before:top-1 before:bottom-1 before:left-[11px] before:w-px before:bg-line">
          {items.map((a) => {
            const Icon = ICONS[a.type] ?? CircleDot;
            const human = ['NOTE', 'CALL', 'WHATSAPP', 'MEETING', 'EMAIL', 'SMS'].includes(a.type);
            return (
              <li key={a.id} className="relative flex gap-3">
                <span className={cn('relative z-10 mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-line bg-surface', human ? 'text-ink' : 'text-muted')}>
                  <Icon className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className={cn('text-sm whitespace-pre-line break-words', human ? 'text-ink' : 'text-ink-2')}>{a.body}</p>
                  <p className="mt-0.5 text-[13px] text-muted">
                    {ACTIVITY_TYPES[a.type]} · {a.createdByName ?? 'System'} · {formatDateTime(a.createdAt)}
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
