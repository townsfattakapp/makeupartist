import { readdir } from 'node:fs/promises';
import path from 'node:path';
import Link from 'next/link';
import { requirePageUser, userCan } from '@/lib/server/auth/guard';
import { one, many } from '@/lib/server/db';
import { integrationStatus } from '@/lib/server/domain/messages';
import { whatsappConfig, whatsappEnvPresence } from '@/lib/server/whatsapp/config';
import { latestIntegrationEvents } from '@/lib/server/whatsapp/events';
import { Badge, KeyValue, NoAccess, Panel } from '@/components/admin/primitives';
import { formatDateTime, relativeTime } from '@/lib/format';
import { SettingsHeader } from '../SettingsHeader';
import { TestSendForm } from './TestSendForm';

export const metadata = { title: 'Integrations' };

type State = 'connected' | 'builtin' | 'manual' | 'off' | 'attention';

const STATE: Record<State, { label: string; tone: 'success' | 'neutral' | 'warning' | 'info' }> = {
  connected: { label: 'Connected', tone: 'success' },
  builtin: { label: 'Built in', tone: 'info' },
  manual: { label: 'Manual', tone: 'neutral' },
  off: { label: 'Not connected', tone: 'neutral' },
  attention: { label: 'Needs attention', tone: 'warning' },
};

interface Item {
  name: string;
  state: State;
  detail: React.ReactNode;
  needs?: string[];
}

async function databaseStatus(): Promise<Item> {
  try {
    const [info, applied] = await Promise.all([
      one<{ version: string; tz: string }>(`SELECT split_part(version(), ' ', 2) AS version, current_setting('TimeZone') AS tz`),
      many<{ name: string; applied_at: Date }>(`SELECT name, applied_at FROM schema_migrations ORDER BY name`),
    ]);
    let pending: string[] = [];
    try {
      const files = (await readdir(path.join(process.cwd(), 'migrations'))).filter((f) => f.endsWith('.sql'));
      const done = new Set(applied.map((a) => a.name));
      pending = files.filter((f) => !done.has(f)).sort();
    } catch {
      // The migrations folder is not shipped with every deployment; skip the pending check there.
    }
    const last = applied.at(-1);
    return {
      name: 'Database (PostgreSQL)',
      state: pending.length ? 'attention' : 'connected',
      detail: (
        <>
          PostgreSQL {info?.version}, studio time zone {info?.tz}. {applied.length} schema update{applied.length === 1 ? '' : 's'} applied
          {last ? `, latest ${last.name} on ${formatDateTime(last.applied_at)}` : ''}.
          {pending.length > 0 && (
            <span className="mt-1 block text-warn">
              Waiting to be applied: {pending.join(', ')}. Run <code className="font-mono">npm run db:migrate</code>.
            </span>
          )}
        </>
      ),
    };
  } catch {
    return { name: 'Database (PostgreSQL)', state: 'attention', detail: 'The database did not answer. Check DATABASE_URL and that the server is running.' };
  }
}

export default async function IntegrationsPage() {
  const user = await requirePageUser();
  if (!userCan(user, 'settings.manage')) return <NoAccess what="integration settings" />;

  const msg = integrationStatus();
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL;

  const core: Item[] = [
    await databaseStatus(),
    {
      name: 'File storage',
      state: 'builtin',
      detail: 'Uploaded photos, client references and receipts are stored in the database, so they move with backups. Client files are private to signed-in staff.',
    },
    {
      name: 'Website address',
      state: siteUrl ? 'connected' : 'attention',
      detail: siteUrl ? (
        <>
          Search engines and shared links use <span className="font-medium text-ink">{siteUrl}</span>.
        </>
      ) : (
        'Not set, so sitemap and social-share links fall back to localhost. Set it to the live domain before launch.'
      ),
      needs: siteUrl ? undefined : ['NEXT_PUBLIC_SITE_URL'],
    },
  ];

  const messaging: Item[] = [
    { name: msg.whatsappLinks.label, state: 'builtin', detail: msg.whatsappLinks.detail },
    {
      name: msg.sms.label,
      state: msg.sms.configured ? 'connected' : 'off',
      detail: msg.sms.configured
        ? 'Credentials are present. SMS sending is not switched on in this version.'
        : 'No SMS is sent. Reminders go through WhatsApp from the team’s phone.',
      needs: msg.sms.configured ? undefined : ['SMS_PROVIDER', 'SMS_API_KEY'],
    },
    {
      name: msg.email.label,
      state: msg.email.configured ? 'connected' : 'off',
      detail: msg.email.configured
        ? 'Credentials are present. Emailed confirmations are not switched on in this version.'
        : 'No email is sent. New website requests appear in Leads and in the notification bell.',
      needs: msg.email.configured ? undefined : ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASSWORD'],
    },
  ];

  const other: Item[] = [
    {
      name: 'Online payments',
      state: 'manual',
      detail: 'Payments (UPI, cash, bank transfer, card) are recorded by the team against each booking, with a receipt. No payment gateway is connected, so clients cannot pay online through the website.',
    },
    {
      name: 'Instagram',
      state: 'manual',
      detail: 'Posts shown on the website are chosen under Website → Instagram. There is no automatic feed sync.',
    },
  ];

  return (
    <div className="max-w-4xl">
      <SettingsHeader role={user.role} active="integrations" description="What the platform is connected to. Credentials live in the server’s environment settings, never in the database." />
      <div className="space-y-5">
        <IntegrationPanel title="Platform" items={core} />
        <WhatsAppPanel siteUrl={siteUrl} />
        <IntegrationPanel title="Other messaging" items={messaging} />
        <IntegrationPanel title="Payments and social" items={other} />
        <p className="text-[13px] text-muted">
          To connect a service, add the listed environment variables on the server (for local work, in <code className="font-mono">.env.local</code>) and restart the app. This page shows only whether a value is present, never the value itself.
        </p>
      </div>
    </div>
  );
}

