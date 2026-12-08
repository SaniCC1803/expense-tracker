import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { merchantSchema, type Merchant } from '../../../shared/src/schemas.ts';
import type { DB } from '../db.ts';
import { ownCategory } from './categories.ts';

const tinParam = z.object({ tin: z.string().regex(/^[0-9A-Za-z]{4,20}$/) });

export async function merchantRoutes(api: FastifyInstance, db: DB) {
  api.get('/merchants/:tin', async (req, reply) => {
    const { tin } = tinParam.parse(req.params);
    const row = db.prepare('SELECT tin, name, last_category_id FROM merchants WHERE user_id = ? AND tin = ?').get(req.userId, tin) as
      | { tin: string; name: string; last_category_id: number | null }
      | undefined;
    if (!row) return reply.code(404).send({ error: 'merchant_not_found' });
    return { tin: row.tin, name: row.name, lastCategoryId: row.last_category_id } satisfies Merchant;
  });

  api.put('/merchants/:tin', async (req) => {
    const { tin } = tinParam.parse(req.params);
    const body = merchantSchema.parse(req.body);
    if (body.lastCategoryId) ownCategory(db, req.userId, body.lastCategoryId);
    db.prepare(
      `INSERT INTO merchants (user_id, tin, name, last_category_id) VALUES (?, ?, ?, ?)
       ON CONFLICT (user_id, tin) DO UPDATE SET name = excluded.name, last_category_id = COALESCE(excluded.last_category_id, merchants.last_category_id)`,
    ).run(req.userId, tin, body.name, body.lastCategoryId ?? null);
    return { tin, name: body.name, lastCategoryId: body.lastCategoryId ?? null } satisfies Merchant;
  });
}
