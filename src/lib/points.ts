import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import type { AppSettings } from '@/types/db';
import { supabase } from './supabase';

export const pointsOn = (s?: AppSettings | null) => s?.points_enabled !== false;
export const perDollar = (s?: AppSettings | null) => Math.max(1, s?.points_per_usd_off ?? 100);

/** The customer's points balance, refreshed whenever the screen comes back into view. */
export function usePoints(enabled = true) {
  const [balance, setBalance] = useState<number | null>(null);
  const load = useCallback(async () => {
    if (!enabled) return;
    const { data, error } = await supabase.rpc('my_points');
    if (!error) setBalance(Number(data ?? 0));
  }, [enabled]);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  return { balance, reload: load };
}

/**
 * What "use my points" will take off this order — the same rule the server
 * applies: whole dollars off the delivery fee only.
 */
export function pointsDiscount(balance: number, feeLeftLbp: number, s?: AppSettings | null) {
  const rate = Math.max(1, Math.round(s?.usd_rate_lbp ?? 89500));
  const per = perDollar(s);
  const dollars = Math.max(0, Math.min(Math.floor(balance / per), Math.floor(feeLeftLbp / rate)));
  return { dollars, points: dollars * per, lbp: dollars * rate };
}
