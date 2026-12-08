import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { ExpenseList as ExpenseListData } from '../../../shared/src/schemas.ts';
import { parseAmount } from '../../../shared/src/parse.ts';
import { api } from '../lib/api.ts';
import { categoryName, formatMonth, formatMoney, periodRange, type Period } from '../lib/format.ts';
import { expenseQueryString, useCategories, useExpenses, type ExpenseFilter } from '../lib/queries.ts';

import CategoryChips from '../components/CategoryChips.tsx';
import ExpenseList from '../components/ExpenseList.tsx';

const PERIODS: Period[] = ['thisMonth', 'lastMonth', 'thisYear', 'lastYear', 'all', 'custom'];
const PERIOD_LABEL: Record<Period, string> = {
  thisMonth: 'filters.thisMonth',
  lastMonth: 'filters.lastMonth',
  thisYear: 'filters.thisYear',
  lastYear: 'filters.lastYear',
  all: 'filters.allTime',
  custom: 'filters.custom',
};
const PAGE = 100;

export default function Expenses() {
  const { t } = useTranslation();
  const [sp, setSp] = useSearchParams();
  const categories = useCategories();
  const cats = categories.data ?? [];
  const byId = new Map(cats.map((c) => [c.id, c]));

  // All filter state lives in the URL so the back button and reloads keep it.
  const period = (PERIODS.includes(sp.get('period') as Period) ? sp.get('period') : 'thisMonth') as Period;
  const range = period === 'custom' ? { from: sp.get('from') || undefined, to: sp.get('to') || undefined } : periodRange(period);
  const selectedCats = (sp.get('cats') ?? '').split(',').map(Number).filter(Boolean);
  const q = sp.get('q') ?? '';
  const minText = sp.get('min') ?? '';
  const maxText = sp.get('max') ?? '';
  const [limit, setLimit] = useState(PAGE);
  const [showMore, setShowMore] = useState(!!(minText || maxText || q));
  const [search, setSearch] = useState(q);

  const update = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(sp);
    for (const [k, v] of Object.entries(changes)) {
      if (v === null || v === '') next.delete(k);
      else next.set(k, v);
    }
    setSp(next, { replace: true });
    setLimit(PAGE);
  };

  // Debounce typing in the search box
  useEffect(() => {
    if (search === q) return;
    const id = setTimeout(() => update({ q: search.trim() || null }), 350);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const toCents = (s: string) => {
    const c = parseAmount(s);
    return c !== null && c >= 0 ? c : undefined;
  };
  const filter: ExpenseFilter = useMemo(
    () => ({ ...range, categories: selectedCats, q: q || undefined, min: toCents(minText), max: toCents(maxText), limit }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [range.from, range.to, selectedCats.join(','), q, minText, maxText, limit],
  );
  const list = useExpenses(filter);
  const data = list.data;
  const hasFilters = selectedCats.length > 0 || !!q || !!minText || !!maxText || period !== 'thisMonth';
  const [exporting, setExporting] = useState(false);

  async function doExport() {
    setExporting(true);
    try {
      const all = await api.get<ExpenseListData>('/expenses' + expenseQueryString({ ...filter, limit: 100000 }));
      const name = `${t('export.sheet')}-${range.from ?? 'all'}${range.to ? '_' + range.to : ''}.xlsx`;
      const { exportExpenses } = await import('../lib/excel.ts');
      exportExpenses(all.items, cats, t, name);
    } finally {
      setExporting(false);
    }
  }

  const maxCat = Math.max(1, ...(data?.byCategory.map((b) => b.totalCents) ?? [1]));
  const maxMonth = Math.max(1, ...(data?.byMonth.map((b) => b.totalCents) ?? [1]));

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{t('filters.title')}</h1>

      {/* Period */}
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
        {PERIODS.map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => update({ period: p === 'thisMonth' ? null : p, ...(p !== 'custom' ? { from: null, to: null } : {}) })}
            className={`min-h-11 shrink-0 rounded-full px-4 font-medium ${period === p ? 'bg-brand-700 text-white' : 'bg-white text-slate-700 ring-1 ring-slate-300'}`}
          >
            {t(PERIOD_LABEL[p])}
          </button>
        ))}
      </div>
      {period === 'custom' && (
        <div className="grid grid-cols-2 gap-3">
          <label>
            <span className="label">{t('filters.from')}</span>
            <input type="date" className="input" value={range.from ?? ''} onChange={(e) => update({ from: e.target.value })} />
          </label>
          <label>
            <span className="label">{t('filters.to')}</span>
            <input type="date" className="input" value={range.to ?? ''} onChange={(e) => update({ to: e.target.value })} />
          </label>
        </div>
      )}

      {/* Categories */}
      <div>
        <span className="label">{t('filters.categories')}</span>
        <CategoryChips
          size="sm"
          categories={cats.filter((c) => !c.archived || selectedCats.includes(c.id))}
          selected={selectedCats}
          onToggle={(id) => {
            const next = selectedCats.includes(id) ? selectedCats.filter((x) => x !== id) : [...selectedCats, id];
            update({ cats: next.join(',') || null });
          }}
        />
      </div>

      <input type="search" className="input" placeholder={t('filters.search')} value={search} onChange={(e) => setSearch(e.target.value)} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="button" className="min-h-10 font-semibold text-brand-700" onClick={() => setShowMore(!showMore)}>
          {showMore ? t('filters.less') : t('filters.more')}
        </button>
        {hasFilters && (
          <button
            type="button"
            className="min-h-10 text-slate-600 underline"
            onClick={() => {
              setSearch('');
              setSp(new URLSearchParams(), { replace: true });
            }}
          >
            {t('filters.clear')}
          </button>
        )}
      </div>
      {showMore && (
        <div className="grid grid-cols-2 gap-3">
          <label>
            <span className="label">{t('filters.minAmount')}</span>
            <input className="input" inputMode="decimal" value={minText} onChange={(e) => update({ min: e.target.value })} />
          </label>
          <label>
            <span className="label">{t('filters.maxAmount')}</span>
            <input className="input" inputMode="decimal" value={maxText} onChange={(e) => update({ max: e.target.value })} />
          </label>
        </div>
      )}

      {/* Summary */}
      {data && (
        <section className="card space-y-4">
          <div className="flex items-end justify-between">
            <div>
              <p className="text-slate-600">{t('filters.total')}</p>
              <p className="text-3xl font-bold tabular-nums">{formatMoney(data.total)}</p>
            </div>
            <p className="text-slate-500">{t('filters.count', { count: data.count })}</p>
          </div>

          {data.byCategory.length > 0 && (
            <div>
              <h2 className="mb-2 font-semibold">{t('filters.byCategory')}</h2>
              <ul className="space-y-2">
                {data.byCategory.map((b) => {
                  const c = byId.get(b.categoryId);
                  return (
                    <li key={b.categoryId}>
                      <button
                        type="button"
                        className="w-full text-left"
                        onClick={() => update({ cats: selectedCats.length === 1 && selectedCats[0] === b.categoryId ? null : String(b.categoryId) })}
                      >
                        <div className="flex justify-between text-base">
                          <span>{categoryName(c, t)}</span>
                          <span className="tabular-nums">
                            {formatMoney(b.totalCents)} <span className="text-slate-400">· {Math.round((b.totalCents / data.total) * 100)}%</span>
                          </span>
                        </div>
                        <div className="mt-1 h-2.5 rounded-full bg-slate-100">
                          <div className="h-2.5 rounded-full" style={{ width: `${(b.totalCents / maxCat) * 100}%`, backgroundColor: c?.color }} />
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {data.byMonth.length > 1 && (
            <div>
              <h2 className="mb-2 font-semibold">{t('filters.byMonth')}</h2>
              <div className="flex h-36 items-end gap-1 overflow-x-auto">
                {data.byMonth.map((m) => (
                  <div key={m.month} className="flex min-w-7 flex-1 flex-col items-center gap-1" title={`${formatMonth(m.month)}: ${formatMoney(m.totalCents)}`}>
                    <div className="w-full rounded-t bg-brand-600" style={{ height: `${Math.max(2, (m.totalCents / maxMonth) * 100)}px` }} />
                    <span className="text-xs text-slate-500">{formatMonth(m.month, true)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <button type="button" className="btn-secondary w-full" onClick={doExport} disabled={exporting || data.count === 0}>
            ⬇ {t('filters.export')}
          </button>
        </section>
      )}

      {/* List */}
      {list.isError && <p className="text-red-700">{t('common.error')}</p>}
      {data && data.count === 0 && <p className="py-6 text-center text-slate-500">{t('filters.noResults')}</p>}
      {data && <ExpenseList expenses={data.items} categories={cats} />}
      {data && data.items.length < data.count && (
        <button type="button" className="btn-secondary w-full" onClick={() => setLimit(limit + PAGE)} disabled={list.isFetching}>
          {t('filters.loadMore')}
        </button>
      )}
    </div>
  );
}
