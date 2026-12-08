import { useTranslation } from 'react-i18next';
import { useSetLanguage } from '../lib/queries.ts';

export default function LanguageSwitch() {
  const { i18n } = useTranslation();
  const setLanguage = useSetLanguage();
  const current = i18n.language === 'en' ? 'en' : 'mk';
  return (
    <div className="flex overflow-hidden rounded-lg border border-slate-300 text-sm font-semibold" role="group" aria-label="Language / Јазик">
      {(['mk', 'en'] as const).map((lng) => (
        <button
          key={lng}
          type="button"
          onClick={() => setLanguage.mutate(lng)}
          aria-pressed={current === lng}
          className={`min-h-10 px-3 ${current === lng ? 'bg-brand-700 text-white' : 'bg-white text-slate-600'}`}
        >
          {lng === 'mk' ? 'МК' : 'EN'}
        </button>
      ))}
    </div>
  );
}
