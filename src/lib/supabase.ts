import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

if (!url || !anonKey) {
  console.warn('SAREE3: set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY in .env');
}

export const supabase = createClient(url ?? 'http://localhost', anonKey ?? 'missing', {
  auth: {
    storage: Platform.OS === 'web' ? undefined : AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: Platform.OS === 'web',
  },
  realtime: { params: { eventsPerSecond: 10 } },
});

// Stay signed in: ask the browser not to evict our saved session (Chrome/Safari may clear site data
// of sites that are rarely opened). Native apps already keep it in AsyncStorage.
if (Platform.OS === 'web' && typeof navigator !== 'undefined') {
  try { navigator.storage?.persist?.(); } catch { /* not supported: ignore */ }
}

// Keep the auth token fresh only while the app is in the foreground.
if (Platform.OS !== 'web') {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}

/** Maps RPC error codes raised in SQL (e.g. OFFER_EXPIRED) to translation keys. */
export function rpcErrorKey(message: string | undefined): string {
  const known = [
    'ORDER_NOT_ACTIVE',
    'NOT_AT_LAUNDRY_YET',
    'ALREADY_SENT',
    'RATE_LIMITED',
    'RIDE_NOT_FOR_SHOPS',
    'WINDOW_CLOSED',
    'DRIVER_NOT_ONLINE',
    'DRIVER_BLOCKED',
    'DRIVER_PENDING_APPROVAL',
    'FINISH_CURRENT_ORDER',
    'OFFER_EXPIRED',
    'INSUFFICIENT_CREDIT',
    'ORDER_TAKEN',
    'PROOF_REQUIRED',
    'CANNOT_CANCEL',
    'CANNOT_RATE',
    'ACTIVE_ORDER',
    'SETTLE_WALLET_FIRST',
    'MISSING_FIELD',
    'MERCHANT_PENDING_APPROVAL',
    'SCHEDULE_TOO_SOON',
    'SCHEDULE_TOO_FAR',
    'SCHEDULING_OFF',
    'RESTAURANT_CLOSED',
    'DROPOFF_SAME_AS_PICKUP',
    'DROPOFF_ADDRESS_MISSING',
    'OUT_OF_AREA',
  ];
  return known.find((k) => message?.includes(k)) ?? 'GENERIC';
}
