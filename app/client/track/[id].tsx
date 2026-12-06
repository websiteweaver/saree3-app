import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Linking, Pressable, ScrollView, Share, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppMap, type MapMarker, type MapPolyline } from '@/components/AppMap';
import { CancelSheet } from '@/components/CancelSheet';
import { OrderChat } from '@/components/OrderChat';
import { PaymentBadge } from '@/components/PaymentPicker';
import { PriceBreakdown } from '@/components/PriceBreakdown';
import { RateOrder } from '@/components/RateOrder';
import { ScreenLoader } from '@/components/ScreenLoader';
import { SubstitutionsForClient } from '@/components/Substitutions';
import { SupportFab } from '@/components/SupportFab';
import { Button, Card, Row, StatusPill, useAndroidBottomInset } from '@/components/ui';
import { formatTime } from '@/lib/format';
import { haversineKm, toLatLng } from '@/lib/geo';
import { openOmtApp, openWhatsApp, openWhishApp } from '@/lib/deeplinks';
import { prettyPhone } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import { useLiveOrder } from '@/hooks/useLiveOrder';
import { useAuth } from '@/providers/AuthProvider';
import { useI18n } from '@/providers/LanguageProvider';
import type { Order } from '@/types/db';
import { SignInGate } from '@/components/SignInGate';

/** The five stages the customer sees, like a food-delivery live tracker. */
const STAGES = ['confirmed', 'preparing', 'pickedUp', 'onTheWay', 'delivered'] as const;
type Stage = (typeof STAGES)[number];

const mmss = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
    : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const clock = (d: Date, lang: string) => d.toLocaleTimeString(lang === 'ar' ? 'ar-LB' : lang === 'fr' ? 'fr-FR' : 'en-US', { hour: 'numeric', minute: '2-digit' });

