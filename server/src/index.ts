import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { openDb } from './db.ts';
import { buildApp } from './app.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const env = process.env;
const production = env.NODE_ENV === 'production';

const db = openDb(resolve(root, env.DATABASE_FILE ?? 'data/app.db'));
const app = await buildApp(db, {
  cookieSecure: env.COOKIE_SECURE ? env.COOKIE_SECURE === 'true' : production,
  signupEnabled: (env.SIGNUP_ENABLED ?? 'true') === 'true',
  staticDir: resolve(root, env.STATIC_DIR ?? 'client/dist'),
  authRateLimit: Number(env.AUTH_RATE_LIMIT ?? 10),
  logger: true,
});

const port = Number(env.PORT ?? 3000);
await app.listen({ port, host: env.HOST ?? (production ? '0.0.0.0' : '127.0.0.1') });

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, async () => {
    await app.close();
    db.close();
    process.exit(0);
  });
}
