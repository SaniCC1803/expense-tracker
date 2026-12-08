import { useEffect } from 'react';
import { Navigate, Route, Routes } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { keys, useMe } from './lib/queries.ts';
import Layout from './components/Layout.tsx';
import Login from './pages/Login.tsx';
import Home from './pages/Home.tsx';
import ExpenseForm from './pages/ExpenseForm.tsx';
import Expenses from './pages/Expenses.tsx';
import Scan from './pages/Scan.tsx';
import Import from './pages/Import.tsx';
import Settings from './pages/Settings.tsx';
import { ApiError } from './lib/api.ts';

export default function App() {
  const me = useMe();
  const qc = useQueryClient();
  const { i18n, t } = useTranslation();

  // Any 401 from the API (e.g. session expired) sends the user back to the login screen.
  useEffect(() => {
    const onUnauthorized = () => {
      qc.setQueryData(keys.me, null);
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'me' });
    };
    window.addEventListener('unauthorized', onUnauthorized);
    return () => window.removeEventListener('unauthorized', onUnauthorized);
  }, [qc]);

  // Follow the language saved on the account.
  useEffect(() => {
    if (me.data && me.data.language !== i18n.language) i18n.changeLanguage(me.data.language);
  }, [me.data, i18n]);

  if (me.isPending) {
    return <div className="flex min-h-dvh items-center justify-center text-slate-500">{t('common.loading')}</div>;
  }

  if (me.isError && !(me.error instanceof ApiError && me.error.status === 401)) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center">
        <p className="text-lg">{me.error instanceof ApiError && me.error.status === 0 ? t('common.offline') : t('common.error')}</p>
        <button className="btn-primary" onClick={() => me.refetch()}>
          ↻
        </button>
      </div>
    );
  }

  if (!me.data) return <Login />;

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Home />} />
        <Route path="expenses" element={<Expenses />} />
        <Route path="add" element={<ExpenseForm />} />
        <Route path="expenses/:id" element={<ExpenseForm />} />
        <Route path="scan" element={<Scan />} />
        <Route path="import" element={<Import />} />
        <Route path="settings" element={<Settings />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
