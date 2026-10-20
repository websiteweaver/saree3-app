import type { Session } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { setUsdRate } from '@/lib/format';
import { registerForPushNotifications } from '@/lib/notifications';
import { supabase } from '@/lib/supabase';
import type { AppSettings, Driver, Merchant, Profile } from '@/types/db';

type AuthCtx = {
  session: Session | null;
  profile: Profile | null;
  driver: Driver | null;
  merchant: Merchant | null;
  settings: AppSettings | null;
  loading: boolean;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthCtx | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [driver, setDriver] = useState<Driver | null>(null);
  const [merchant, setMerchant] = useState<Merchant | null>(null);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [loading, setLoading] = useState(true);

  const loadUser = useCallback(async (s: Session | null) => {
    if (!s) {
      setProfile(null);
      setDriver(null);
      setMerchant(null);
      return;
    }
    const [{ data: p }, { data: d }, { data: st }, { data: mm }] = await Promise.all([
      supabase.from('profiles').select('*').eq('id', s.user.id).single(),
      supabase.from('drivers').select('*').eq('id', s.user.id).maybeSingle(),
      supabase.from('app_settings').select('*').eq('id', 1).single(),
      supabase.from('merchants').select('*').eq('id', s.user.id).maybeSingle(),
    ]);
    setMerchant((mm as Merchant) ?? null);
    setProfile((p as Profile) ?? null);
    setDriver((d as Driver) ?? null);
    setSettings((st as AppSettings) ?? null);
    setUsdRate((st as AppSettings | null)?.usd_rate_lbp);
    registerForPushNotifications(s.user.id).catch(() => {});
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      setSession(data.session);
      await loadUser(data.session);
      setLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s);
      loadUser(s);
    });
    return () => sub.subscription.unsubscribe();
  }, [loadUser]);

  // Live updates to my own profile/driver row (approval, blocks, wallet).
  useEffect(() => {
    const uid = session?.user.id;
    if (!uid) return;
    const channel = supabase
      .channel(`me:${uid}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'drivers', filter: `id=eq.${uid}` }, (payload) =>
        setDriver((payload.new as Driver) ?? null),
      )
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'merchants', filter: `id=eq.${uid}` }, (payload) =>
        setMerchant(payload.new as Merchant),
      )
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'profiles', filter: `id=eq.${uid}` }, (payload) =>
        setProfile(payload.new as Profile),
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [session?.user.id]);

  const value = useMemo<AuthCtx>(
    () => ({
      session,
      profile,
      driver,
      merchant,
      settings,
      loading,
      refresh: () => loadUser(session),
      signOut: async () => {
        await supabase.auth.signOut();
      },
    }),
    [session, profile, driver, merchant, settings, loading, loadUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
