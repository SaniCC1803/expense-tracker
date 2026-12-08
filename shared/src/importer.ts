// Turns a spreadsheet grid (array of rows, as SheetJS `sheet_to_json(ws, { header: 1, raw: true })` returns)
// into expense rows. Two layouts are supported:
//   'rows'    – one expense per row: date | category | amount | note ...
//   'columns' – one column per category, cells hold amounts: date | Храна | Сметки | ...
import { parseAmount, parseDate, toYmd } from './parse.ts';

export type Cell = string | number | boolean | Date | null | undefined;
export type Grid = Cell[][];
export type Layout = 'rows' | 'columns';

export interface RowsMapping {
  date: number | null;
  amount: number | null;
  category: number | null;
  note: number | null;
  merchant: number | null;
}

export interface ColumnsMapping {
  date: number | null;
  note: number | null;
  categoryColumns: number[];
}

export interface ImportRow {
  date: string;
  amountCents: number;
  category: string;
  note: string;
  merchant: string;
  sheet: string;
  rowNumber: number; // 1-based, as Excel shows it
}

export type SkipReason = 'no_date' | 'no_amount' | 'not_positive' | 'total_row' | 'empty';

export interface SkippedRow {
  sheet: string;
  rowNumber: number;
  reason: SkipReason;
}

export interface BuildResult {
  rows: ImportRow[];
  skipped: SkippedRow[];
}

const text = (c: Cell): string => {
  if (c === null || c === undefined) return '';
  if (c instanceof Date) return '';
  return String(c).trim();
};

const isEmpty = (c: Cell) => text(c) === '';

const normalize = (s: string) =>
  s
    .toLowerCase()
    .replace(/[\s_.:]+/g, ' ')
    .trim();

const HEADER_KEYWORDS: Record<keyof RowsMapping, string[]> = {
  date: ['датум', 'дата', 'date', 'datum', 'day', 'кога'],
  amount: ['износ', 'сума', 'цена', 'вредност', 'пари', 'денари', 'ден', 'потрошено', 'amount', 'sum', 'iznos', 'suma', 'cena', 'price', 'total', 'cost', 'value', 'мкд', 'mkd'],
  category: ['категорија', 'категории', 'тип', 'вид', 'група', 'за што', 'category', 'kategorija', 'type', 'group'],
  note: ['опис', 'забелешка', 'белешка', 'коментар', 'намена', 'детали', 'што', 'note', 'notes', 'description', 'opis', 'komentar', 'details', 'memo', 'item'],
  merchant: ['продавница', 'маркет', 'место', 'фирма', 'кај', 'store', 'shop', 'merchant', 'vendor', 'place', 'prodavnica'],
};

// (JS \b only understands Latin letters, so the word end is spelled out for Cyrillic.)
const DAY_WORDS = ['ден', 'дан', 'day', 'dan', 'den'];

const TOTAL_WORDS = /^(вкупно|сè вкупно|се вкупно|сума вкупно|збир|total|subtotal|vkupno|sum)(?![\p{L}\p{N}])/iu;

function scoreHeader(header: string, keywords: string[]): number {
  const h = normalize(header);
  if (!h) return 0;
  let best = 0;
  for (const k of keywords) {
    if (h === k) best = Math.max(best, 3);
    else if (h.startsWith(k)) best = Math.max(best, 2);
    else if (h.includes(k)) best = Math.max(best, 1);
  }
  return best;
}

/** The header row is the first row (within the first 20) that has at least two text cells that aren't numbers or dates. */
export function detectHeaderRow(grid: Grid): number {
  const limit = Math.min(grid.length, 20);
  for (let r = 0; r < limit; r++) {
    const row = grid[r] ?? [];
    const textCells = row.filter((c) => {
      const t = text(c);
      return t !== '' && typeof c === 'string' && parseAmount(t) === null && parseDate(t) === null;
    });
    if (textCells.length >= 2) return r;
  }
  return 0;
}

export function headersOf(grid: Grid, headerRow: number): string[] {
  const width = Math.max(0, ...grid.map((r) => r?.length ?? 0));
  const row = grid[headerRow] ?? [];
  return Array.from({ length: width }, (_, i) => text(row[i]));
}

function dataRows(grid: Grid, headerRow: number): Cell[][] {
  return grid.slice(headerRow + 1).map((r) => r ?? []);
}

