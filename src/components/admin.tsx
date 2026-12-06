import { Link, usePathname, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState, type ReactNode } from 'react';
import { BackHandler, Modal, Platform, Pressable, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '@/providers/AuthProvider';
import { useI18n } from '@/providers/LanguageProvider';
import { Chip, Row, Wordmark } from './ui';

const NAV = [
  { href: '/admin', key: 'dashboard', icon: '🗺️' },
  { href: '/admin/orders', key: 'orders', icon: '🧾' },
  { href: '/admin/drivers', key: 'drivers', icon: '🏍️' },
  { href: '/admin/merchants', key: 'merchants', icon: '🏪' },
  { href: '/admin/restaurants', key: 'restaurants', icon: '🍔' },
  { href: '/admin/bakeries', key: 'bakeries', icon: '🥖' },
  { href: '/admin/shops', key: 'shops', icon: '🧺' },
  { href: '/admin/partners', key: 'partners', icon: '🤝' },
  { href: '/admin/pricing', key: 'pricing', icon: '💲' },
  { href: '/admin/promos', key: 'promos', icon: '🎟️' },
  { href: '/admin/whatsapp', key: 'whatsapp', icon: '💬' },
  { href: '/admin/broadcasts', key: 'broadcasts', icon: '📣' },
  { href: '/admin/reports', key: 'reports', icon: '📊' },
  { href: '/admin/audit', key: 'audit', icon: '🕵️' },
] as const;

type NavItem = (typeof NAV)[number];

/** On a phone only these sit in the bottom bar; everything else lives under "More". */
const PHONE_TABS: NavItem['key'][] = ['dashboard', 'orders', 'drivers', 'whatsapp'];

const isActive = (n: NavItem, path: string) => (n.href === '/admin' ? path === '/admin' : path.startsWith(n.href));

export function AdminShell({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const { width } = useWindowDimensions();
  const path = usePathname();
  const wide = width >= 900;

  if (wide) {
    return (
      <Row className="flex-1 items-stretch bg-cream">
        <View className="w-60 gap-1 bg-navy-deep p-4">
          <View className="mb-6 mt-2">
            <Wordmark light size="sm" />
            <Text className="mt-1 text-center text-xs text-white/50">{t('admin.title')}</Text>
          </View>
          {NAV.map((n) => {
            const active = isActive(n, path);
            return (
              <Link key={n.href} href={n.href} asChild>
                <Pressable className={`rounded-xl px-4 py-3 ${active ? 'bg-brand' : ''}`}>
                  <Text className={`font-bold ${active ? 'text-navy-deep' : 'text-white/80'}`}>
                    {n.icon}  {t(`admin.nav.${n.key}`)}
                  </Text>
                </Pressable>
              </Link>
            );
          })}
          <View className="flex-1" />
          <AccountControls dark />
        </View>
        <View className="flex-1">{children}</View>
      </Row>
    );
  }

  return <PhoneShell>{children}</PhoneShell>;
}

/**
 * Phone layout: a slim brand strip under the status bar, the page, and a bottom
 * bar with the four screens used most, big enough to read and tap with a thumb.
 */
function PhoneShell({ children }: { children: ReactNode }) {
  const { t, lang } = useI18n();
  const insets = useSafeAreaInsets();
  const path = usePathname();
  const router = useRouter();
  const [moreOpen, setMoreOpen] = useState(false);

  const tabs = NAV.filter((n) => PHONE_TABS.includes(n.key));
  const rest = NAV.filter((n) => !PHONE_TABS.includes(n.key));
  const inMore = rest.some((n) => isActive(n, path));

  const go = (href: NavItem['href']) => {
    setMoreOpen(false);
    router.navigate(href);
  };

  // A page opened from "More" gets a back button (and Android's back gesture) that
  // returns to the More menu; the other tabs go back to the live map.
  const back = () => {
    if (inMore) setMoreOpen(true);
    else router.navigate('/admin');
  };

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (moreOpen) {
        setMoreOpen(false);
        return true;
      }
      if (path !== '/admin') {
        back();
        return true;
      }
      return false; // on the live map: let Android leave the app
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moreOpen, path, inMore]);

  return (
    <View className="flex-1 bg-cream">
      <StatusBar style="light" />
      <View className="bg-navy-deep" style={{ paddingTop: insets.top }}>
        <Row className="h-14 justify-between px-4">
          {path !== '/admin' ? (
            <Pressable onPress={back} accessibilityRole="button" accessibilityLabel={t('common.back')} className="-ms-2 flex-row items-center gap-1 rounded-xl px-2 py-2 active:bg-glass/10">
              <Text className="text-xl font-black text-white">{lang === 'ar' ? '→' : '←'}</Text>
              <Text className="font-bold text-white">{inMore ? t('admin.navShort.more') : t('common.back')}</Text>
            </Pressable>
          ) : (
            <Wordmark light size="sm" />
          )}
          <Text className="text-xs font-semibold text-white/60">{t('admin.title')}</Text>
        </Row>
      </View>

      <View className="flex-1">{children}</View>

      <View className="border-t border-white/10 bg-navy-deep px-1 pt-1.5" style={{ paddingBottom: Math.max(insets.bottom, 8) }}>
        <Row className="items-stretch">
          {tabs.map((n) => (
            <TabButton key={n.key} icon={n.icon} label={t(`admin.navShort.${n.key}`)} active={isActive(n, path)} onPress={() => go(n.href)} />
          ))}
          <TabButton icon="☰" label={t('admin.navShort.more')} active={inMore || moreOpen} onPress={() => setMoreOpen(true)} />
        </Row>
      </View>

      <Modal visible={moreOpen} transparent animationType="slide" onRequestClose={() => setMoreOpen(false)}>
        <Pressable className="flex-1 bg-black/40" onPress={() => setMoreOpen(false)} accessibilityLabel={t('common.close')} />
        <View className="rounded-t-3xl bg-white px-4 pt-3" style={{ paddingBottom: Math.max(insets.bottom, 12) + 8 }}>
          <View className="mb-3 h-1.5 w-12 self-center rounded-full bg-navy/15" />
          <View className="flex-row flex-wrap">
            {rest.map((n) => {
              const active = isActive(n, path);
              return (
                <View key={n.key} className="w-1/3 p-1">
                  <Pressable
                    onPress={() => go(n.href)}
                    className={`h-24 items-center justify-center gap-1.5 rounded-2xl px-1 ${active ? 'bg-brand' : 'bg-cream active:bg-navy/5'}`}
                  >
                    <Text className="text-2xl">{n.icon}</Text>
                    <Text numberOfLines={2} className="text-center text-xs font-bold leading-4 text-navy">
                      {t(`admin.nav.${n.key}`)}
                    </Text>
                  </Pressable>
                </View>
              );
            })}
          </View>
          <View className="my-3 h-px bg-navy/10" />
          <AccountControls />
        </View>
      </Modal>
    </View>
  );
}

