import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { Category, Expense, ExpenseList, ImportBatch, User } from '../../../shared/src/schemas.ts';
import { api, toQuery } from './api.ts';

export const keys = {
  me: ['me'] as const,
  categories: ['categories'] as const,
  expenses: (q: object) => ['expenses', q] as const,
  expense: (id: number) => ['expense', id] as const,
  imports: ['imports'] as const,
};

export function useMe() {
  return useQuery({ queryKey: keys.me, queryFn: () => api.get<User>('/auth/me'), retry: false, staleTime: Infinity });
}

export function useCategories() {
  return useQuery({ queryKey: keys.categories, queryFn: () => api.get<Category[]>('/categories'), staleTime: 60_000 });
}

export interface ExpenseFilter {
  from?: string;
  to?: string;
  categories?: number[];
  q?: string;
  min?: number;
  max?: number;
  limit?: number;
}

export function expenseQueryString(f: ExpenseFilter) {
  return toQuery({
    from: f.from,
    to: f.to,
    categories: f.categories?.length ? f.categories.join(',') : undefined,
    q: f.q,
    min: f.min,
    max: f.max,
    limit: f.limit,
  });
}

export function useExpenses(f: ExpenseFilter) {
  return useQuery({
    queryKey: keys.expenses(f),
    queryFn: () => api.get<ExpenseList>('/expenses' + expenseQueryString(f)),
    placeholderData: (prev) => prev,
  });
}

export function useExpense(id: number | null) {
  return useQuery({ queryKey: keys.expense(id ?? 0), queryFn: () => api.get<Expense>(`/expenses/${id}`), enabled: !!id });
}

export function useImports() {
  return useQuery({ queryKey: keys.imports, queryFn: () => api.get<ImportBatch[]>('/imports') });
}

/** After any change to expenses, refresh every list and total. */
export function useInvalidateExpenses() {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: ['expenses'] });
    qc.invalidateQueries({ queryKey: ['expense'] });
    qc.invalidateQueries({ queryKey: keys.imports });
  };
}

export function useSetLanguage() {
  const { i18n } = useTranslation();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (language: 'mk' | 'en') => {
      await i18n.changeLanguage(language);
      if (qc.getQueryData(keys.me)) return api.patch<User>('/me', { language });
      return null;
    },
    onSuccess: (user) => {
      if (user) qc.setQueryData(keys.me, user);
    },
  });
}
