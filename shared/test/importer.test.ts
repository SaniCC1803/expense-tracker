import { describe, expect, it } from 'vitest';
import {
  buildFromColumns,
  buildFromRows,
  detectHeaderRow,
  detectLayout,
  duplicateKey,
  guessColumnsMapping,
  guessRowsMapping,
  type Grid,
} from '../src/importer.ts';

const rowsSheet: Grid = [
  ['Трошоци за 2024'],
  [],
  ['Датум', 'Категорија', 'Опис', 'Износ'],
  [45292, 'Храна', 'Леб и млеко', 120],
  ['02.01.2024', 'Сметки', 'Струја', '2.350,00'],
  [null, 'Храна', 'Овошје', '340 ден.'],
  ['03.01.2024', '', 'Разно', 90],
  ['04.01.2024', 'Храна', 'Грешка', 'не знам'],
  ['05.01.2024', 'Храна', 'Поврат', -50],
  [],
  ['Вкупно', null, null, 2900],
];

const columnsSheet: Grid = [
  ['Датум', 'Храна', 'Сметки', 'Транспорт', 'Забелешка', 'Вкупно'],
  ['01.02.2024', 500, null, 60, 'пазар', 560],
  ['02.02.2024', null, '1.200', null, '', 1200],
  ['03.02.2024', null, null, null, 'ништо', null],
  ['ВКУПНО', 500, 1200, 60, '', 1760],
];

describe('header and layout detection', () => {
  it('finds the header row below a title', () => {
    expect(detectHeaderRow(rowsSheet)).toBe(2);
    expect(detectHeaderRow(columnsSheet)).toBe(0);
  });

  it('maps columns by Macedonian header names', () => {
    expect(guessRowsMapping(rowsSheet, 2)).toEqual({ date: 0, category: 1, note: 2, amount: 3, merchant: null });
  });

  it('maps English headers', () => {
    const grid: Grid = [
      ['Amount', 'Date', 'Category', 'Description'],
      [10, '01.01.2024', 'Food', 'bread'],
    ];
    expect(guessRowsMapping(grid, 0)).toMatchObject({ date: 1, category: 2, note: 3, amount: 0 });
  });

  it('falls back to column contents when headers are unknown', () => {
    const grid: Grid = [
      ['A', 'B', 'C'],
      ['01.01.2024', 'Храна', 100],
      ['02.01.2024', 'Сметки', 200],
    ];
    expect(guessRowsMapping(grid, 0)).toMatchObject({ date: 0, category: 1, amount: 2 });
  });

  it('detects each layout', () => {
    expect(detectLayout(rowsSheet, 2)).toBe('rows');
    expect(detectLayout(columnsSheet, 0)).toBe('columns');
  });

  it('finds category columns and ignores the total column', () => {
    expect(guessColumnsMapping(columnsSheet, 0)).toEqual({ date: 0, note: 4, categoryColumns: [1, 2, 3] });
  });
});

describe('buildFromRows', () => {
  const result = buildFromRows(rowsSheet, 2, guessRowsMapping(rowsSheet, 2), {
    sheet: 'S',
    fallbackDate: null,
    defaultCategory: 'Друго',
  });

  it('imports valid rows, carries the date down and fills empty categories', () => {
    expect(result.rows.map((r) => [r.date, r.category, r.note, r.amountCents, r.rowNumber])).toEqual([
      ['2024-01-01', 'Храна', 'Леб и млеко', 12000, 4],
      ['2024-01-02', 'Сметки', 'Струја', 235000, 5],
      ['2024-01-02', 'Храна', 'Овошје', 34000, 6],
      ['2024-01-03', 'Друго', 'Разно', 9000, 7],
    ]);
  });

  it('reports skipped rows with reasons', () => {
    expect(result.skipped.map((s) => [s.rowNumber, s.reason])).toEqual([
      [8, 'no_amount'],
      [9, 'not_positive'],
      [11, 'total_row'],
    ]);
  });

  it('uses the fallback date when there is no date column', () => {
    const grid: Grid = [
      ['Категорија', 'Износ'],
      ['Храна', 100],
    ];
    const r = buildFromRows(grid, 0, { date: null, category: 0, amount: 1, note: null, merchant: null }, {
      sheet: 'Јануари 2024',
      fallbackDate: '2024-01-01',
      defaultCategory: 'Друго',
    });
    expect(r.rows[0]).toMatchObject({ date: '2024-01-01', category: 'Храна', amountCents: 10000 });
  });
});

describe('buildFromColumns', () => {
  it('creates one expense per filled category cell', () => {
    const r = buildFromColumns(columnsSheet, 0, guessColumnsMapping(columnsSheet, 0), {
      sheet: 'S',
      fallbackDate: null,
      defaultCategory: 'Друго',
    });
    expect(r.rows.map((x) => [x.date, x.category, x.amountCents, x.note])).toEqual([
      ['2024-02-01', 'Храна', 50000, 'пазар'],
      ['2024-02-01', 'Транспорт', 6000, 'пазар'],
      ['2024-02-02', 'Сметки', 120000, ''],
    ]);
    expect(r.skipped.map((s) => [s.rowNumber, s.reason])).toEqual([
      [4, 'no_amount'],
      [5, 'total_row'],
    ]);
  });
});

describe('day-of-month column', () => {
  it('reads a "Ден" column as days of the month named by the sheet', () => {
    const grid: Grid = [
      ['Ден', 'Храна', 'Сметки', 'Вкупно'],
      ['1', 500, null, 500],
      [2, null, '1.200', 1200],
      ['Вкупно', 500, 1200, 1700],
    ];
    const mapping = guessColumnsMapping(grid, 0);
    expect(mapping).toEqual({ date: 0, note: null, categoryColumns: [1, 2] });
    const r = buildFromColumns(grid, 0, mapping, { sheet: 'Март 2026', fallbackDate: '2026-03-01', defaultCategory: 'Друго' });
    expect(r.rows.map((x) => [x.date, x.category, x.amountCents])).toEqual([
      ['2026-03-01', 'Храна', 50000],
      ['2026-03-02', 'Сметки', 120000],
    ]);
  });
});

describe('duplicateKey', () => {
  it('ignores case and surrounding spaces', () => {
    expect(duplicateKey({ date: '2024-01-01', amountCents: 100, category: ' Храна', note: 'Леб ' })).toBe(
      duplicateKey({ date: '2024-01-01', amountCents: 100, category: 'храна', note: 'леб' }),
    );
  });
});