function TabButton({ icon, label, active, onPress }: { icon: string; label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      accessibilityLabel={label}
      className="flex-1 items-center gap-0.5 py-1"
    >
      <View className={`h-8 w-14 items-center justify-center rounded-full ${active ? 'bg-brand' : ''}`}>
        <Text className="text-lg text-white">{icon}</Text>
      </View>
      <Text numberOfLines={1} className={`text-[11px] font-bold ${active ? 'text-brand' : 'text-white/75'}`}>
        {label}
      </Text>
    </Pressable>
  );
}

/** Language and sign-out: the admin had no way to do either before. */
function AccountControls({ dark = false }: { dark?: boolean }) {
  const { t, lang, setLanguage } = useI18n();
  const { signOut } = useAuth();
  const langRow = (
    <Row className="gap-2">
      <Chip label="العربية" active={lang === 'ar'} onPress={() => setLanguage('ar')} />
      <Chip label="English" active={lang === 'en'} onPress={() => setLanguage('en')} />
      <Chip label="Français" active={lang === 'fr'} onPress={() => setLanguage('fr')} />
    </Row>
  );
  if (dark) {
    return (
      <View className="gap-2 pb-2">
        {langRow}
        <Pressable onPress={() => signOut()} className="rounded-xl px-4 py-3">
          <Text className="font-bold text-white/70">↩  {t('common.signOut')}</Text>
        </Pressable>
      </View>
    );
  }
  return (
    <Row className="flex-wrap justify-between gap-2 pb-1">
      {langRow}
      <Pressable onPress={() => signOut()} className="rounded-full bg-danger/10 px-4 py-2">
        <Text className="text-sm font-bold text-danger">↩  {t('common.signOut')}</Text>
      </Pressable>
    </Row>
  );
}

