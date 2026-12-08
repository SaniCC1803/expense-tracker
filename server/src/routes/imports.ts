import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { importPayloadSchema, type ImportBatch } from '../../../shared/src/schemas.ts';
import { duplicateKey } from '../../../shared/src/importer.ts';
import type { DB } from '../db.ts';
import { transaction } from '../db.ts';
import { HttpError } from '../app.ts';
import { createCategory, listCategories } from './categories.ts';

const previewSchema = z.object({
  rows: z
    .array(
      z.object({
        date: z.string(),
        amountCents: z.number().int(),
        category: z.string(),
        note: z.string().default(''),
      }),
    )
    .max(50000),
});

export async function importRoutes(api: FastifyInstance, db: DB) {
  /**
   * Given parsed rows, says which ones already exist (same date, amount, category and note) and which
   * category names don't exist yet and would be created.
   */
  api.post('/imports/preview', async (req) => {
    const { rows } = previewSchema.parse(req.body);
    const categories = listCategories(db, req.userId);
    const byName = new Map(categories.map((c) => [c.name.toLowerCase(), c]));
    const nameById = new Map(categories.map((c) => [c.id, c.name]));

    const dates = rows.map((r) => r.date).sort();
    const existing = new Set<string>();
    if (dates.length) {
      const stmt = db.prepare('SELECT date, amount_cents, category_id, note FROM expenses WHERE user_id = ? AND date BETWEEN ? AND ?');
      for (const e of stmt.all(req.userId, dates[0], dates[dates.length - 1]) as Array<{
        date: string;
        amount_cents: number;
        category_id: number;
        note: string;
      }>) {
        existing.add(duplicateKey({ date: e.date, amountCents: e.amount_cents, category: nameById.get(e.category_id) ?? '', note: e.note }));
      }
    }
    // Only compared with what is already saved: the same purchase twice in one sheet is usually real.
    const duplicates: number[] = [];
    rows.forEach((r, i) => {
      if (existing.has(duplicateKey(r))) duplicates.push(i);
    });
    const newCategories = [...new Set(rows.map((r) => r.category.trim()).filter((n) => n && !byName.has(n.toLowerCase())))];
    // Keep the original spelling of the first occurrence, case-insensitively unique
    const unique = new Map<string, string>();
    for (const n of newCategories) if (!unique.has(n.toLowerCase())) unique.set(n.toLowerCase(), n);
    return { duplicates, newCategories: [...unique.values()] };
  });

  api.post('/imports', async (req, reply) => {
    const body = importPayloadSchema.parse(req.body);
    const result = transaction(db, () => {
      const byName = new Map(listCategories(db, req.userId).map((c) => [c.name.toLowerCase(), c.id]));
      let created = 0;
      const categoryId = (name: string) => {
        const key = name.trim().toLowerCase();
        let id = byName.get(key);
        if (id === undefined) {
          id = createCategory(db, req.userId, name.trim()).id;
          byName.set(key, id);
          created++;
        }
        return id;
      };
      const batch = db.prepare('INSERT INTO import_batches (user_id, filename, row_count) VALUES (?, ?, ?)').run(req.userId, body.filename, body.rows.length);
      const batchId = Number(batch.lastInsertRowid);
      const insert = db.prepare(
        `INSERT INTO expenses (user_id, date, amount_cents, category_id, merchant, note, source, import_batch_id)
         VALUES (?, ?, ?, ?, ?, ?, 'import', ?)`,
      );
      for (const r of body.rows) insert.run(req.userId, r.date, r.amountCents, categoryId(r.category), r.merchant, r.note, batchId);
      return { batchId, imported: body.rows.length, categoriesCreated: created };
    });
    return reply.code(201).send(result);
  });

  api.get('/imports', async (req): Promise<ImportBatch[]> => {
    const rows = db
      .prepare(
        `SELECT b.id, b.filename, b.created_at,
           (SELECT COUNT(*) FROM expenses e WHERE e.import_batch_id = b.id) AS row_count
         FROM import_batches b WHERE b.user_id = ? ORDER BY b.id DESC`,
      )
      .all(req.userId) as Array<{ id: number; filename: string; row_count: number; created_at: string }>;
    return rows.map((r) => ({ id: r.id, filename: r.filename, rowCount: r.row_count, createdAt: r.created_at }));
  });

  /** Undo an import: deletes the batch and every expense that came from it. */
  api.delete('/imports/:id', async (req) => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.params);
    const row = db.prepare('SELECT id FROM import_batches WHERE id = ? AND user_id = ?').get(id, req.userId);
    if (!row) throw new HttpError(404, 'import_not_found');
    const deleted = transaction(db, () => {
      const res = db.prepare('DELETE FROM expenses WHERE import_batch_id = ? AND user_id = ?').run(id, req.userId);
      db.prepare('DELETE FROM import_batches WHERE id = ? AND user_id = ?').run(id, req.userId);
      return Number(res.changes);
    });
    return { ok: true, deleted };
  });
}
