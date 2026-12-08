// Usage: npm run reset-password -- someone@example.com
// Prints a new random password for that account and logs it out everywhere.
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { openDb } from '../src/db.ts';
import { deleteAllSessions, hashPassword } from '../src/auth.ts';

const email = process.argv[2]?.trim().toLowerCase();
if (!email) {
  console.error('Usage: npm run reset-password -- <email>');
  process.exit(1);
}
const root = fileURLToPath(new URL('../..', import.meta.url));
const db = openDb(resolve(root, process.env.DATABASE_FILE ?? 'data/app.db'));
const user = db.prepare('SELECT id FROM users WHERE email = ?').get(email) as { id: number } | undefined;
if (!user) {
  console.error(`No account with email ${email}`);
  process.exit(1);
}
const password = randomBytes(9).toString('base64url');
db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(await hashPassword(password), user.id);
deleteAllSessions(db, user.id);
console.log(`New password for ${email}: ${password}`);
console.log('Ask them to change it in Settings after logging in.');
