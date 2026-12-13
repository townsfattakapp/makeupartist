'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Ban, CheckCheck, Pencil, Plus, Trash2 } from 'lucide-react';
import { archiveProjectAction, cancelProjectAction, confirmProjectSessionsAction } from '../actions';
import { Button, useAction } from '@/components/admin/forms';
import { ConfirmAction, Menu, menuItemClass } from '@/components/admin/overlay';
import { LinkButton } from '@/components/admin/primitives';
import { CancelDialog, type CancelMoney } from '@/components/admin/CancelDialog';

export function ProjectActions({
  project,
  canEdit,
  canConfirm,
  canAddSession,
  unconfirmed,
  hasPayments,
  today,
  cancelMoney,
  canRecordRefund,
}: {
  project: { id: string; reference: string; status: string };
  canEdit: boolean;
  canConfirm: boolean;
  canAddSession: boolean;
  unconfirmed: number;
  hasPayments: boolean;
  today: string;
  /** Money for the cancellation preview; null when the viewer cannot see money. */
  cancelMoney: CancelMoney | null;
  canRecordRefund: boolean;
}) {
  const router = useRouter();
  const [cancelOpen, setCancelOpen] = React.useState(false);
  const closed = project.status === 'CANCELLED' || project.status === 'COMPLETED';
  const confirmAll = useAction(confirmProjectSessionsAction, {
    success: (d) =>
      d.failed.length
        ? `${d.confirmed} confirmed. Not confirmed: ${d.failed.map((f) => `${f.reference} (${f.reason})`).join('; ')}`
        : `${d.confirmed} session${d.confirmed === 1 ? '' : 's'} confirmed. Their dates are now held.`,
  });

  return (
    <>
      {canAddSession && !closed && (
        <LinkButton href={`/admin/bookings/new?project=${project.id}`} variant={unconfirmed > 0 && canConfirm ? 'secondary' : 'primary'}>
          <Plus className="h-4 w-4" /> Add session
        </LinkButton>
      )}
      {canConfirm && !closed && unconfirmed > 0 && (
        <Button type="button" variant="primary" pending={confirmAll.pending} onClick={() => confirmAll.run({ id: project.id })}>
          <CheckCheck className="h-4 w-4" /> Confirm {unconfirmed} session{unconfirmed === 1 ? '' : 's'}
        </Button>
      )}
      {canEdit && (
        <Menu>
          {!closed && (
            <Link href={`/admin/projects/${project.id}/edit`} className={menuItemClass} role="menuitem">
              <Pencil className="h-4 w-4 text-muted" /> Edit project
            </Link>
          )}
          {canConfirm && !closed && (
            <button type="button" className={menuItemClass} role="menuitem" onClick={() => setCancelOpen(true)}>
              <Ban className="h-4 w-4 text-muted" /> Cancel project
            </button>
          )}
          {!hasPayments && (
            <ConfirmAction
              label={<><Trash2 className="h-4 w-4 text-muted" /> Delete</>}
              variant="ghost"
              className={menuItemClass}
              title={`Delete ${project.reference}?`}
              description="Only for projects created by mistake. The project and its sessions are removed from lists and the calendar."
              confirmLabel="Delete project"
              confirmVariant="danger"
              success="Project deleted."
              action={() => archiveProjectAction({ id: project.id })}
              onDone={() => router.push('/admin/projects')}
            />
          )}
        </Menu>
      )}

      {cancelOpen && (
        <CancelDialog
          open
          onClose={() => setCancelOpen(false)}
          title={`Cancel ${project.reference}`}
          noun="Project"
          intro="Every session that is not completed is cancelled and its date released. The charge and refund are worked out on the whole project, using the date of the next session."
          money={cancelMoney}
          today={today}
          canRecordRefund={canRecordRefund}
          action={(i) => cancelProjectAction({ id: project.id, ...i })}
        />
      )}
    </>
  );
}
