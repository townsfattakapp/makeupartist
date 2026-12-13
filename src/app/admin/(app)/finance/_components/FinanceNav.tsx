import { Tabs } from '@/components/admin/primitives';

const ITEMS = [
  { key: 'overview', href: '/admin/finance', label: 'Overview' },
  { key: 'payments', href: '/admin/finance/payments', label: 'Payments' },
  { key: 'expenses', href: '/admin/finance/expenses', label: 'Expenses' },
  { key: 'recurring', href: '/admin/finance/recurring', label: 'Recurring' },
  { key: 'receivables', href: '/admin/finance/receivables', label: 'Receivables' },
];

/** Section tabs shared by every finance screen. */
export function FinanceNav({ active }: { active: (typeof ITEMS)[number]['key'] }) {
  return (
    <div className="no-print">
      <Tabs items={ITEMS} active={active} />
    </div>
  );
}
