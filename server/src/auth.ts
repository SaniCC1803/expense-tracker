import { argon2, createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { DB } from './db.ts';

const argon2Async = promisify(argon2);

// OWASP-recommended argon2id baseline: 19 MiB, 2 passes, 1 lane.
const PARAMS = { memory: 19456, passes: 2, parallelism: 1, tagLength: 32 };

export async function hashPassword(password: string): Promise<string> {
  const nonce = randomBytes(16);
  const hash = await argon2Async('argon2id', { message: password, nonce, ...PARAMS });
  return `argon2id$m=${PARAMS.memory},t=${PARAMS.passes},p=${PARAMS.parallelism}$${nonce.toString('base64')}$${Buffer.from(hash).toString('base64')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [alg, params, saltB64, hashB64] = stored.split('$');
  if (alg !== 'argon2id' || !params || !saltB64 || !hashB64) return false;
  const p = Object.fromEntries(params.split(',').map((kv) => kv.split('=')).map(([k, v]) => [k, Number(v)]));
  const expected = Buffer.from(hashB64, 'base64');
  const actual = Buffer.from(
    await argon2Async('argon2id', {
      message: password,
      nonce: Buffer.from(saltB64, 'base64'),
      memory: p.m,
      passes: p.t,
      parallelism: p.p,
      tagLength: expected.length,
    }),
  );
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** A fixed hash used to spend the same time on unknown emails as on wrong passwords. */
let dummyHash: Promise<string> | null = null;
export function getDummyHash() {
  dummyHash ??= hashPassword(randomBytes(16).toString('hex'));
  return dummyHash;
}

export const SESSION_COOKIE = 'sid';
const SESSION_DAYS = 60;
const DAY_MS = 86400000;

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

export function createSession(db: DB, userId: number): { token: string; expires: Date } {
  const token = randomBytes(32).toString('base64url');
  const expires = Date.now() + SESSION_DAYS * DAY_MS;
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(sha256(token), userId, expires);
  // Opportunistic cleanup of expired sessions
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
  return { token, expires: new Date(expires) };
}

export function deleteSession(db: DB, token: string) {
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
}

export function deleteAllSessions(db: DB, userId: number, exceptToken?: string) {
  if (exceptToken) db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').run(userId, sha256(exceptToken));
  else db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
}

/** Returns the user id for a valid session token and slides its expiry forward when it is past half-life. */
export function resolveSession(db: DB, token: string | undefined): { userId: number; renewedUntil: Date | null } | null {
  if (!token) return null;
  const hash = sha256(token);
  const row = db.prepare('SELECT user_id, expires_at FROM sessions WHERE token_hash = ?').get(hash) as
    | { user_id: number; expires_at: number }
    | undefined;
  if (!row) return null;
  const now = Date.now();
  if (row.expires_at < now) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hash);
    return null;
  }
  let renewedUntil: Date | null = null;
  if (row.expires_at - now < (SESSION_DAYS / 2) * DAY_MS) {
    const expires = now + SESSION_DAYS * DAY_MS;
    db.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?').run(expires, hash);
    renewedUntil = new Date(expires);
  }
  return { userId: row.user_id, renewedUntil };
}

declare module 'fastify' {
  interface FastifyRequest {
    userId: number;
  }
}

export function cookieOptions(secure: boolean, expires: Date) {
  return { path: '/', httpOnly: true, sameSite: 'lax' as const, secure, expires };
}

export function makeRequireUser(db: DB, secure: boolean) {
  return async function requireUser(req: FastifyRequest, reply: FastifyReply) {
    const session = resolveSession(db, req.cookies[SESSION_COOKIE]);
    if (!session) {
      return reply.code(401).send({ error: 'unauthorized' });
    }
    req.userId = session.userId;
    if (session.renewedUntil) {
      reply.setCookie(SESSION_COOKIE, req.cookies[SESSION_COOKIE]!, cookieOptions(secure, session.renewedUntil));
    }
  };
}
