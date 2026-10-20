// Shared helpers for SAREE3 edge functions (Deno runtime).
import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { serviceKey } from './keys.ts';

export function adminClient(): SupabaseClient {
  return createClient(Deno.env.get('SUPABASE_URL')!, serviceKey(), {
    auth: { persistSession: false },
  });
}

export type PushMessage = {
  to: string;
  title: string;
  body: string;
  data?: Record<string, unknown>;
  channelId?: string;
  sound?: 'default' | null;
  priority?: 'default' | 'normal' | 'high';
  ttl?: number;
};

/** Sends Expo push notifications in batches of 100 and prunes dead tokens. */
export async function sendExpoPush(supabase: SupabaseClient, messages: PushMessage[]) {
  const results: unknown[] = [];
  for (let i = 0; i < messages.length; i += 100) {
    const batch = messages.slice(i, i + 100);
    const res = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(batch),
    });
    const json = await res.json();
    const tickets: Array<{ status: string; details?: { error?: string } }> = json.data ?? [];
    const dead = tickets
      .map((t, idx) => (t.status === 'error' && t.details?.error === 'DeviceNotRegistered' ? batch[idx].to : null))
      .filter(Boolean) as string[];
    if (dead.length) await supabase.from('push_tokens').delete().in('token', dead);
    results.push(json);
  }
  return results;
}

/** Prices go out in dollars and Lebanese pounds: 268500 → "$3 · 268,500 ل.ل". */
export const USD_RATE = Number(Deno.env.get('USD_RATE_LBP') ?? '') || 89500;
export const dollars = (lbpAmount: number, rate = USD_RATE) => {
  const cents = Math.round((lbpAmount / rate) * 100);
  return cents % 100 === 0 ? `$${cents / 100}` : `$${(cents / 100).toFixed(2)}`;
};
export const formatLbp = (n: number, rate = USD_RATE) => `${dollars(n, rate)} · ${Math.round(n).toLocaleString('en-US')} L.L`;

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
