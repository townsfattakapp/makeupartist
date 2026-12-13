import { Tabs } from '@/components/admin/primitives';

const ITEMS = [
  { key: 'applications', href: '/admin/academy', label: 'Applications' },
  { key: 'students', href: '/admin/academy/students', label: 'Students' },
  { key: 'courses', href: '/admin/academy/courses', label: 'Courses & batches' },
  { key: 'settings', href: '/admin/academy/settings', label: 'Settings' },
] as const;

/** Section tabs shared by the academy screens. */
export function AcademyNav({ active, counts }: { active: (typeof ITEMS)[number]['key']; counts?: Partial<Record<(typeof ITEMS)[number]['key'], number>> }) {
  return <Tabs items={ITEMS.map((i) => ({ ...i, count: counts?.[i.key] }))} active={active} />;
}
