import { z } from 'zod';

export const LANGUAGES = ['mk', 'en'] as const;
export type Language = (typeof LANGUAGES)[number];

export const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'invalid_date');

export const credentialsSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email()),
  password: z.string().min(8).max(200),
});

export const registerSchema = credentialsSchema.extend({
  language: z.enum(LANGUAGES).default('mk'),
});

export const updateMeSchema = z.object({
  language: z.enum(LANGUAGES).optional(),
  currentPassword: z.string().optional(),
  newPassword: z.string().min(8).max(200).optional(),
});

export const categoryInputSchema = z.object({
  name: z.string().trim().min(1).max(60),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
});

export const categoryUpdateSchema = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  sortOrder: z.number().int().optional(),
  archived: z.boolean().optional(),
});

export const SOURCES = ['manual', 'qr', 'import'] as const;
export type Source = (typeof SOURCES)[number];

export const expenseInputSchema = z.object({
  date: ymd,
  amountCents: z.number().int().positive().max(100_000_000_00),
  categoryId: z.number().int().positive(),
  merchant: z.string().trim().max(120).default(''),
  note: z.string().trim().max(500).default(''),
  source: z.enum(SOURCES).default('manual'),
  qrRaw: z.string().max(4000).nullable().default(null),
  tin: z.string().max(20).nullable().default(null),
});

export const expenseUpdateSchema = expenseInputSchema.partial().omit({ source: true, qrRaw: true });

export const expenseQuerySchema = z.object({
  from: ymd.optional(),
  to: ymd.optional(),
  categories: z
    .string()
    .optional()
    .transform((s) => (s ? s.split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0) : [])),
  q: z.string().trim().max(100).optional(),
  min: z.coerce.number().int().nonnegative().optional(),
  max: z.coerce.number().int().nonnegative().optional(),
  source: z.enum(SOURCES).optional(),
  limit: z.coerce.number().int().min(1).max(100000).default(200),
  offset: z.coerce.number().int().min(0).default(0),
});

export const importPayloadSchema = z.object({
  filename: z.string().max(200),
  rows: z
    .array(
      z.object({
        date: ymd,
        amountCents: z.number().int().positive(),
        category: z.string().trim().min(1).max(60),
        note: z.string().max(500).default(''),
        merchant: z.string().max(120).default(''),
      }),
    )
    .min(1)
    .max(50000),
});

export const merchantSchema = z.object({
  name: z.string().trim().max(120),
  lastCategoryId: z.number().int().positive().nullable().optional(),
});

// ---- API response types ----
export interface User {
  id: number;
  email: string;
  language: Language;
}

export interface Category {
  id: number;
  name: string;
  /** Set for the built-in categories so the client can show a translated name until the user renames it. */
  key: string | null;
  color: string;
  sortOrder: number;
  archived: boolean;
}

export interface Expense {
  id: number;
  date: string;
  amountCents: number;
  currency: string;
  categoryId: number;
  merchant: string;
  note: string;
  source: Source;
  qrRaw: string | null;
  tin: string | null;
  importBatchId: number | null;
  createdAt: string;
}

export interface ExpenseList {
  items: Expense[];
  total: number;
  count: number;
  byCategory: Array<{ categoryId: number; totalCents: number; count: number }>;
  byMonth: Array<{ month: string; totalCents: number }>;
}

export interface ImportBatch {
  id: number;
  filename: string;
  rowCount: number;
  createdAt: string;
}

export interface Merchant {
  tin: string;
  name: string;
  lastCategoryId: number | null;
}

export const DEFAULT_CATEGORIES: Array<{ key: string; mk: string; en: string; color: string }> = [
  { key: 'food', mk: 'Храна', en: 'Food', color: '#16a34a' },
  { key: 'bills', mk: 'Сметки', en: 'Bills', color: '#2563eb' },
  { key: 'transport', mk: 'Транспорт', en: 'Transport', color: '#ea580c' },
  { key: 'health', mk: 'Здравје', en: 'Health', color: '#dc2626' },
  { key: 'clothes', mk: 'Облека', en: 'Clothes', color: '#9333ea' },
  { key: 'home', mk: 'Дом', en: 'Home', color: '#ca8a04' },
  { key: 'other', mk: 'Друго', en: 'Other', color: '#64748b' },
];

export const CATEGORY_COLORS = ['#16a34a', '#2563eb', '#ea580c', '#dc2626', '#9333ea', '#ca8a04', '#0891b2', '#db2777', '#4d7c0f', '#64748b', '#7c3aed', '#b45309'];
