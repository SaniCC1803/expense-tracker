import { describe, expect, it } from 'vitest';
import { excelSerialToYmd, guessDateFromSheetName, parseAmount, parseDate } from '../src/parse.ts';

describe('parseDate', () => {
  it.each([
    ['05.03.2024', '2024-03-05'],
    ['5.3.2024', '2024-03-05'],
    ['5.3.24', '2024-03-05'],
    ['05.03.2024.', '2024-03-05'],
    ['05/03/2024', '2024-03-05'],
    ['05-03-2024', '2024-03-05'],
    ['2024-03-05', '2024-03-05'],
    ['2024-03-05T10:20:00', '2024-03-05'],
    ['05.03.2024 14:33', '2024-03-05'],
    ['20240305', '2024-03-05'],
    [' 1. 2. 2025 ', '2025-02-01'],
  ])('parses %s', (input, expected) => {
    expect(parseDate(input)).toBe(expected);
  });

  it('parses Excel serial numbers', () => {
    expect(parseDate(45356)).toBe('2024-03-05');
    expect(parseDate('45356')).toBe('2024-03-05');
    expect(excelSerialToYmd(45292)).toBe('2024-01-01');
    expect(excelSerialToYmd(-5)).toBeNull();
  });

  it('rejects impossible or unrelated values', () => {
    expect(parseDate('31.02.2024')).toBeNull();
    expect(parseDate('Храна')).toBeNull();
    expect(parseDate(350)).toBeNull();
    expect(parseDate('')).toBeNull();
    expect(parseDate(null)).toBeNull();
  });

  it('accepts Date objects', () => {
    expect(parseDate(new Date(2024, 2, 5))).toBe('2024-03-05');
  });
});

describe('parseAmount', () => {
  it.each<[unknown, number]>([
    [350, 35000],
    [350.5, 35050],
    ['350', 35000],
    ['1.234,50', 123450],
    ['1,234.50', 123450],
    ['1 234 ден.', 123400],
    ['1.500', 150000],
    ['1,500', 150000],
    ['12,5', 1250],
    ['12.50', 1250],
    ['99,99 МКД', 9999],
    ['250 денари', 25000],
    ['1.234.567', 123456700],
    ['-120', -12000],
    ['(120)', -12000],
    [' 450 ', 45000],
  ])('parses %s', (input, expected) => {
    expect(parseAmount(input)).toBe(expected);
  });

  it('rejects text', () => {
    expect(parseAmount('леб')).toBeNull();
    expect(parseAmount('')).toBeNull();
    expect(parseAmount(null)).toBeNull();
    expect(parseAmount('1,2,3')).toBeNull();
  });
});

describe('guessDateFromSheetName', () => {
  it.each([
    ['Јануари 2025', '2025-01-01'],
    ['јануари', '2024-01-01'],
    ['Февруари 24', '2024-02-01'],
    ['Мај', '2024-05-01'],
    ['Јуни 2023', '2023-06-01'],
    ['Јули 2023', '2023-07-01'],
    ['Avgust 2022', '2022-08-01'],
    ['December 2021', '2021-12-01'],
    ['03.2024', '2024-03-01'],
    ['2024-11', '2024-11-01'],
  ])('reads %s', (name, expected) => {
    expect(guessDateFromSheetName(name, 2024)).toBe(expected);
  });

  it('returns null when there is no month', () => {
    expect(guessDateFromSheetName('Sheet1', 2024)).toBeNull();
    expect(guessDateFromSheetName('Трошоци', 2024)).toBeNull();
  });
});
