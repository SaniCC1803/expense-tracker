import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { CATEGORY_COLORS, categoryInputSchema, categoryUpdateSchema, type Category } from '../../../shared/src/schemas.ts';
import type { DB } from '../db.ts';
import { transaction } from '../db.ts';
import { HttpError } from '../app.ts';

type Row = { id: number; name: string; key: string | null; color: string; sort_order: number; archived: number };

export const toCategory = (r: Row): Category => ({
  id: r.id,
  name: r.name,
  key: r.key,
  color: r.color,
  sortOrder: r.sort_order,
  archived: !!r.archived,
});

export function listCategories(db: DB, userId: number): Category[] {
  const rows = db.prepare('SELECT * FROM categories WHERE user_id = ? ORDER BY sort_order, id').all(userId) as Row[];
  return rows.map(toCategory);
}

export function ownCategory(db: DB, userId: number, id: number): Row {
  const row = db.prepare('SELECT * FROM categories WHERE id = ? AND user_id = ?').get(id, userId) as Row | undefined;
  if (!row) throw new HttpError(404, 'category_not_found');
  return row;
}

export function createCategory(db: DB, userId: number, name: string, color?: string): Category {
  const { n, maxOrder } = db.prepare('SELECT COUNT(*) AS n, COALESCE(MAX(sort_order), -1) AS maxOrder FROM categories WHERE user_id = ?').get(userId) as {
    n: number;
    maxOrder: number;
  };
  const res = db
    .prepare('INSERT INTO categories (user_id, name, color, sort_order) VALUES (?, ?, ?, ?)')
    .run(userId, name, color ?? CATEGORY_COLORS[n % CATEGORY_COLORS.length], maxOrder + 1);
  return toCategory(ownCategory(db, userId, Number(res.lastInsertRowid)));
}

const idParam = z.object({ id: z.coerce.number().int().positive() });

export async function categoryRoutes(api: FastifyInstance, db: DB) {
  api.get('/categories', async (req) => listCategories(db, req.userId));

  api.post('/categories', async (req, reply) => {
    const body = categoryInputSchema.parse(req.body);
    const dup = db.prepare('SELECT id FROM categories WHERE user_id = ? AND ulower(name) = ?').get(req.userId, body.name.toLowerCase());
    if (dup) throw new HttpError(409, 'category_exists');
    return reply.code(201).send(createCategory(db, req.userId, body.name, body.color));
  });

  api.patch('/categories/:id', async (req) => {
    const { id } = idParam.parse(req.params);
    const body = categoryUpdateSchema.parse(req.body);
    const row = ownCategory(db, req.userId, id);
    if (body.name !== undefined && body.name !== row.name) {
      const dup = db
        .prepare('SELECT id FROM categories WHERE user_id = ? AND ulower(name) = ? AND id != ?')
        .get(req.userId, body.name.toLowerCase(), id);
      if (dup) throw new HttpError(409, 'category_exists');
    }
    db.prepare(
      `UPDATE categories SET name = ?, color = ?, sort_order = ?, archived = ? WHERE id = ? AND user_id = ?`,
    ).run(
      body.name ?? row.name,
      body.color ?? row.color,
      body.sortOrder ?? row.sort_order,
      body.archived === undefined ? row.archived : body.archived ? 1 : 0,
      id,
      req.userId,
    );
    return toCategory(ownCategory(db, req.userId, id));
  });

  /** Reorder: body is the full list of category ids in the new order. */
  api.put('/categories/order', async (req) => {
    const ids = z.array(z.number().int().positive()).parse(req.body);
    transaction(db, () => {
      const stmt = db.prepare('UPDATE categories SET sort_order = ? WHERE id = ? AND user_id = ?');
      ids.forEach((id, i) => stmt.run(i, id, req.userId));
    });
    return listCategories(db, req.userId);
  });

  /** Deletes a category. If it has expenses, `moveTo` must name another category to move them to. */
  api.delete('/categories/:id', async (req) => {
    const { id } = idParam.parse(req.params);
    const { moveTo } = z.object({ moveTo: z.coerce.number().int().positive().optional() }).parse(req.query);
    ownCategory(db, req.userId, id);
    const { n } = db.prepare('SELECT COUNT(*) AS n FROM expenses WHERE category_id = ? AND user_id = ?').get(id, req.userId) as { n: number };
    if (n > 0) {
      if (!moveTo || moveTo === id) throw new HttpError(409, 'category_in_use');
      ownCategory(db, req.userId, moveTo);
    }
    transaction(db, () => {
      if (n > 0) db.prepare('UPDATE expenses SET category_id = ? WHERE category_id = ? AND user_id = ?').run(moveTo!, id, req.userId);
      db.prepare('DELETE FROM categories WHERE id = ? AND user_id = ?').run(id, req.userId);
    });
    return { ok: true, moved: n };
  });
}
