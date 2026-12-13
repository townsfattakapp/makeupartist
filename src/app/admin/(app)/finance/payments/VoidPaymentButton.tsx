'use client';

import { voidPaymentAction } from '../actions';
import { ConfirmAction } from '@/components/admin/overlay';

export function VoidPaymentButton({ id, receiptNumber }: { id: string; receiptNumber: string }) {
  return (
    <ConfirmAction
      label="Void"
      size="sm"
      variant="ghost"
      className="h-7 px-2 text-[13px] text-muted"
      title={`Void ${receiptNumber}?`}
      description="Use this when a payment was entered by mistake. It stays in the ledger, marked void, and no longer counts as received. To return money to a client, record a refund instead."
      confirmLabel="Void payment"
      confirmVariant="danger"
      reason={{ label: 'Reason', required: true, placeholder: 'Entered twice' }}
      success="Payment voided."
      action={(i) => voidPaymentAction({ id, reason: i.reason })}
    />
  );
}
