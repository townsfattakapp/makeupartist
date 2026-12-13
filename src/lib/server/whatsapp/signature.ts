import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Meta signs every webhook POST with X-Hub-Signature-256: "sha256=" + HMAC-SHA256(raw body, app secret).
 * The raw bytes must be used exactly as received; re-serialised JSON will not match.
 */
export function verifyWebhookSignature(rawBody: string | Buffer, header: string | null | undefined, appSecret: string | null | undefined): boolean {
  if (!header || !appSecret) return false;
  const m = /^sha256=([0-9a-f]{64})$/i.exec(header.trim());
  if (!m) return false;
  const expected = createHmac('sha256', appSecret).update(rawBody).digest();
  const given = Buffer.from(m[1], 'hex');
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Constant-time comparison for shared secrets (verify token, cron secret). */
export function safeEqual(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
