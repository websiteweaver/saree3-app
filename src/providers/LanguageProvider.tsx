import AsyncStorage from '@react-native-async-storage/async-storage';
import { getLocales } from 'expo-localization';
import * as Updates from 'expo-updates';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { DevSettings, I18nManager, Platform } from 'react-native';
import ar from '@/i18n/ar';
import en, { type Dictionary } from '@/i18n/en';
import type { Language } from '@/types/db';

const STORAGE_KEY = 'saree3.language';
const dictionaries: Record<Language, Dictionary> = { ar, en };

type Ctx = {
  lang: Language;
  isRTL: boolean;
  t: (key: string, vars?: Record<string, string | number>) => string;
  /** Lists in the dictionary (examples, help topics…) */
  list: <T = string>(key: string) => T[];
  setLanguage: (lang: Language) => Promise<void>;
  /** Tailwind helpers so layouts flip cleanly on web too */
  dir: 'rtl' | 'ltr';
  row: 'flex-row' | 'flex-row-reverse';
  textStart: 'text-left' | 'text-right';
};

const LanguageContext = createContext<Ctx | null>(null);

function node(dict: Dictionary, key: string): unknown {
  return key.split('.').reduce<unknown>((n, part) => {
    if (n && typeof n === 'object') return (n as Record<string, unknown>)[part];
    return undefined;
  }, dict);
}

function lookup(dict: Dictionary, key: string): string | undefined {
  const value = key.split('.').reduce<unknown>((node, part) => {
    if (node && typeof node === 'object') return (node as Record<string, unknown>)[part];
    return undefined;
  }, dict);
  return typeof value === 'string' ? value : undefined;
}

async function applyDirection(lang: Language) {
  const shouldBeRTL = lang === 'ar';
  if (Platform.OS === 'web') {
    document.documentElement.dir = shouldBeRTL ? 'rtl' : 'ltr';
    document.documentElement.lang = lang;
    return false;
  }
  if (I18nManager.isRTL === shouldBeRTL) return false;
  I18nManager.allowRTL(shouldBeRTL);
  I18nManager.forceRTL(shouldBeRTL);
  return true; // native layout direction only changes after a reload
}

async function reloadApp() {
  try {
    await Updates.reloadAsync();
  } catch {
    DevSettings.reload();
  }
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLang] = useState<Language>(() =>
    I18nManager.isRTL ? 'ar' : (getLocales()[0]?.languageCode === 'en' ? 'en' : 'ar'),
  );
  const [ready, setReady] = useState(false);

  useEffect(() => {
    (async () => {
      const stored = (await AsyncStorage.getItem(STORAGE_KEY)) as Language | null;
      const initial: Language = stored ?? (getLocales()[0]?.languageCode === 'en' ? 'en' : 'ar');
      setLang(initial);
      const needsReload = await applyDirection(initial);
      if (needsReload) await reloadApp();
      else setReady(true);
    })();
  }, []);

  const setLanguage = useCallback(async (next: Language) => {
    await AsyncStorage.setItem(STORAGE_KEY, next);
    setLang(next);
    const needsReload = await applyDirection(next);
    if (needsReload) await reloadApp();
  }, []);

  const value = useMemo<Ctx>(() => {
    const isRTL = lang === 'ar';
    return {
      lang,
      isRTL,
      dir: isRTL ? 'rtl' : 'ltr',
      // Both platforms already mirror flex-row in Arabic: native through I18nManager,
      // web through <html dir="rtl"> (set in applyDirection). Reversing it again on
      // web flipped every row back to left-to-right.
      row: 'flex-row',
      textStart: isRTL ? 'text-right' : 'text-left',
      t: (key, vars) => {
        let s = lookup(dictionaries[lang], key) ?? lookup(en, key) ?? key;
        if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{{${k}}}`, String(v));
        return s;
      },
      list: <T,>(key: string) => {
        const value = node(dictionaries[lang], key) ?? node(en, key);
        return Array.isArray(value) ? (value as T[]) : [];
      },
      setLanguage,
    };
  }, [lang, setLanguage]);

  if (!ready) return null;
  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useI18n() {
  const ctx = useContext(LanguageContext);
  if (!ctx) throw new Error('useI18n must be used inside LanguageProvider');
  return ctx;
}
