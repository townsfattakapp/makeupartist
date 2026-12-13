import Link from 'next/link';
import { requirePageUser, userCan } from '@/lib/server/auth/guard';
import { getAcademySettings } from '@/lib/server/domain/academy';
import { NoAccess, PageHeader } from '@/components/admin/primitives';
import { AcademyNav } from '../_components/AcademyNav';
import { SettingsForm } from './SettingsForm';

export const metadata = { title: 'Settings · Academy' };

export default async function AcademySettingsPage() {
  const user = await requirePageUser();
  if (!userCan(user, 'academy.view')) return <NoAccess what="the academy" />;
  const s = await getAcademySettings();
  return (
    <>
      <PageHeader
        title="Academy"
        description="How the academy appears on the website."
        actions={
          s.enabled && (
            <Link href="/academy" target="_blank" className="text-[13px] text-accent-ink hover:underline">
              View the academy page ↗
            </Link>
          )
        }
      />
      <AcademyNav active="settings" />
      <div className="max-w-3xl">
        <SettingsForm initial={s} canEdit={userCan(user, 'academy.manage')} />
      </div>
    </>
  );
}
