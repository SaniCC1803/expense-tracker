import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from './en.ts';
import mk from './mk.ts';
import type { Language } from '../../../shared/src/schemas.ts';

const STORAGE_KEY = 'lang';

function initialLanguage(): Language {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved === 'mk' || saved === 'en') return saved;
  // Macedonian by default; English only if the browser asks for English.
  return navigator.language?.toLowerCase().startsWith('en') ? 'en' : 'mk';
}

i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, mk: { translation: mk } },
  lng: initialLanguage(),
  fallbackLng: 'mk',
  interpolation: { escapeValue: false },
});

i18n.on('languageChanged', (lng) => {
  localStorage.setItem(STORAGE_KEY, lng);
  document.documentElement.lang = lng;
});
document.documentElement.lang = i18n.language;

export function currentLanguage(): Language {
  return i18n.language === 'en' ? 'en' : 'mk';
}

export default i18n;
