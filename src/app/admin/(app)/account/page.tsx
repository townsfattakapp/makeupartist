import { redirect } from 'next/navigation';
import { getSessionUser } from '@/lib/server/auth/session';
import { PageHeader, Panel, KeyValue } from '@/components/admin/primitives';
import { ROLE_LABELS, ROLE_DESCRIPTIONS } from '@/lib/permissions';
import { PasswordForm } from './PasswordForm';

export const metadata = { title: 'Your account' };

export default async function AccountPage({ searchParams }: { searchParams: Promise<{ reset?: string }> }) {
  const user = await getSessionUser();
  if (!user) redirect('/admin/login');
  const { reset } = await searchParams;
  return (
    <div className="max-w-2xl">
      <PageHeader title="Your account" description="Your sign-in details and access level." />
      {(reset || user.mustResetPassword) && (
        <div className="mb-5 rounded-xl border border-warn/30 bg-warn-bg px-4 py-3 text-sm text-warn">
          Please choose your own password before continuing. Temporary passwords, and passwords from the previous system, only work once.
        </div>
      )}
      <div className="space-y-5">
        <Panel title="Profile">
          <KeyValue
            items={[
              { label: 'Name', value: user.name },
              { label: 'Email', value: user.email },
              { label: 'Role', value: ROLE_LABELS[user.role] },
              { label: 'What you can do', value: ROLE_DESCRIPTIONS[user.role], full: true },
            ]}
          />
        </Panel>
        <Panel title="Change password" description="Changing your password signs you out on every other device.">
          <PasswordForm mustReset={user.mustResetPassword} />
        </Panel>
      </div>
    </div>
  );
}
