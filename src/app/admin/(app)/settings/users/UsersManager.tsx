'use client';

import * as React from 'react';
import Link from 'next/link';
import { Copy, KeyRound, LogOut, MoreHorizontal, Pencil, Plus, Power, UserCheck } from 'lucide-react';
import { createUserAction, resetUserPasswordAction, setUserActiveAction, signOutUserAction, updateUserAction } from '../actions';
import { ROLES, ROLE_DESCRIPTIONS, ROLE_LABELS, type Role } from '@/lib/permissions';
import { formatDateTime } from '@/lib/format';
import { Button, Field, FormError, Input, Select, formValues, useAction } from '@/components/admin/forms';
import { ConfirmAction, Dialog, Menu, menuItemClass } from '@/components/admin/overlay';
import { Avatar, Badge, MobileList, Table, Td, Th } from '@/components/admin/primitives';

export interface UserRow {
  id: string;
  email: string;
  name: string;
  role: Role;
  isActive: boolean;
  mustResetPassword: boolean;
  lastLoginAt: string | null;
  teamMemberId: string | null;
  teamMemberName: string | null;
  sessions: number;
}

export interface TeamOption {
  id: string;
  name: string;
  linkedUserId: string | null;
}

const ROLE_TONES: Record<Role, 'accent' | 'info' | 'neutral' | 'success' | 'warning'> = {
  OWNER: 'accent',
  MANAGER: 'info',
  ARTIST: 'success',
  ASSISTANT: 'neutral',
  ACCOUNTANT: 'warning',
};

function StatusBadge({ u }: { u: UserRow }) {
  if (!u.isActive) return <Badge tone="neutral">Deactivated</Badge>;
  if (u.mustResetPassword) return <Badge tone="warning">Awaiting first sign-in</Badge>;
  return (
    <Badge tone="success" dot>
      Active
    </Badge>
  );
}

export function UsersManager({ users, currentUserId, team }: { users: UserRow[]; currentUserId: string; team: TeamOption[] }) {
  const [adding, setAdding] = React.useState(false);
  const [editing, setEditing] = React.useState<UserRow | null>(null);
  const [issued, setIssued] = React.useState<{ name: string; email: string; password: string; isNew: boolean } | null>(null);

  return (
    <>
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="text-sm text-muted">
          {users.filter((u) => u.isActive).length} active login{users.filter((u) => u.isActive).length === 1 ? '' : 's'}
        </p>
        <Button type="button" variant="primary" onClick={() => setAdding(true)}>
          <Plus className="h-4 w-4" /> Add user
        </Button>
      </div>

      {/* Desktop */}
      <div className="hidden md:block">
        <Table>
          <thead>
            <tr>
              <Th>Person</Th>
              <Th>Role</Th>
              <Th>Team profile</Th>
              <Th>Last sign-in</Th>
              <Th>Status</Th>
              <Th>
                <span className="sr-only">Actions</span>
              </Th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} className={u.isActive ? '' : 'opacity-60'}>
                <Td>
                  <div className="flex items-center gap-3">
                    <Avatar name={u.name} size={30} />
                    <div className="min-w-0">
                      <p className="font-medium text-ink">
                        {u.name}
                        {u.id === currentUserId && <span className="ml-1.5 text-[13px] font-normal text-muted">(you)</span>}
                      </p>
                      <p className="truncate text-[13px] text-muted">{u.email}</p>
                    </div>
                  </div>
                </Td>
                <Td>
                  <Badge tone={ROLE_TONES[u.role]}>{ROLE_LABELS[u.role]}</Badge>
                </Td>
                <Td>{u.teamMemberName ?? <span className="text-muted">Not linked</span>}</Td>
                <Td className="whitespace-nowrap text-ink-2">{u.lastLoginAt ? formatDateTime(u.lastLoginAt) : <span className="text-muted">Never</span>}</Td>
                <Td>
                  <StatusBadge u={u} />
                </Td>
                <Td align="right" className="last-of-type:border-b">
                  <UserActions u={u} self={u.id === currentUserId} onEdit={() => setEditing(u)} onIssued={setIssued} />
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </div>

      {/* Phones */}
      <div className="md:hidden">
        <MobileList>
          {users.map((u) => (
            <li key={u.id} className={`flex items-start gap-3 px-4 py-3 ${u.isActive ? '' : 'opacity-60'}`}>
              <Avatar name={u.name} size={32} />
              <div className="min-w-0 flex-1">
                <p className="font-medium text-ink">
                  {u.name}
                  {u.id === currentUserId && <span className="ml-1.5 text-[13px] font-normal text-muted">(you)</span>}
                </p>
                <p className="truncate text-[13px] text-muted">{u.email}</p>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <Badge tone={ROLE_TONES[u.role]}>{ROLE_LABELS[u.role]}</Badge>
                  <StatusBadge u={u} />
                </div>
                <p className="mt-1 text-[13px] text-muted">
                  {u.teamMemberName ? `Team profile: ${u.teamMemberName} · ` : ''}
                  {u.lastLoginAt ? `Signed in ${formatDateTime(u.lastLoginAt)}` : 'Never signed in'}
                </p>
              </div>
              <UserActions u={u} self={u.id === currentUserId} onEdit={() => setEditing(u)} onIssued={setIssued} />
            </li>
          ))}
        </MobileList>
      </div>

      <UserDialog
        key={adding ? 'new' : (editing?.id ?? 'none')}
        open={adding || !!editing}
        user={editing}
        self={editing?.id === currentUserId}
        team={team}
        onClose={() => {
          setAdding(false);
          setEditing(null);
        }}
        onCreated={(d) => setIssued({ ...d, isNew: true })}
      />

      <Dialog
        open={!!issued}
        onClose={() => setIssued(null)}
        title={issued?.isNew ? 'Login created' : 'Temporary password issued'}
        description="This password is shown only once. Share it privately, for example in person or by phone."
        size="sm"
        footer={
          <Button type="button" variant="primary" onClick={() => setIssued(null)}>
            Done
          </Button>
        }
      >
        {issued && <IssuedPassword {...issued} />}
      </Dialog>
    </>
  );
}