function columnStats(grid: Grid, headerRow: number, col: number) {
  let filled = 0;
  let dates = 0;
  let amounts = 0;
  let texts = 0;
  for (const row of dataRows(grid, headerRow).slice(0, 200)) {
    const c = row[col];
    if (isEmpty(c)) continue;
    filled++;
    if (parseDate(c) !== null && (typeof c !== 'number' || c > 20000)) dates++;
    else if (parseAmount(c) !== null) amounts++;
    else texts++;
  }
  return { filled, dates, amounts, texts };
}

/** Guesses which column holds what, using header words first and the column contents second. */
export function guessRowsMapping(grid: Grid, headerRow: number): RowsMapping {
  const headers = headersOf(grid, headerRow);
  const used = new Set<number>();
  const mapping: RowsMapping = { date: null, amount: null, category: null, note: null, merchant: null };
  const order: Array<keyof RowsMapping> = ['date', 'category', 'amount', 'merchant', 'note'];

  for (const key of order) {
    let best = -1;
    let bestScore = 0;
    headers.forEach((h, i) => {
      if (used.has(i)) return;
      let s = scoreHeader(h, HEADER_KEYWORDS[key]);
      // A 'Ден'/'Day' column holds the day of the month (1–31); the month comes from the sheet name.
      if (key === 'date' && DAY_WORDS.includes(normalize(h))) s = Math.max(s, 2.5);
      if (s > bestScore) {
        bestScore = s;
        best = i;
      }
    });
    if (best >= 0) {
      mapping[key] = best;
      used.add(best);
    }
  }

  // Fill gaps from content
  const stats = headers.map((_, i) => columnStats(grid, headerRow, i));
  if (mapping.date === null) {
    const i = stats.findIndex((s, idx) => !used.has(idx) && s.filled > 0 && s.dates / s.filled > 0.6);
    if (i >= 0) {
      mapping.date = i;
      used.add(i);
    }
  }
  if (mapping.amount === null) {
    const i = stats.findIndex((s, idx) => !used.has(idx) && s.filled > 0 && s.amounts / s.filled > 0.6);
    if (i >= 0) {
      mapping.amount = i;
      used.add(i);
    }
  }
  if (mapping.category === null) {
    const i = stats.findIndex((s, idx) => !used.has(idx) && s.filled > 0 && s.texts / s.filled > 0.6);
    if (i >= 0) {
      mapping.category = i;
      used.add(i);
    }
  }
  return mapping;
}

/** For the 'columns' layout: every mostly-numeric column with a text header (except the date column) is a category. */
export function guessColumnsMapping(grid: Grid, headerRow: number): ColumnsMapping {
  const headers = headersOf(grid, headerRow);
  const rowsGuess = guessRowsMapping(grid, headerRow);
  const date = rowsGuess.date;
  const note = rowsGuess.note;
  const categoryColumns: number[] = [];
  headers.forEach((h, i) => {
    if (i === date || i === note || !h || TOTAL_WORDS.test(h)) return;
    const s = columnStats(grid, headerRow, i);
    if (s.filled > 0 && s.amounts / s.filled >= 0.6) categoryColumns.push(i);
  });
  return { date, note, categoryColumns };
}

export function detectLayout(grid: Grid, headerRow: number): Layout {
  const rows = guessRowsMapping(grid, headerRow);
  const headers = headersOf(grid, headerRow);
  const amountHeader = rows.amount !== null && scoreHeader(headers[rows.amount], HEADER_KEYWORDS.amount) > 0;
  const cols = guessColumnsMapping(grid, headerRow);
  if (amountHeader && rows.category !== null) return 'rows';
  if (cols.categoryColumns.length >= 2) return 'columns';
  return 'rows';
}

/** A full date, or a bare day number (1–31) placed in the month of the fallback date. */
function cellDate(c: Cell, fallbackDate: string | null): string | null {
  const full = parseDate(c);
  if (full) return full;
  const day = typeof c === 'number' ? c : /^\d{1,2}\.?$/.test(text(c)) ? parseInt(text(c), 10) : NaN;
  if (fallbackDate && Number.isInteger(day) && day >= 1 && day <= 31) {
    const [y, m] = fallbackDate.split('-').map(Number);
    return toYmd(y, m, day);
  }
  return null;
}

