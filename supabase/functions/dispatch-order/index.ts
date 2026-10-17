// dispatch-order — pings the closest online drivers for a new order.
// Round 0: drivers in the SAME AREA as the pickup (e.g. Hamra → Hamra drivers) or within 2 km.
// Each later round (triggered by pg_cron every minute) widens the radius.
import { isServiceCall } from '../_shared/keys.ts';
import { adminClient, formatLbp, json, sendExpoPush, type PushMessage } from '../_shared/expo-push.ts';

const RADIUS_BY_ROUND_KM = [2, 5, 10, 25];
// Emergency courier skips the smallest ring and pings more drivers at once.
const URGENT_RADIUS_BY_ROUND_KM = [5, 10, 25, 25];

Deno.serve(async (req) => {
  if (!isServiceCall(req)) return json({ error: 'unauthorized' }, 401);

  const { order_id } = await req.json();
  if (!order_id) return json({ error: 'order_id required' }, 400);

  const supabase = adminClient();
  const { data: order, error } = await supabase
    .from('orders')
    .select('id, status, service_type, merchant_id, payment_method, item_price_lbp, pickup_address, dropoff_address, pickup_zone_id, distance_km, driver_payout_lbp, dispatch_round')
    .eq('id', order_id)
    .single();

  if (error || !order) return json({ error: 'order not found' }, 404);
  if (order.status !== 'PENDING') return json({ skipped: 'not pending' });

  const { data: settings } = await supabase.from('app_settings').select('offer_timeout_seconds').eq('id', 1).single();
  const timeoutSec = settings?.offer_timeout_seconds ?? 30;
  const expiresAt = new Date(Date.now() + timeoutSec * 1000).toISOString();

  const round = Math.min(order.dispatch_round, RADIUS_BY_ROUND_KM.length - 1);
  const radius = (order.service_type === 'URGENT' ? URGENT_RADIUS_BY_ROUND_KM : RADIUS_BY_ROUND_KM)[round];

  const { data: drivers, error: rpcError } = await supabase.rpc('nearby_drivers', {
    p_order_id: order.id,
    p_radius_km: radius,
  });
  if (rpcError) return json({ error: rpcError.message }, 500);

  await supabase.from('orders').update({ dispatch_round: order.dispatch_round + 1 }).eq('id', order.id);

  const candidates = (drivers ?? []) as Array<{ driver_id: string; distance_km: number; same_zone: boolean }>;
  if (!candidates.length) return json({ round, radius, notified: 0 });

  // Offers also reach the driver app instantly over Supabase Realtime.
  await supabase.from('order_offers').upsert(
    candidates.map((d) => ({
      order_id: order.id,
      driver_id: d.driver_id,
      distance_km: d.distance_km,
      same_zone: d.same_zone,
      round,
      expires_at: expiresAt,
    })),
    { onConflict: 'order_id,driver_id', ignoreDuplicates: true },
  );

  const ids = candidates.map((d) => d.driver_id);
  const [{ data: tokens }, { data: profiles }, { data: zone }] = await Promise.all([
    supabase.from('push_tokens').select('token, user_id').in('user_id', ids),
    supabase.from('profiles').select('id, language').in('id', ids),
    order.pickup_zone_id
      ? supabase.from('zones').select('name_en, name_ar').eq('id', order.pickup_zone_id).single()
      : Promise.resolve({ data: null }),
  ]);

  const { data: shop } = order.merchant_id
    ? await supabase.from('merchants').select('business_name').eq('id', order.merchant_id).single()
    : { data: null };
  const lang = new Map((profiles ?? []).map((p) => [p.id, p.language]));
  const byDriver = new Map(candidates.map((d) => [d.driver_id, d]));

  const messages: PushMessage[] = (tokens ?? []).map((t) => {
    const d = byDriver.get(t.user_id)!;
    const ar = lang.get(t.user_id) !== 'en';
    const isUrgent = order.service_type === 'URGENT';
    const isStore = order.service_type === 'STORE_ORDER';
    const area = ar ? zone?.name_ar : zone?.name_en;
    const km = Number(d.distance_km).toFixed(1);
    return {
      to: t.token,
      channelId: 'dispatch',
      priority: 'high',
      sound: 'default',
      ttl: timeoutSec,
      title: ar
        ? `${shop ? `🍕 ${shop.business_name}` : isUrgent ? '🏍️ مشوار موتو مستعجل' : isStore ? '🛍️ طلب من محل' : '📦 طلب توصيل جديد'}${area ? ` · ${area}` : ''}`
        : `${shop ? `🍕 ${shop.business_name}` : isUrgent ? '🏍️ Urgent moto ride' : isStore ? '🛍️ Store order' : '📦 New delivery'}${area ? ` · ${area}` : ''}`,
      body: ar
        ? `على بعد ${km} كم · الربح ${formatLbp(order.driver_payout_lbp)}\n${order.pickup_address}`
        : `${km} km away · Payout ${formatLbp(order.driver_payout_lbp)}\n${order.pickup_address}`,
      data: { type: 'ORDER_OFFER', orderId: order.id },
    };
  });

  await sendExpoPush(supabase, messages);
  return json({ round, radius, notified: candidates.length, pushes: messages.length });
});
