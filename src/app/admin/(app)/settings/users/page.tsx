import { Check, Minus } from 'lucide-react';
import { requirePageUser, userCan } from '@/lib/server/auth/guard';
import { activeSessionCounts, linkableTeamMembers, listUsers } from '@/lib/server/domain/users';
import { NoAccess, Panel } from '@/components/admin/primitives';
import { ROLES, ROLE_DESCRIPTIONS, ROLE_LABELS, can } from '@/lib/permissions';
import { SettingsHeader } from '../SettingsHeader';
import { PERMISSION_GROUPS } from '../permission-labels';
import { UsersManager } from './UsersManager';

export const metadata = { title: 'Users & roles' };

export default async function UsersPage() {
  const user = await requirePageUser();
  if (!userCan(user, 'users.manage')) return <NoAccess what="managing users" />;
  const [users, team, sessions] = await Promise.all([listUsers(), linkableTeamMembers(), activeSessionCounts()]);
  const counts = Object.fromEntries(ROLES.map((r) => [r, users.filter((u) => u.isActive && u.role === r).length]));

  return (
    <div className="max-w-5xl">
      <SettingsHeader role={user.role} active="users" description="Who can sign in to the studio admin, and what each role can do." />

      <section className="mb-8">
        <UsersManager users={users.map((u) => ({ ...u, sessions: sessions[u.id] ?? 0 }))} currentUserId={user.id} team={team} />
      </section>

      <Panel title="Roles" description="Every screen and action checks these on the server; hiding a button is never the only protection.">
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {ROLES.map((r) => (
            <li key={r} className="rounded-xl border border-line bg-surface-2/40 p-3.5">
              <div className="flex items-baseline justify-between gap-2">
                <p className="font-medium text-ink">{ROLE_LABELS[r]}</p>
                <span className="tabular text-[13px] text-muted">
                  {counts[r]} active
                </span>
              </div>
              <p className="mt-1 text-[13px] text-ink-2">{ROLE_DESCRIPTIONS[r]}</p>
            </li>
          ))}
        </ul>

        {/* Full matrix on wider screens */}
        <div className="mt-6 hidden overflow-x-auto md:block">
          <table className="w-full border-collapse text-sm">
            <caption className="sr-only">What each role can do</caption>
            <thead>
              <tr>
                <th scope="col" className="border-b border-line py-2 pr-4 text-left text-[13px] font-medium text-muted">
                  Permission
                </th>
                {ROLES.map((r) => (
                  <th key={r} scope="col" className="border-b border-line px-2 py-2 text-center text-[13px] font-medium whitespace-nowrap text-muted">
                    {ROLE_LABELS[r]}
                  </th>
                ))}
              </tr>
            </thead>
            {PERMISSION_GROUPS.map((g) => (
              <tbody key={g.group}>
                <tr>
                  <th colSpan={ROLES.length + 1} scope="colgroup" className="pt-4 pb-1 text-left text-[12px] font-medium tracking-wide text-muted uppercase">
                    {g.group}
                  </th>
                </tr>
                {g.items.map((p) => (
                  <tr key={p.permission} className="border-b border-line/60 last:border-b-0">
                    <th scope="row" className="py-2 pr-4 text-left font-normal text-ink-2">
                      {p.label}
                    </th>
                    {ROLES.map((r) => (
                      <td key={r} className="px-2 py-2 text-center">
                        {can(r, p.permission) ? (
                          <Check className="mx-auto h-4 w-4 text-ok" aria-label="Allowed" />
                        ) : (
                          <Minus className="mx-auto h-4 w-4 text-line-strong" aria-label="Not allowed" />
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>

        {/* Per-role lists on phones */}
        <div className="mt-5 space-y-2 md:hidden">
          {ROLES.map((r) => (
            <details key={r} className="rounded-xl border border-line px-3.5 py-2.5">
              <summary className="cursor-pointer text-sm font-medium text-ink">{ROLE_LABELS[r]}: what they can do</summary>
              <ul className="mt-2 space-y-1">
                {PERMISSION_GROUPS.flatMap((g) => g.items)
                  .filter((p) => can(r, p.permission))
                  .map((p) => (
                    <li key={p.permission} className="flex items-start gap-2 text-[13px] text-ink-2">
                      <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ok" aria-hidden /> {p.label}
                    </li>
                  ))}
              </ul>
            </details>
          ))}
        </div>
      </Panel>
    </div>
  );
}
