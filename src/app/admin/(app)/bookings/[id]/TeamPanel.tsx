'use client';

import * as React from 'react';
import Link from 'next/link';
import { setAssignmentFeeAction } from '../actions';
import { money } from '@/lib/format';
import { Avatar } from '@/components/admin/primitives';
import { Button, Input, MoneyInput, useAction } from '@/components/admin/forms';

interface Assignment {
  teamMemberId: string;
  name: string;
  role: string | null;
  fee: number | null;
  color: string;
}

/** Who is working this booking, and (for managers) what each person is paid for it. */
export function TeamPanel({ bookingId, assignments, showFees, canEditFees }: { bookingId: string; assignments: Assignment[]; showFees: boolean; canEditFees: boolean }) {
  const [editing, setEditing] = React.useState<string | null>(null);
  const save = useAction(setAssignmentFeeAction, { success: 'Saved.', onSuccess: () => setEditing(null) });

  if (assignments.length === 0) return <p className="text-sm text-muted">No one is assigned yet. Edit the booking to assign the team.</p>;

  return (
    <ul className="space-y-3">
      {assignments.map((a) => (
        <li key={a.teamMemberId}>
          {editing === a.teamMemberId ? (
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                const fd = new FormData(e.currentTarget);
                save.run({ bookingId, teamMemberId: a.teamMemberId, fee: fd.get('fee'), role: fd.get('role') });
              }}
            >
              <p className="text-sm font-medium text-ink">{a.name}</p>
              <div className="grid grid-cols-2 gap-2">
                <Input name="role" aria-label="Role on this booking" placeholder="Role (e.g. hair)" defaultValue={a.role ?? ''} maxLength={100} />
                <MoneyInput name="fee" aria-label="Fee" placeholder="Fee" defaultValue={a.fee ?? ''} />
              </div>
              {save.error && <p className="text-[13px] text-bad">{save.error}</p>}
              <div className="flex gap-2">
                <Button type="submit" size="sm" variant="primary" pending={save.pending}>
                  Save
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(null)}>
                  Cancel
                </Button>
              </div>
            </form>
          ) : (
            <div className="flex items-center gap-3">
              <Avatar name={a.name} color={a.color} />
              <div className="min-w-0 flex-1">
                <Link href={`/admin/team/${a.teamMemberId}`} className="text-sm text-ink hover:underline">
                  {a.name}
                </Link>
                <p className="text-[13px] text-muted">{a.role ?? 'Assigned'}</p>
              </div>
              {showFees && <span className="tabular text-[13px] text-ink-2">{a.fee !== null ? money(a.fee) : <span className="text-muted">No fee</span>}</span>}
              {canEditFees && (
                <button type="button" className="text-[13px] text-accent-ink hover:underline" onClick={() => setEditing(a.teamMemberId)}>
                  Edit
                </button>
              )}
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
