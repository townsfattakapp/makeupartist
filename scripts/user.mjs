// Manage staff logins from the command line (first owner, lost passwords).
//   npm run user:create -- --email a@b.com --name "Name" --role OWNER   (prompts for a password)
//   npm run user:reset  -- --email a@b.com                               (prompts for a new password)
import readline from 'node:readline';
import { connect } from './lib/env.mjs';
import { hashPassword } from './lib/password.mjs';

const ROLES = ['OWNER', 'MANAGER', 'ARTIST', 'ASSISTANT', 'ACCOUNTANT'];
const [command, ...rest] = process.argv.slice(2);
const args = {};
for (let i = 0; i < rest.length; i += 2) args[rest[i].replace(/^--/, '')] = rest[i + 1];

function ask(question, hidden = false) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  if (hidden) rl._writeToOutput = (s) => rl.output.write(s.includes(question) ? s : '');
  return new Promise((resolve) => rl.question(question, (a) => { rl.close(); if (hidden) process.stdout.write('\n'); resolve(a); }));
}

async function readPassword() {
  const pw = process.env.NEW_PASSWORD || (await ask('Password (min 10 chars, letters + numbers): ', true));
  if (pw.length < 10 || !/[A-Za-z]/.test(pw) || !/\d/.test(pw)) {
    console.error('Password too weak.');
    process.exit(1);
  }
  return pw;
}

const email = args.email?.trim().toLowerCase();
if (!email || !['create', 'reset'].includes(command)) {
  console.log('Usage: node scripts/user.mjs create|reset --email you@example.com [--name "Name"] [--role OWNER]');
  process.exit(1);
}

const db = await connect();
try {
  if (command === 'create') {
    const role = (args.role || 'OWNER').toUpperCase();
    if (!ROLES.includes(role)) throw new Error(`Role must be one of ${ROLES.join(', ')}`);
    const pw = await readPassword();
    await db.query(
      `INSERT INTO users (email, password_hash, name, role, must_reset_password) VALUES ($1,$2,$3,$4,false)
       ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash, name = EXCLUDED.name, role = EXCLUDED.role,
         is_active = true, must_reset_password = false`,
      [email, hashPassword(pw), args.name || email, role],
    );
    console.log(`✓ ${role} ${email} ready.`);
  } else {
    const pw = await readPassword();
    const res = await db.query(`UPDATE users SET password_hash = $2, must_reset_password = false, is_active = true WHERE email = $1`, [email, hashPassword(pw)]);
    if (!res.rowCount) throw new Error('No user with that email.');
    await db.query(`UPDATE sessions SET revoked_at = now() WHERE user_id = (SELECT id FROM users WHERE email = $1) AND revoked_at IS NULL`, [email]);
    console.log(`✓ Password reset for ${email}; existing sessions signed out.`);
  }
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
} finally {
  await db.end();
}
