import type { Session } from '@supabase/supabase-js';
import { setErrorUser } from '@/lib/sentry';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { setUsdRate } from '@/lib/format';
import { lastToken, registerForPushNotifications } from '@/lib/notifications';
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
  const retries = useRef(0);

  const loadUser = useCallback(async (s: Session | null) => {
    if (!s) {
      setProfile(null);
      setDriver(null);
      setMerchant(null);
      // Guests: the customer-facing settings only (offers, rate, support numbers).
      const { data: pub } = await supabase.rpc('public_app_settings');
      if (pub) { setSettings(pub as AppSettings); setUsdRate((pub as AppSettings).usd_rate_lbp); }
      return;
    }
    const [{ data: p, error: pErr }, { data: d }, { data: st }, { data: mm }] = await Promise.all([
      supabase.from('profiles').select('*').eq('id', s.user.id).single(),
      supabase.from('drivers').select('*').eq('id', s.user.id).maybeSingle(),
      supabase.from('app_settings').select('*').eq('id', 1).single(),
      supabase.from('merchants').select('*').eq('id', s.user.id).maybeSingle(),
    ]);
    // Weak signal on open: the profile didn't load. Try again shortly instead of
    // leaving the app on the logo until the next sign-in event.
    if (!p && pErr) {
      // The server no longer accepts this session (revoked / deleted / expired): sign out on this phone
      // and continue as a guest, instead of retrying forever and leaving the app stuck.
      const status = (pErr as { status?: number }).status;
      if (status === 401 || status === 403 || pErr.code === 'PGRST301' || /jwt|session/i.test(pErr.message ?? '')) {
        retries.current = 0;
        await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
        return;
      }
      if (retries.current >= 5) return; // stop after 5 tries; pull-to-refresh / reopening tries again
      retries.current += 1;
      setTimeout(() => {
        supabase.auth.getSession().then(({ data }) => {
          if (data.session?.user.id === s.user.id) loadUser(data.session);
        });
      }, 3000);
      return;
    }
    retries.current = 0;
    setMerchant((mm as Merchant) ?? null);
    setProfile((p as Profile) ?? null);
    setDriver((d as Driver) ?? null);
    setSettings((st as AppSettings) ?? null);
    setUsdRate((st as AppSettings | null)?.usd_rate_lbp);
    registerForPushNotifications(s.user.id).catch(() => {});
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      // A saved session can be dead on the server (403 on /auth/v1/user): drop it quietly.
      if (data.session) {
        const { error } = await supabase.auth.getUser();
        if (error && ((error as { status?: number }).status === 401 || (error as { status?: number }).status === 403)) {
          await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
          data = { session: null };
        }
      }
      setSession(data.session);
      setErrorUser(data.session?.user.id);
      await loadUser(data.session);
      setLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s);
      setErrorUser(s?.user.id);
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
        // Stop this account's pushes on this phone.
        if (lastToken) await supabase.from('push_tokens').delete().eq('token', lastToken).then(() => {}, () => {});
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
