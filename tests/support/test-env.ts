// Resolves the test database and refuses anything that is not clearly a local test database.
import fs from 'node:fs';
import path from 'node:path';

export const ROOT_DIR = path.resolve(__dirname, '..', '..');

function readEnvFiles(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of ['.env.test.local', '.env.local', '.env']) {
    const file = path.join(ROOT_DIR, name);
    if (!fs.existsSync(file)) continue;
    for (const raw of fs.readFileSync(file, 'utf8').split('\n')) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const i = line.indexOf('=');
      if (i <= 0) continue;
      const key = line.slice(0, i).trim();
      let val = line.slice(i + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1, -1);
      if (!(key in out)) out[key] = val;
    }
  }
  return out;
}

/** TEST_DATABASE_URL, or the app's DATABASE_URL with the database name suffixed `_test`. */
export function testDatabaseUrl(): string {
  const env = readEnvFiles();
  const explicit = process.env.TEST_DATABASE_URL || env.TEST_DATABASE_URL;
  let url: URL;
  if (explicit) {
    url = new URL(explicit);
  } else {
    const base = env.DATABASE_URL;
    if (!base) throw new Error('Set TEST_DATABASE_URL (or DATABASE_URL in .env.local) to run integration and e2e tests.');
    url = new URL(base);
    const name = url.pathname.replace(/^\//, '');
    url.pathname = '/' + (name.endsWith('_test') ? name : `${name}_test`);
  }
  const host = url.hostname;
  const dbName = url.pathname.replace(/^\//, '');
  if (!['localhost', '127.0.0.1', '::1', '[::1]'].includes(host)) {
    throw new Error(`Refusing to run tests against the non-local database host "${host}".`);
  }
  if (!dbName.endsWith('_test')) {
    throw new Error(`Refusing to run tests against "${dbName}": the test database name must end in _test.`);
  }
  return url.toString();
}

export const TEST_OWNER = { email: 'owner@studio.test', password: 'Owner-test-pass-2026!', name: 'Test Owner' };
export const TEST_ARTIST = { email: 'artist@studio.test', password: 'Artist-test-pass-2026!', name: 'Test Artist' };
export const TEST_ACCOUNTANT = { email: 'accounts@studio.test', password: 'Accounts-test-pass-2026!', name: 'Test Accountant' };
