import { useMemo, useState, type ChangeEvent } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import {
  buildFromColumns,
  buildFromRows,
  detectHeaderRow,
  detectLayout,
  guessColumnsMapping,
  guessRowsMapping,
  headersOf,
  type BuildResult,
  type Grid,
  type ImportRow,
  type Layout,
  type RowsMapping,
} from '../../../shared/src/importer.ts';
import { guessDateFromSheetName, parseDate } from '../../../shared/src/parse.ts';
import { api } from '../lib/api.ts';
import type { SheetData } from '../lib/excel.ts';
import { formatDate, formatMoney } from '../lib/format.ts';
import { useImports, useInvalidateExpenses } from '../lib/queries.ts';

type Step = 'pick' | 'sheets' | 'columns' | 'check' | 'done';
type ColRef = { name: string; index: number } | null;
type RowsRefs = Record<keyof RowsMapping, ColRef>;

const SAVED_KEY = 'importSettings';
interface Saved {
  layout: Layout;
  rows: Record<keyof RowsMapping, string | null>;
  excluded: string[];
}

const colLetter = (i: number) => {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};
const norm = (s: string) => s.trim().toLowerCase();

/** Finds a column in another sheet by its header name, falling back to the same position. */
function resolve(ref: ColRef, headers: string[]): number | null {
  if (!ref) return null;
  if (ref.name) {
    const i = headers.findIndex((h) => norm(h) === norm(ref.name));
    if (i >= 0) return i;
  }
  return ref.index < headers.length ? ref.index : null;
}

const cellText = (c: Grid[number][number]) => (c === null || c === undefined ? '' : c instanceof Date ? c.toLocaleDateString() : String(c));

