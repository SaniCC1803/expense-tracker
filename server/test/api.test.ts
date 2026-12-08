import { beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { openDb } from '../src/db.ts';
import { buildApp } from '../src/app.ts';

let app: FastifyInstance;

async function makeApp(opts: { signupEnabled?: boolean; authRateLimit?: number } = {}) {
  const db = openDb(':memory:');
  return buildApp(db, {
    cookieSecure: false,
    signupEnabled: opts.signupEnabled ?? true,
    staticDir: null,
    authRateLimit: opts.authRateLimit ?? 1000,
    logger: false,
  });
}

async function register(email: string, password = 'secret-pass-1') {
  const res = await app.inject({ method: 'POST', url: '/api/auth/register', payload: { email, password, language: 'mk' } });
  expect(res.statusCode).toBe(201);
  const cookie = res.cookies.find((c) => c.name === 'sid')!;
  return { cookie: { sid: cookie.value }, user: res.json() };
}

beforeEach(async () => {
  app = await makeApp();
});

describe('auth', () => {
  it('registers, seeds default categories and returns the user', async () => {
    const { cookie, user } = await register('Mama@Example.com');
    expect(user.email).toBe('mama@example.com');
    const cats = await app.inject({ method: 'GET', url: '/api/categories', cookies: cookie });
    expect(cats.json().map((c: { name: string }) => c.name)).toContain('Храна');
  });

  it('rejects a duplicate email and a wrong password', async () => {
    await register('a@example.com');
    const dup = await app.inject({ method: 'POST', url: '/api/auth/register', payload: { email: 'a@example.com', password: 'whatever-123' } });
    expect(dup.statusCode).toBe(409);
    const bad = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'a@example.com', password: 'wrong-password' } });
    expect(bad.statusCode).toBe(401);
    const good = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'a@example.com', password: 'secret-pass-1' } });
    expect(good.statusCode).toBe(200);
  });

  it('requires a session for private routes and ends it on logout', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/expenses' })).statusCode).toBe(401);
    const { cookie } = await register('b@example.com');
    expect((await app.inject({ method: 'GET', url: '/api/expenses', cookies: cookie })).statusCode).toBe(200);
    await app.inject({ method: 'POST', url: '/api/auth/logout', cookies: cookie });
    expect((await app.inject({ method: 'GET', url: '/api/expenses', cookies: cookie })).statusCode).toBe(401);
  });

  it('can turn sign-up off', async () => {
    app = await makeApp({ signupEnabled: false });
    const res = await app.inject({ method: 'POST', url: '/api/auth/register', payload: { email: 'c@example.com', password: 'secret-pass-1' } });
    expect(res.statusCode).toBe(403);
  });

  it('rate-limits login attempts', async () => {
    app = await makeApp({ authRateLimit: 3 });
    const codes: number[] = [];
    for (let i = 0; i < 5; i++) {
      const r = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'x@example.com', password: 'wrong-password' } });
      codes.push(r.statusCode);
    }
    expect(codes).toEqual([401, 401, 401, 429, 429]);
  });

  it('changes the password only with the current one', async () => {
    const { cookie } = await register('d@example.com');
    const wrong = await app.inject({ method: 'PATCH', url: '/api/me', cookies: cookie, payload: { currentPassword: 'nope-nope', newPassword: 'new-pass-123' } });
    expect(wrong.statusCode).toBe(403);
    const ok = await app.inject({ method: 'PATCH', url: '/api/me', cookies: cookie, payload: { currentPassword: 'secret-pass-1', newPassword: 'new-pass-123' } });
    expect(ok.statusCode).toBe(200);
    const login = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'd@example.com', password: 'new-pass-123' } });
    expect(login.statusCode).toBe(200);
  });
});

