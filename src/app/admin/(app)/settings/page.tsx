import { redirect } from 'next/navigation';
import { requirePageUser, userCan } from '@/lib/server/auth/guard';
import { loadSettings } from '@/lib/server/domain/settings';
import { NoAccess } from '@/components/admin/primitives';
import { formatDateTime, todayISO } from '@/lib/format';
import { SettingsHeader } from './SettingsHeader';
import { BookingRulesForm } from './BookingRulesForm';

export const metadata = { title: 'Settings' };

export default async function SettingsPage() {
  const user = await requirePageUser();
  if (!userCan(user, 'settings.manage')) {
    if (userCan(user, 'users.manage')) redirect('/admin/settings/users');
    if (userCan(user, 'audit.view')) redirect('/admin/settings/audit');
    return <NoAccess what="studio settings" />;
  }
  // Uncached read: this form must show what is stored right now.
  const s = await loadSettings();

  return (
    <div className="max-w-4xl">
      <SettingsHeader role={user.role} active="rules" description="Rules that decide availability and how documents are numbered." />
      <p className="mb-4 text-[13px] text-muted">
        The studio name, contact details and website text are edited under Website. Last changed {formatDateTime(s.updatedAt)}.
      </p>
      <BookingRulesForm
        year={todayISO().slice(2, 4)}
        initial={{
          dailyCapacity: s.dailyCapacity,
          defaultSessionMinutes: s.defaultSessionMinutes,
          travelBufferMinutes: s.travelBufferMinutes,
          minNoticeDays: s.minNoticeDays,
          bookingWindowMonths: s.bookingWindowMonths,
          workingDays: s.workingDays,
          earliestStart: s.earliestStart,
          latestStart: s.latestStart,
          referencePrefix: s.referencePrefix,
          receiptFooter: s.receiptFooter,
          gstNumber: s.gstNumber,
        }}
      />
    </div>
  );
}
