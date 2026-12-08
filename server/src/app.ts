import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import { ZodError } from 'zod';
import type { DB } from './db.ts';
import { makeRequireUser } from './auth.ts';
import { authRoutes } from './routes/auth.ts';
import { categoryRoutes } from './routes/categories.ts';
import { expenseRoutes } from './routes/expenses.ts';
import { importRoutes } from './routes/imports.ts';
import { merchantRoutes } from './routes/merchants.ts';

export interface Config {
  cookieSecure: boolean;
  signupEnabled: boolean;
  /** Folder with the built client (client/dist). Served when it exists. */
  staticDir: string | null;
  authRateLimit: number;
  logger: boolean;
}

export class HttpError extends Error {
  status: number;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
  }
}

export async function buildApp(db: DB, config: Config): Promise<FastifyInstance> {
  const app = Fastify({ logger: config.logger, trustProxy: true, bodyLimit: 20 * 1024 * 1024 });

  await app.register(cookie);
  await app.register(rateLimit, { global: false });

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof ZodError) {
      return reply.code(400).send({ error: 'invalid_input', issues: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) });
    }
    if (err instanceof HttpError) return reply.code(err.status).send({ error: err.message });
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status < 500) return reply.code(status).send({ error: (err as Error).message });
    app.log.error(err);
    return reply.code(500).send({ error: 'server_error' });
  });

  const requireUser = makeRequireUser(db, config.cookieSecure);

  await app.register(
    async (api) => {
      await authRoutes(api, db, config, requireUser);
      await api.register(async (priv) => {
        priv.addHook('preHandler', requireUser);
        await categoryRoutes(priv, db);
        await expenseRoutes(priv, db);
        await importRoutes(priv, db);
        await merchantRoutes(priv, db);
      });
      api.all('/*', async (_req, reply) => reply.code(404).send({ error: 'not_found' }));
    },
    { prefix: '/api' },
  );

  app.get('/healthz', async () => ({ ok: true }));

  if (config.staticDir && existsSync(config.staticDir)) {
    await app.register(fastifyStatic, {
      root: config.staticDir,
      // The service worker and index.html must never be cached, or phones keep running an old version.
      // (@fastify/static 11 passes the Fastify reply here, not the raw response.)
      setHeaders: (reply: { header(k: string, v: string): unknown }, path: string) => {
        if (/(sw\.js|index\.html|manifest\.webmanifest|registerSW\.js)$/.test(path)) reply.header('Cache-Control', 'no-cache');
        else if (/[\\/]assets[\\/]/.test(path)) reply.header('Cache-Control', 'public, max-age=31536000, immutable');
      },
    });
    // Single-page app: unknown paths get index.html so client-side routes work on reload.
    app.setNotFoundHandler((req, reply) => {
      if (req.method === 'GET' && !req.url.startsWith('/api/')) return reply.sendFile('index.html');
      return reply.code(404).send({ error: 'not_found' });
    });
  }

  return app;
}
