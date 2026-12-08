import * as XLSX from 'xlsx';
import type { TFunction } from 'i18next';
import type { Category, Expense } from '../../../shared/src/schemas.ts';
import type { Grid } from '../../../shared/src/importer.ts';
import { categoryName, ymdToDate } from './format.ts';

export interface SheetData {
  name: string;
  grid: Grid;
}

export async function readWorkbook(file: File): Promise<SheetData[]> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array', cellDates: false, dense: true });
  return wb.SheetNames.map((name) => {
    const ws = wb.Sheets[name];
    // range: 0 keeps row numbers matching what Excel shows even when the sheet starts lower down
    const grid = ws && ws['!ref'] ? (XLSX.utils.sheet_to_json<Grid[number]>(ws, { header: 1, raw: true, defval: null, blankrows: true, range: 0 }) as Grid) : [];
    return { name, grid };
  });
}

export function exportExpenses(expenses: Expense[], categories: Category[], t: TFunction, filename: string) {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const sourceLabel = (s: Expense['source']) => (s === 'qr' ? t('expense.fromReceipt') : s === 'import' ? t('expense.fromImport') : '');
  const header = [t('export.date'), t('export.category'), t('export.amount'), t('export.merchant'), t('export.note'), t('export.source')];
  const rows = expenses.map((e) => [ymdToDate(e.date), categoryName(byId.get(e.categoryId), t), e.amountCents / 100, e.merchant, e.note, sourceLabel(e.source)]);
  const ws = XLSX.utils.aoa_to_sheet([header, ...rows], { cellDates: true, dateNF: 'dd.mm.yyyy' });
  ws['!cols'] = [{ wch: 12 }, { wch: 18 }, { wch: 14 }, { wch: 22 }, { wch: 40 }, { wch: 18 }];
  // Number format for the amount column
  for (let r = 1; r <= rows.length; r++) {
    const cell = ws[XLSX.utils.encode_cell({ r, c: 2 })];
    if (cell) cell.z = '#,##0.00';
  }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, t('export.sheet'));
  XLSX.writeFile(wb, filename);
}
