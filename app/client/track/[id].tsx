import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppMap, type MapMarker, type MapPolyline } from '@/components/AppMap';
import { CancelSheet } from '@/components/CancelSheet';
import { OrderChat } from '@/components/OrderChat';
import { PaymentBadge } from '@/components/PaymentPicker';
import { PriceBreakdown } from '@/components/PriceBreakdown';
import { RateOrder } from '@/components/RateOrder';
import { SupportFab } from '@/components/SupportFab';
import { Button, Card, Row, StatusPill, useAndroidBottomInset } from '@/components/ui';
import { formatTime } from '@/lib/format';
import { toLatLng } from '@/lib/geo';
import { openWhatsApp } from '@/lib/deeplinks';
import { supabase } from '@/lib/supabase';
import { useLiveOrder } from '@/hooks/useLiveOrder';
import { useAuth } from '@/providers/AuthProvider';
import { useI18n } from '@/providers/LanguageProvider';
import type { Order } from '@/types/db';

const STEPS = ['PENDING', 'ASSIGNED', 'PICKED_UP', 'COMPLETED'] as const;

export default function TrackOrder() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, lang } = useI18n();
  const { session, settings } = useAuth();
  const { order, setOrder, driver, driverProfile, trail } = useLiveOrder(id);
  const [cancelling, setCancelling] = useState(false);
  const navBar = useAndroidBottomInset();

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

  if (!order) return <View className="flex-1 bg-cream" />;

  const isRide = order.service_type === 'URGENT';
  const headline = {
    SCHEDULED: t('schedule.waitingHeadline'),
    PENDING: isRide ? t('ride.searching') : t('client.track.searching'),
    ASSIGNED: order.arrived_at ? t(isRide ? 'ride.arrived' : 'client.track.arrived') : t(isRide ? 'ride.assigned' : 'client.track.assigned'),
    PICKED_UP: isRide ? t('ride.onboard') : t('client.track.pickedUp'),
    COMPLETED: isRide ? t('ride.completed') : t('client.track.completed'),
    CANCELLED: t('client.track.cancelled'),
  }[order.status];

  const stepIndex = STEPS.indexOf(order.status as (typeof STEPS)[number]);

  const refresh = async () => {
    const { data } = await supabase.from('orders').select('*').eq('id', order.id).single();
    if (data) setOrder(data as Order);
  };

  const canCancel = order.status === 'SCHEDULED' || order.status === 'PENDING' || order.status === 'ASSIGNED';


  return (
    <View className="flex-1 bg-cream">
      <AppMap
        className="h-[45%]"
        markers={markers}
        polylines={polylines}
        fitTo={[pickup!, dropoff!, ...(driverPos && active ? [driverPos] : [])]}
      />
      <SafeAreaView edges={['top']} className="absolute left-4 top-0">
        <Pressable onPress={() => router.replace('/client/orders')} className="mt-2 rounded-full bg-white px-4 py-2 shadow">
          <Text className="font-bold text-navy">{t('common.back')}</Text>
        </Pressable>
      </SafeAreaView>

      <ScrollView className="-mt-6 flex-1 rounded-t-[28px] bg-cream" contentContainerClassName="p-4 gap-4"
        contentContainerStyle={{ paddingBottom: 112 + navBar }}
      >
        <Card>
          <Row className="justify-between">
            <Text className="flex-1 text-xl font-black text-navy">{headline}</Text>
            <StatusPill label={t(`status.${order.status}`)} tone={order.status === 'COMPLETED' ? 'success' : order.status === 'CANCELLED' ? 'danger' : 'brand'} />
          </Row>
          {order.scheduled_for && order.status === 'SCHEDULED' ? (
            <Text className="mt-2 text-base font-bold text-navy">
              🕒 {t('schedule.bookedFor', { when: formatTime(order.scheduled_for, lang) })}
            </Text>
          ) : null}
          {order.status !== 'CANCELLED' && order.status !== 'SCHEDULED' ? (
            <Row className="mt-4 gap-1.5">
              {STEPS.map((s, i) => (
                <View key={s} className={`h-1.5 flex-1 rounded-full ${i <= stepIndex ? 'bg-brand' : 'bg-navy/10'}`} />
              ))}
            </Row>
          ) : null}
        </Card>

        {driverProfile && (active || order.status === 'COMPLETED') ? (
          <Card>
            <Text className="text-xs font-semibold text-gray-400">{t('client.track.yourDriver')}</Text>
            <Row className="mt-1 justify-between">
              <View className="flex-1">
                <Text className="text-lg font-bold text-navy">{driverProfile.full_name}</Text>
                <Text className="text-sm text-gray-500">
                  🏍️ {driver?.plate_number ?? ''} {driver?.rating_avg ? ` · ⭐ ${Number(driver.rating_avg).toFixed(1)}` : ''}
                </Text>
              </View>
            </Row>
          </Card>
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
              ({order.payer_wallet_phone})
            </Text>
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
