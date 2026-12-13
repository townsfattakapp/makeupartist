import 'server-only';
import { randomInt } from 'node:crypto';
import { many, one, tx, type Queryable } from '../db';
import { UserError } from '../errors';
import { audit } from '../security';
import { hashPassword, passwordProblems } from '../auth/password';
import { revokeAllSessions, type SessionUser } from '../auth/session';
import { ROLE_LABELS, type Role } from '@/lib/permissions';
import { normalizeEmail } from '@/lib/format';

// Staff sign-in accounts. Roles decide what each person can see and do (src/lib/permissions.ts).
// A login can be linked to a team profile so an artist sees their own bookings.

export interface StaffUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  isActive: boolean;
  mustResetPassword: boolean;
  lastLoginAt: string | null;
  teamMemberId: string | null;
  teamMemberName: string | null;
  createdAt: string;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function map(r: any): StaffUser {
  return {
    id: r.id,
    email: r.email,
    name: r.name,
    role: r.role,
    isActive: r.is_active,
    mustResetPassword: r.must_reset_password,
    lastLoginAt: r.last_login_at ? new Date(r.last_login_at).toISOString() : null,
    teamMemberId: r.team_member_id,
    teamMemberName: r.team_member_name ?? null,
    createdAt: new Date(r.created_at).toISOString(),
  };
}

const SELECT = `
  SELECT u.id, u.email, u.name, u.role, u.is_active, u.must_reset_password, u.last_login_at, u.team_member_id,
         u.created_at, t.name AS team_member_name
    FROM users u LEFT JOIN team_members t ON t.id = u.team_member_id AND t.deleted_at IS NULL`;

export async function listUsers(): Promise<StaffUser[]> {
  const rows = await many(`${SELECT} ORDER BY u.is_active DESC, CASE u.role WHEN 'OWNER' THEN 0 ELSE 1 END, lower(u.name)`);
  return rows.map(map);
}

export async function getUser(id: string, db?: Queryable): Promise<StaffUser | null> {
  const r = await one(`${SELECT} WHERE u.id = $1`, [id], db);
  return r ? map(r) : null;
}

/** Team profiles that can still be linked to a login (plus the one already linked to `userId`). */
export async function linkableTeamMembers(): Promise<{ id: string; name: string; linkedUserId: string | null }[]> {
  const rows = await many(
    `SELECT t.id, t.name, (SELECT u.id FROM users u WHERE u.team_member_id = t.id LIMIT 1) AS linked_user_id
       FROM team_members t WHERE t.deleted_at IS NULL AND t.is_active ORDER BY lower(t.name)`,
  );
  return rows.map((r) => ({ id: r.id, name: r.name, linkedUserId: r.linked_user_id }));
}

/**
 * Readable one-time password, e.g. "Mkt4-Vq8r-Hx2p". No look-alike characters (0/O, 1/l/I).
 * Always contains letters and digits so it passes passwordProblems().
 */
export function generateTemporaryPassword(): string {
  const letters = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ';
  const digits = '23456789';
  const all = letters + digits;
  for (;;) {
    const groups = Array.from({ length: 3 }, () => Array.from({ length: 4 }, () => all[randomInt(all.length)]).join(''));
    const pw = groups.join('-');
    if (/[0-9]/.test(pw) && /[A-Za-z]/.test(pw) && !passwordProblems(pw)) return pw;
  }
}

async function lockUsers(db: Queryable) {
  // Serialises role/activation changes so two owners cannot demote each other at the same time.
  await db.query(`SELECT pg_advisory_xact_lock(hashtext('users:owners'))`);
}

async function assertAnotherActiveOwner(excludingId: string, db: Queryable) {
  const r = await one<{ n: number }>(`SELECT count(*) AS n FROM users WHERE role = 'OWNER' AND is_active AND id <> $1`, [excludingId], db);
  if ((r?.n ?? 0) < 1) throw new UserError('The studio needs at least one active owner. Make someone else an owner first.');
}

async function assertTeamMemberFree(teamMemberId: string | null, userId: string | null, db: Queryable) {
  if (!teamMemberId) return;
  const t = await one(`SELECT id FROM team_members WHERE id = $1 AND deleted_at IS NULL`, [teamMemberId], db);
  if (!t) throw new UserError('That team profile no longer exists.');
  const taken = await one<{ name: string }>(
    `SELECT name FROM users WHERE team_member_id = $1 AND ($2::uuid IS NULL OR id <> $2)`,
    [teamMemberId, userId],
    db,
  );
  if (taken) throw new UserError(`That team profile is already linked to ${taken.name}'s login.`);
}

export interface NewUserInput {
  name: string;
  email: string;
  role: Role;
  teamMemberId: string | null;
}

