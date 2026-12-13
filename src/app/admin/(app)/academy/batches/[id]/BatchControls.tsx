'use client';

import Link from 'next/link';
import { CheckCircle2, Lock, LockOpen, Pencil, XCircle } from 'lucide-react';
import { ConfirmAction, Menu, menuItemClass } from '@/components/admin/overlay';
import type { BatchStatus } from '@/lib/academy';
import { setBatchStatusAction } from '../../actions';

export function BatchControls({ id, status, activeStudents }: { id: string; status: BatchStatus; activeStudents: number }) {
  return (
    <Menu>
      <Link href={`/admin/academy/batches/${id}/edit`} className={menuItemClass} role="menuitem">
        <Pencil className="h-4 w-4 text-muted" /> Edit batch
      </Link>
      {status === 'OPEN' && (
        <ConfirmAction
          label={<><Lock className="h-4 w-4 text-muted" /> Close enrolment</>}
          variant="ghost"
          className={menuItemClass}
          title="Close enrolment?"
          description="The batch leaves the website and no one else can be enrolled. Students already enrolled are not affected."
          confirmLabel="Close enrolment"
          action={() => setBatchStatusAction({ id, status: 'CLOSED' })}
          success="Enrolment closed."
        />
      )}
      {status === 'CLOSED' && (
        <ConfirmAction
          label={<><LockOpen className="h-4 w-4 text-muted" /> Reopen enrolment</>}
          variant="ghost"
          className={menuItemClass}
          title="Reopen enrolment?"
          description="The batch shows on the website again if it has not started and its course is published."
          confirmLabel="Reopen"
          action={() => setBatchStatusAction({ id, status: 'OPEN' })}
          success="Enrolment reopened."
        />
      )}
      {(status === 'OPEN' || status === 'CLOSED') && (
        <ConfirmAction
          label={<><CheckCircle2 className="h-4 w-4 text-muted" /> Mark completed</>}
          variant="ghost"
          className={menuItemClass}
          title="Mark the batch completed?"
          description={`${activeStudents} enrolled student${activeStudents === 1 ? '' : 's'} will be marked as completed. Students who dropped out are not changed. Fees still due stay due.`}
          confirmLabel="Mark completed"
          action={() => setBatchStatusAction({ id, status: 'COMPLETED' })}
          success="Batch completed."
        />
      )}
      {(status === 'OPEN' || status === 'CLOSED') && (
        <ConfirmAction
          label={<><XCircle className="h-4 w-4 text-muted" /> Cancel batch</>}
          variant="ghost"
          className={menuItemClass}
          title="Cancel this batch?"
          description={
            activeStudents > 0
              ? `${activeStudents} student${activeStudents === 1 ? ' is' : 's are'} still enrolled. Record each student as dropped out (with any refund) before cancelling.`
              : 'The batch leaves the website and its teaching time is removed from the calendar.'
          }
          confirmLabel="Cancel batch"
          confirmVariant="danger"
          action={() => setBatchStatusAction({ id, status: 'CANCELLED' })}
          success="Batch cancelled."
        />
      )}
    </Menu>
  );
}