function rowLooksLikeTotal(row: Cell[]): boolean {
  return row.some((c) => typeof c === 'string' && TOTAL_WORDS.test(c.trim()));
}

export interface BuildOptions {
  sheet: string;
  /** Used when a row has no date (or the sheet has no date column). */
  fallbackDate: string | null;
  /** Category name for rows with an empty category cell. */
  defaultCategory: string;
  /** Keep the last seen date for rows below it that leave the date empty (common in hand-made sheets). */
  carryDateDown?: boolean;
}

export function buildFromRows(grid: Grid, headerRow: number, mapping: RowsMapping, opts: BuildOptions): BuildResult {
  const rows: ImportRow[] = [];
  const skipped: SkippedRow[] = [];
  let lastDate: string | null = null;
  const carry = opts.carryDateDown ?? true;

  dataRows(grid, headerRow).forEach((row, i) => {
    const rowNumber = headerRow + 2 + i;
    if (row.every(isEmpty)) return;
    if (rowLooksLikeTotal(row)) {
      skipped.push({ sheet: opts.sheet, rowNumber, reason: 'total_row' });
      return;
    }
    const rawAmount = mapping.amount !== null ? row[mapping.amount] : null;
    const amountCents = parseAmount(rawAmount);
    const ownDate = mapping.date !== null ? cellDate(row[mapping.date], opts.fallbackDate) : null;
    if (ownDate) lastDate = ownDate;
    const date = ownDate ?? (carry ? lastDate : null) ?? opts.fallbackDate;

    if (amountCents === null) {
      skipped.push({ sheet: opts.sheet, rowNumber, reason: 'no_amount' });
      return;
    }
    if (amountCents <= 0) {
      skipped.push({ sheet: opts.sheet, rowNumber, reason: 'not_positive' });
      return;
    }
    if (!date) {
      skipped.push({ sheet: opts.sheet, rowNumber, reason: 'no_date' });
      return;
    }
    rows.push({
      date,
      amountCents,
      category: (mapping.category !== null ? text(row[mapping.category]) : '') || opts.defaultCategory,
      note: mapping.note !== null ? text(row[mapping.note]) : '',
      merchant: mapping.merchant !== null ? text(row[mapping.merchant]) : '',
      sheet: opts.sheet,
      rowNumber,
    });
  });
  return { rows, skipped };
}

export function buildFromColumns(grid: Grid, headerRow: number, mapping: ColumnsMapping, opts: BuildOptions): BuildResult {
  const headers = headersOf(grid, headerRow);
  const rows: ImportRow[] = [];
  const skipped: SkippedRow[] = [];
  let lastDate: string | null = null;
  const carry = opts.carryDateDown ?? true;

  dataRows(grid, headerRow).forEach((row, i) => {
    const rowNumber = headerRow + 2 + i;
    if (row.every(isEmpty)) return;
    if (rowLooksLikeTotal(row)) {
      skipped.push({ sheet: opts.sheet, rowNumber, reason: 'total_row' });
      return;
    }
    const ownDate = mapping.date !== null ? cellDate(row[mapping.date], opts.fallbackDate) : null;
    if (ownDate) lastDate = ownDate;
    const date = ownDate ?? (carry ? lastDate : null) ?? opts.fallbackDate;
    const note = mapping.note !== null ? text(row[mapping.note]) : '';

    let any = false;
    for (const col of mapping.categoryColumns) {
      const cents = parseAmount(row[col]);
      if (cents === null || cents === 0) continue;
      any = true;
      if (cents < 0) {
        skipped.push({ sheet: opts.sheet, rowNumber, reason: 'not_positive' });
        continue;
      }
      if (!date) {
        skipped.push({ sheet: opts.sheet, rowNumber, reason: 'no_date' });
        continue;
      }
      rows.push({
        date,
        amountCents: cents,
        category: headers[col] || opts.defaultCategory,
        note,
        merchant: '',
        sheet: opts.sheet,
        rowNumber,
      });
    }
    if (!any) skipped.push({ sheet: opts.sheet, rowNumber, reason: 'no_amount' });
  });
  return { rows, skipped };
}

/** Key used to spot the same expense imported twice (or already entered by hand). */
export function duplicateKey(r: { date: string; amountCents: number; category: string; note: string }): string {
  return [r.date, r.amountCents, r.category.trim().toLowerCase(), r.note.trim().toLowerCase()].join('|');
}
