import Link from 'next/link';
import { requirePageUser, userCan } from '@/lib/server/auth/guard';
import { listTemplates } from '@/lib/server/domain/messages';
import { loadPolicies } from '@/lib/server/domain/settings';
import { listAutomations } from '@/lib/server/whatsapp/automations';
import { whatsappConfig, whatsappEnvPresence } from '@/lib/server/whatsapp/config';
import { NoAccess, Panel } from '@/components/admin/primitives';
import { SettingsHeader } from '../SettingsHeader';
import { AutomationRow } from './AutomationRow';

export const metadata = { title: 'WhatsApp automations' };

export default async function AutomationsPage() {
  const user = await requirePageUser();
  if (!userCan(user, 'settings.manage')) return <NoAccess what="WhatsApp automation settings" />;

  const [automations, templates, policies] = await Promise.all([listAutomations(), listTemplates(), loadPolicies()]);
  const cfg = whatsappConfig();
  const cronSet = whatsappEnvPresence().CRON_SECRET;
  const options = templates.filter((t) => t.channel === 'WHATSAPP').map((t) => ({ value: t.key, label: t.isActive ? t.name : `${t.name} (inactive)`, approved: !!t.waTemplateName }));

  const offsetHint = (event: string): string | null => {
    switch (event) {
      case 'EVENT_REMINDER':
        return 'Negative: before the start time. −24 is a day before.';
      case 'ADVANCE_REMINDER':
        return policies.holdDays ? `After the date was put on hold. Holds expire after ${policies.holdDays} day(s).` : 'After the date was put on hold.';
      case 'THANK_YOU':
        return 'After the appointment ends.';
      case 'BALANCE_REMINDER':
        return '0 sends at 10 am on the due date; −24 a day earlier.';
      default:
        return null;
    }
  };
  const timed = automations.filter((a) => a.timed);
  const instant = automations.filter((a) => !a.timed);
  const toRow = (a: (typeof automations)[number]) => ({ ...a, offsetHint: offsetHint(a.event) });

  return (
    <div className="max-w-4xl">
      <SettingsHeader role={user.role} active="automations" description="Which booking messages go to clients on WhatsApp, with which template, and when." />
      <div className="space-y-5">
        <Panel title="How automatic messages work">
          <ul className="list-disc space-y-1.5 pl-5 text-[13px] text-ink-2">
            <li>
              {cfg.canSend ? (
                'The WhatsApp Business API is connected. A message goes out automatically only when the client agreed to WhatsApp updates (the consent box on the booking form, or recorded on their client page) and every detail in the template is filled in.'
              ) : (
                <>
                  Free mode: each message is written for you and waits in{' '}
                  <Link href="/admin/messages?tab=ready" className="text-accent-ink hover:underline">
                    Messages → Ready to send
                  </Link>
                  . One tap opens it in your own WhatsApp with the client’s number and text filled in, and you press send. Nothing is charged. (Automatic
                  sending needs the paid WhatsApp Business API:{' '}
                  <Link href="/admin/settings/integrations" className="text-accent-ink hover:underline">
                    Integrations
                  </Link>
                  .)
                </>
              )}
            </li>
            <li>Without consent, or when a detail such as the event time is missing, the message waits in Ready to send instead of going out.</li>
            <li>A client who replies STOP is never messaged again until they send START. Their waiting messages are skipped.</li>
            <li>More than 24 hours after a client last wrote, WhatsApp only accepts templates approved by Meta. Add the approved name to the template under Messages → Templates.</li>
            <li>Messages that no longer apply (the booking was cancelled, the balance was paid, the date moved) are skipped automatically, and nothing is ever sent twice.</li>
          </ul>
        </Panel>

        <Panel title="When something happens" description="Sent straight after the change. Failed attempts are retried when the reminders scheduler runs." bodyClassName="p-0 sm:p-0">
          <ul className="divide-y divide-line">
            {instant.map((a) => (
              <AutomationRow key={a.event} a={toRow(a)} templates={options} apiConnected={cfg.canSend} />
            ))}
          </ul>
        </Panel>

        <Panel
          title="Reminders and follow-ups"
          description={
            cronSet
              ? 'Prepared whenever the team opens the admin (checked at most every 10 minutes), and by the scheduled job in Settings → Integrations.'
              : 'Prepared whenever the team opens the admin (checked at most every 10 minutes). No scheduler or paid service is needed.'
          }
          bodyClassName="p-0 sm:p-0"
        >
          {policies.balanceDueDaysBefore === null && (
            <p className="border-b border-line px-4 py-3 text-[13px] text-warn sm:px-5">
              No balance due date is set in{' '}
              <Link href="/admin/settings/policies" className="underline">
                Policies & charges
              </Link>
              , so balance reminders are not sent.
            </p>
          )}
          <ul className="divide-y divide-line">
            {timed.map((a) => (
              <AutomationRow key={a.event} a={toRow(a)} templates={options} apiConnected={cfg.canSend} />
            ))}
          </ul>
        </Panel>
      </div>
    </div>
  );
}
