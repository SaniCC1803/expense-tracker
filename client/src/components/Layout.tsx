import { NavLink, Outlet } from 'react-router';
import { useTranslation } from 'react-i18next';
import LanguageSwitch from './LanguageSwitch.tsx';

const Icon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={d} />
  </svg>
);

const ICONS = {
  home: 'M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10',
  expenses: 'M4 6h16M4 12h16M4 18h10',
  add: 'M12 5v14M5 12h14',
  scan: 'M4 8V5a1 1 0 011-1h3M16 4h3a1 1 0 011 1v3M20 16v3a1 1 0 01-1 1h-3M8 20H5a1 1 0 01-1-1v-3M8 8h3v3H8zM13 13h3v3h-3zM13 8h3M8 16h3',
  settings: 'M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z',
};

export default function Layout() {
  const { t } = useTranslation();
  const items: Array<{ to: string; key: keyof typeof ICONS; end?: boolean }> = [
    { to: '/', key: 'home', end: true },
    { to: '/expenses', key: 'expenses', end: true },
    { to: '/add', key: 'add' },
    { to: '/scan', key: 'scan' },
    { to: '/settings', key: 'settings' },
  ];

  return (
    <div className="mx-auto flex min-h-dvh max-w-2xl flex-col">
      <header className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white/95 px-4 py-3 backdrop-blur">
        <span className="text-xl font-bold text-brand-700">{t('app.name')}</span>
        <LanguageSwitch />
      </header>

      <main className="flex-1 px-4 pt-4 pb-28">
        <Outlet />
      </main>

      <nav className="pb-safe fixed inset-x-0 bottom-0 z-10 border-t border-slate-200 bg-white">
        <ul className="mx-auto grid max-w-2xl grid-cols-5">
          {items.map((it) => (
            <li key={it.to}>
              <NavLink
                to={it.to}
                end={it.end}
                className={({ isActive }) =>
                  `flex flex-col items-center gap-0.5 py-2 text-sm ${
                    it.key === 'add' ? 'text-brand-700' : isActive ? 'font-semibold text-brand-700' : 'text-slate-500'
                  }`
                }
              >
                {it.key === 'add' ? (
                  <span className="-mt-6 flex h-14 w-14 items-center justify-center rounded-full bg-brand-700 text-white shadow-lg">
                    <Icon d={ICONS.add} />
                  </span>
                ) : (
                  <Icon d={ICONS[it.key]} />
                )}
                <span>{t(`nav.${it.key}`)}</span>
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
