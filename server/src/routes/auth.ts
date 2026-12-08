import type { FastifyInstance, preHandlerAsyncHookHandler } from 'fastify';
import { DEFAULT_CATEGORIES, registerSchema, credentialsSchema, updateMeSchema, type User } from '../../../shared/src/schemas.ts';
import type { DB } from '../db.ts';
import { transaction } from '../db.ts';
import type { Config } from '../app.ts';
import { HttpError } from '../app.ts';
import {
  SESSION_COOKIE,
  cookieOptions,
  createSession,
  deleteAllSessions,
  deleteSession,
  getDummyHash,
  hashPassword,
  verifyPassword,
} from '../auth.ts';

type UserRow = { id: number; email: string; language: 'mk' | 'en'; password_hash: string };

export function getUser(db: DB, id: number): User {
  const row = db.prepare('SELECT id, email, language FROM users WHERE id = ?').get(id) as UserRow | undefined;
  if (!row) throw new HttpError(401, 'unauthorized');
  return { id: row.id, email: row.email, language: row.language };
}

export function seedCategories(db: DB, userId: number, language: 'mk' | 'en') {
  const insert = db.prepare('INSERT INTO categories (user_id, name, key, color, sort_order) VALUES (?, ?, ?, ?, ?)');
  DEFAULT_CATEGORIES.forEach((c, i) => insert.run(userId, c[language], c.key, c.color, i));
}

export async function authRoutes(api: FastifyInstance, db: DB, config: Config, requireUser: preHandlerAsyncHookHandler) {
  const limited = { config: { rateLimit: { max: config.authRateLimit, timeWindow: '1 minute' } } };

  api.get('/auth/config', async () => ({ signupEnabled: config.signupEnabled }));

  api.post('/auth/register', limited, async (req, reply) => {
    if (!config.signupEnabled) throw new HttpError(403, 'signup_disabled');
    const body = registerSchema.parse(req.body);
    const exists = db.prepare('SELECT 1 FROM users WHERE email = ?').get(body.email);
    if (exists) throw new HttpError(409, 'email_taken');
    const hash = await hashPassword(body.password);
    const userId = transaction(db, () => {
      const res = db.prepare('INSERT INTO users (email, password_hash, language) VALUES (?, ?, ?)').run(body.email, hash, body.language);
      const id = Number(res.lastInsertRowid);
      seedCategories(db, id, body.language);
      return id;
    });
    const session = createSession(db, userId);
    reply.setCookie(SESSION_COOKIE, session.token, cookieOptions(config.cookieSecure, session.expires));
    return reply.code(201).send(getUser(db, userId));
  });

  api.post('/auth/login', limited, async (req, reply) => {
    const body = credentialsSchema.parse(req.body);
    const row = db.prepare('SELECT id, password_hash FROM users WHERE email = ?').get(body.email) as UserRow | undefined;
    const ok = row ? await verifyPassword(body.password, row.password_hash) : (await verifyPassword(body.password, await getDummyHash()), false);
    if (!row || !ok) throw new HttpError(401, 'invalid_credentials');
    const session = createSession(db, row.id);
    reply.setCookie(SESSION_COOKIE, session.token, cookieOptions(config.cookieSecure, session.expires));
    return getUser(db, row.id);
  });

  api.post('/auth/logout', async (req, reply) => {
    const token = req.cookies[SESSION_COOKIE];
    if (token) deleteSession(db, token);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  });

  api.get('/auth/me', { preHandler: requireUser }, async (req) => getUser(db, req.userId));

  api.patch('/me', { preHandler: requireUser, ...limited }, async (req) => {
    const body = updateMeSchema.parse(req.body);
    if (body.language) db.prepare('UPDATE users SET language = ? WHERE id = ?').run(body.language, req.userId);
    if (body.newPassword) {
      const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.userId) as UserRow;
      if (!body.currentPassword || !(await verifyPassword(body.currentPassword, row.password_hash))) {
        throw new HttpError(403, 'wrong_password');
      }
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(await hashPassword(body.newPassword), req.userId);
      // Log out every other device
      deleteAllSessions(db, req.userId, req.cookies[SESSION_COOKIE]);
    }
    return getUser(db, req.userId);
  });
}