export default function Import() {
  const { t } = useTranslation();
  const invalidate = useInvalidateExpenses();
  const history = useImports();

  const [step, setStep] = useState<Step>('pick');
  const [fileName, setFileName] = useState('');
  const [sheets, setSheets] = useState<SheetData[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [headerOverride, setHeaderOverride] = useState<number | null>(null);
  const [layout, setLayout] = useState<Layout>('rows');
  const [rowsRefs, setRowsRefs] = useState<RowsRefs>({ date: null, amount: null, category: null, note: null, merchant: null });
  const [excluded, setExcluded] = useState<string[]>([]);
  const [fallbackDate, setFallbackDate] = useState('');
  const [defaultCategory, setDefaultCategory] = useState(() => t('categories.other'));

  const [preview, setPreview] = useState<{ duplicates: number[]; newCategories: string[] } | null>(null);
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [result, setResult] = useState<{ batchId: number; imported: number } | null>(null);
  const [undone, setUndone] = useState(false);

  const chosen = sheets.filter((s) => selected.includes(s.name));
  const first = chosen[0];
  const headerRowOf = (grid: Grid) => headerOverride ?? detectHeaderRow(grid);
  const firstHeaderRow = first ? headerRowOf(first.grid) : 0;
  const firstHeaders = first ? headersOf(first.grid, firstHeaderRow) : [];

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setBusy(true);
    try {
      const { readWorkbook } = await import('../lib/excel.ts');
      const data = await readWorkbook(file);
      const nonEmpty = data.filter((s) => s.grid.some((r) => r.some((c) => c !== null && c !== '')));
      if (!nonEmpty.length) throw new Error('empty');
      setFileName(file.name);
      setSheets(nonEmpty);
      setSelected(nonEmpty.map((s) => s.name));
      setStep('sheets');
    } catch {
      setError(t('import.readError'));
    } finally {
      setBusy(false);
    }
  }

  /** Pre-fills the column choices from the first chosen sheet (or from what was used last time). */
  function goToColumns() {
    if (!first) return;
    const hr = headerRowOf(first.grid);
    const headers = headersOf(first.grid, hr);
    const guess = guessRowsMapping(first.grid, hr);
    const saved: Saved | null = JSON.parse(localStorage.getItem(SAVED_KEY) ?? 'null');
    const refs = {} as RowsRefs;
    (Object.keys(guess) as Array<keyof RowsMapping>).forEach((k) => {
      const savedName = saved?.rows[k];
      const savedIdx = savedName ? headers.findIndex((h) => norm(h) === norm(savedName)) : -1;
      const idx = savedIdx >= 0 ? savedIdx : guess[k];
      refs[k] = idx === null ? null : { name: headers[idx] ?? '', index: idx };
    });
    setRowsRefs(refs);
    const savedLayoutFits = saved && headers.some((h) => Object.values(saved.rows).some((n) => n && norm(n) === norm(h)));
    setLayout(savedLayoutFits ? saved!.layout : detectLayout(first.grid, hr));
    setExcluded(saved?.excluded ?? []);
    setStep('columns');
  }

  const built: BuildResult = useMemo(() => {
    if (step !== 'check' && step !== 'columns') return { rows: [], skipped: [] };
    const all: BuildResult = { rows: [], skipped: [] };
    for (const s of chosen) {
      const hr = headerRowOf(s.grid);
      const headers = headersOf(s.grid, hr);
      const opts = {
        sheet: s.name,
        fallbackDate: guessDateFromSheetName(s.name) ?? (fallbackDate || null),
        defaultCategory: defaultCategory.trim() || t('categories.other'),
      };
      let r: BuildResult;
      if (layout === 'rows') {
        const mapping: RowsMapping = {
          date: resolve(rowsRefs.date, headers),
          amount: resolve(rowsRefs.amount, headers),
          category: resolve(rowsRefs.category, headers),
          note: resolve(rowsRefs.note, headers),
          merchant: resolve(rowsRefs.merchant, headers),
        };
        r = buildFromRows(s.grid, hr, mapping, opts);
      } else {
        const date = resolve(rowsRefs.date, headers);
        const note = resolve(rowsRefs.note, headers);
        const guess = guessColumnsMapping(s.grid, hr);
        const categoryColumns = guess.categoryColumns.filter((i) => i !== date && i !== note && !excluded.some((x) => norm(x) === norm(headers[i])));
        r = buildFromColumns(s.grid, hr, { date, note, categoryColumns }, opts);
      }
      all.rows.push(...r.rows);
      all.skipped.push(...r.skipped);
    }
    return all;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, selected, sheets, headerOverride, layout, rowsRefs, excluded, fallbackDate, defaultCategory]);

  async function goToCheck() {
    setError(null);
    setBusy(true);
    try {
      const saved: Saved = {
        layout,
        rows: Object.fromEntries(Object.entries(rowsRefs).map(([k, v]) => [k, v?.name || null])) as Saved['rows'],
        excluded,
      };
      localStorage.setItem(SAVED_KEY, JSON.stringify(saved));
      setPreview(
        built.rows.length
          ? await api.post('/imports/preview', { rows: built.rows.map((r) => ({ date: r.date, amountCents: r.amountCents, category: r.category, note: r.note })) })
          : { duplicates: [], newCategories: [] },
      );
      setStep('check');
    } catch {
      setError(t('common.error'));
    } finally {
      setBusy(false);
    }
  }

  const dupSet = new Set(preview?.duplicates ?? []);
  const toImport: ImportRow[] = built.rows.filter((_, i) => !(skipDuplicates && dupSet.has(i)));
  const total = toImport.reduce((s, r) => s + r.amountCents, 0);

  async function doImport() {
    setError(null);
    setBusy(true);
    try {
      const res = await api.post<{ batchId: number; imported: number }>('/imports', {
        filename: fileName,
        rows: toImport.map((r) => ({ date: r.date, amountCents: r.amountCents, category: r.category, note: r.note, merchant: r.merchant })),
      });
      setResult(res);
      setUndone(false);
      invalidate();
      setStep('done');
    } catch {
      setError(t('common.error'));
    } finally {
      setBusy(false);
    }
  }

  async function undo(batchId: number, count: number) {
    if (!window.confirm(t('import.confirmUndo', { count }))) return;
    setBusy(true);
    try {
      await api.del(`/imports/${batchId}`);
      invalidate();
      if (result?.batchId === batchId) setUndone(true);
    } catch {
      setError(t('common.error'));
    } finally {
      setBusy(false);
    }
  }

  function reset() {
    setStep('pick');
    setSheets([]);
    setSelected([]);
    setPreview(null);
    setResult(null);
    setHeaderOverride(null);
    setError(null);
  }

  const columnSelect = (key: keyof RowsMapping, label: string) => (
    <label className="block">
      <span className="label">{label}</span>
      <select
        className="input"
        value={rowsRefs[key]?.index ?? ''}
        onChange={(e) => {
          const v = e.target.value;
          setRowsRefs({ ...rowsRefs, [key]: v === '' ? null : { name: firstHeaders[Number(v)] ?? '', index: Number(v) } });
        }}
      >
        <option value="">{t('import.notUsed')}</option>
        {firstHeaders.map((h, i) => (
          <option key={i} value={i}>
            {colLetter(i)}: {h || '—'}
          </option>
        ))}
      </select>
    </label>
  );

  const stepper = (
    <ol className="flex gap-2 text-sm">
      {(['sheets', 'columns', 'check'] as const).map((s, i) => (
        <li key={s} className={`flex-1 rounded-full px-3 py-1 text-center ${step === s ? 'bg-brand-700 font-semibold text-white' : 'bg-slate-200 text-slate-600'}`}>
          {i + 1}. {t(`import.step${i + 1}`)}
        </li>
      ))}
    </ol>
  );

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold">{t('import.title')}</h1>
      {step !== 'pick' && step !== 'done' && stepper}
      {error && (
        <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-700">
          {error}
        </p>
      )}

      {step === 'pick' && (
        <>
          <p className="text-slate-600">{t('import.intro')}</p>
          <label className="btn-primary w-full cursor-pointer text-lg">
            📄 {busy ? t('common.loading') : t('import.chooseFile')}
            <input
              type="file"
              className="sr-only"
              accept=".xlsx,.xls,.xlsm,.ods,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
              onChange={onFile}
              disabled={busy}
            />
          </label>
          {history.data && history.data.length > 0 && (
            <section>
              <h2 className="mb-2 text-lg font-semibold">{t('import.history')}</h2>
              <ul className="divide-y divide-slate-100 rounded-2xl bg-white ring-1 ring-slate-200">
                {history.data.map((b) => (
                  <li key={b.id} className="flex items-center justify-between gap-3 px-4 py-3">
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{b.filename}</span>
                      <span className="text-sm text-slate-500">
                        {formatDate(b.createdAt.slice(0, 10))} · {t('import.rows', { count: b.rowCount })}
                      </span>
                    </span>
                    <button type="button" className="shrink-0 text-sm font-semibold text-red-700" onClick={() => undo(b.id, b.rowCount)} disabled={busy}>
                      {t('import.undo')}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      {step === 'sheets' && (
        <>
          <p className="font-medium">
            {fileName} — {t('import.whichSheets')}
          </p>
          <div className="flex gap-3 text-sm">
            <button type="button" className="font-semibold text-brand-700" onClick={() => setSelected(sheets.map((s) => s.name))}>
              {t('common.all')}
            </button>
            <button type="button" className="font-semibold text-brand-700" onClick={() => setSelected([])}>
              {t('common.none')}
            </button>
          </div>
          <ul className="space-y-2">
            {sheets.map((s) => (
              <li key={s.name}>
                <label className="card flex min-h-14 cursor-pointer items-center gap-3 py-3">
                  <input
                    type="checkbox"
                    className="h-6 w-6 accent-brand-700"
                    checked={selected.includes(s.name)}
                    onChange={(e) => setSelected(e.target.checked ? [...selected, s.name] : selected.filter((n) => n !== s.name))}
                  />
                  <span className="flex-1 font-medium">{s.name}</span>
                  <span className="text-sm text-slate-500">{t('import.rows', { count: s.grid.length })}</span>
                </label>
              </li>
            ))}
          </ul>
          <div className="grid grid-cols-2 gap-3">
            <button type="button" className="btn-secondary" onClick={reset}>
              {t('common.back')}
            </button>
            <button type="button" className="btn-primary" disabled={!selected.length} onClick={goToColumns}>
              {t('common.next')}
            </button>
          </div>
        </>
      )}

      {step === 'columns' && first && (
        <>
          <fieldset className="space-y-2">
            <legend className="label">{t('import.layout')}</legend>
            {(['rows', 'columns'] as const).map((l) => (
              <label key={l} className={`card flex cursor-pointer items-start gap-3 py-3 ${layout === l ? 'ring-2 ring-brand-600' : ''}`}>
                <input type="radio" name="layout" className="mt-1 h-5 w-5 accent-brand-700" checked={layout === l} onChange={() => setLayout(l)} />
                <span>
                  <span className="block font-medium">{t(l === 'rows' ? 'import.layoutRows' : 'import.layoutColumns')}</span>
                  <span className="text-sm text-slate-500">{t(l === 'rows' ? 'import.layoutRowsHint' : 'import.layoutColumnsHint')}</span>
                </span>
              </label>
            ))}
          </fieldset>

          <div>
            <p className="label">{t('import.sample', { sheet: first.name })}</p>
            <div className="overflow-x-auto rounded-xl bg-white ring-1 ring-slate-200">
              <table className="min-w-full text-sm">
                <thead className="bg-slate-100">
                  <tr>
                    {firstHeaders.map((h, i) => (
                      <th key={i} className="px-2 py-1 text-left font-semibold whitespace-nowrap">
                        <span className="text-slate-400">{colLetter(i)}</span> {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {first.grid.slice(firstHeaderRow + 1, firstHeaderRow + 7).map((row, r) => (
                    <tr key={r} className="border-t border-slate-100">
                      {firstHeaders.map((_, i) => (
                        <td key={i} className="max-w-40 truncate px-2 py-1 whitespace-nowrap">
                          {i === rowsRefs.date?.index && typeof row[i] === 'number' && parseDate(row[i]) ? formatDate(parseDate(row[i])!) : cellText(row[i])}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <label className="mt-2 flex items-center gap-2 text-sm text-slate-600">
              {t('import.headerRow')}:
              <select
                className="rounded-lg border border-slate-300 bg-white px-2 py-1"
                value={headerOverride ?? ''}
                onChange={(e) => setHeaderOverride(e.target.value === '' ? null : Number(e.target.value))}
              >
                <option value="">auto ({firstHeaderRow + 1})</option>
                {Array.from({ length: Math.min(20, first.grid.length) }, (_, i) => (
                  <option key={i} value={i}>
                    {i + 1}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="space-y-3">
            {columnSelect('date', t('import.dateColumn'))}
            {layout === 'rows' && (
              <>
                {columnSelect('amount', t('import.amountColumn'))}
                {columnSelect('category', t('import.categoryColumn'))}
                {columnSelect('merchant', t('import.merchantColumn'))}
              </>
            )}
            {columnSelect('note', t('import.noteColumn'))}
          </div>

          {layout === 'columns' && (
            <div>
              <p className="label">{t('import.categoryColumns')}</p>
              <div className="flex flex-wrap gap-2">
                {guessColumnsMapping(first.grid, firstHeaderRow)
                  .categoryColumns.filter((i) => i !== rowsRefs.date?.index && i !== rowsRefs.note?.index)
                  .map((i) => {
                    const name = firstHeaders[i];
                    const on = !excluded.some((x) => norm(x) === norm(name));
                    return (
                      <label key={i} className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-full border-2 px-3 ${on ? 'border-brand-600 bg-brand-50' : 'border-slate-300 bg-white text-slate-500'}`}>
                        <input
                          type="checkbox"
                          className="h-5 w-5 accent-brand-700"
                          checked={on}
                          onChange={() => setExcluded(on ? [...excluded, name] : excluded.filter((x) => norm(x) !== norm(name)))}
                        />
                        {name}
                      </label>
                    );
                  })}
              </div>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="label">{t('import.fallbackDate')}</span>
              <input type="date" className="input" value={fallbackDate} onChange={(e) => setFallbackDate(e.target.value)} />
              <span className="mt-1 block text-sm text-slate-500">{t('import.fallbackDateHint')}</span>
            </label>
            {layout === 'rows' && (
              <label className="block">
                <span className="label">{t('import.defaultCategory')}</span>
                <input className="input" value={defaultCategory} onChange={(e) => setDefaultCategory(e.target.value)} />
              </label>
            )}
          </div>

          <p className="rounded-xl bg-slate-100 p-3 font-medium">
            {t('import.summary', { count: built.rows.length, total: formatMoney(built.rows.reduce((s, r) => s + r.amountCents, 0)) })}
          </p>

          <div className="grid grid-cols-2 gap-3">
            <button type="button" className="btn-secondary" onClick={() => setStep('sheets')}>
              {t('common.back')}
            </button>
            <button type="button" className="btn-primary" disabled={busy || built.rows.length === 0} onClick={goToCheck}>
              {t('common.next')}
            </button>
          </div>
          {built.rows.length === 0 && <p className="text-amber-800">{t('import.nothing')}</p>}
        </>
      )}

      {step === 'check' && preview && (
        <>
          <p className="card text-lg font-semibold">{t('import.summary', { count: toImport.length, total: formatMoney(total) })}</p>

          {preview.duplicates.length > 0 && (
            <div className="rounded-xl bg-amber-50 p-3 text-amber-900">
              <p>{t('import.duplicates', { count: preview.duplicates.length })}</p>
              <label className="mt-2 flex items-center gap-2 font-medium">
                <input type="checkbox" className="h-5 w-5 accent-brand-700" checked={skipDuplicates} onChange={(e) => setSkipDuplicates(e.target.checked)} />
                {t('import.skipDuplicates')}
              </label>
            </div>
          )}

          {preview.newCategories.length > 0 && (
            <div>
              <p className="label">{t('import.newCategories')}</p>
              <div className="flex flex-wrap gap-2">
                {preview.newCategories.map((c) => (
                  <span key={c} className="rounded-full bg-white px-3 py-1 ring-1 ring-slate-300">
                    {c}
                  </span>
                ))}
              </div>
            </div>
          )}

          {built.skipped.length > 0 && (
            <details className="rounded-xl bg-white p-3 ring-1 ring-slate-200">
              <summary className="cursor-pointer font-medium">
                {t('import.skipped')}: {built.skipped.length}
              </summary>
              <ul className="mt-2 max-h-60 overflow-y-auto text-sm text-slate-600">
                {built.skipped.map((s, i) => (
                  <li key={i}>
                    {s.sheet}, {s.rowNumber}: {t(`import.reason_${s.reason}`)}
                  </li>
                ))}
              </ul>
            </details>
          )}

          <div>
            <p className="label">{t('import.preview')}</p>
            <div className="overflow-x-auto rounded-xl bg-white ring-1 ring-slate-200">
              <table className="min-w-full text-sm">
                <tbody>
                  {toImport.slice(0, 20).map((r, i) => (
                    <tr key={i} className="border-t border-slate-100 first:border-0">
                      <td className="px-2 py-1 whitespace-nowrap">{formatDate(r.date)}</td>
                      <td className="px-2 py-1">{r.category}</td>
                      <td className="max-w-48 truncate px-2 py-1 text-slate-500">{[r.merchant, r.note].filter(Boolean).join(' · ')}</td>
                      <td className="px-2 py-1 text-right whitespace-nowrap tabular-nums">{formatMoney(r.amountCents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <button type="button" className="btn-secondary" onClick={() => setStep('columns')} disabled={busy}>
              {t('common.back')}
            </button>
            <button type="button" className="btn-primary" onClick={doImport} disabled={busy || toImport.length === 0}>
              {busy ? t('import.importing') : t('import.doImport', { count: toImport.length })}
            </button>
          </div>
        </>
      )}

      {step === 'done' && result && (
        <div className="space-y-4">
          <p className={`card text-lg font-semibold ${undone ? 'text-slate-600' : 'text-brand-800'}`}>
            {undone ? t('import.undone') : `✓ ${t('import.done', { count: result.imported })}`}
          </p>
          {!undone && (
            <button type="button" className="btn-danger w-full" onClick={() => undo(result.batchId, result.imported)} disabled={busy}>
              {t('import.undo')}
            </button>
          )}
          <Link to="/expenses?period=all" className="btn-primary w-full">
            {t('home.seeAll')}
          </Link>
          <button type="button" className="btn-secondary w-full" onClick={reset}>
            {t('import.another')}
          </button>
        </div>
      )}
    </div>
  );
}
