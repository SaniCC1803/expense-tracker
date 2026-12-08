// Writes a consistent copy of the database to data/backups/app-YYYY-MM-DD.db and keeps the last 30.
// Safe to run while the app is running.
// On the server: docker compose exec -T app node server/scripts/backup.ts
import { mkdirSync, readdirSync, rmSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';
import { openDb } from '../src/db.ts';

const KEEP = Number(process.env.BACKUP_KEEP ?? 30);
const root = fileURLToPath(new URL('../..', import.meta.url));
const dbFile = resolve(root, process.env.DATABASE_FILE ?? 'data/app.db');
const dir = resolve(root, 'data/backups');
mkdirSync(dir, { recursive: true });

const target = join(dir, `app-${new Date().toISOString().slice(0, 10)}.db`);
if (existsSync(target)) rmSync(target);
const db = openDb(dbFile);
db.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
db.close();
console.log(`Backup written: ${target}`);

const old = readdirSync(dir)
  .filter((f) => /^app-\d{4}-\d{2}-\d{2}\.db$/.test(f))
  .sort()
  .slice(0, -KEEP);
for (const f of old) {
  rmSync(join(dir, f));
  console.log(`Removed old backup: ${f}`);
}
