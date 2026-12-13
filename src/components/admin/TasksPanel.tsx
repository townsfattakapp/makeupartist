'use client';

import * as React from 'react';
import { Plus } from 'lucide-react';
import { createTaskAction, setTaskStatusAction } from '@/app/admin/(app)/common-actions';
import { TASK_TYPES, options, type TaskType } from '@/lib/constants';
import { formatDateTime } from '@/lib/format';
import { cn } from '@/lib/cn';
import { Button, Field, FormError, Input, Select, Textarea, formValues, useAction } from './forms';
import { Dialog } from './overlay';

export interface TaskItem {
  id: string;
  type: TaskType;
  title: string;
  notes: string | null;
  dueAt: string;
  status: 'OPEN' | 'DONE' | 'CANCELLED';
  assignedName: string | null;
}

type Links = { leadId?: string; customerId?: string; bookingId?: string; projectId?: string };

/** Open follow-ups and reminders for one record, with quick add and complete. */
export function TasksPanel({
  tasks,
  links,
  canEdit,
  now,
  today,
  team = [],
  defaultType = 'FOLLOW_UP',
}: {
  tasks: TaskItem[];
  links: Links;
  canEdit: boolean;
  /** Server time (ISO) so overdue highlighting matches between server and browser. */
  now: string;
  today: string;
  team?: { id: string; name: string }[];
  defaultType?: TaskType;
}) {
  const [open, setOpen] = React.useState(false);
  const [showDone, setShowDone] = React.useState(false);
  const toggle = useAction(setTaskStatusAction);
  const create = useAction(createTaskAction, { success: 'Task added.', onSuccess: () => setOpen(false) });

  const openTasks = tasks.filter((t) => t.status === 'OPEN');
  const doneTasks = tasks.filter((t) => t.status === 'DONE');
  const nowMs = new Date(now).getTime();

  return (
    <div>
      {openTasks.length === 0 ? (
        <p className="text-sm text-muted">No open tasks.</p>
      ) : (
        <ul className="space-y-2">
          {openTasks.map((t) => {
            const overdue = new Date(t.dueAt).getTime() < nowMs;
            return (
              <li key={t.id} className="flex items-start gap-3">
                <input
                  type="checkbox"
                  aria-label={`Mark “${t.title}” done`}
                  className="mt-1 h-4 w-4 shrink-0 accent-[var(--ink)]"
                  disabled={!canEdit || toggle.pending}
                  onChange={() => toggle.run({ id: t.id, status: 'DONE' })}
                />
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-ink">{t.title}</p>
                  <p className={cn('text-[13px]', overdue ? 'font-medium text-bad' : 'text-muted')}>
                    {TASK_TYPES[t.type]} · {overdue ? 'Overdue · ' : ''}
                    {formatDateTime(t.dueAt)}
                    {t.assignedName ? ` · ${t.assignedName}` : ''}
                  </p>
                  {t.notes && <p className="mt-0.5 text-[13px] text-ink-2">{t.notes}</p>}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        {canEdit && (
          <Button type="button" size="sm" onClick={() => setOpen(true)}>
            <Plus className="h-3.5 w-3.5" /> Add task
          </Button>
        )}
        {doneTasks.length > 0 && (
          <button type="button" className="text-[13px] text-muted hover:text-ink" onClick={() => setShowDone((v) => !v)}>
            {showDone ? 'Hide' : 'Show'} {doneTasks.length} completed
          </button>
        )}
      </div>
      {showDone && (
        <ul className="mt-3 space-y-1.5">
          {doneTasks.map((t) => (
            <li key={t.id} className="flex items-start gap-3 text-[13px] text-muted">
              <input
                type="checkbox"
                checked
                aria-label={`Reopen “${t.title}”`}
                className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--ink)]"
                disabled={!canEdit || toggle.pending}
                onChange={() => toggle.run({ id: t.id, status: 'OPEN' })}
              />
              <span className="line-through">{t.title}</span>
            </li>
          ))}
        </ul>
      )}

      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Add task"
        size="sm"
        footer={
          <>
            <Button type="button" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="task-form" variant="primary" pending={create.pending}>
              Add task
            </Button>
          </>
        }
      >
        <form
          id="task-form"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            create.run({ ...links, ...formValues(e.currentTarget) });
          }}
        >
          <Field label="Type" name="type">
            <Select name="type" defaultValue={defaultType} options={options.taskType} />
          </Field>
          <Field label="What needs doing" name="title" required error={create.fieldErrors.title}>
            <Input name="title" required maxLength={200} placeholder="Call back about the trial date" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Due date" name="dueDate" required error={create.fieldErrors.dueDate}>
              <Input name="dueDate" type="date" required defaultValue={today} />
            </Field>
            <Field label="Time" name="dueTime">
              <Input name="dueTime" type="time" defaultValue="11:00" />
            </Field>
          </div>
          {team.length > 0 && (
            <Field label="Assign to" name="assignedTo">
              <Select name="assignedTo" placeholder="Anyone" options={team.map((m) => ({ value: m.id, label: m.name }))} />
            </Field>
          )}
          <Field label="Notes" name="notes">
            <Textarea name="notes" rows={2} maxLength={2000} />
          </Field>
          <FormError error={create.error} />
        </form>
      </Dialog>
    </div>
  );
}
