import { PageHeader, Tabs } from '@/components/admin/primitives';
import { can, type Role } from '@/lib/permissions';

export type SettingsTab = 'rules' | 'policies' | 'users' | 'integrations' | 'automations' | 'audit';

/** Page title plus the tabs this person is allowed to open. */
export function SettingsHeader({ role, active, description }: { role: Role; active: SettingsTab; description?: string }) {
  const tabs = [
    can(role, 'settings.manage') && { key: 'rules', href: '/admin/settings', label: 'Booking rules' },
    can(role, 'settings.manage') && { key: 'policies', href: '/admin/settings/policies', label: 'Policies & charges' },
    can(role, 'users.manage') && { key: 'users', href: '/admin/settings/users', label: 'Users & roles' },
    can(role, 'settings.manage') && { key: 'integrations', href: '/admin/settings/integrations', label: 'Integrations' },
    can(role, 'settings.manage') && { key: 'automations', href: '/admin/settings/automations', label: 'WhatsApp automations' },
    can(role, 'audit.view') && { key: 'audit', href: '/admin/settings/audit', label: 'Audit log' },
  ].filter(Boolean) as { key: string; href: string; label: string }[];
  return (
    <>
      <PageHeader title="Settings" description={description} />
      {tabs.length > 1 && <Tabs items={tabs} active={active} />}
    </>
  );
}