describe('expenses', () => {
  it('creates, filters, totals, updates and deletes', async () => {
    const { cookie } = await register('e@example.com');
    const cats = (await app.inject({ method: 'GET', url: '/api/categories', cookies: cookie })).json();
    const food = cats.find((c: { key: string }) => c.key === 'food').id;
    const bills = cats.find((c: { key: string }) => c.key === 'bills').id;
    const add = (payload: object) => app.inject({ method: 'POST', url: '/api/expenses', cookies: cookie, payload });
    expect((await add({ date: '2024-03-01', amountCents: 12000, categoryId: food, note: 'Леб' })).statusCode).toBe(201);
    await add({ date: '2024-03-15', amountCents: 250000, categoryId: bills, merchant: 'ЕВН' });
    await add({ date: '2024-04-02', amountCents: 5000, categoryId: food, note: 'МЛЕКО' });

    const all = (await app.inject({ method: 'GET', url: '/api/expenses', cookies: cookie })).json();
    expect(all.count).toBe(3);
    expect(all.total).toBe(267000);
    expect(all.byMonth).toEqual([
      { month: '2024-03', totalCents: 262000 },
      { month: '2024-04', totalCents: 5000 },
    ]);

    const march = (await app.inject({ method: 'GET', url: '/api/expenses?from=2024-03-01&to=2024-03-31', cookies: cookie })).json();
    expect(march.count).toBe(2);
    const foodOnly = (await app.inject({ method: 'GET', url: `/api/expenses?categories=${food}`, cookies: cookie })).json();
    expect(foodOnly.total).toBe(17000);
    // Case-insensitive Cyrillic search
    const search = (await app.inject({ method: 'GET', url: `/api/expenses?q=${encodeURIComponent('млеко')}`, cookies: cookie })).json();
    expect(search.items.map((e: { note: string }) => e.note)).toEqual(['МЛЕКО']);
    const range = (await app.inject({ method: 'GET', url: '/api/expenses?min=10000&max=20000', cookies: cookie })).json();
    expect(range.count).toBe(1);

    const id = all.items[0].id;
    const upd = await app.inject({ method: 'PATCH', url: `/api/expenses/${id}`, cookies: cookie, payload: { amountCents: 6000 } });
    expect(upd.json().amountCents).toBe(6000);
    expect((await app.inject({ method: 'DELETE', url: `/api/expenses/${id}`, cookies: cookie })).statusCode).toBe(200);
  });

  it("never shows or changes another user's data", async () => {
    const a = await register('owner@example.com');
    const b = await register('other@example.com');
    const aCats = (await app.inject({ method: 'GET', url: '/api/categories', cookies: a.cookie })).json();
    const created = (
      await app.inject({ method: 'POST', url: '/api/expenses', cookies: a.cookie, payload: { date: '2024-01-01', amountCents: 100, categoryId: aCats[0].id } })
    ).json();

    const bList = (await app.inject({ method: 'GET', url: '/api/expenses', cookies: b.cookie })).json();
    expect(bList.count).toBe(0);
    expect((await app.inject({ method: 'GET', url: `/api/expenses/${created.id}`, cookies: b.cookie })).statusCode).toBe(404);
    expect((await app.inject({ method: 'PATCH', url: `/api/expenses/${created.id}`, cookies: b.cookie, payload: { amountCents: 1 } })).statusCode).toBe(404);
    expect((await app.inject({ method: 'DELETE', url: `/api/expenses/${created.id}`, cookies: b.cookie })).statusCode).toBe(404);
    // B cannot file an expense under A's category
    const bad = await app.inject({ method: 'POST', url: '/api/expenses', cookies: b.cookie, payload: { date: '2024-01-01', amountCents: 100, categoryId: aCats[0].id } });
    expect(bad.statusCode).toBe(404);
    expect((await app.inject({ method: 'PATCH', url: `/api/categories/${aCats[0].id}`, cookies: b.cookie, payload: { name: 'x' } })).statusCode).toBe(404);
  });

  it('remembers a merchant by tax number', async () => {
    const { cookie } = await register('m@example.com');
    const cats = (await app.inject({ method: 'GET', url: '/api/categories', cookies: cookie })).json();
    await app.inject({
      method: 'POST',
      url: '/api/expenses',
      cookies: cookie,
      payload: { date: '2024-01-01', amountCents: 100, categoryId: cats[0].id, merchant: 'Маркет', tin: '4030990123456', source: 'qr', qrRaw: 'raw' },
    });
    const m = await app.inject({ method: 'GET', url: '/api/merchants/4030990123456', cookies: cookie });
    expect(m.json()).toEqual({ tin: '4030990123456', name: 'Маркет', lastCategoryId: cats[0].id });
  });
});

describe('imports', () => {
  it('previews duplicates and new categories, imports, and undoes', async () => {
    const { cookie } = await register('i@example.com');
    const cats = (await app.inject({ method: 'GET', url: '/api/categories', cookies: cookie })).json();
    const food = cats.find((c: { key: string }) => c.key === 'food');
    await app.inject({ method: 'POST', url: '/api/expenses', cookies: cookie, payload: { date: '2024-01-01', amountCents: 12000, categoryId: food.id, note: 'Леб' } });

    const rows = [
      { date: '2024-01-01', amountCents: 12000, category: 'храна', note: 'леб' },
      { date: '2024-01-02', amountCents: 5000, category: 'Кафе', note: '' },
      { date: '2024-01-03', amountCents: 7000, category: 'кафе', note: '' },
    ];
    const preview = (await app.inject({ method: 'POST', url: '/api/imports/preview', cookies: cookie, payload: { rows } })).json();
    expect(preview).toEqual({ duplicates: [0], newCategories: ['Кафе'] });

    const imp = await app.inject({ method: 'POST', url: '/api/imports', cookies: cookie, payload: { filename: 'test.xlsx', rows: rows.slice(1) } });
    expect(imp.statusCode).toBe(201);
    expect(imp.json()).toMatchObject({ imported: 2, categoriesCreated: 1 });

    const list = (await app.inject({ method: 'GET', url: '/api/expenses', cookies: cookie })).json();
    expect(list.count).toBe(3);

    const batches = (await app.inject({ method: 'GET', url: '/api/imports', cookies: cookie })).json();
    expect(batches[0]).toMatchObject({ filename: 'test.xlsx', rowCount: 2 });
    const undo = await app.inject({ method: 'DELETE', url: `/api/imports/${batches[0].id}`, cookies: cookie });
    expect(undo.json()).toEqual({ ok: true, deleted: 2 });
    expect((await app.inject({ method: 'GET', url: '/api/expenses', cookies: cookie })).json().count).toBe(1);
  });

  it('refuses to delete a category in use unless expenses are moved', async () => {
    const { cookie } = await register('c2@example.com');
    const cats = (await app.inject({ method: 'GET', url: '/api/categories', cookies: cookie })).json();
    await app.inject({ method: 'POST', url: '/api/expenses', cookies: cookie, payload: { date: '2024-01-01', amountCents: 100, categoryId: cats[0].id } });
    expect((await app.inject({ method: 'DELETE', url: `/api/categories/${cats[0].id}`, cookies: cookie })).statusCode).toBe(409);
    const moved = await app.inject({ method: 'DELETE', url: `/api/categories/${cats[0].id}?moveTo=${cats[1].id}`, cookies: cookie });
    expect(moved.json()).toEqual({ ok: true, moved: 1 });
  });
});
