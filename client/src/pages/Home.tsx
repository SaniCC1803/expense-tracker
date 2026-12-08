import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useCategories, useExpenses } from '../lib/queries.ts';
import { formatMoney, periodRange } from '../lib/format.ts';
import ExpenseList from '../components/ExpenseList.tsx';

export default function Home() {
  const { t } = useTranslation();
  const month = periodRange('thisMonth');
  const lastMonth = periodRange('lastMonth');
  const thisMonth = useExpenses({ ...month, limit: 1 });
  const prev = useExpenses({ ...lastMonth, limit: 1 });
  const recent = useExpenses({ limit: 15 });
  const categories = useCategories();
  const cats = categories.data ?? [];
  const byId = new Map(cats.map((c) => [c.id, c]));

  const isEmpty = recent.data && recent.data.count === 0;

  return (
    <div className="space-y-5">
      <section className="card bg-gradient-to-br from-brand-700 to-brand-800 text-white ring-0">
        <p className="text-base opacity-90">{t('home.thisMonth')}</p>
        <p className="mt-1 text-4xl font-bold tabular-nums">{thisMonth.data ? formatMoney(thisMonth.data.total) : '…'}</p>
        {prev.data && prev.data.total > 0 && <p className="mt-1 text-base opacity-80">{t('home.lastMonth', { amount: formatMoney(prev.data.total) })}</p>}
        {thisMonth.data && thisMonth.data.byCategory.length > 0 && (
          <div className="mt-4 flex h-3 overflow-hidden rounded-full bg-white/20">
            {thisMonth.data.byCategory.map((b) => (
              <span
                key={b.categoryId}
                style={{ width: `${(b.totalCents / thisMonth.data!.total) * 100}%`, backgroundColor: byId.get(b.categoryId)?.color }}
                className="border-r border-white/40 last:border-0"
              />
            ))}
          </div>
        )}
      </section>

      <div className="grid grid-cols-2 gap-3">
        <Link to="/add" className="btn-primary min-h-16 text-lg">
          <span className="text-2xl leading-none">+</span> {t('home.addExpense')}
        </Link>
        <Link to="/scan" className="btn-secondary min-h-16 text-lg">
          {t('home.scanReceipt')}
        </Link>
      </div>

      {isEmpty ? (
        <section className="card text-center">
          <p className="text-lg font-medium">{t('home.empty')}</p>
          <p className="mt-1 text-slate-600">{t('home.emptyHint')}</p>
          <Link to="/import" className="btn-secondary mt-4">
            {t('home.importExcel')}
          </Link>
        </section>
      ) : (
        <section>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-xl font-semibold">{t('home.recent')}</h2>
            <Link to="/expenses" className="font-semibold text-brand-700">
              {t('home.seeAll')} →
            </Link>
          </div>
          {recent.data ? <ExpenseList expenses={recent.data.items} categories={cats} /> : <p className="text-slate-500">{t('common.loading')}</p>}
        </section>
      )}
    </div>
  );
}
