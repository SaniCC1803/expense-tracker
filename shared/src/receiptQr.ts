// Reads what it can from the QR code printed on a fiscal receipt.
//
// We have not found a published specification of the payload used by Macedonian fiscal devices, so this
// parser is deliberately forgiving: it understands URLs with query parameters, 'key=value' / 'key:value'
// pairs, and delimiter-separated lists, and picks out a tax number (ЕДБ), a date and a total.
// Anything it cannot find is left empty for the user to type. The raw text is always kept.
// Once real receipts have been scanned, add their payloads to shared/test/receiptQr.test.ts.
import { parseAmount, parseDate } from './parse.ts';

export interface ReceiptQrResult {
  raw: string;
  tin: string | null;
  date: string | null;
  amountCents: number | null;
  url: string | null;
}

const TIN_KEYS = ['tin', 'edb', 'pib', 'vat', 'taxid', 'tax', 'danocen', 'ид', 'едб', 'idbr', 'nuis'];
const DATE_KEYS = ['dt', 'date', 'datum', 'd', 'time', 'datetime', 'датум', 'vreme', 'datavreme'];
const AMOUNT_KEYS = ['total', 'amount', 'iznos', 'sum', 'suma', 'vkupno', 'износ', 'сума', 'вкупно', 'a', 'amt', 'tot', 'iz', 's'];

const keyMatches = (key: string, list: string[]) => {
  const k = key.toLowerCase().replace(/[^a-zа-ш0-9]/g, '');
  return list.includes(k);
};

/** A Macedonian ЕДБ (tax number) is 13 digits, usually starting with 40. */
const looksLikeTin = (s: string) => /^(MK)?\d{13}$/i.test(s.trim());

function parseQrDate(value: string): string | null {
  const v = value.trim();
  // yyyyMMddHHmmss or yyyyMMdd
  const compact = v.match(/^(\d{4})(\d{2})(\d{2})(\d{4,6})?$/);
  if (compact) return parseDate(`${compact[1]}-${compact[2]}-${compact[3]}`);
  // ddMMyyyy[HHmm]
  const dmy = v.match(/^(\d{2})(\d{2})(\d{4})(\d{4,6})?$/);
  if (dmy && +dmy[2] <= 12) return parseDate(`${dmy[1]}.${dmy[2]}.${dmy[3]}`);
  return parseDate(v.replace(/\+/g, ' '));
}

function parseQrAmount(value: string): number | null {
  const v = value.trim();
  if (!/\d/.test(v)) return null;
  if (!/^[\d\s.,]+(ден\.?|мкд|mkd|den)?$/i.test(v)) return null;
  const cents = parseAmount(v);
  return cents !== null && cents > 0 ? cents : null;
}

function fromPairs(pairs: Array<[string, string]>, out: ReceiptQrResult) {
  for (const [key, value] of pairs) {
    if (!value) continue;
    if (out.tin === null && keyMatches(key, TIN_KEYS) && /\d{6,}/.test(value)) out.tin = value.replace(/\D/g, '');
    else if (out.date === null && keyMatches(key, DATE_KEYS)) out.date = parseQrDate(value);
    else if (out.amountCents === null && keyMatches(key, AMOUNT_KEYS)) out.amountCents = parseQrAmount(value);
  }
}

function fromTokens(tokens: string[], out: ReceiptQrResult) {
  const amounts: number[] = [];
  for (const raw of tokens) {
    const t = raw.trim();
    if (!t) continue;
    if (out.tin === null && looksLikeTin(t)) {
      out.tin = t.replace(/\D/g, '');
      continue;
    }
    if (out.date === null) {
      const d = /[./-]|^\d{8}(\d{4,6})?$/.test(t) ? parseQrDate(t) : null;
      if (d) {
        out.date = d;
        continue;
      }
    }
    // Amounts on receipts nearly always have two decimals; plain integers are too ambiguous (ids, counters).
    if (/^\d{1,3}([.\s]?\d{3})*[.,]\d{2}$/.test(t)) {
      const a = parseQrAmount(t);
      if (a !== null) amounts.push(a);
    }
  }
  if (out.amountCents === null && amounts.length > 0) out.amountCents = Math.max(...amounts);
}

export function parseReceiptQr(text: string): ReceiptQrResult {
  const raw = text.trim();
  const out: ReceiptQrResult = { raw, tin: null, date: null, amountCents: null, url: null };
  if (!raw) return out;

  // 1. URL with query parameters
  if (/^https?:\/\//i.test(raw)) {
    out.url = raw;
    try {
      const u = new URL(raw);
      const pairs: Array<[string, string]> = [...u.searchParams.entries()];
      // Some systems put the data in the fragment
      if (u.hash.length > 1) pairs.push(...new URLSearchParams(u.hash.slice(1)).entries());
      fromPairs(pairs, out);
      fromTokens([...u.searchParams.values(), ...u.pathname.split('/')], out);
    } catch {
      /* fall through to text parsing */
    }
    return out;
  }

  // 2. key=value or key:value pairs anywhere in the text
  const pairRe = /([A-Za-zА-Шa-ш_]{1,20})\s*[=:]\s*([^;|&\n\r\t]+)/g;
  const pairs: Array<[string, string]> = [];
  for (const m of raw.matchAll(pairRe)) pairs.push([m[1], m[2].trim()]);
  fromPairs(pairs, out);

  // 3. delimiter-separated values
  const tokens = raw.split(/[;|\n\r\t*#&]+/).flatMap((t) => {
    const v = t.includes('=') || t.includes(':') ? t.split(/[=:]/).slice(1).join(':') : t;
    return [v];
  });
  // Also split on commas if that produced only one token and commas don't look like decimals
  const finalTokens = tokens.length <= 1 ? raw.split(/,(?!\d{2}(\D|$))/) : tokens;
  fromTokens(finalTokens, out);
  return out;
}
