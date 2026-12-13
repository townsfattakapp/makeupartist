'use client';

import { useRouter } from 'next/navigation';
import { ConfirmAction, menuItemClass } from '@/components/admin/overlay';
import { archiveCustomerAction } from '../actions';

export function ArchiveCustomer({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  return (
    <ConfirmAction
      label="Archive customer"
      variant="ghost"
      className={menuItemClass}
      title={`Archive ${name}?`}
      description="Archived customers disappear from lists and search. Their past bookings and payments stay in reports. Customers with active bookings cannot be archived."
      confirmLabel="Archive"
      confirmVariant="danger"
      success="Customer archived."
      action={() => archiveCustomerAction({ id })}
      onDone={() => router.push('/admin/customers')}
    />
  );
}
