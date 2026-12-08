import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { CATEGORY_COLORS, type Category, type ExpenseList } from '../../../shared/src/schemas.ts';
import { api, ApiError } from '../lib/api.ts';
import { categoryName } from '../lib/format.ts';

import { keys, useCategories, useInvalidateExpenses, useMe } from '../lib/queries.ts';
import LanguageSwitch from '../components/LanguageSwitch.tsx';

function CategoryRow({ c, index, all }: { c: Category; index: number; all: Category[] }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const invalidate = useInvalidateExpenses();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(categoryName(c, t));
  const [moveTo, setMoveTo] = useState<number | null>(null);
  const [askMove, setAskMove] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showColors, setShowColors] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: keys.categories });
  const startEditing = () => {
    setName(categoryName(c, t));
    setEditing(true);
  };

  async function patch(body: Partial<Pick<Category, 'name' | 'color' | 'archived'>>) {
    setError(null);
    try {
      await api.patch(`/categories/${c.id}`, body);
      refresh();
      return true;
    } catch (err) {
      setError(err instanceof ApiError && err.message === 'category_exists' ? t('settings.categoryExists') : t('common.error'));
      return false;
    }
  }

  async function move(dir: -1 | 1) {
    const ids = all.map((x) => x.id);
    const j = index + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[index], ids[j]] = [ids[j], ids[index]];
    qc.setQueryData(keys.categories, ids.map((id) => all.find((x) => x.id === id)!));
    await api.put('/categories/order', ids);
    refresh();
  }

  async function remove() {
    setError(null);
    if (!askMove && !window.confirm(t('settings.confirmDeleteCategory', { name: categoryName(c, t) }))) return;
    try {
      await api.del(`/categories/${c.id}${askMove && moveTo ? `?moveTo=${moveTo}` : ''}`);
      refresh();
      invalidate();
    } catch (err) {
      if (err instanceof ApiError && err.message === 'category_in_use') {
        setAskMove(true);
        setMoveTo(all.find((x) => x.id !== c.id)?.id ?? null);
      } else setError(t('common.error'));
    }
  }

  return (
    <li className="space-y-2 px-4 py-3">
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label={t('settings.color')}
          aria-expanded={showColors}
          onClick={() => setShowColors(!showColors)}
          className="h-8 w-8 shrink-0 rounded-full ring-2 ring-white ring-offset-1"
          style={{ backgroundColor: c.color }}
        />
        {editing ? (
          <form
            className="flex flex-1 gap-2"
            onSubmit={async (e: FormEvent) => {
              e.preventDefault();
              if (await patch({ name: name.trim() })) setEditing(false);
            }}
          >
            <input className="input min-h-10 flex-1 py-1" value={name} onChange={(e) => setName(e.target.value)} autoFocus maxLength={60} />
            <button className="btn-primary min-h-10 px-3 py-1">{t('common.save')}</button>
          </form>
        ) : (
          <button type="button" className={`flex-1 text-left text-lg ${c.archived ? 'text-slate-400 line-through' : ''}`} onClick={startEditing}>
            {categoryName(c, t)}
            {c.archived && <span className="ml-2 text-sm no-underline">({t('settings.archived')})</span>}
          </button>
        )}
        <button type="button" className="h-10 w-10 rounded-lg text-xl text-slate-500 disabled:opacity-30" aria-label={t('settings.moveUp')} disabled={index === 0} onClick={() => move(-1)}>
          ↑
        </button>
        <button
          type="button"
          className="h-10 w-10 rounded-lg text-xl text-slate-500 disabled:opacity-30"
          aria-label={t('settings.moveDown')}
          disabled={index === all.length - 1}
          onClick={() => move(1)}
        >
          ↓
        </button>
      </div>
      {showColors && (
        <div className="flex flex-wrap gap-2 pl-10">
          {CATEGORY_COLORS.map((col) => (
            <button
              key={col}
              type="button"
              aria-label={col}
              aria-pressed={col === c.color}
              onClick={async () => {
                if (await patch({ color: col })) setShowColors(false);
              }}
              className={`h-10 w-10 rounded-full ${col === c.color ? 'ring-4 ring-slate-400 ring-offset-2' : ''}`}
              style={{ backgroundColor: col }}
            />
          ))}
        </div>
      )}
      <div className="flex flex-wrap gap-3 pl-10 text-sm">
        {!editing && (
          <button type="button" className="font-semibold text-brand-700" onClick={startEditing}>
            {t('settings.rename')}
          </button>
        )}
        <button type="button" className="font-semibold text-slate-600" onClick={() => patch({ archived: !c.archived })}>
          {c.archived ? t('settings.unarchive') : t('settings.archive')}
        </button>
        <button type="button" className="font-semibold text-red-700" onClick={remove}>
          {t('common.delete')}
        </button>
      </div>
      {askMove && (
        <div className="ml-10 space-y-2 rounded-xl bg-amber-50 p-3">
          <p>{t('settings.categoryInUse')}</p>
          <select className="input" value={moveTo ?? ''} onChange={(e) => setMoveTo(Number(e.target.value))}>
            {all
              .filter((x) => x.id !== c.id)
              .map((x) => (
                <option key={x.id} value={x.id}>
                  {categoryName(x, t)}
                </option>
              ))}
          </select>
          <div className="flex gap-2">
            <button type="button" className="btn-danger" onClick={remove}>
              {t('settings.deleteCategory')}
            </button>
            <button type="button" className="btn-secondary" onClick={() => setAskMove(false)}>
              {t('common.cancel')}
            </button>
          </div>
        </div>
      )}
      {error && <p className="pl-10 text-sm text-red-700">{error}</p>}
    </li>
  );
}

