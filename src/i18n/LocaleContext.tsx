import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { localeLabels, preferredLocale, resolveLocale, supportedLocales, translate, type VqcLocale } from '../../shared/i18n';

const STORAGE_KEY = 'vqc.interface.locale.v1';

function initialLocale(): VqcLocale {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved && supportedLocales.some(locale => locale === saved)) return resolveLocale(saved);
  } catch {
    // Private browsing or storage disabled: use the browser language without blocking access.
  }
  return preferredLocale(typeof navigator !== 'undefined' ? navigator.language : undefined);
}

type LocaleContextValue = {
  locale: VqcLocale;
  setLocale: (next: VqcLocale) => void;
  t: (source: string) => string;
};

const LocaleContext = createContext<LocaleContextValue | undefined>(undefined);

/** `fixedInitialLocale` is for tests and previews that must render a specific language; the app omits it. */
export function LocaleProvider({ children, fixedInitialLocale }: { children?: React.ReactNode; fixedInitialLocale?: VqcLocale }) {
  const [locale, setLocale] = useState<VqcLocale>(() => fixedInitialLocale ?? initialLocale());
  useEffect(() => {
    document.documentElement.lang = locale;
    try { window.localStorage.setItem(STORAGE_KEY, locale); } catch { /* nonpersistent fallback */ }
  }, [locale]);
  const t = useCallback((source: string) => translate(locale, source), [locale]);
  const value = useMemo(() => ({ locale, setLocale, t }), [locale, t]);
  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

/** For presentational components that can render without a LocaleProvider (test harnesses, previews): null outside it. */
export function useOptionalLocale(): LocaleContextValue | null {
  return useContext(LocaleContext) ?? null;
}

export function useLocale(): LocaleContextValue {
  const value = useContext(LocaleContext);
  if (!value) throw new Error('useLocale requires LocaleProvider');
  return value;
}

export function LanguageSelector({ compact = false }: { compact?: boolean }) {
  const { locale, setLocale, t } = useLocale();
  return (
    <label className={compact ? 'flex min-w-0 items-center gap-2 text-xs text-slate-300' : 'flex flex-col gap-2 text-xs text-slate-300'}>
      <span className={compact ? 'sr-only' : 'font-bold'}>{t('Interface language')}</span>
      <select aria-label={t('Interface language')} value={locale}
        onChange={event => setLocale(resolveLocale(event.target.value))}
        className="min-h-11 min-w-0 max-w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-2 text-xs text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-400">
        {supportedLocales.map(value => <option key={value} value={value}>{localeLabels[value]}</option>)}
      </select>
    </label>
  );
}