function IssuedPassword({ name, email, password }: { name: string; email: string; password: string }) {
  const [copied, setCopied] = React.useState(false);
  return (
    <div className="space-y-4 text-sm">
      <dl className="space-y-2">
        <div>
          <dt className="text-[13px] text-muted">Person</dt>
          <dd className="text-ink">{name}</dd>
        </div>
        <div>
          <dt className="text-[13px] text-muted">Sign-in email</dt>
          <dd className="text-ink">{email}</dd>
        </div>
        <div>
          <dt className="text-[13px] text-muted">Temporary password</dt>
          <dd className="mt-1 flex items-center gap-2">
            <code className="tabular flex-1 rounded-lg border border-line bg-surface-2 px-3 py-2 font-mono text-[15px] tracking-wide text-ink select-all">{password}</code>
            <Button
              type="button"
              size="sm"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(password);
                  setCopied(true);
                } catch {
                  setCopied(false);
                }
              }}
            >
              <Copy className="h-3.5 w-3.5" /> {copied ? 'Copied' : 'Copy'}
            </Button>
          </dd>
        </div>
      </dl>
      <p className="text-[13px] text-ink-2">
        They sign in at <span className="font-medium">/admin/login</span> and must choose their own password straight away.
      </p>
    </div>
  );
}

function UserActions({
  u,
  self,
  onEdit,
  onIssued,
}: {
  u: UserRow;
  self: boolean;
  onEdit: () => void;
  onIssued: (d: { name: string; email: string; password: string; isNew: boolean }) => void;
}) {
  return (
    <Menu
      label={
        <>
          <MoreHorizontal className="h-4 w-4" />
          <span className="sr-only">Actions for {u.name}</span>
        </>
      }
    >
      <button type="button" className={menuItemClass} role="menuitem" onClick={onEdit}>
        <Pencil className="h-4 w-4 text-muted" /> Edit
      </button>
      {self ? (
        <Link href="/admin/account" className={menuItemClass} role="menuitem">
          <KeyRound className="h-4 w-4 text-muted" /> Change your password
        </Link>
      ) : (
        <>
          {u.isActive && (
            <ConfirmAction
              label={
                <>
                  <KeyRound className="h-4 w-4 text-muted" /> Reset password
                </>
              }
              variant="ghost"
              className={menuItemClass}
              title={`Reset ${u.name}'s password?`}
              description="A new temporary password is created and shown to you once. They are signed out everywhere and must choose a new password at next sign-in."
              confirmLabel="Reset password"
              action={() => resetUserPasswordAction({ id: u.id })}
              onDone={(d) => onIssued({ name: u.name, email: u.email, password: d.temporaryPassword, isNew: false })}
            />
          )}
          {u.isActive && u.sessions > 0 && (
            <ConfirmAction
              label={
                <>
                  <LogOut className="h-4 w-4 text-muted" /> Sign out everywhere
                </>
              }
              variant="ghost"
              className={menuItemClass}
              title={`Sign ${u.name} out?`}
              description={`Ends ${u.sessions} active session${u.sessions === 1 ? '' : 's'}, for example on a lost phone. Their password does not change.`}
              confirmLabel="Sign out"
              success="Signed out on all devices."
              action={() => signOutUserAction({ id: u.id })}
            />
          )}
          {u.isActive ? (
            <ConfirmAction
              label={
                <>
                  <Power className="h-4 w-4 text-muted" /> Deactivate
                </>
              }
              variant="ghost"
              className={menuItemClass}
              title={`Deactivate ${u.name}?`}
              description="They are signed out immediately and can no longer sign in. Their name stays on past records. You can reactivate the login later."
              confirmLabel="Deactivate"
              confirmVariant="danger"
              success="Login deactivated."
              action={() => setUserActiveAction({ id: u.id, active: false })}
            />
          ) : (
            <ConfirmAction
              label={
                <>
                  <UserCheck className="h-4 w-4 text-muted" /> Reactivate
                </>
              }
              variant="ghost"
              className={menuItemClass}
              title={`Reactivate ${u.name}?`}
              description="They can sign in again with their existing password. Reset it as well if they no longer know it."
              confirmLabel="Reactivate"
              success="Login reactivated."
              action={() => setUserActiveAction({ id: u.id, active: true })}
            />
          )}
        </>
      )}
    </Menu>
  );
}

