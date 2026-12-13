import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

export type AppLanguage = 'pt' | 'en';

export interface I18nContextValue {
  lang: AppLanguage;
  setLang: (next: AppLanguage) => void;
  toggleLang: () => void;
  tr: (pt: string, en: string) => string;
}

const STORAGE_KEY = 'ghostspeak-lang';

function readInitialLanguage(): AppLanguage {
  if (typeof window === 'undefined' || !window.localStorage) {
    return 'pt';
  }
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    return saved === 'en' ? 'en' : 'pt';
  } catch {
    return 'pt';
  }
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<AppLanguage>(readInitialLanguage);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = lang === 'pt' ? 'pt-BR' : 'en';
      document.title = lang === 'pt' ? 'GhostSpeak HUD — Voz em Tempo Real' : 'GhostSpeak HUD — Real-Time Voice';
    }
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        window.localStorage.setItem(STORAGE_KEY, lang);
      } catch {
        // Ignore storage quota errors in sandboxed contexts.
      }
    }
  }, [lang]);

  const setLang = useCallback((next: AppLanguage) => {
    setLangState(next);
  }, []);

  const toggleLang = useCallback(() => {
    setLangState((prev) => (prev === 'pt' ? 'en' : 'pt'));
  }, []);

  const tr = useCallback(
    (pt: string, en: string) => (lang === 'pt' ? pt : en),
    [lang],
  );

  const value = useMemo<I18nContextValue>(
    () => ({ lang, setLang, toggleLang, tr }),
    [lang, setLang, toggleLang, tr],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    return {
      lang: 'pt',
      setLang: () => {},
      toggleLang: () => {},
      tr: (pt) => pt,
    };
  }
  return ctx;
}
