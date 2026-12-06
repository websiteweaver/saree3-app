import { CaptainContact } from '@/components/CaptainContact';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshControl, ScrollView, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { HoursEditor } from '@/components/HoursEditor';
import { Button, Card, Chip, Row, StatusPill } from '@/components/ui';
import { formatLbp, formatTime } from '@/lib/format';
import { ringRestaurantOrder } from '@/lib/notifications';
import { PREP_MINUTES, REJECT_REASONS, useMyRestaurants } from '@/lib/restaurantApp';
import { restaurantName } from '@/lib/restaurants';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/AuthProvider';
import { useI18n } from '@/providers/LanguageProvider';
import type { Order, Restaurant } from '@/types/db';

const ACTIVE = ['SCHEDULED', 'PENDING', 'ASSIGNED', 'PICKED_UP'];
const KITCHEN_ERRORS = ['ALREADY_ANSWERED', 'NOT_ALLOWED', 'NOT_ACCEPTED'];

/** The restaurant's live screen: new orders to accept or reject, then "ready", then the captain's steps. */
export default function RestaurantOrders() {
  const { t, lang, row, textStart } = useI18n();
  const { session } = useAuth();
  const { places, loading, reload: reloadPlaces } = useMyRestaurants(session?.user.id);
  const [placeId, setPlaceId] = useState<string | null>(null);
  const place: Restaurant | null = places.find((p) => p.id === placeId) ?? places[0] ?? null;
  const [orders, setOrders] = useState<Order[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const seen = useRef<Set<string> | null>(null);

  const load = useCallback(async () => {
    if (!place) return;
    const since = new Date(Date.now() - 24 * 3600e3).toISOString();
    const { data } = await supabase.from('orders').select('*').eq('restaurant_id', place.id).or(`created_at.gte.${since},status.eq.SCHEDULED`)
      .order('created_at', { ascending: false }).limit(100);
    const list = (data as Order[]) ?? [];
    // Ring for a new order that arrived while the screen is open (the push also rings when it's closed).
    const waiting = list.filter((o) => o.restaurant_status === 'WAITING' && o.status !== 'CANCELLED');
    if (seen.current) {
      for (const o of waiting) if (!seen.current.has(o.id)) ringRestaurantOrder(t('kitchen.newOrder'), itemsLine(o), o.id);
    }
    seen.current = new Set(waiting.map((o) => o.id));
    setOrders(list);
  }, [place?.id]);

  useEffect(() => {
    load();
    if (!place) return;
    const ch = supabase
      .channel(`kitchen:${place.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders', filter: `restaurant_id=eq.${place.id}` }, load)
      .subscribe();
    // A slow safety net if the live connection drops.
    const iv = setInterval(load, 30000);
    return () => { supabase.removeChannel(ch); clearInterval(iv); };
  }, [place?.id, load]);

  const groups = useMemo(() => ({
    // Pre-orders have their own list, soonest first, so tomorrow's orders never hide today's.
    preorders: orders.filter((o) => o.status === 'SCHEDULED').sort((a, b) => String(a.scheduled_for).localeCompare(String(b.scheduled_for))),
    waiting: orders.filter((o) => o.restaurant_status === 'WAITING' && ACTIVE.includes(o.status) && o.status !== 'SCHEDULED'),
    preparing: orders.filter((o) => o.restaurant_status === 'ACCEPTED' && ACTIVE.includes(o.status) && o.status !== 'PICKED_UP' && o.status !== 'SCHEDULED'),
    ready: orders.filter((o) => o.restaurant_status === 'READY' && (o.status === 'PENDING' || o.status === 'ASSIGNED')),
    onTheWay: orders.filter((o) => o.status === 'PICKED_UP'),
    done: orders.filter((o) => o.status === 'COMPLETED' || o.status === 'CANCELLED'),
  }), [orders]);

  const setOpen = async (open: boolean) => {
    if (!place) return;
    await supabase.rpc('restaurant_set_open', { p_restaurant: place.id, p_open: open });
    reloadPlaces();
  };

  if (!loading && !place) {
    return (
      <SafeAreaView className="flex-1 items-center justify-center bg-cream p-6">
        <Text className="text-center text-lg font-bold text-navy">{t('kitchen.notLinked')}</Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={['top']} className="flex-1 bg-cream">
      <ScrollView contentContainerClassName="gap-4 p-4 pb-24" refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}>
        <View className={`${row} items-center justify-between`}>
          <View className="flex-1">
            <Text className={`text-2xl font-black text-navy ${textStart}`}>{place ? restaurantName(place, lang) : ''}</Text>
            <Text className={`text-sm text-gray-500 ${textStart}`}>{t('kitchen.subtitle')}</Text>
          </View>
          {place ? (
            <View className="items-center">
              <Switch value={place.is_open !== false} onValueChange={setOpen} />
              <Text className={`text-xs font-bold ${place.is_open !== false ? 'text-success' : 'text-danger'}`}>
                {place.is_open !== false ? t('kitchen.open') : t('kitchen.closed')}
              </Text>
            </View>
          ) : null}
        </View>
        {places.length > 1 ? (
          <Row className="flex-wrap gap-2">
            {places.map((p) => <Chip key={p.id} label={restaurantName(p, lang)} active={p.id === place?.id} onPress={() => setPlaceId(p.id)} />)}
          </Row>
        ) : null}

        {place ? <HoursEditor place={place} onSaved={reloadPlaces} /> : null}

        {groups.preorders.length ? <Section title={`🕒 ${t('kitchen.preorders')}`} count={groups.preorders.length} /> : null}
        {groups.preorders.map((o) => <OrderCard key={o.id} order={o} onDone={load} />)}

        <Section title={`🆕 ${t('kitchen.waiting')}`} count={groups.waiting.length} />
        {groups.waiting.length ? groups.waiting.map((o) => <OrderCard key={o.id} order={o} onDone={load} />)
          : <Text className={`text-sm text-gray-500 ${textStart}`}>{t('kitchen.noneWaiting')}</Text>}

        {groups.preparing.length ? <Section title={`👨‍🍳 ${t('kitchen.preparing')}`} count={groups.preparing.length} /> : null}
        {groups.preparing.map((o) => <OrderCard key={o.id} order={o} onDone={load} />)}

        {groups.ready.length ? <Section title={`🛍️ ${t('kitchen.ready')}`} count={groups.ready.length} /> : null}
        {groups.ready.map((o) => <OrderCard key={o.id} order={o} onDone={load} />)}

        {groups.onTheWay.length ? <Section title={`🛵 ${t('kitchen.onTheWay')}`} count={groups.onTheWay.length} /> : null}
        {groups.onTheWay.map((o) => <OrderCard key={o.id} order={o} onDone={load} />)}

        {groups.done.length ? <Section title={`✅ ${t('kitchen.done')}`} count={groups.done.length} /> : null}
        {groups.done.slice(0, 20).map((o) => <OrderCard key={o.id} order={o} onDone={load} compact />)}
      </ScrollView>
    </SafeAreaView>
  );
}

function itemsLine(o: Order) {
  const cart = o.cart_items ?? [];
  if (cart.length) return cart.map((c) => `${c.qty}× ${c.name}`).join(' · ');
  return String(o.package_notes ?? '').split(/\n+/).filter(Boolean).join(' · ');
}

function Section({ title, count }: { title: string; count: number }) {
  const { row } = useI18n();
  return (
    <View className={`${row} items-center gap-2`}>
      <Text className="text-lg font-black text-navy">{title}</Text>
      <StatusPill label={String(count)} tone={count ? 'brand' : 'muted'} />
    </View>
  );
}

function OrderCard({ order: o, onDone, compact }: { order: Order; onDone: () => void; compact?: boolean }) {
  const { t, lang, row, textStart } = useI18n();
  const [minutes, setMinutes] = useState(15);
  const [rejecting, setRejecting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ref = o.id.slice(0, 6).toUpperCase();
  const cart = o.cart_items ?? [];

  const run = async (fn: string, args: Record<string, unknown>) => {
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.rpc(fn, args);
    setBusy(false);
    if (err) setError(t(`kitchen.errors.${KITCHEN_ERRORS.find((k) => err.message.includes(k)) ?? 'GENERIC'}`));
    else { setRejecting(false); onDone(); }
  };

  const captainLine =
    o.status === 'CANCELLED' ? (o.cancel_reason === 'RESTAURANT_REJECTED' ? t('kitchen.youRejected') : t('kitchen.cancelled'))
    : o.status === 'COMPLETED' ? t('kitchen.delivered')
    : o.status === 'PICKED_UP' ? t('kitchen.captainPicked')
    : o.status === 'ASSIGNED' ? (o.arrived_at ? t('kitchen.captainHere') : t('kitchen.captainComing'))
    : o.status === 'SCHEDULED' ? (o.restaurant_status === 'ACCEPTED' ? t('kitchen.preorderAccepted') : t('kitchen.preorderAccept'))
    : o.restaurant_status === 'WAITING' ? t('kitchen.waitingYou')
    : t('kitchen.findingCaptain');

  return (
    <Card className={`gap-2 ${o.restaurant_status === 'WAITING' && o.status !== 'CANCELLED' ? 'border-2 border-brand' : ''}`}>
      <View className={`${row} items-center justify-between`}>
        <Text className="text-lg font-black text-navy">#{ref}</Text>
        <Text className="text-xs text-gray-500">{formatTime(o.created_at, lang)}</Text>
      </View>
      {o.status === 'SCHEDULED' ? (
        <View className="self-start rounded-full bg-navy px-3 py-1"><Text className="text-sm font-black text-white">🕒 {t('kitchen.preorderFor', { when: formatTime(o.scheduled_for, lang) })}</Text></View>
      ) : null}
      {!compact ? (
        <View className="gap-1">
          {cart.length ? cart.map((c, i) => (
            <Text key={i} className={`text-base font-bold text-navy ${textStart}`}>{c.qty}× {c.name}</Text>
          )) : <Text className={`text-base font-bold text-navy ${textStart}`}>{itemsLine(o)}</Text>}
          {o.if_unavailable ? <Text className={`text-xs text-gray-500 ${textStart}`}>{t(`kitchen.ifUnavailable.${o.if_unavailable}`)}</Text> : null}
        </View>
      ) : <Text className={`text-sm text-navy ${textStart}`} numberOfLines={1}>{itemsLine(o)}</Text>}
      <View className={`${row} items-center justify-between`}>
        <Text className="font-black text-navy">{formatLbp(Number(o.item_price_lbp ?? 0), lang)}</Text>
        {o.food_discount_lbp ? <StatusPill label={`🎁 −${formatLbp(Number(o.food_discount_lbp), lang)}`} tone="success" /> : null}
      </View>
      <Text className={`text-sm font-semibold text-navy-soft ${textStart}`}>{captainLine}{o.prep_minutes && o.restaurant_status === 'ACCEPTED' ? ` · ⏱️ ${o.prep_minutes} ${t('kitchen.min')}` : ''}</Text>
      {o.cancel_note && o.status === 'CANCELLED' ? <Text className={`text-xs text-gray-500 ${textStart}`}>«{o.cancel_note}»</Text> : null}

      {o.restaurant_status === 'WAITING' && o.status !== 'CANCELLED' ? (
        rejecting ? (
          <View className="gap-2">
            <Text className={`font-bold text-navy ${textStart}`}>{t('kitchen.whyReject')}</Text>
            <Row className="flex-wrap gap-2">
              {REJECT_REASONS.map((r) => (
                <Chip key={r} label={t(`kitchen.reasons.${r}`)} onPress={() => run('restaurant_answer', { p_order: o.id, p_accept: false, p_minutes: null, p_reason: t(`kitchen.reasons.${r}`) })} />
              ))}
            </Row>
            <Button title={t('common.cancel')} variant="ghost" onPress={() => setRejecting(false)} />
          </View>
        ) : (
          <View className="gap-2">
            <Text className={`text-sm font-bold text-navy ${textStart}`}>{t('kitchen.readyIn')}</Text>
            <Row className="flex-wrap gap-2">
              {PREP_MINUTES.map((m) => <Chip key={m} label={`${m} ${t('kitchen.min')}`} active={minutes === m} onPress={() => setMinutes(m)} />)}
            </Row>
            <View className={`${row} gap-2`}>
              <View className="flex-1"><Button title={`✅ ${t('kitchen.accept')}`} loading={busy} onPress={() => run('restaurant_answer', { p_order: o.id, p_accept: true, p_minutes: minutes, p_reason: null })} /></View>
              <View className="flex-1"><Button title={`✖ ${t('kitchen.reject')}`} variant="outline" disabled={busy} onPress={() => setRejecting(true)} /></View>
            </View>
          </View>
        )
      ) : null}

      {o.restaurant_status === 'ACCEPTED' && (o.status === 'PENDING' || o.status === 'ASSIGNED') ? (
        <Button title={`🛍️ ${t('kitchen.markReady')}`} loading={busy} onPress={() => run('restaurant_mark_ready', { p_order: o.id })} />
      ) : null}
      {error ? <Text className="text-sm font-semibold text-danger">{error}</Text> : null}
      <CaptainContact order={o} />
    </Card>
  );
}
