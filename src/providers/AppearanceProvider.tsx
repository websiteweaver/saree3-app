import AsyncStorage from '@react-native-async-storage/async-storage';
import { DarkTheme, DefaultTheme, ThemeProvider } from 'expo-router';
import { vars } from 'nativewind';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Appearance, Platform, useColorScheme, View } from 'react-native';

/** Light, dark, or the same as the phone. */
export type AppearancePref = 'system' | 'light' | 'dark';

const STORAGE_KEY = 'saree3.appearance';

// The colours that change between light and dark (see tailwind.config.js), as "R G B".
const LIGHT = {
  '--c-cream': '245 245 245', // page background
  '--c-surface': '255 255 255', // cards (bg-white)
  '--c-text': '22 22 22', // text-navy
  '--c-text-soft': '58 58 58', // text-navy-soft
  '--c-navy-bg': '22 22 22', // dark buttons (bg-navy)
  '--c-line': '22 22 22', // border-navy/10…
  '--c-brand-light': '255 231 214',
  '--c-brand-ink': '169 64 0',
  '--c-gray-200': '229 231 235',
  '--c-gray-400': '156 163 175',
  '--c-gray-500': '107 114 128',
  '--c-gray-600': '75 85 99',
};
const DARK: typeof LIGHT = {
  '--c-cream': '11 11 11',
  '--c-surface': '28 28 30',
  '--c-text': '242 242 242',
  '--c-text-soft': '200 200 204',
  '--c-navy-bg': '58 58 60',
  '--c-line': '235 235 245',
  '--c-brand-light': '61 35 16',
  '--c-brand-ink': '255 138 61',
  '--c-gray-200': '58 58 60',
  '--c-gray-400': '142 142 147',
  '--c-gray-500': '161 161 166',
  '--c-gray-600': '199 199 204',
};
const lightVars = vars(LIGHT);
const darkVars = vars(DARK);

const rgb = (v: string) => `rgb(${v.split(' ').join(',')})`;
/** The same colours as plain values, for places that can't take a class (tab bars, switches…). */
export const palette = (dark: boolean) => {
  const p = dark ? DARK : LIGHT;
  return {
    background: rgb(p['--c-cream']),
    surface: rgb(p['--c-surface']),
    text: rgb(p['--c-text']),
    muted: dark ? '#8E8E93' : '#8A8A8A',
    track: dark ? '#48484A' : '#D6D6D6',
    border: dark ? '#2C2C2E' : '#E5E5E5',
  };
};

type Ctx = { pref: AppearancePref; dark: boolean; colors: ReturnType<typeof palette>; setPref: (p: AppearancePref) => void };
const AppearanceContext = createContext<Ctx | null>(null);

export function AppearanceProvider({ children }: { children: ReactNode }) {
  const [pref, setPrefState] = useState<AppearancePref>('system');
  const system = useColorScheme();

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((v) => {
        if (v === 'light' || v === 'dark' || v === 'system') setPrefState(v);
      })
      .catch(() => {});
  }, []);

  // Alerts, the keyboard and the date picker follow the same choice.
  useEffect(() => {
    if (Platform.OS === 'web') return;
    try {
      Appearance.setColorScheme(pref === 'system' ? 'unspecified' : pref);
    } catch {}
  }, [pref]);

  const setPref = useCallback((p: AppearancePref) => {
    setPrefState(p);
    AsyncStorage.setItem(STORAGE_KEY, p).catch(() => {});
  }, []);

  const dark = pref === 'dark' || (pref === 'system' && system === 'dark');
  const colors = useMemo(() => palette(dark), [dark]);
  const navTheme = useMemo(() => {
    const base = dark ? DarkTheme : DefaultTheme;
    return {
      ...base,
      colors: { ...base.colors, primary: '#F86205', background: colors.background, card: colors.surface, text: colors.text, border: colors.border },
    };
  }, [dark, colors]);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const root = document.documentElement;
    for (const [k, v] of Object.entries(dark ? DARK : LIGHT)) root.style.setProperty(k, v);
    root.style.colorScheme = dark ? 'dark' : 'light';
  }, [dark]);

  const value = useMemo(() => ({ pref, dark, colors, setPref }), [pref, dark, colors, setPref]);
  return (
    <AppearanceContext.Provider value={value}>
      <ThemeProvider value={navTheme}>
        <View style={[{ flex: 1, backgroundColor: colors.background }, dark ? darkVars : lightVars]}>{children}</View>
      </ThemeProvider>
    </AppearanceContext.Provider>
  );
}

export function useAppearance() {
  const ctx = useContext(AppearanceContext);
  if (!ctx) throw new Error('useAppearance must be used inside AppearanceProvider');
  return ctx;
}