function UserDialog({
  open,
  user,
  self,
  team,
  onClose,
  onCreated,
}: {
  open: boolean;
  user: UserRow | null;
  self: boolean;
  team: TeamOption[];
  onClose: () => void;
  onCreated: (d: { name: string; email: string; password: string }) => void;
}) {
  const [role, setRole] = React.useState<Role>(user?.role ?? 'ASSISTANT');
  const [teamId, setTeamId] = React.useState(user?.teamMemberId ?? '');
  const create = useAction(createUserAction, { success: 'Login created.' });
  const update = useAction(updateUserAction, { success: 'Saved.', onSuccess: onClose });
  const current = user ? update : create;
  const options = team.filter((t) => !t.linkedUserId || t.linkedUserId === user?.id).map((t) => ({ value: t.id, label: t.name }));

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={user ? `Edit ${user.name}` : 'Add a user'}
      description={user ? user.email : 'They get a temporary password and choose their own the first time they sign in.'}
      size="sm"
      footer={
        <>
          <Button type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="user-form" variant="primary" pending={current.pending}>
            {user ? 'Save' : 'Create login'}
          </Button>
        </>
      }
    >
      <form
        id="user-form"
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          const values = formValues(e.currentTarget);
          if (user) {
            update.run({ id: user.id, ...values, role: self ? user.role : values.role });
          } else {
            const res = await create.run(values);
            if (res.ok) {
              onClose();
              onCreated({ name: String(values.name), email: String(values.email).trim().toLowerCase(), password: res.data.temporaryPassword });
            }
          }
        }}
      >
        <Field label="Full name" name="name" required error={current.fieldErrors.name}>
          <Input name="name" defaultValue={user?.name ?? ''} maxLength={120} autoComplete="off" invalid={!!current.fieldErrors.name} />
        </Field>
        {!user && (
          <Field label="Email" name="email" required error={create.fieldErrors.email} hint="Used to sign in.">
            <Input name="email" type="email" autoComplete="off" maxLength={200} invalid={!!create.fieldErrors.email} />
          </Field>
        )}
        <Field
          label="Role"
          name="role"
          error={current.fieldErrors.role}
          hint={self ? 'You cannot change your own role.' : ROLE_DESCRIPTIONS[role]}
        >
          <Select
            name="role"
            value={role}
            disabled={self}
            onChange={(e) => setRole(e.target.value as Role)}
            options={ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r] }))}
          />
        </Field>
        <Field
          label="Team profile"
          name="teamMemberId"
          error={current.fieldErrors.teamMemberId}
          hint={
            role === 'ARTIST' && !teamId ? (
              <span className="text-warn">Artists only see bookings assigned to their team profile. Link one so they can see their schedule.</span>
            ) : options.length === 0 ? (
              'No unlinked team profiles. Add the person under Team first if they take bookings.'
            ) : (
              'Links this login to a person on the Team page, for their own schedule and assignments.'
            )
          }
        >
          <Select name="teamMemberId" value={teamId} onChange={(e) => setTeamId(e.target.value)} placeholder="Not linked" options={options} />
        </Field>
        <FormError error={current.error} />
      </form>
    </Dialog>
  );
}