export default function Settings() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const me = useMe();
  const categories = useCategories();
  const cats = categories.data ?? [];
  const [newName, setNewName] = useState('');
  const [catError, setCatError] = useState<string | null>(null);
  const [pw, setPw] = useState({ current: '', next: '' });
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [exporting, setExporting] = useState(false);

  async function addCategory(e: FormEvent) {
    e.preventDefault();
    setCatError(null);
    if (!newName.trim()) return;
    try {
      await api.post('/categories', { name: newName.trim() });
      setNewName('');
      qc.invalidateQueries({ queryKey: keys.categories });
    } catch (err) {
      setCatError(err instanceof ApiError && err.message === 'category_exists' ? t('settings.categoryExists') : t('common.error'));
    }
  }

  async function changePassword(e: FormEvent) {
    e.preventDefault();
    setPwMsg(null);
    try {
      await api.patch('/me', { currentPassword: pw.current, newPassword: pw.next });
      setPw({ current: '', next: '' });
      setPwMsg({ ok: true, text: t('settings.passwordChanged') });
    } catch (err) {
      setPwMsg({ ok: false, text: err instanceof ApiError && err.message === 'wrong_password' ? t('settings.wrongPassword') : t('common.error') });
    }
  }

  async function exportAll() {
    setExporting(true);
    try {
      const all = await api.get<ExpenseList>('/expenses?limit=100000');
      const { exportExpenses } = await import('../lib/excel.ts');
      exportExpenses(all.items, cats, t, `${t('export.sheet')}-${new Date().toISOString().slice(0, 10)}.xlsx`);
    } finally {
      setExporting(false);
    }
  }

  async function logout() {
    await api.post('/auth/logout').catch(() => {});
    qc.clear();
    qc.setQueryData(keys.me, null);
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">{t('settings.title')}</h1>

      <section className="card flex items-center justify-between">
        <span className="text-lg font-medium">{t('settings.language')}</span>
        <LanguageSwitch />
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">{t('settings.categories')}</h2>
        <ul className="divide-y divide-slate-100 rounded-2xl bg-white ring-1 ring-slate-200">
          {cats.map((c, i) => (
            <CategoryRow key={c.id} c={c} index={i} all={cats} />
          ))}
        </ul>
        <form onSubmit={addCategory} className="flex gap-2">
          <input className="input flex-1" placeholder={t('settings.newCategoryName')} value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={60} />
          <button className="btn-primary shrink-0">+ {t('settings.addCategory')}</button>
        </form>
        {catError && <p className="text-red-700">{catError}</p>}
      </section>

      <section className="space-y-3">
        <Link to="/import" className="btn-secondary w-full">
          📄 {t('settings.importExcel')}
        </Link>
        <button type="button" className="btn-secondary w-full" onClick={exportAll} disabled={exporting}>
          ⬇ {t('settings.exportAll')}
        </button>
      </section>

      <section className="card space-y-3">
        <h2 className="text-xl font-semibold">{t('settings.account')}</h2>
        {me.data && <p className="text-slate-600">{t('settings.loggedInAs', { email: me.data.email })}</p>}
        <form onSubmit={changePassword} className="space-y-3">
          <p className="font-medium">{t('settings.changePassword')}</p>
          <input
            type="password"
            className="input"
            autoComplete="current-password"
            placeholder={t('settings.currentPassword')}
            value={pw.current}
            onChange={(e) => setPw({ ...pw, current: e.target.value })}
            required
          />
          <input
            type="password"
            className="input"
            autoComplete="new-password"
            minLength={8}
            placeholder={t('settings.newPassword')}
            value={pw.next}
            onChange={(e) => setPw({ ...pw, next: e.target.value })}
            required
          />
          <p className="text-sm text-slate-500">{t('auth.passwordHint')}</p>
          {pwMsg && <p className={pwMsg.ok ? 'text-brand-800' : 'text-red-700'}>{pwMsg.text}</p>}
          <button className="btn-secondary w-full">{t('settings.changePassword')}</button>
        </form>
        <button type="button" className="btn-danger w-full" onClick={logout}>
          {t('auth.logout')}
        </button>
      </section>
    </div>
  );
}
