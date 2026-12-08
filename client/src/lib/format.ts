import type { TFunction } from 'i18next';
import { DEFAULT_CATEGORIES, type Category } from '../../../shared/src/schemas.ts';
import { todayYmd } from '../../../shared/src/parse.ts';
import { currentLanguage } from '../i18n/index.ts';

// Formatting is done by hand rather than with Intl: many browsers and phone WebViews ship without
// Macedonian locale data and would silently fall back to English month names and separators.
const MK_MONTHS = ['јануари', 'февруари', 'март', 'април', 'мај', 'јуни', 'јули', 'август', 'септември', 'октомври', 'ноември', 'декември'];
const MK_MONTHS_SHORT = ['јан', 'фев', 'мар', 'апр', 'мај', 'јун', 'јул', 'авг', 'сеп', 'окт', 'ное', 'дек'];
const MK_WEEKDAYS = ['недела', 'понеделник', 'вторник', 'среда', 'четврток', 'петок', 'сабота'];
const EN_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const EN_WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function formatNumber(cents: number): string {
  const mk = currentLanguage() === 'mk';
  const negative = cents < 0;
  const abs = Math.abs(Math.round(cents));
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  const grouped = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, mk ? '.' : ',');
  const decimals = frac ? (mk ? ',' : '.') + String(frac).padStart(2, '0') : '';
  return (negative ? '−' : '') + grouped + decimals;
}

export function formatMoney(cents: number, withCurrency = true): string {
  const n = formatNumber(cents);
  if (!withCurrency) return n;
  return currentLanguage() === 'mk' ? `${n} ден.` : `${n} MKD`;
}

/** Shows cents as an editable number, e.g. 123450 -> '1234,5' (mk) or '1234.5' (en). */
export function centsToInput(cents: number): string {
  const s = String(cents / 100);
  return currentLanguage() === 'mk' ? s.replace('.', ',') : s;
}

export const ymdToDate = (ymd: string) => {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, m - 1, d);
};

export function formatDate(ymd: string, style: 'long' | 'short' = 'short'): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const mk = currentLanguage() === 'mk';
  if (style === 'short') return mk ? `${String(d).padStart(2, '0')}.${String(m).padStart(2, '0')}.${y}` : `${d}/${m}/${y}`;
  const weekday = ymdToDate(ymd).getDay();
  return mk ? `${MK_WEEKDAYS[weekday]}, ${d} ${MK_MONTHS[m - 1]} ${y}` : `${EN_WEEKDAYS[weekday]}, ${d} ${EN_MONTHS[m - 1]} ${y}`;
}

export function formatMonth(ym: string, short = false): string {
  const [y, m] = ym.split('-').map(Number);
  const mk = currentLanguage() === 'mk';
  if (short) return mk ? MK_MONTHS_SHORT[m - 1] : EN_MONTHS[m - 1].slice(0, 3);
  return mk ? `${MK_MONTHS[m - 1]} ${y}` : `${EN_MONTHS[m - 1]} ${y}`;
}

export function dayLabel(ymd: string, t: TFunction): string {
  const today = todayYmd();
  const y = new Date();
  y.setDate(y.getDate() - 1);
  if (ymd === today) return t('home.today');
  if (ymd === todayYmd(y)) return t('home.yesterday');
  return formatDate(ymd, 'long');
}

/** Built-in categories show in the current language until the user renames them. */
export function categoryName(c: Pick<Category, 'key' | 'name'> | undefined, t: TFunction): string {
  if (!c) return '?';
  if (c.key) {
    const def = DEFAULT_CATEGORIES.find((d) => d.key === c.key);
    if (def && (c.name === def.mk || c.name === def.en)) return t(`categories.${c.key}`);
  }
  return c.name;
}

const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export type Period = 'thisMonth' | 'lastMonth' | 'thisYear' | 'lastYear' | 'all' | 'custom';

export function periodRange(p: Period, now = new Date()): { from?: string; to?: string } {
  const y = now.getFullYear();
  const m = now.getMonth();
  switch (p) {
    case 'thisMonth':
      return { from: ymd(new Date(y, m, 1)), to: ymd(new Date(y, m + 1, 0)) };
    case 'lastMonth':
      return { from: ymd(new Date(y, m - 1, 1)), to: ymd(new Date(y, m, 0)) };
    case 'thisYear':
      return { from: `${y}-01-01`, to: `${y}-12-31` };
    case 'lastYear':
      return { from: `${y - 1}-01-01`, to: `${y - 1}-12-31` };
    default:
      return {};
  }
}
