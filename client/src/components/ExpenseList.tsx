import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { Category, Expense } from '../../../shared/src/schemas.ts';
import { categoryName, dayLabel, formatMoney } from '../lib/format.ts';

export default function ExpenseList({ expenses, categories }: { expenses: Expense[]; categories: Category[] }) {
  const { t } = useTranslation();
  const byId = new Map(categories.map((c) => [c.id, c]));
  const groups: Array<{ date: string; items: Expense[] }> = [];
  for (const e of expenses) {
    const last = groups[groups.length - 1];
    if (last && last.date === e.date) last.items.push(e);
    else groups.push({ date: e.date, items: [e] });
  }

  return (
    <div className="space-y-4">
      {groups.map((g) => (
        <section key={g.date}>
          <h3 className="mb-1 flex justify-between px-1 text-sm font-semibold text-slate-500 first-letter:uppercase">
            <span className="first-letter:uppercase">{dayLabel(g.date, t)}</span>
            <span>{formatMoney(g.items.reduce((s, e) => s + e.amountCents, 0))}</span>
          </h3>
          <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200">
            {g.items.map((e) => {
              const c = byId.get(e.categoryId);
              const detail = [e.merchant, e.note].filter(Boolean).join(' · ');
              return (
                <li key={e.id}>
                  <Link to={`/expenses/${e.id}`} className="flex items-center gap-3 px-4 py-3 active:bg-slate-50">
                    <span className="h-10 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: c?.color ?? '#94a3b8' }} />
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">
                        {categoryName(c, t)}
                        {e.source === 'qr' && (
                          <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-500" title={t('expense.fromReceipt')}>
                            QR
                          </span>
                        )}
                      </span>
                      {detail && <span className="block truncate text-base text-slate-500">{detail}</span>}
                    </span>
                    <span className="shrink-0 text-lg font-semibold tabular-nums">{formatMoney(e.amountCents)}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
