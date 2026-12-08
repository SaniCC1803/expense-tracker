import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { SQLInputValue } from 'node:sqlite';
import { expenseInputSchema, expenseQuerySchema, expenseUpdateSchema, type Expense, type ExpenseList } from '../../../shared/src/schemas.ts';
import type { DB } from '../db.ts';
import { transaction } from '../db.ts';
import { HttpError } from '../app.ts';
import { ownCategory } from './categories.ts';

type Row = {
  id: number;
  date: string;
  amount_cents: number;
  currency: string;
  category_id: number;
  merchant: string;
  note: string;
  source: Expense['source'];
  qr_raw: string | null;
  tin: string | null;
  import_batch_id: number | null;
  created_at: string;
};

export const toExpense = (r: Row): Expense => ({
  id: r.id,
  date: r.date,
  amountCents: r.amount_cents,
  currency: r.currency,
  categoryId: r.category_id,
  merchant: r.merchant,
  note: r.note,
  source: r.source,
  qrRaw: r.qr_raw,
  tin: r.tin,
  importBatchId: r.import_batch_id,
  createdAt: r.created_at,
});

function ownExpense(db: DB, userId: number, id: number): Row {
  const row = db.prepare('SELECT * FROM expenses WHERE id = ? AND user_id = ?').get(id, userId) as Row | undefined;
  if (!row) throw new HttpError(404, 'expense_not_found');
  return row;
}

/** Remembers the store name and category for a receipt's tax number. */
function rememberMerchant(db: DB, userId: number, tin: string | null | undefined, name: string, categoryId: number) {
  if (!tin) return;
  db.prepare(
    `INSERT INTO merchants (user_id, tin, name, last_category_id) VALUES (?, ?, ?, ?)
     ON CONFLICT (user_id, tin) DO UPDATE SET name = CASE WHEN excluded.name != '' THEN excluded.name ELSE merchants.name END,
       last_category_id = excluded.last_category_id`,
  ).run(userId, tin, name, categoryId);
}

const idParam = z.object({ id: z.coerce.number().int().positive() });

export async function expenseRoutes(api: FastifyInstance, db: DB) {
  api.get('/expenses', async (req): Promise<ExpenseList> => {
    const q = expenseQuerySchema.parse(req.query);
    const where: string[] = ['user_id = ?'];
    const params: SQLInputValue[] = [req.userId];
    if (q.from) {
      where.push('date >= ?');
      params.push(q.from);
    }
    if (q.to) {
      where.push('date <= ?');
      params.push(q.to);
    }
    if (q.categories.length) {
      where.push(`category_id IN (${q.categories.map(() => '?').join(',')})`);
      params.push(...q.categories);
    }
    if (q.q) {
      where.push(`(ulower(merchant) LIKE ? ESCAPE '\\' OR ulower(note) LIKE ? ESCAPE '\\')`);
      const like = '%' + q.q.toLowerCase().replace(/[\\%_]/g, (c) => '\\' + c) + '%';
      params.push(like, like);
    }
    if (q.min !== undefined) {
      where.push('amount_cents >= ?');
      params.push(q.min);
    }
    if (q.max !== undefined) {
      where.push('amount_cents <= ?');
      params.push(q.max);
    }
    if (q.source) {
      where.push('source = ?');
      params.push(q.source);
    }
    const w = where.join(' AND ');
    const items = (
      db.prepare(`SELECT * FROM expenses WHERE ${w} ORDER BY date DESC, id DESC LIMIT ? OFFSET ?`).all(...params, q.limit, q.offset) as Row[]
    ).map(toExpense);
    const totals = db.prepare(`SELECT COALESCE(SUM(amount_cents), 0) AS total, COUNT(*) AS count FROM expenses WHERE ${w}`).get(...params) as {
      total: number;
      count: number;
    };
    const byCategory = (
      db
        .prepare(
          `SELECT category_id AS categoryId, SUM(amount_cents) AS totalCents, COUNT(*) AS count
           FROM expenses WHERE ${w} GROUP BY category_id ORDER BY totalCents DESC`,
        )
        .all(...params) as Array<{ categoryId: number; totalCents: number; count: number }>
    ).map((r) => ({ ...r }));
    const byMonth = (
      db
        .prepare(`SELECT substr(date, 1, 7) AS month, SUM(amount_cents) AS totalCents FROM expenses WHERE ${w} GROUP BY month ORDER BY month`)
        .all(...params) as Array<{ month: string; totalCents: number }>
    ).map((r) => ({ ...r }));
    return { items, total: totals.total, count: totals.count, byCategory, byMonth };
  });

  api.get('/expenses/:id', async (req) => {
    const { id } = idParam.parse(req.params);
    return toExpense(ownExpense(db, req.userId, id));
  });

  api.post('/expenses', async (req, reply) => {
    const body = expenseInputSchema.parse(req.body);
    ownCategory(db, req.userId, body.categoryId);
    const id = transaction(db, () => {
      const res = db
        .prepare(
          `INSERT INTO expenses (user_id, date, amount_cents, category_id, merchant, note, source, qr_raw, tin)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(req.userId, body.date, body.amountCents, body.categoryId, body.merchant, body.note, body.source, body.qrRaw, body.tin);
      rememberMerchant(db, req.userId, body.tin, body.merchant, body.categoryId);
      return Number(res.lastInsertRowid);
    });
    return reply.code(201).send(toExpense(ownExpense(db, req.userId, id)));
  });

  api.patch('/expenses/:id', async (req) => {
    const { id } = idParam.parse(req.params);
    const body = expenseUpdateSchema.parse(req.body);
    const row = ownExpense(db, req.userId, id);
    if (body.categoryId !== undefined) ownCategory(db, req.userId, body.categoryId);
    const next = {
      date: body.date ?? row.date,
      amount: body.amountCents ?? row.amount_cents,
      categoryId: body.categoryId ?? row.category_id,
      merchant: body.merchant ?? row.merchant,
      note: body.note ?? row.note,
      tin: body.tin === undefined ? row.tin : body.tin,
    };
    transaction(db, () => {
      db.prepare(
        `UPDATE expenses SET date = ?, amount_cents = ?, category_id = ?, merchant = ?, note = ?, tin = ?, updated_at = datetime('now')
         WHERE id = ? AND user_id = ?`,
      ).run(next.date, next.amount, next.categoryId, next.merchant, next.note, next.tin, id, req.userId);
      rememberMerchant(db, req.userId, next.tin, next.merchant, next.categoryId);
    });
    return toExpense(ownExpense(db, req.userId, id));
  });

  api.delete('/expenses/:id', async (req) => {
    const { id } = idParam.parse(req.params);
    ownExpense(db, req.userId, id);
    db.prepare('DELETE FROM expenses WHERE id = ? AND user_id = ?').run(id, req.userId);
    return { ok: true };
  });
}
