import 'server-only';
import { cache } from 'react';
import { cookies, headers } from 'next/headers';
import { createHash, randomBytes } from 'node:crypto';
import { exec, one } from '../db';
import type { Role } from '@/lib/permissions';

export const SESSION_COOKIE = process.env.ADMIN_SESSION_COOKIE || 'studio_session';
const SESSION_DAYS = 7;

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  teamMemberId: string | null;
  mustResetPassword: boolean;
  sessionId: string;
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * The visitor's IP address, for rate limits and session records.
 * X-Forwarded-For is "client, proxy1, proxy2…" and anyone can send their own first entries, so
 * the address is read from the right: TRUSTED_PROXY_HOPS (default 1) is the number of proxies
 * in front of the app that append to the header (a load balancer, nginx, Vercel's edge).
 * On a platform that sets its own client-address header instead, name it in CLIENT_IP_HEADER
 * (Netlify: x-nf-client-connection-ip). Only set it there: elsewhere a visitor could send it.
 */
export async function clientIp(): Promise<string> {
  const h = await headers();
  const platformHeader = process.env.CLIENT_IP_HEADER?.trim();
  if (platformHeader) {
    const ip = h.get(platformHeader)?.trim();
    if (ip) return ip.slice(0, 64);
  }
  const hops = Math.max(0, Math.floor(Number(process.env.TRUSTED_PROXY_HOPS ?? 1)) || 0);
  const chain = (h.get('x-forwarded-for') ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (hops > 0 && chain.length) return chain[Math.max(0, chain.length - hops)].slice(0, 64);
  return (h.get('x-real-ip') || 'unknown').trim().slice(0, 64);
}

export async function createSession(userId: string): Promise<void> {
  const token = randomBytes(32).toString('base64url');
  const h = await headers();
  const expires = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await exec(
    `INSERT INTO sessions (user_id, token_hash, expires_at, ip, user_agent) VALUES ($1, $2, $3, $4, $5)`,
    [userId, hashToken(token), expires, await clientIp(), (h.get('user-agent') || '').slice(0, 300)],
  );
  await exec(`UPDATE users SET last_login_at = now() WHERE id = $1`, [userId]);
  const jar = await cookies();
  jar.set({
    name: SESSION_COOKIE,
    value: token,
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    expires,
  });
}

export async function destroySession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await exec(`UPDATE sessions SET revoked_at = now() WHERE token_hash = $1`, [hashToken(token)]);
  jar.delete(SESSION_COOKIE);
}

export async function revokeAllSessions(userId: string, exceptSessionId?: string): Promise<void> {
  await exec(
    `UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL AND ($2::uuid IS NULL OR id <> $2)`,
    [userId, exceptSessionId ?? null],
  );
}

/** The signed-in staff member for this request, or null. Cached per request. */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token || token.length > 100) return null;
  const row = await one<{
    session_id: string;
    last_seen_at: Date;
    id: string;
    email: string;
    name: string;
    role: Role;
    team_member_id: string | null;
    must_reset_password: boolean;
  }>(
    `SELECT s.id AS session_id, s.last_seen_at, u.id, u.email, u.name, u.role, u.team_member_id, u.must_reset_password
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > now() AND u.is_active`,
    [hashToken(token)],
  );
  if (!row) return null;
  if (Date.now() - new Date(row.last_seen_at).getTime() > 5 * 60_000) {
    await exec(`UPDATE sessions SET last_seen_at = now() WHERE id = $1`, [row.session_id]);
  }
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    teamMemberId: row.team_member_id,
    mustResetPassword: row.must_reset_password,
    sessionId: row.session_id,
  };
});
