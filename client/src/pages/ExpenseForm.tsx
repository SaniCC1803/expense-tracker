import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { Expense, Merchant } from '../../../shared/src/schemas.ts';
import { parseAmount, todayYmd } from '../../../shared/src/parse.ts';
import { api, ApiError } from '../lib/api.ts';
import { centsToInput } from '../lib/format.ts';
import { useCategories, useExpense, useInvalidateExpenses } from '../lib/queries.ts';
import CategoryChips from '../components/CategoryChips.tsx';

/** What the scanner hands over when it opens this form. */
export interface ScanPrefill {
  amountCents: number | null;
  date: string | null;
  tin: string | null;
  qrRaw: string;
}

const LAST_CATEGORY_KEY = 'lastCategoryId';

export default function ExpenseForm() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const params = useParams();
  const location = useLocation();
  const editId = params.id ? Number(params.id) : null;
  const prefill = (location.state as { scan?: ScanPrefill } | null)?.scan ?? null;

  const categories = useCategories();
  const existing = useExpense(editId);
  const invalidate = useInvalidateExpenses();

  const [amount, setAmount] = useState(prefill?.amountCents ? centsToInput(prefill.amountCents) : '');
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const [date, setDate] = useState(prefill?.date ?? todayYmd());
  const [merchant, setMerchant] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const amountRef = useRef<HTMLInputElement>(null);

  const visibleCategories = useMemo(
    () => (categories.data ?? []).filter((c) => !c.archived || c.id === categoryId),
    [categories.data, categoryId],
  );

  // Load the expense being edited
  useEffect(() => {
    const e = existing.data;
    if (!e) return;
    setAmount(centsToInput(e.amountCents));
    setCategoryId(e.categoryId);
    setDate(e.date);
    setMerchant(e.merchant);
    setNote(e.note);
  }, [existing.data]);

  // New expense: preselect the last used category, or the one used last time at this store
  useEffect(() => {
    if (editId || !categories.data) return;
    const last = Number(localStorage.getItem(LAST_CATEGORY_KEY));
    if (categories.data.some((c) => c.id === last && !c.archived)) setCategoryId((cur) => cur ?? last);
    if (prefill?.tin) {
      api
        .get<Merchant>(`/merchants/${prefill.tin}`)
        .then((m) => {
          if (m.name) setMerchant((cur) => cur || m.name);
          if (m.lastCategoryId) setCategoryId(m.lastCategoryId);
        })
        .catch(() => {});
    }
  }, [editId, categories.data, prefill?.tin]);

  useEffect(() => {
    if (!editId && !prefill?.amountCents) amountRef.current?.focus();
  }, [editId, prefill?.amountCents]);

  /** Back to where she came from; after a scan go home rather than back to the camera. */
  function done() {
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (prefill || idx === 0) navigate('/', { replace: true });
    else navigate(-1);
  }

  async function save(e: FormEvent, addAnother = false) {
    e.preventDefault();
    setError(null);
    const cents = parseAmount(amount);
    if (cents === null || cents <= 0) return setError(t('expense.amountRequired'));
    if (!categoryId) return setError(t('expense.categoryRequired'));
    setBusy(true);
    try {
      if (editId) {
        await api.patch<Expense>(`/expenses/${editId}`, { amountCents: cents, categoryId, date, merchant, note });
      } else {
        await api.post<Expense>('/expenses', {
          amountCents: cents,
          categoryId,
          date,
          merchant,
          note,
          source: prefill ? 'qr' : 'manual',
          qrRaw: prefill?.qrRaw ?? null,
          tin: prefill?.tin ?? null,
        });
        localStorage.setItem(LAST_CATEGORY_KEY, String(categoryId));
      }
      invalidate();
      if (addAnother) {
        setAmount('');
        setNote('');
        setMerchant('');
        setSavedFlash(true);
        setTimeout(() => setSavedFlash(false), 2000);
        navigate('/add', { replace: true, state: null });
        amountRef.current?.focus();
      } else {
        done();
      }
    } catch (err) {
      setError(err instanceof ApiError && err.status === 0 ? t('common.offline') : t('common.error'));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!editId || !window.confirm(t('expense.confirmDelete'))) return;
    setBusy(true);
    try {
      await api.del(`/expenses/${editId}`);
      invalidate();
      done();
    } catch {
      setError(t('common.error'));
      setBusy(false);
    }
  }

  if (editId && existing.isError) return <p className="text-red-700">{t('common.error')}</p>;
  const source = existing.data?.source;
  const qrRaw = existing.data?.qrRaw ?? prefill?.qrRaw;

  return (
    <form onSubmit={(e) => save(e)} className="space-y-5">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">{editId ? t('expense.edit') : t('expense.new')}</h1>
        {(prefill || source === 'qr') && <span className="rounded-full bg-brand-100 px-3 py-1 text-sm font-medium text-brand-800">{t('expense.fromReceipt')}</span>}
        {source === 'import' && <span className="rounded-full bg-slate-100 px-3 py-1 text-sm font-medium text-slate-600">{t('expense.fromImport')}</span>}
      </div>

      {prefill && (
        <p role="status" className={`rounded-xl p-3 font-medium ${prefill.amountCents ? 'bg-brand-100 text-brand-800' : 'bg-amber-50 text-amber-800'}`}>
          {prefill.amountCents ? `✓ ${t('scan.found')}` : t('scan.couldNotRead')}
        </p>
      )}

      {savedFlash && (
        <p role="status" className="rounded-xl bg-brand-100 p-3 text-center font-medium text-brand-800">
          ✓ {t('expense.saved')}
        </p>
      )}

      <div>
        <label className="label" htmlFor="amount">
          {t('expense.amount')} ({t('common.currency')})
        </label>
        <input
          ref={amountRef}
          id="amount"
          className="input text-3xl font-bold tabular-nums"
          inputMode="decimal"
          autoComplete="off"
          placeholder="0"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
      </div>

      <div>
        <span className="label">{t('expense.category')}</span>
        {categories.data ? (
          <CategoryChips categories={visibleCategories} selected={categoryId ? [categoryId] : []} onToggle={(id) => setCategoryId(id)} />
        ) : (
          <p className="text-slate-500">{t('common.loading')}</p>
        )}
      </div>

      <div>
        <label className="label" htmlFor="date">
          {t('expense.date')}
        </label>
        <input id="date" type="date" className="input" value={date} max="2100-12-31" onChange={(e) => setDate(e.target.value || todayYmd())} />
      </div>

      <div>
        <label className="label" htmlFor="merchant">
          {t('expense.merchant')} <span className="font-normal text-slate-400">({t('common.optional')})</span>
        </label>
        <input id="merchant" className="input" placeholder={t('expense.merchantPlaceholder')} value={merchant} maxLength={120} onChange={(e) => setMerchant(e.target.value)} />
      </div>

      <div>
        <label className="label" htmlFor="note">
          {t('expense.note')} <span className="font-normal text-slate-400">({t('common.optional')})</span>
        </label>
        <textarea id="note" rows={2} className="input" placeholder={t('expense.notePlaceholder')} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
      </div>

      {error && (
        <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-700">
          {error}
        </p>
      )}

      <div className="flex flex-col gap-3">
        <button type="submit" className="btn-primary w-full text-lg" disabled={busy}>
          {t('common.save')}
        </button>
        {!editId && !prefill && (
          <button type="button" className="btn-secondary w-full" disabled={busy} onClick={(e) => save(e, true)}>
            {t('expense.saveAndAddAnother')}
          </button>
        )}
        <button type="button" className="btn-secondary w-full" onClick={done}>
          {t('common.cancel')}
        </button>
        {editId && (
          <button type="button" className="btn-danger w-full" disabled={busy} onClick={remove}>
            {t('common.delete')}
          </button>
        )}
      </div>

      {qrRaw && (
        <details className="text-sm text-slate-500">
          <summary className="cursor-pointer">{t('expense.receiptText')}</summary>
          <pre className="mt-2 overflow-x-auto rounded-lg bg-slate-100 p-3 break-all whitespace-pre-wrap">{qrRaw}</pre>
        </details>
      )}
    </form>
  );
}
