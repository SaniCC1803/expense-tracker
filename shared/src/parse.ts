// Parsing helpers shared by the Excel import, the QR scanner and the server.
// Dates are always 'YYYY-MM-DD' strings; money is always integer cents (hundredths of a denar).

const pad = (n: number) => String(n).padStart(2, '0');

export function isValidYmd(y: number, m: number, d: number): boolean {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return false;
  if (y < 1900 || y > 2200 || m < 1 || m > 12 || d < 1) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function toYmd(y: number, m: number, d: number): string | null {
  return isValidYmd(y, m, d) ? `${y}-${pad(m)}-${pad(d)}` : null;
}

/** Excel stores dates as days since 1899-12-30 (with the 1900 leap-year bug baked into that epoch). */
export function excelSerialToYmd(serial: number): string | null {
  if (!Number.isFinite(serial) || serial < 1 || serial > 120000) return null;
  const ms = Math.round(serial) * 86400000 + Date.UTC(1899, 11, 30);
  const dt = new Date(ms);
  return toYmd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

const fullYear = (y: number) => (y < 100 ? 2000 + y : y);

/**
 * Accepts: Excel serial numbers, Date objects, 'dd.mm.yyyy', 'd.m.yy', 'dd/mm/yyyy', 'dd-mm-yyyy',
 * ISO 'yyyy-mm-dd', compact 'yyyymmdd', each optionally followed by a time.
 */
export function parseDate(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return toYmd(value.getFullYear(), value.getMonth() + 1, value.getDate());
  }
  if (typeof value === 'number') {
    // Plausible Excel serial range: 1960..2100
    if (value >= 21916 && value <= 73051) return excelSerialToYmd(value);
    if (Number.isInteger(value) && value >= 19000101 && value <= 21001231) return parseDate(String(value));
    return null;
  }
  const s = String(value).trim();
  if (!s) return null;

  let m = s.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})(?:[T\s].*)?$/);
  if (m) return toYmd(+m[1], +m[2], +m[3]);

  m = s.match(/^(\d{1,2})\s*[./-]\s*(\d{1,2})\s*[./-]\s*(\d{2}|\d{4})\.?(?:[T\s,].*)?$/);
  if (m) return toYmd(fullYear(+m[3]), +m[2], +m[1]);

  m = s.match(/^(\d{4})(\d{2})(\d{2})(?:[T\s]?\d{2}:?\d{2}(?::?\d{2})?)?$/);
  if (m) return toYmd(+m[1], +m[2], +m[3]);

  // A number stored as text, e.g. '45321'
  if (/^\d{5}(\.\d+)?$/.test(s)) return parseDate(Number(s));
  return null;
}

const CURRENCY_WORDS = /(денари|денар|ден\.?|мкд|mkd|den\.?|denari|eur|€|\$|usd)/gi;

/**
 * Parses a money value into integer cents. Understands '1.234,50', '1,234.50', '1 234 ден.', '350', 350.5.
 * In Macedonian usage a lone '.' followed by exactly three digits ('1.500') is a thousands separator.
 */
export function parseAmount(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    return Math.round(value * 100);
  }
  let s = String(value).replace(CURRENCY_WORDS, '').replace(/[\s  ']/g, '').trim();
  if (!s) return null;
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  if (s.startsWith('-')) {
    negative = true;
    s = s.slice(1);
  } else if (s.endsWith('-')) {
    negative = true;
    s = s.slice(0, -1);
  }
  if (!/^[\d.,]+$/.test(s) || !/\d/.test(s)) return null;

  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  let normalized: string;
  if (lastComma >= 0 && lastDot >= 0) {
    const decimal = lastComma > lastDot ? ',' : '.';
    const thousands = decimal === ',' ? '.' : ',';
    normalized = s.split(thousands).join('').replace(decimal, '.');
  } else if (lastComma >= 0 || lastDot >= 0) {
    const sep = lastComma >= 0 ? ',' : '.';
    const parts = s.split(sep);
    const isThousands = parts.length > 1 && parts.slice(1).every((p) => p.length === 3) && parts[0].length >= 1 && parts[0].length <= 3;
    if (isThousands) normalized = parts.join('');
    else if (parts.length === 2) normalized = parts[0] + '.' + parts[1];
    else return null;
  } else {
    normalized = s;
  }
  const n = Number(normalized);
  if (!Number.isFinite(n)) return null;
  const cents = Math.round(n * 100);
  return negative ? -cents : cents;
}

/** Today's date in the browser's/server's local time zone as YYYY-MM-DD. */
export function todayYmd(d = new Date()): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const MONTHS: Array<[number, RegExp]> = [
  [1, /^(јан|jan)/],
  [2, /^(фев|feb)/],
  [3, /^(мар|mar)/],
  [4, /^(апр|apr)/],
  [5, /^(мај|maj|may|mai)/],
  [6, /^(јун|jun)/],
  [7, /^(јул|jul)/],
  [8, /^(авг|avg|aug)/],
  [9, /^(сеп|sep)/],
  [10, /^(окт|okt|oct)/],
  [11, /^(ное|noe|nov)/],
  [12, /^(дек|dek|dec)/],
];

/**
 * Guesses the first day of the month a sheet is about from its name, e.g. 'Јануари 2025', 'jan 25', '03.2024', '2024-03'.
 * Returns null when no month can be found.
 */
export function guessDateFromSheetName(name: string, defaultYear = new Date().getFullYear()): string | null {
  const s = name.trim().toLowerCase();
  let m = s.match(/^(\d{1,2})[./\-\s](\d{4}|\d{2})$/);
  if (m) return toYmd(fullYear(+m[2]), +m[1], 1);
  m = s.match(/^(\d{4})[./\-\s](\d{1,2})$/);
  if (m) return toYmd(+m[1], +m[2], 1);
  const yearMatch = s.match(/(19|20)\d{2}/) ?? s.match(/\b(\d{2})$/);
  const year = yearMatch ? fullYear(Number(yearMatch[0])) : defaultYear;
  for (const word of s.split(/[\s.,_\-/]+/)) {
    for (const [month, re] of MONTHS) {
      if (re.test(word)) return toYmd(year, month, 1);
    }
  }
  return null;
}