function TrackOrder() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, lang } = useI18n();
  const { session, settings } = useAuth();
  const { order, setOrder, driver, driverProfile, trail } = useLiveOrder(id);
  const [cancelling, setCancelling] = useState(false);
  const navBar = useAndroidBottomInset();
  const [now, setNow] = useState(Date.now());
  const [mapKey, setMapKey] = useState(0);
  useEffect(() => {
    const h = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(h);
  }, []);

  const pickup = order ? { latitude: Number(order.pickup_lat), longitude: Number(order.pickup_lng) } : null;
  const dropoff = order ? { latitude: Number(order.dropoff_lat), longitude: Number(order.dropoff_lng) } : null;
  const driverPos = toLatLng(driver?.current_lat, driver?.current_lng);
  const active = order?.status === 'ASSIGNED' || order?.status === 'PICKED_UP';

  const markers: MapMarker[] = useMemo(() => {
    const m: MapMarker[] = [];
    if (pickup) m.push({ id: 'pickup', coordinate: pickup, kind: 'pickup', title: t('client.whereFrom') });
    if (dropoff) m.push({ id: 'dropoff', coordinate: dropoff, kind: 'dropoff', title: t('client.whereTo') });
    if (driverPos && active) m.push({ id: 'driver', coordinate: driverPos, kind: 'driver', title: driverProfile?.full_name });
    return m;
  }, [pickup?.latitude, dropoff?.latitude, driverPos?.latitude, driverPos?.longitude, active]);

  const polylines: MapPolyline[] = useMemo(() => {
    const lines: MapPolyline[] = [];
    if (pickup && dropoff) lines.push({ id: 'route', coordinates: [pickup, dropoff], color: '#161616', width: 3, dashed: true });
    if (trail.length > 1) lines.push({ id: 'trail', coordinates: trail, color: '#F86205', width: 5 });
    if (driverPos && active) {
      const target = order?.status === 'ASSIGNED' ? pickup : dropoff;
      if (target) lines.push({ id: 'to-target', coordinates: [driverPos, target], color: '#F86205', width: 3, dashed: true });
    }
    return lines;
  }, [trail, driverPos?.latitude, driverPos?.longitude, order?.status]);

  if (!order) {
    return (
      <ScreenLoader
        onRetry={async () => {
          const { data } = await supabase.from('orders').select('*').eq('id', id).maybeSingle();
          if (data) setOrder(data as Order);
        }}
        onBack={() => router.replace('/client/orders')}
      />
    );
  }

  const isRide = order.service_type === 'URGENT';
  const headline = {
    SCHEDULED: t('schedule.waitingHeadline'),
    PENDING: isRide ? t('ride.searching') : t('client.track.searching'),
    ASSIGNED: order.arrived_at ? t(isRide ? 'ride.arrived' : 'client.track.arrived') : t(isRide ? 'ride.assigned' : 'client.track.assigned'),
    PICKED_UP: isRide ? t('ride.onboard') : t('client.track.pickedUp'),
    COMPLETED: isRide ? t('ride.completed') : t('client.track.completed'),
    CANCELLED: t('client.track.cancelled'),
  }[order.status];

  const isFood = !!order.restaurant_id;
  const place = order.store_name || t('track2.pickup');
  const captain = (driverProfile?.full_name ?? '').split(' ')[0] || t('track2.captain');
  const pickedRecently = order.picked_up_at ? now - new Date(order.picked_up_at).getTime() < 90_000 : false;
  const stage: Stage = order.status === 'COMPLETED' ? 'delivered'
    : order.status === 'PICKED_UP' ? (pickedRecently ? 'pickedUp' : 'onTheWay')
    : order.status === 'ASSIGNED' || (isFood && (order.restaurant_status === 'ACCEPTED' || order.restaurant_status === 'READY')) ? 'preparing'
    : 'confirmed';
  const stageIndex = STAGES.indexOf(stage);
  const tracking = order.status !== 'CANCELLED' && order.status !== 'SCHEDULED';

  // When each stage started (for the timeline and the "Live" timer).
  const startedAt: Record<Stage, string | null> = {
    confirmed: order.created_at,
    preparing: (isFood ? order.restaurant_answered_at : null) ?? order.assigned_at,
    pickedUp: order.picked_up_at,
    onTheWay: order.picked_up_at,
    delivered: order.completed_at,
  };
  const liveSince = new Date(startedAt[stage] ?? order.created_at).getTime();

  // A simple ETA: the captain's distance to where he is going at city speed, plus the rest of the trip.
  const kmh = isRide ? 30 : 25;
  const trip = Number(order.distance_km ?? (pickup && dropoff ? haversineKm(pickup, dropoff) * 1.3 : 3));
  const toTarget = driverPos && active ? haversineKm(driverPos, (order.status === 'ASSIGNED' ? pickup : dropoff)!) * 1.3 : null;
  const prepLeft = isFood && order.restaurant_status === 'ACCEPTED' && order.restaurant_answered_at
    ? Math.max(0, (order.prep_minutes ?? 15) - (now - new Date(order.restaurant_answered_at).getTime()) / 60000) : 0;
  const etaMin = order.status === 'PICKED_UP' ? Math.max(1, Math.ceil(((toTarget ?? trip) / kmh) * 60))
    : order.status === 'ASSIGNED' ? Math.max(1, Math.ceil(Math.max(prepLeft, ((toTarget ?? 1.5) / kmh) * 60) + 2 + (trip / kmh) * 60))
    : order.status === 'PENDING' ? Math.ceil(8 + prepLeft + (trip / kmh) * 60) : null;
  const arriving = etaMin != null ? clock(new Date(now + etaMin * 60000), lang) : null;

  const title = order.status === 'SCHEDULED' || order.status === 'CANCELLED' ? headline
    : order.status === 'ASSIGNED' && order.arrived_at ? headline
    : isRide ? headline : t(`track2.title.${stage}`);
  const subtitle = order.status === 'CANCELLED' || order.status === 'SCHEDULED' ? null
    : stage === 'delivered' ? t('track2.sub.delivered')
    : order.status === 'PICKED_UP' && toTarget != null ? t('track2.sub.away', { name: captain, km: toTarget.toFixed(1) })
    : order.status === 'PICKED_UP' ? t('track2.sub.hasIt', { name: captain })
    : order.status === 'ASSIGNED' ? (order.arrived_at ? t('track2.sub.atPlace', { name: captain, place }) : t('track2.sub.heading', { name: captain, place }))
    : isFood && order.restaurant_status === 'WAITING' ? t('track2.sub.sending', { place })
    : isFood && order.restaurant_status === 'ACCEPTED' ? t('track2.sub.preparing', { place, m: String(Math.ceil(prepLeft)) })
    : t('track2.sub.finding');

  const refresh = async () => {
    const { data } = await supabase.from('orders').select('*').eq('id', order.id).single();
    if (data) setOrder(data as Order);
  };

  const canCancel = order.status === 'SCHEDULED' || order.status === 'PENDING' || order.status === 'ASSIGNED';


  return (
    <View className="flex-1 bg-cream">
      <AppMap
        key={mapKey}
        className="h-[52%]"
        markers={markers}
        polylines={polylines}
        fitTo={[pickup!, dropoff!, ...(driverPos && active ? [driverPos] : [])]}
      />
      <SafeAreaView edges={['top']} className="absolute left-0 right-0 top-0">
        <Row className="mt-2 items-center justify-between px-4">
          <Pressable accessibilityLabel={t('common.back')} onPress={() => router.replace('/client/orders')}
            className="h-11 w-11 items-center justify-center rounded-full bg-white shadow">
            <Text className="text-lg font-black text-navy">{lang === 'ar' ? '→' : '←'}</Text>
          </Pressable>
          <View className="rounded-full bg-white px-5 py-2.5 shadow">
            <Text className="font-black text-navy">{t('track2.order', { ref: order.id.slice(0, 6).toUpperCase() })}</Text>
          </View>
          <Pressable accessibilityLabel={t('track2.recenter')} onPress={() => setMapKey((k) => k + 1)}
            className="h-11 w-11 items-center justify-center rounded-full bg-white shadow">
            <Text className="text-lg text-navy">◎</Text>
          </Pressable>
        </Row>
      </SafeAreaView>

      <ScrollView className="-mt-6 flex-1 rounded-t-[28px] bg-cream" contentContainerClassName="p-4 gap-4"
        contentContainerStyle={{ paddingBottom: 112 + navBar }}
      >
        <View className="-mt-1 mb-1 items-center"><View className="h-1.5 w-12 rounded-full bg-navy/15" /></View>
        <Card>
          <Row className="items-start justify-between gap-3">
            <View className="flex-1">
              {tracking && stage !== 'delivered' ? (
                <Row className="mb-2 self-start rounded-full bg-success/10 px-2.5 py-1 gap-1.5">
                  <View className="h-2 w-2 rounded-full bg-success" />
                  <Text className="text-xs font-bold text-success">{t('track2.live')} · {mmss(now - liveSince)}</Text>
                </Row>
              ) : null}
              <Text className="text-2xl font-black leading-8 text-navy">{title}</Text>
              {subtitle ? <Text className="mt-1 text-sm text-gray-500">{subtitle}</Text> : null}
            </View>
            {etaMin != null && tracking ? (
              <View className="items-center rounded-2xl border border-navy/10 bg-white px-4 py-2">
                <Text className="text-3xl font-black text-navy">{etaMin}<Text className="text-sm font-semibold text-gray-500"> {t('track2.min')}</Text></Text>
                <Text className="text-xs text-gray-500">{t('track2.arriving', { time: arriving ?? '' })}</Text>
              </View>
            ) : order.status === 'CANCELLED' || order.status === 'COMPLETED' ? (
              <StatusPill label={t(`status.${order.status}`)} tone={order.status === 'COMPLETED' ? 'success' : 'danger'} />
            ) : null}
          </Row>
          {order.scheduled_for && order.status === 'SCHEDULED' ? (
            <Text className="mt-2 text-base font-bold text-navy">
              🕒 {t('schedule.bookedFor', { when: formatTime(order.scheduled_for, lang) })}
            </Text>
          ) : null}
          {order.restaurant_status === 'REJECTED' ? (
            <Text className="mt-2 text-base font-bold text-danger">
              ✖ {t('kitchen.customer.rejected')}{order.cancel_note ? ` — ${order.cancel_note}` : ''}
            </Text>
          ) : null}
          {tracking ? (
            <View className="mt-4">
              <Row className="gap-1.5">
                {STAGES.map((st, i) => (
                  <View key={st} className="h-1.5 flex-1 overflow-hidden rounded-full bg-navy/10">
                    <View className={`h-full rounded-full bg-brand ${i < stageIndex || stage === 'delivered' ? 'w-full' : i === stageIndex ? 'w-1/2' : 'w-0'}`} />
                  </View>
                ))}
              </Row>
              <Row className="mt-1.5 gap-1.5">
                {STAGES.map((st, i) => (
                  <Text key={st} numberOfLines={1} className={`flex-1 text-center text-[10px] ${i === stageIndex ? 'font-black text-navy' : i < stageIndex ? 'text-navy' : 'text-gray-400'}`}>
                    {t(`track2.stage.${st}${st === 'preparing' && !isFood ? 'Captain' : ''}`)}
                  </Text>
                ))}
              </Row>
            </View>
          ) : null}
        </Card>

        {/* While the kitchen hasn't answered, the subtitle already says "sending to <place>": no captain search yet. */}
        {order.status === 'PENDING' && !(isFood && order.restaurant_status === 'WAITING') ? (
          <Card>
            <Row className="gap-3">
              <Text className="text-xl">🛵</Text>
              <Text className="flex-1 font-bold text-navy">{isRide ? t('ride.searching') : t('track2.finding')}</Text>
            </Row>
          </Card>
        ) : null}

        {stage === 'delivered' ? (
          <Card>
            <View className="items-center py-2">
              <View className="h-14 w-14 items-center justify-center rounded-full bg-success"><Text className="text-2xl text-white">✓</Text></View>
              <Text className="mt-2 text-lg font-black text-navy">{t('track2.arrived')}</Text>
            </View>
          </Card>
        ) : null}

        {driverProfile && (active || order.status === 'COMPLETED') ? (
          <Card>
            <Row className="items-center gap-3">
              <View className="h-12 w-12 items-center justify-center rounded-full bg-brand/15">
                <Text className="text-lg font-black text-brand">{captain.slice(0, 1)}</Text>
              </View>
              <View className="flex-1">
                <Text className="text-lg font-bold text-navy">{driverProfile.full_name}</Text>
                <Text className="text-sm text-gray-500">
                  {driver?.rating_avg ? `⭐ ${Number(driver.rating_avg).toFixed(1)} · ` : ''}{t('client.track.yourDriver')}
                </Text>
              </View>
            </Row>
            {driver?.plate_number || driver?.vehicle_type ? (
              <Row className="mt-3 items-center justify-between rounded-xl bg-navy/5 px-3 py-2.5">
                <Text className="text-sm text-navy">{['car', 'van'].includes(String(driver?.vehicle_type ?? '').toLowerCase()) ? `🚗 ${t('track2.car')}` : `🏍️ ${t('track2.motorbike')}`}</Text>
                {driver?.plate_number ? (
                  <View className="rounded-md bg-navy px-2.5 py-1"><Text className="text-xs font-black tracking-wider text-white">{driver.plate_number}</Text></View>
                ) : null}
              </Row>
            ) : null}
          </Card>
        ) : null}

        {tracking ? (
          <Card>
            <Text className="mb-3 text-base font-black text-navy">{t('track2.status')}</Text>
            {STAGES.map((st, i) => {
              const done = i < stageIndex || stage === 'delivered';
              const current = i === stageIndex && stage !== 'delivered';
              const at = startedAt[st];
              return (
                <Row key={st} className="items-start gap-3">
                  <View className="items-center">
                    <View className={`h-4 w-4 rounded-full ${done ? 'bg-success' : current ? 'border-[3px] border-success bg-white' : 'border-2 border-navy/15 bg-white'}`} />
                    {i < STAGES.length - 1 ? <View className={`h-7 w-0.5 ${done ? 'bg-success' : 'bg-navy/10'}`} /> : null}
                  </View>
                  <Text className={`flex-1 text-sm ${current ? 'font-black text-navy' : done ? 'text-navy' : 'text-gray-400'}`}>
                    {t(`track2.step.${st}${st === 'preparing' && !isFood ? 'Captain' : ''}`)}
                  </Text>
                  {current ? (
                    <View className="rounded-md bg-success/10 px-2 py-0.5"><Text className="text-xs font-bold text-success">{mmss(now - liveSince)}</Text></View>
                  ) : done && at ? (
                    <Text className="text-xs text-gray-400">{clock(new Date(at), lang)}</Text>
                  ) : null}
                </Row>
              );
            })}
          </Card>
        ) : null}

        <Card>
          <Row className="items-start gap-3">
            <Text className="text-lg">🏪</Text>
            <View className="flex-1">
              <Text className="text-xs text-gray-400">{t('track2.from')}</Text>
              <Text className="font-bold text-navy">{order.store_name || order.pickup_address}</Text>
              {order.store_name ? <Text className="text-xs text-gray-500">{order.pickup_address}</Text> : null}
            </View>
          </Row>
          <View className="my-1 ms-3 h-4 border-s-2 border-dotted border-navy/20" />
          <Row className="items-start gap-3">
            <Text className="text-lg">📍</Text>
            <View className="flex-1">
              <Text className="text-xs text-gray-400">{t('track2.to')}</Text>
              <Text className="font-bold text-navy">{order.recipient_name || t('track2.home')}</Text>
              <Text className="text-xs text-gray-500">{order.dropoff_address}</Text>
            </View>
          </Row>
          {order.distance_km ? (
            <Text className="mt-3 text-xs font-semibold text-gray-500">↗ {t('track2.ride', { km: Number(order.distance_km).toFixed(1), m: String(Math.max(1, Math.round((Number(order.distance_km) / kmh) * 60))) })}</Text>
          ) : null}
        </Card>

        {order.cart_items?.length ? (
          <Card>
            <Text className="mb-2 text-base font-black text-navy">{t('track2.yourOrder')}</Text>
            {order.cart_items.map((it) => (
              <Row key={it.id} className="justify-between py-1">
                <Text className="flex-1 text-sm text-navy"><Text className="font-bold text-brand">{it.qty}×</Text> {it.name}</Text>
              </Row>
            ))}
          </Card>
        ) : null}

        {order.service_type === 'STORE_ORDER' && order.status !== 'PENDING' ? <SubstitutionsForClient order={order} /> : null}

        {settings?.tracking_base_url && order.status !== 'CANCELLED' && order.status !== 'COMPLETED' ? (
          <Button
            title={`📍 ${t('client.track.shareLink')}`}
            variant="outline"
            onPress={async () => {
              const url = `${settings.tracking_base_url}?t=${order.tracking_token}`;
              try {
                await Share.share({ message: `${t('client.track.shareMessage')} ${url}`, url });
              } catch {
                Linking.openURL(url);
              }
            }}
          />
        ) : null}

        {order.status !== 'PENDING' && order.status !== 'CANCELLED' ? (
          <OrderChat orderId={order.id} mode="client" active={active} />
        ) : null}

        {order.status === 'COMPLETED' && order.rating == null ? (
          <Card>
            <RateOrder order={order} onDone={setOrder} />
          </Card>
        ) : order.status === 'COMPLETED' ? (
          <Card>
            <Text className="text-center text-lg font-bold text-navy">{t('client.rate.thanks')} {'⭐'.repeat(order.rating ?? 0)}</Text>
          </Card>
        ) : null}

        <PriceBreakdown
          ride={isRide}
          itemAmount={Number(order.item_price_amount)}
          itemCurrency={order.item_currency}
          itemPriceLbp={order.item_price_lbp}
          deliveryFee={order.delivery_fee_lbp ?? 0}
          discount={order.discount_lbp}
          discountReason={order.discount_reason}
          tip={order.tip_lbp}
          total={order.total_lbp}
          distanceKm={order.distance_km}
          usdRate={settings?.usd_rate_lbp}
        />

        <Card>
          <Row className="justify-between">
            <Row className="gap-2">
              <PaymentBadge method={order.payment_method} />
              <Text className="font-bold text-navy">{t(`client.payments.${order.payment_method}`)}</Text>
            </Row>
            {order.payment_method !== 'CASH' ? (
              <StatusPill
                label={t(`client.paymentStatus.${order.payment_status}`)}
                tone={order.payment_status === 'PAID' ? 'success' : order.payment_status === 'REJECTED' ? 'danger' : 'muted'}
              />
            ) : null}
          </Row>
          {order.payment_method !== 'CASH' && order.payer_wallet_phone ? (
            <Text className="mt-2 text-sm leading-5 text-gray-500">
              {t('client.payerPhoneHint', {
                wallet: order.payment_method === 'WHISH' ? 'Whish Money' : 'OMT Pay',
                business: (order.payment_method === 'WHISH' ? settings?.whish_number : settings?.omt_number) ?? '81865658',
              })}{' '}
              ({prettyPhone(order.payer_wallet_phone)})
            </Text>
          ) : null}
          {order.payment_method !== 'CASH' && order.payment_status !== 'PAID' && order.payment_status !== 'REJECTED' && order.status !== 'CANCELLED' ? (
            order.payment_method === 'WHISH' ? (
              <Button className="mt-3" title={t('client.openWhish')} onPress={() => openWhishApp()} />
            ) : (
              <Button className="mt-3" title={t('client.openOmt')} onPress={() => openOmtApp()} />
            )
          ) : null}
        </Card>

        {order.status === 'CANCELLED' && order.cancel_reason ? (
          <Card>
            <Text className="text-sm text-gray-500">
              {t('cancel.wasCancelled', { reason: t(`cancel.reasons.${order.cancel_reason}`) })}
            </Text>
          </Card>
        ) : null}

        {canCancel || order.status === 'PICKED_UP' ? (
          <Button
            title={canCancel ? t('client.track.cancelOrder') : t('client.track.problem')}
            variant="ghost"
            onPress={() => setCancelling(true)}
          />
        ) : null}
      </ScrollView>
      <CancelSheet
        visible={cancelling}
        orderId={order.id}
        afterPickup={!canCancel}
        onClose={() => setCancelling(false)}
        onCancelled={() => {
          setCancelling(false);
          refresh();
        }}
        onSupport={() => {
          setCancelling(false);
          openWhatsApp(settings?.human_support_whatsapp ?? '96181865658', `#${order.id.slice(0, 8)}`);
        }}
      />
      <SupportFab aboveNavBar context={`#${order.id.slice(0, 8)}`} />
    </View>
  );
}

export default function TrackOrderScreen() {
  return (
    <SignInGate>
      <TrackOrder />
    </SignInGate>
  );
}
