// Shared helpers for CLI scripts: load .env.local and open a pg client with the same
// SSL rules the app uses (TLS only when the URL asks for it).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export function loadEnv() {
  for (const name of ['.env.local', '.env']) {
    const file = path.join(ROOT, name);
    if (!fs.existsSync(file)) continue;
    for (const raw of fs.readFileSync(file, 'utf8').split('\n')) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const idx = line.indexOf('=');
      if (idx <= 0) continue;
      const key = line.slice(0, idx).trim();
      let val = line.slice(idx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1, -1);
      if (process.env[key] === undefined) process.env[key] = val;
    }
  }
}

export function pgConfig(connectionString) {
  const url = new URL(connectionString);
  const sslmode = url.searchParams.get('sslmode');
  const ssl = sslmode && sslmode !== 'disable'
    ? { rejectUnauthorized: sslmode === 'verify-full' || sslmode === 'verify-ca' }
    : undefined;
  url.searchParams.delete('sslmode');
  return { connectionString: url.toString(), ssl };
}

/**
 * The same database without Neon's connection pooler. Neon's pooled host (ep-…-pooler.…) may run
 * each statement on a different server session, which breaks the migration lock, so scripts use
 * the direct host: the pooled one without "-pooler". Other URLs are returned unchanged.
 */
export function directConnection(connectionString) {
  const url = new URL(connectionString);
  if (url.hostname.endsWith('.neon.tech')) url.hostname = url.hostname.replace('-pooler.', '.');
  return url.toString();
}

export async function connect() {
  loadEnv();
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('DATABASE_URL is not set. Add it to .env.local (see .env.example).');
    process.exit(1);
  }
  const client = new pg.Client(pgConfig(directConnection(url)));
  await client.connect();
  return client;
}

export function isLocalDatabase(url = process.env.DATABASE_URL || '') {
  try {
    const host = new URL(url).hostname;
    return host === 'localhost' || host === '127.0.0.1' || host === '::1';
  } catch {
    return false;
  }
}
