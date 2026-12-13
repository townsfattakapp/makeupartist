// Integration-only runs: rebuild the test database before the tests start.
// (When the end-to-end server is part of the run, its start command does this before building.)
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { testDatabaseUrl } from './support/test-env';

export default async function globalSetup() {
  execFileSync('node', [path.join(__dirname, 'support', 'reset-test-db.mjs')], {
    env: { ...process.env, DATABASE_URL: testDatabaseUrl() },
    stdio: 'inherit',
  });
}
