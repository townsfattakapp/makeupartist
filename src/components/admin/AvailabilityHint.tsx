'use client';

import * as React from 'react';
import { checkAvailabilityAction } from '@/app/admin/(app)/bookings/actions';

type Result = { conflicts: { code: string; message: string }[]; warnings: string[] };

/** Live preview of what the server will check when the booking holds this date. */
export function AvailabilityHint({ bookingId, date, start, end, assignees }: { bookingId?: string; date: string; start: string; end: string; assignees: string[] }) {
  const key = `${date}|${start}|${end}|${assignees.join(',')}`;
  // The last answer and the inputs it was for; "loading" means the inputs have changed since.
  const [checked, setChecked] = React.useState<{ key: string; result: Result | null } | null>(null);
  const result = checked?.result ?? null;
  const loading = !!date && checked?.key !== key;

  React.useEffect(() => {
    if (!date) return;
    const t = setTimeout(async () => {
      const res = await checkAvailabilityAction({ id: bookingId ?? null, date, start: start || null, end: end || null, assignees });
      setChecked((prev) => ({ key, result: res.ok ? res.data : (prev?.result ?? null) }));
    }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (!result) return loading ? <p className="mt-3 text-[13px] text-muted">Checking availability…</p> : null;
  const conflicts = result.conflicts.filter((c) => c.code !== 'NO_TIME');
  const noTime = result.conflicts.some((c) => c.code === 'NO_TIME');

  return (
    <div className="mt-3 space-y-2 text-[13px]" aria-live="polite">
      {conflicts.length === 0 && !noTime && <p className="rounded-lg bg-ok-bg px-3 py-2 text-ok">This time is free for the selected team.</p>}
      {noTime && conflicts.length === 0 && <p className="rounded-lg bg-surface-2 px-3 py-2 text-muted">Add a start time to check for overlaps.</p>}
      {conflicts.map((c, i) => (
        <p key={i} className="rounded-lg bg-bad-bg px-3 py-2 text-bad">
          {c.message}
        </p>
      ))}
      {result.warnings.map((w, i) => (
        <p key={i} className="rounded-lg bg-warn-bg px-3 py-2 text-warn">
          {w}
        </p>
      ))}
    </div>
  );
}