export function PageHeader({ title, right }: { title: string; right?: ReactNode }) {
  return (
    <Row className="justify-between gap-3 border-b border-navy/5 bg-white px-4 py-3 md:px-6 md:py-4">
      <Text numberOfLines={1} className="flex-1 text-xl font-black text-navy md:text-2xl">{title}</Text>
      {right}
    </Row>
  );
}

export function Kpi({ label, value, tone = 'navy' }: { label: string; value: string | number; tone?: 'navy' | 'brand' | 'success' }) {
  const color = { navy: 'text-navy', brand: 'text-brand-ink', success: 'text-success' }[tone];
  return (
    <View className="min-w-[150px] flex-1 rounded-2xl bg-white p-4">
      <Text className="text-xs font-semibold text-gray-500">{label}</Text>
      <Text className={`mt-1 text-3xl font-black ${color}`}>{value}</Text>
    </View>
  );
}

/** Number prompt for admin actions. The browser has window.prompt; the phone app has none,
 *  so a small dialog (<NumberPromptHost/> in the admin layout) asks instead. */
type Ask = { message: string; initial: string; done: (n: number | null) => void };
let showAsk: ((a: Ask) => void) | null = null;

export function askNumber(message: string, initial = ''): Promise<number | null> {
  if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof window.prompt === 'function') {
    const v = window.prompt(message, initial);
    if (v == null) return Promise.resolve(null);
    const n = Number(v.replace(/[^\d-]/g, ''));
    return Promise.resolve(Number.isFinite(n) ? n : null);
  }
  return new Promise((done) => (showAsk ? showAsk({ message, initial, done }) : done(null)));
}

export function NumberPromptHost() {
  const { t } = useI18n();
  const [ask, setAsk] = useState<Ask | null>(null);
  const [value, setValue] = useState('');
  useEffect(() => {
    showAsk = (a) => { setValue(a.initial); setAsk(a); };
    return () => { showAsk = null; };
  }, []);
  const close = (n: number | null) => { ask?.done(n); setAsk(null); };
  const ok = () => {
    const n = Number(value.replace(/[^\d-]/g, ''));
    close(value.trim() && Number.isFinite(n) ? n : null);
  };
  return (
    <Modal visible={!!ask} transparent animationType="fade" onRequestClose={() => close(null)}>
      <View className="flex-1 items-center justify-center bg-black/50 p-6">
        <View className="w-full max-w-sm gap-3 rounded-3xl bg-white p-5">
          <Text className="text-base font-bold text-navy">{ask?.message}</Text>
          <TextInput value={value} onChangeText={setValue} keyboardType="numbers-and-punctuation" autoFocus selectTextOnFocus
            className="rounded-xl bg-cream px-4 py-3 text-lg font-black text-navy" />
          <Row className="gap-2">
            <Pressable onPress={() => close(null)} className="h-12 flex-1 items-center justify-center rounded-2xl bg-cream">
              <Text className="font-bold text-navy">{t('common.cancel')}</Text>
            </Pressable>
            <Pressable onPress={ok} className="h-12 flex-1 items-center justify-center rounded-2xl bg-brand">
              <Text className="font-bold text-ink">OK</Text>
            </Pressable>
          </Row>
        </View>
      </View>
    </Modal>
  );
}