export async function createUser(input: NewUserInput, actor: SessionUser): Promise<{ id: string; temporaryPassword: string }> {
  const email = normalizeEmail(input.email);
  if (!email) throw new UserError('Enter a valid email address.', { email: 'Enter a valid email address.' });
  const temporaryPassword = generateTemporaryPassword();
  const hash = await hashPassword(temporaryPassword);
  return tx(async (client) => {
    await lockUsers(client);
    const existing = await one(`SELECT id FROM users WHERE lower(email) = $1`, [email], client);
    if (existing) throw new UserError('Someone already signs in with that email.', { email: 'Already in use' });
    await assertTeamMemberFree(input.teamMemberId, null, client);
    const row = await one<{ id: string }>(
      `INSERT INTO users (email, name, role, password_hash, must_reset_password, team_member_id)
       VALUES ($1, $2, $3, $4, true, $5) RETURNING id`,
      [email, input.name, input.role, hash, input.teamMemberId],
      client,
    );
    await audit(actor, 'create', 'user', row!.id, `Added ${input.name} (${email}) as ${ROLE_LABELS[input.role]}`, { role: input.role }, client);
    return { id: row!.id, temporaryPassword };
  });
}

export interface UserUpdate {
  name: string;
  role: Role;
  teamMemberId: string | null;
}

export async function updateUser(id: string, input: UserUpdate, actor: SessionUser): Promise<void> {
  await tx(async (client) => {
    await lockUsers(client);
    const u = await getUser(id, client);
    if (!u) throw new UserError('User not found.');
    if (u.role !== input.role) {
      if (id === actor.id) throw new UserError('You cannot change your own role. Ask another owner to do it.');
      if (u.role === 'OWNER' && u.isActive) await assertAnotherActiveOwner(id, client);
    }
    await assertTeamMemberFree(input.teamMemberId, id, client);
    await client.query(`UPDATE users SET name = $2, role = $3, team_member_id = $4, updated_at = now() WHERE id = $1`, [
      id,
      input.name,
      input.role,
      input.teamMemberId,
    ]);
    const changes: Record<string, unknown> = {};
    if (u.name !== input.name) changes.name = { from: u.name, to: input.name };
    if (u.role !== input.role) changes.role = { from: u.role, to: input.role };
    if (u.teamMemberId !== input.teamMemberId) changes.teamMemberId = { from: u.teamMemberId, to: input.teamMemberId };
    if (!Object.keys(changes).length) return;
    const summary =
      u.role !== input.role
        ? `Changed ${u.name}'s role from ${ROLE_LABELS[u.role]} to ${ROLE_LABELS[input.role]}`
        : `Updated ${input.name}'s login`;
    await audit(actor, u.role !== input.role ? 'role_change' : 'update', 'user', id, summary, changes, client);
  });
  // A role change takes effect on the next request; sessions stay valid because the role is read per request.
}

export async function setUserActive(id: string, active: boolean, actor: SessionUser): Promise<void> {
  await tx(async (client) => {
    await lockUsers(client);
    const u = await getUser(id, client);
    if (!u) throw new UserError('User not found.');
    if (u.isActive === active) return;
    if (!active) {
      if (id === actor.id) throw new UserError('You cannot deactivate your own login.');
      if (u.role === 'OWNER') await assertAnotherActiveOwner(id, client);
    }
    await client.query(`UPDATE users SET is_active = $2, updated_at = now() WHERE id = $1`, [id, active]);
    if (!active) await client.query(`UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`, [id]);
    await audit(actor, active ? 'reactivate' : 'deactivate', 'user', id, `${active ? 'Reactivated' : 'Deactivated'} ${u.name}'s login`, null, client);
  });
}

/** Issue a new one-time password. The person must choose their own at next sign-in. */
export async function resetUserPassword(id: string, actor: SessionUser): Promise<{ temporaryPassword: string }> {
  if (id === actor.id) throw new UserError('To change your own password, use Your account.');
  const u = await getUser(id);
  if (!u) throw new UserError('User not found.');
  const temporaryPassword = generateTemporaryPassword();
  const hash = await hashPassword(temporaryPassword);
  await tx(async (client) => {
    await client.query(`UPDATE users SET password_hash = $2, must_reset_password = true, updated_at = now() WHERE id = $1`, [id, hash]);
    await client.query(`UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`, [id]);
    await audit(actor, 'password_reset', 'user', id, `Issued a temporary password for ${u.name}; their sessions were signed out`, null, client);
  });
  return { temporaryPassword };
}

/** Sign a person out everywhere without changing anything else. */
export async function signOutEverywhere(id: string, actor: SessionUser): Promise<void> {
  const u = await getUser(id);
  if (!u) throw new UserError('User not found.');
  await revokeAllSessions(id, id === actor.id ? actor.sessionId : undefined);
  await audit(actor, 'sessions_revoked', 'user', id, `Signed ${u.name} out on all devices`);
}

export async function activeSessionCounts(): Promise<Record<string, number>> {
  const rows = await many<{ user_id: string; n: number }>(
    `SELECT user_id, count(*) AS n FROM sessions WHERE revoked_at IS NULL AND expires_at > now() GROUP BY user_id`,
  );
  return Object.fromEntries(rows.map((r) => [r.user_id, r.n]));
}
