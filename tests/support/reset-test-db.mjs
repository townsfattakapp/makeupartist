// Rebuilds the test database: wipe, migrate, seed, then add one login per role the tests use.
// Run by the Playwright config (before the end-to-end build, or as global setup without one).
// Refuses any database that is not on localhost with a name ending in _test.
import { execFileSync } from 'node:child_process';
import { randomBytes, scryptSync } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL (the test database) is not set.');
const parsed = new URL(url);
const dbName = parsed.pathname.replace(/^\//, '');
if (!['localhost', '127.0.0.1', '::1', '[::1]'].includes(parsed.hostname) || !dbName.endsWith('_test')) {
  throw new Error(`Refusing to reset "${dbName}" on "${parsed.hostname}": tests only run against a local *_test database.`);
}

// Keep in step with tests/support/test-env.ts.
const OWNER = { email: 'owner@studio.test', password: 'Owner-test-pass-2026!', name: 'Test Owner' };
const ARTIST = { email: 'artist@studio.test', password: 'Artist-test-pass-2026!', name: 'Test Artist' };
const ACCOUNTANT = { email: 'accounts@studio.test', password: 'Accounts-test-pass-2026!', name: 'Test Accountant' };

function hashPassword(password) {
  const salt = randomBytes(16);
  const key = scryptSync(password.normalize('NFKC'), salt, 64, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return `scrypt$16384$8$1$${salt.toString('base64')}$${key.toString('base64')}`;
}

const wipe = new pg.Client({ connectionString: url });
await wipe.connect();
try {
  await wipe.query('DROP SCHEMA IF EXISTS public CASCADE');
  await wipe.query('CREATE SCHEMA public');
} finally {
  await wipe.end();
}

const env = { ...process.env, DATABASE_URL: url, SEED_OWNER_EMAIL: OWNER.email, SEED_OWNER_PASSWORD: OWNER.password, SEED_OWNER_NAME: OWNER.name };
execFileSync('node', [path.join(ROOT, 'scripts/migrate.mjs')], { env, stdio: 'pipe' });
execFileSync('node', [path.join(ROOT, 'scripts/seed.mjs')], { env, stdio: 'pipe' });

const db = new pg.Client({ connectionString: url });
await db.connect();
try {
  const artist = await db.query(
    `INSERT INTO team_members (name, role_title, pay_type, color, email) VALUES ($1, 'MAKEUP_ARTIST', 'PER_SESSION', '#3a6ea5', $2) RETURNING id`,
    [ARTIST.name, ARTIST.email],
  );
  await db.query(
    `INSERT INTO users (email, password_hash, name, role, team_member_id, must_reset_password) VALUES ($1,$2,$3,'ARTIST',$4,false)`,
    [ARTIST.email, hashPassword(ARTIST.password), ARTIST.name, artist.rows[0].id],
  );
  await db.query(
    `INSERT INTO users (email, password_hash, name, role, must_reset_password) VALUES ($1,$2,$3,'ACCOUNTANT',false)`,
    [ACCOUNTANT.email, hashPassword(ACCOUNTANT.password), ACCOUNTANT.name],
  );
  // Predictable rules: every weekday works, no minimum notice, capacity 2, 60-minute travel buffer.
  await db.query(`UPDATE site_settings SET daily_capacity = 2, working_days = '{0,1,2,3,4,5,6}', min_notice_days = 0, travel_buffer_minutes = 60`);
} finally {
  await db.end();
}
console.log(`Test database ${dbName} rebuilt.`);
