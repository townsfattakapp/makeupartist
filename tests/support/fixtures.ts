// Helpers for integration tests: real users from the test database, unique contact details and
// dates that never collide between test files (the database is shared across one run).
import { one } from '@/lib/server/db';
import type { SessionUser } from '@/lib/server/auth/session';
import { createCustomer } from '@/lib/server/domain/customers';
import { addDays, todayISO } from '@/lib/format';
import { TEST_ACCOUNTANT, TEST_ARTIST, TEST_OWNER } from './test-env';

export async function userByEmail(email: string): Promise<SessionUser> {
  const r = await one<{ id: string; email: string; name: string; role: SessionUser['role']; team_member_id: string | null }>(
    `SELECT id, email, name, role, team_member_id FROM users WHERE email = $1`,
    [email],
  );
  if (!r) throw new Error(`Test user ${email} is missing: did global setup run?`);
  return { id: r.id, email: r.email, name: r.name, role: r.role, teamMemberId: r.team_member_id, mustResetPassword: false, sessionId: 'test' };
}

export const owner = () => userByEmail(TEST_OWNER.email);
export const artistUser = () => userByEmail(TEST_ARTIST.email);
export const accountant = () => userByEmail(TEST_ACCOUNTANT.email);

/** Same user, different role: for checking that domain functions enforce permissions themselves. */
export const asRole = (u: SessionUser, role: SessionUser['role']): SessionUser => ({ ...u, role });

let phoneSeq = Math.floor(Math.random() * 9000) + 1000;
/** A unique 10-digit Indian mobile number. */
export function uniquePhone(): string {
  phoneSeq += 1;
  // Always 10 digits: a counter that passed 9999 would make an invalid 11-digit number.
  return `98${String(Date.now()).slice(-4)}${String(phoneSeq % 10000).padStart(4, '0')}`;
}

/**
 * A future date reserved for one test file. Each file passes its own `slot` (1–60) so bookings
 * in different files never land on the same day.
 */
export function dayFor(slot: number, offset = 0): string {
  return addDays(todayISO(), 30 + slot * 7 + offset);
}

export async function newCustomer(name: string, user: SessionUser) {
  return createCustomer({ name, phone: uniquePhone() }, user);
}

export async function serviceId(slug = 'bridal-makeup'): Promise<string> {
  const r = await one<{ id: string }>(`SELECT id FROM services WHERE slug = $1`, [slug]);
  if (!r) throw new Error(`Seed service ${slug} is missing`);
  return r.id;
}

export const today = () => todayISO();
