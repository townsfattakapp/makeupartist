import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getSessionUser } from '@/lib/server/auth/session';
import { getSettings } from '@/lib/server/domain/settings';
import { listNotifications } from '@/lib/server/domain/notifications';
import { messageCounts } from '@/lib/server/whatsapp/inbox';
import { catchUpMessages } from '@/lib/server/whatsapp/catch-up';
import { can } from '@/lib/permissions';
import { AdminShell } from '@/components/admin/Shell';
import { logoutAction, markNotificationsReadAction } from './shell-actions';

export default async function AdminAppLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser();
  if (!user) redirect('/admin/login');
  // Reminders that became due are prepared now, so no paid scheduler is needed (catch-up.ts).
  await catchUpMessages();
  const [settings, notes, jar, messages] = await Promise.all([
    getSettings(),
    listNotifications(user.id, 20),
    cookies(),
    can(user.role, 'messages.send') ? messageCounts() : null,
  ]);
  const theme = jar.get('admin_theme')?.value === 'dark' ? 'dark' : 'light';

  return (
    <AdminShell
      user={{ name: user.name, email: user.email, role: user.role }}
      studioName={settings.studioName}
      theme={theme}
      notifications={notes.items}
      unread={notes.unread}
      messageBadge={messages ? messages.unread + messages.ready : 0}
      markRead={markNotificationsReadAction}
      logout={logoutAction}
    >
      {children}
    </AdminShell>
  );
}
