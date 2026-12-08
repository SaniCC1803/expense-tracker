import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { User } from '../../../shared/src/schemas.ts';
import { api, ApiError } from '../lib/api.ts';
import { keys } from '../lib/queries.ts';
import LanguageSwitch from '../components/LanguageSwitch.tsx';
import { currentLanguage } from '../i18n/index.ts';

const ERRORS: Record<string, string> = {
  invalid_credentials: 'auth.invalidCredentials',
  email_taken: 'auth.emailTaken',
  signup_disabled: 'auth.signupDisabled',
};

export default function Login() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const config = useQuery({ queryKey: ['auth-config'], queryFn: () => api.get<{ signupEnabled: boolean }>('/auth/config') });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const user =
        mode === 'login'
          ? await api.post<User>('/auth/login', { email, password })
          : await api.post<User>('/auth/register', { email, password, language: currentLanguage() });
      qc.setQueryData(keys.me, user);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 429) setError(t('auth.tooMany'));
        else if (err.status === 0) setError(t('common.offline'));
        else setError(t(ERRORS[err.message] ?? 'common.error'));
      } else setError(t('common.error'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col px-6 py-6">
      <div className="flex justify-end">
        <LanguageSwitch />
      </div>
      <div className="flex flex-1 flex-col justify-center">
        <div className="mb-8 text-center">
          <img src="/icon.svg" alt="" className="mx-auto mb-4 h-20 w-20" />
          <h1 className="text-3xl font-bold text-brand-700">{t('app.name')}</h1>
          <p className="mt-2 text-slate-600">{t('auth.welcome')}</p>
        </div>
        <form onSubmit={submit} className="card space-y-4">
          <h2 className="text-xl font-semibold">{mode === 'login' ? t('auth.login') : t('auth.register')}</h2>
          <div>
            <label className="label" htmlFor="email">
              {t('auth.email')}
            </label>
            <input id="email" type="email" autoComplete="email" required className="input" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="password">
              {t('auth.password')}
            </label>
            <input
              id="password"
              type="password"
              required
              minLength={mode === 'register' ? 8 : undefined}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              className="input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            {mode === 'register' && <p className="mt-1 text-sm text-slate-500">{t('auth.passwordHint')}</p>}
          </div>
          {error && (
            <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-700">
              {error}
            </p>
          )}
          <button type="submit" className="btn-primary w-full text-lg" disabled={busy}>
            {mode === 'login' ? t('auth.login') : t('auth.register')}
          </button>
        </form>
        {(mode === 'register' || config.data?.signupEnabled !== false) && (
          <p className="mt-6 text-center text-slate-600">
            {mode === 'login' ? t('auth.noAccount') : t('auth.haveAccount')}{' '}
            <button
              type="button"
              className="font-semibold text-brand-700 underline"
              onClick={() => {
                setMode(mode === 'login' ? 'register' : 'login');
                setError(null);
              }}
            >
              {mode === 'login' ? t('auth.register') : t('auth.login')}
            </button>
          </p>
        )}
      </div>
    </div>
  );
}