const EVENT_LABELS: Record<string, string> = {
  webhook: 'Last webhook call',
  verified: 'Webhook verified',
  rejected: 'Last rejected call',
  error: 'Last processing error',
  cron: 'Last scheduler run',
  test_send: 'Last test message',
};

async function WhatsAppPanel({ siteUrl }: { siteUrl?: string }) {
  const cfg = whatsappConfig();
  const env = whatsappEnvPresence();
  const events = await latestIntegrationEvents().catch(() => ({}) as Awaited<ReturnType<typeof latestIntegrationEvents>>);
  const base = siteUrl?.replace(/\/+$/, '') ?? '';
  const webhookUrl = `${base || 'https://<your-site>'}/api/whatsapp/webhook`;
  const cronUrl = `${base || 'https://<your-site>'}/api/cron/messages`;
  const state: State = cfg.canSend && cfg.canReceive ? 'connected' : cfg.canSend || cfg.canReceive ? 'attention' : 'off';
  const envRows: { key: keyof typeof env; purpose: string }[] = [
    { key: 'WHATSAPP_CLOUD_TOKEN', purpose: 'Permanent access token of a system user with whatsapp_business_messaging' },
    { key: 'WHATSAPP_PHONE_NUMBER_ID', purpose: 'Phone number ID from WhatsApp Manager → API setup (not the phone number itself)' },
    { key: 'WHATSAPP_APP_SECRET', purpose: 'Meta app secret, used to check that webhook calls really come from Meta' },
    { key: 'WHATSAPP_VERIFY_TOKEN', purpose: 'Any long random text; enter the same value when registering the webhook' },
    { key: 'CRON_SECRET', purpose: 'Optional: long random text that switches on the scheduled reminders address below' },
  ];

  return (
    <Panel
      title="WhatsApp Business Cloud API"
      description="Automatic booking messages, two-way chat in Messages and delivery ticks."
      actions={
        <Badge tone={STATE[state].tone} dot={state === 'connected'}>
          {state === 'attention' ? (cfg.canSend ? 'Sending only' : 'Receiving only') : STATE[state].label}
        </Badge>
      }
    >
      <div className="space-y-6">
        <p className="text-[13px] text-ink-2">
          {cfg.canSend
            ? 'Booking messages go out automatically to clients who agreed to WhatsApp updates, according to the WhatsApp automations settings. Everything else waits in Messages → Ready to send.'
            : 'Not connected: the site is in free mode. Booking messages and reminders wait in Messages → Ready to send, and the team sends them from their own WhatsApp with one tap. Connecting the API below is optional and paid: Meta charges a small fee for each message it delivers.'}{' '}
          <Link href="/admin/settings/automations" className="text-accent-ink hover:underline">
            WhatsApp automations
          </Link>
        </p>

        <section>
          <h3 className="mb-2 text-[13px] font-semibold text-ink">Server settings</h3>
          <ul className="divide-y divide-line rounded-lg border border-line">
            {envRows.map((r) => (
              <li key={r.key} className="flex flex-col gap-1 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                <div className="min-w-0">
                  <code className="font-mono text-[13px] text-ink">{r.key}</code>
                  <p className="text-[13px] text-muted">{r.purpose}</p>
                </div>
                <Badge tone={env[r.key] ? 'success' : 'neutral'} className="self-start sm:self-center">
                  {env[r.key] ? 'Set' : 'Missing'}
                </Badge>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[13px] text-muted">
            Optional: <code className="font-mono text-[12px]">WHATSAPP_GRAPH_VERSION</code> Graph API version, in use: {cfg.graphVersion}.
          </p>
        </section>

        <section>
          <h3 className="mb-2 text-[13px] font-semibold text-ink">Connection</h3>
          <KeyValue
            items={[
              { label: 'Webhook URL (callback URL in Meta)', value: <code className="font-mono text-[13px] break-all">{webhookUrl}</code>, full: true },
              { label: 'Webhook field to subscribe', value: <code className="font-mono text-[13px]">messages</code> },
              ...Object.entries(EVENT_LABELS).map(([kind, label]) => {
                const e = (events as Record<string, { at: string; detail: string | null }>)[kind];
                return {
                  label,
                  value: e ? (
                    <span title={formatDateTime(e.at)}>
                      {relativeTime(e.at)}
                      {e.detail && <span className={`block text-[13px] ${kind === 'rejected' || kind === 'error' ? 'text-bad' : 'text-muted'}`}>{e.detail}</span>}
                    </span>
                  ) : (
                    <span className="text-muted">Never</span>
                  ),
                };
              }),
            ]}
          />
          {!base && (
            <p className="mt-2 text-[13px] text-warn">
              Set <code className="font-mono">NEXT_PUBLIC_SITE_URL</code> to the live https address to see the exact URLs. Meta only calls public https addresses.
            </p>
          )}
        </section>

        <section>
          <h3 className="mb-2 text-[13px] font-semibold text-ink">Reminders scheduler</h3>
          <p className="text-[13px] text-ink-2">
            Event reminders, balance and advance reminders and thank-you messages are prepared whenever someone on the team opens the admin (at most every 10 minutes), so
            nothing else is needed. Optional, for times when nobody is signed in (useful once the API sends automatically): call this address every 15 minutes with the
            header <code className="font-mono text-[12px]">Authorization: Bearer &lt;CRON_SECRET&gt;</code>. Running it more often is safe: nothing is queued twice.
          </p>
          <code className="mt-2 block rounded-lg bg-surface-2 px-3 py-2 font-mono text-[12px] break-all text-ink-2">{cronUrl}</code>
          <p className="mt-2 text-[13px] text-muted">
            For example, a server crontab line:{' '}
            <code className="font-mono text-[12px] break-all">*/15 * * * * curl -fsS -H &quot;Authorization: Bearer $CRON_SECRET&quot; {cronUrl}</code>. Vercel Cron Jobs send this header automatically
            when <code className="font-mono text-[12px]">CRON_SECRET</code> is set. {!env.CRON_SECRET && <span>CRON_SECRET is not set, so this address is switched off; reminders are still prepared when the admin is opened.</span>}
          </p>
        </section>

        <section>
          <h3 className="mb-2 text-[13px] font-semibold text-ink">Connect step by step</h3>
          <ol className="list-decimal space-y-1 pl-5 text-[13px] text-ink-2">
            <li>In Meta Business settings, add the studio’s number to a WhatsApp Business account and create an app with the WhatsApp product.</li>
            <li>Create a system user, give it the WhatsApp account, and generate a permanent token with whatsapp_business_messaging and whatsapp_business_management.</li>
            <li>Set the five server settings above and restart the app.</li>
            <li>In the app’s WhatsApp → Configuration, enter the webhook URL and the verify token, then subscribe to “messages”.</li>
            <li>
              Submit the templates in Messages → Templates (“Copy for Meta”) as Utility templates. Once approved, enter each template’s name there so messages can reach clients after 24 hours.
            </li>
            <li>Optionally schedule the reminders address above, then send a test message below.</li>
          </ol>
        </section>

        <section>
          <h3 className="mb-2 text-[13px] font-semibold text-ink">Test message</h3>
          <TestSendForm enabled={cfg.canSend} />
        </section>
      </div>
    </Panel>
  );
}

function IntegrationPanel({ title, items }: { title: string; items: Item[] }) {
  return (
    <Panel title={title} bodyClassName="p-0 sm:p-0">
      <ul className="divide-y divide-line">
        {items.map((it) => (
          <li key={it.name} className="flex flex-col gap-2 px-4 py-3.5 sm:flex-row sm:items-start sm:justify-between sm:gap-6 sm:px-5">
            <div className="min-w-0">
              <p className="text-sm font-medium text-ink">{it.name}</p>
              <p className="mt-0.5 text-[13px] text-ink-2">{it.detail}</p>
              {it.needs && (
                <p className="mt-1.5 text-[13px] text-muted">
                  To connect: {it.needs.map((n, i) => (
                    <span key={n}>
                      {i > 0 && ', '}
                      {/^[A-Z_]+$/.test(n) ? <code className="font-mono text-[12px] text-ink-2">{n}</code> : n}
                    </span>
                  ))}
                </p>
              )}
            </div>
            <Badge tone={STATE[it.state].tone} className="self-start" dot={it.state === 'connected'}>
              {STATE[it.state].label}
            </Badge>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
