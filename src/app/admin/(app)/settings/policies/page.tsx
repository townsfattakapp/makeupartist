import Link from 'next/link';
import { requirePageUser, userCan } from '@/lib/server/auth/guard';
import { loadSettings } from '@/lib/server/domain/settings';
import { NoAccess } from '@/components/admin/primitives';
import { formatDate } from '@/lib/format';
import { SettingsHeader } from '../SettingsHeader';
import { PoliciesForm } from './PoliciesForm';

export const metadata = { title: 'Policies & charges' };

export default async function PoliciesPage() {
  const user = await requirePageUser();
  if (!userCan(user, 'settings.manage')) return <NoAccess what="studio policies" />;
  // Uncached read: this form must show what is stored right now.
  const s = await loadSettings();

  return (
    <div className="max-w-4xl">
      <SettingsHeader role={user.role} active="policies" description="Extra charges, payments, cancellations and date changes. The website and your team use exactly these values." />
      <div className="mb-5 rounded-xl border border-line bg-surface px-4 py-3 text-[13px] leading-relaxed text-ink-2">
        <p>
          <span className="font-medium text-ink">Version {s.policiesVersion}</span>
          {s.policiesUpdatedOn ? ` · last changed ${formatDate(s.policiesUpdatedOn, 'long')}` : ' · not changed yet'}.{' '}
          Every website request records the version the client agreed to. A confirmed booking keeps the policies it was confirmed under, so changes here
          apply to new bookings only.
        </p>
        <p className="mt-1.5">
          Leave an amount blank if you agree it booking by booking: the website then says it is set out in the quotation. Clients see the result on the{' '}
          <Link href="/policies" target="_blank" className="text-accent-ink underline underline-offset-2">
            booking &amp; cancellation policy
          </Link>{' '}
          page.
        </p>
      </div>
      <PoliciesForm
        initial={{
          legalName: s.legalName,
          grievanceContact: s.grievanceContact,
          overtimeRate: s.overtimeRate,
          overtimeIncrementMinutes: s.overtimeIncrementMinutes,
          overtimeGraceMinutes: s.overtimeGraceMinutes,
          earlyStartBefore: s.earlyStartBefore,
          earlyStartFee: s.earlyStartFee,
          advancePercent: s.advancePercent,
          advanceRefundable: s.advanceRefundable,
          cancellationTiers: s.cancellationTiers,
          rescheduleFreeUntilDays: s.rescheduleFreeUntilDays,
          rescheduleFee: s.rescheduleFee,
          rescheduleMaxCount: s.rescheduleMaxCount,
          rescheduleWindowMonths: s.rescheduleWindowMonths,
          balanceDueDaysBefore: s.balanceDueDaysBefore,
          quoteValidityDays: s.quoteValidityDays,
          holdDays: s.holdDays,
          travelPolicy: s.travelPolicy,
          trialPolicy: s.trialPolicy,
          policyNotes: s.policyNotes,
        }}
      />
    </div>
  );
}
