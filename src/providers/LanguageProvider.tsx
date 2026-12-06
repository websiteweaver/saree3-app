import AsyncStorage from '@react-native-async-storage/async-storage';
import { getLocales } from 'expo-localization';
import * as Updates from 'expo-updates';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Alert, I18nManager, Platform } from 'react-native';
import ar from '@/i18n/ar';
import en, { type Dictionary } from '@/i18n/en';
import fr from '@/i18n/fr';
import type { Language } from '@/types/db';

const STORAGE_KEY = 'saree3.language';
// The language we already restarted for: stops an endless restart (white screen) when the
// phone keeps the old direction after a restart, which can happen on iPhone.
const RELOADED_KEY = 'saree3.language.reloadedFor';
const dictionaries: Record<Language, Dictionary> = { ar, en, fr };

/** The phone's language when it is one we speak; Arabic otherwise. */
const deviceLanguage = (): Language => {
  const code = getLocales()[0]?.languageCode;
  return code === 'en' || code === 'fr' ? code : 'ar';
};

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

/** Restarts the app so the new direction applies. False when it couldn't. */
async function reloadApp(): Promise<boolean> {
  if (__DEV__ || !Updates.isEnabled) return false;
  try {
    await Updates.reloadAsync();
    return true;
  } catch {
    return false;
  }
}

/** The layout direction only changes on a full restart: ask the person to close and reopen the app. */
function askToReopen(lang: Language) {
  const msg =
    lang === 'ar'
      ? ['سكّر التطبيق وافتحه من جديد', 'لتكمل تغيير اللغة، سكّر التطبيق بالكامل وارجع افتحه.']
      : lang === 'fr'
        ? ["Fermez puis rouvrez l'application", "Pour terminer le changement de langue, fermez complètement l'application puis rouvrez-la."]
        : ['Close and reopen the app', 'To finish switching the language, fully close the app and open it again.'];
  Alert.alert(msg[0], msg[1]);
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLang] = useState<Language>(() =>
    I18nManager.isRTL ? 'ar' : deviceLanguage(),
  );
  const [ready, setReady] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const saved = (await AsyncStorage.getItem(STORAGE_KEY)) as Language | null;
        const stored = saved && saved in dictionaries ? saved : null;
        const initial: Language = stored ?? deviceLanguage();
        setLang(initial);
        const needsReload = await applyDirection(initial);
        if (!needsReload) {
          await AsyncStorage.removeItem(RELOADED_KEY);
        } else if ((await AsyncStorage.getItem(RELOADED_KEY)) !== initial) {
          // Restart once for the new direction. Never a second time for the same language.
          await AsyncStorage.setItem(RELOADED_KEY, initial);
          if (await reloadApp()) return;
          askToReopen(initial);
        } else if ((await AsyncStorage.getItem(RELOADED_KEY)) === initial) {
          // Restarted already and the phone kept the old direction: ask once to reopen it.
          await AsyncStorage.setItem(RELOADED_KEY, `${initial}:asked`);
          askToReopen(initial);
        }
      } catch {}
      // Always show the app, even if the direction couldn't switch yet.
      setReady(true);
    })();
  }, []);

  const setLanguage = useCallback(async (next: Language) => {
    await AsyncStorage.setItem(STORAGE_KEY, next);
    setLang(next);
    const needsReload = await applyDirection(next);
    if (!needsReload) return;
    await AsyncStorage.setItem(RELOADED_KEY, next);
    if (!(await reloadApp())) askToReopen(next);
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
        if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{{${k}}}`, String(v)).replaceAll(`{${k}}`, String(v)); // {x} too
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
