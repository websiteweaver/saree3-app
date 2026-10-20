import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppMap, type MapMarker } from '@/components/AppMap';
import { OrderChat } from '@/components/OrderChat';
import { OrderMoney } from '@/components/OrderMoney';
import { PendingSync } from '@/components/PendingSync';
import { SlideToConfirm } from '@/components/SlideToConfirm';
import { Button, Card, Row, StatusPill, useAndroidBottomInset } from '@/components/ui';
import { openGoogleMaps, openWaze } from '@/lib/deeplinks';
import { formatLbp } from '@/lib/format';
import { toLatLng } from '@/lib/geo';
import { startDriverTracking } from '@/lib/location-task';
import { flush, queueAdvance } from '@/lib/offline-queue';
import { rpcErrorKey, supabase } from '@/lib/supabase';
import { captureProof, uploadMedia, type PickedMedia } from '@/lib/uploads';
import { useAuth } from '@/providers/AuthProvider';
import { useI18n } from '@/providers/LanguageProvider';
import type { Order, OrderPeople } from '@/types/db';

export default function DriverJob() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, lang } = useI18n();
  const { driver, settings } = useAuth();
  const [order, setOrder] = useState<Order | null>(null);
  const [people, setPeople] = useState<OrderPeople | null>(null);
  const [proof, setProof] = useState<PickedMedia | null>(null);
  const navBar = useAndroidBottomInset();

  useEffect(() => {
    if (!id) return;
    supabase.from('orders').select('*').eq('id', id).single().then(({ data }) => setOrder(data as Order));
    // First names only — drivers never receive phone numbers.
    supabase.rpc('order_people', { p_order_id: id }).maybeSingle().then(({ data }) => setPeople((data as OrderPeople) ?? null));
    const ch = supabase
      .channel(`job:${id}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'orders', filter: `id=eq.${id}` }, (p) => setOrder(p.new as Order))
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [id]);

  const pickup = order ? { latitude: Number(order.pickup_lat), longitude: Number(order.pickup_lng) } : null;
  const dropoff = order ? { latitude: Number(order.dropoff_lat), longitude: Number(order.dropoff_lng) } : null;
  const me = toLatLng(driver?.current_lat, driver?.current_lng);
  const headingToPickup = order?.status === 'ASSIGNED';
  const target = headingToPickup ? pickup : dropoff;

  const markers = useMemo<MapMarker[]>(() => {
    const m: MapMarker[] = [];
    if (pickup) m.push({ id: 'p', coordinate: pickup, kind: 'pickup' });
    if (dropoff) m.push({ id: 'd', coordinate: dropoff, kind: 'dropoff' });
    if (me) m.push({ id: 'me', coordinate: me, kind: 'driver' });
    return m;
  }, [pickup?.latitude, dropoff?.latitude, me?.latitude, me?.longitude]);

  if (!order || !pickup || !dropoff || !target) return <View className="flex-1 bg-cream" />;

  const isRide = order.service_type === 'URGENT';
  // Rides carry a person, not a parcel: no photos.
  const needsProof = !!settings?.require_proof_of_delivery && !isRide;

  const step: { key: 'ARRIVED' | 'PICKED_UP' | 'COMPLETED'; label: string; tone: 'brand' | 'navy' | 'success' } | null =
    order.status === 'ASSIGNED' && !order.arrived_at
      ? { key: 'ARRIVED', label: t('driver.slideArrived'), tone: 'navy' }
      : order.status === 'ASSIGNED'
        ? { key: 'PICKED_UP', label: t(isRide ? 'ride.slidePickedUp' : 'driver.slidePickedUp'), tone: 'brand' }
        : order.status === 'PICKED_UP'
          ? { key: 'COMPLETED', label: t(isRide ? 'ride.slideComplete' : 'driver.slideComplete'), tone: 'success' }
          : null;

  const proofStep = step?.key === 'PICKED_UP' || step?.key === 'COMPLETED';

  const finish = async () => {
    setProof(null);
    if (step?.key === 'COMPLETED') {
      await startDriverTracking('idle');
      Alert.alert('🎉', t(isRide ? 'ride.jobDone' : 'driver.jobDone'));
      router.replace('/driver');
    }
  };

  const advance = async () => {
    if (!step) return;
    const needed = proofStep && proof && !isRide ? proof : null;
    try {
      let proofPath: string | null = null;
      if (needed) {
        proofPath = await uploadMedia('proofs', order.id, step.key === 'PICKED_UP' ? 'pickup' : 'dropoff', needed);
      }
      const { data, error } = await supabase
        .rpc('advance_order', { p_order_id: order.id, p_step: step.key, p_proof_path: proofPath })
        .single();
      if (error) throw new Error(error.message);
      setOrder(data as Order);
      await finish();
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      const key = rpcErrorKey(message);
      // The server answered and said no — show why, and change nothing.
      if (key !== 'GENERIC') {
        Alert.alert(t(`errors.${key}`));
        return;
      }
      // No answer at all: keep the step on the phone and send it when the
      // signal is back. The captain carries on either way.
      await queueAdvance(order.id, step.key, needed);
      Alert.alert(t('driver.sync.saved'), t('driver.sync.body'));
      await finish();
      flush();
    }
  };

  const cashToCollect = order.payment_method === 'CASH' ? order.total_lbp : 0;

  return (
    <View className="flex-1 bg-cream">
      <AppMap
        className="h-[42%]"
        markers={markers}
        polylines={me ? [{ id: 'nav', coordinates: [me, target], color: '#F86205', width: 4, dashed: true }] : []}
        fitTo={[target, ...(me ? [me] : [])]}
      />
      <SafeAreaView edges={['top']} className="absolute left-4 top-0">
        <Pressable onPress={() => router.replace('/driver')} className="mt-2 rounded-full bg-white px-4 py-2 shadow">
          <Text className="font-bold text-navy">{t('common.back')}</Text>
        </Pressable>
      </SafeAreaView>

      <ScrollView className="-mt-6 flex-1 rounded-t-[28px] bg-cream" contentContainerClassName="p-4 gap-3"
        contentContainerStyle={{ paddingBottom: 40 + navBar }}
      >
        <PendingSync />
        <Card>
          <Row className="justify-between">
            <Text className="text-lg font-black text-navy">
              {headingToPickup ? `🟠 ${t(isRide ? 'ride.goingToPickup' : 'driver.goingToPickup')}` : `🔵 ${t(isRide ? 'ride.goingToDropoff' : 'driver.goingToDropoff')}`}
            </Text>
            <StatusPill label={t(`status.${order.status}`)} tone="brand" />
          </Row>
          <Text className="mt-2 text-base text-navy">{headingToPickup ? order.pickup_address : order.dropoff_address}</Text>
          <Row className="mt-3 gap-2">
            <Button title={`🧭 ${t('driver.navigate')}`} variant="navy" className="flex-1" onPress={() => openGoogleMaps(target)} />
            <Button title={t('driver.waze')} variant="outline" className="flex-1" onPress={() => openWaze(target)} />
          </Row>
        </Card>

        <Card className="gap-1">
          {order.store_name ? <Text className="font-bold text-navy">🛍️ {order.store_name}</Text> : null}
          <OrderMoney order={order} />
          {order.package_notes && order.package_notes !== '🏍️' ? <Text className="text-navy">📝 {order.package_notes}</Text> : null}
          {order.service_type === 'STORE_ORDER' && order.item_price_lbp > 0 ? (
            <Text className="font-bold text-danger">{t('driver.payStore')}: {formatLbp(order.item_price_lbp, lang)}</Text>
          ) : null}
          <Text className="font-bold text-navy">
            {cashToCollect > 0 ? `💵 ${t('driver.collect')}: ${formatLbp(cashToCollect, lang)}` : `✅ ${t(`client.payments.${order.payment_method}`)}`}
          </Text>
          <Text className="text-success">{t('driver.payout')}: {formatLbp(order.driver_payout_lbp, lang)}</Text>
        </Card>

        <Card>
          <Text className="text-xs font-semibold text-gray-400">
            {isRide ? t('ride.passenger') : !headingToPickup && order.recipient_name ? t('driver.recipient') : people?.shop_name ? '🏪' : t('driver.customer')}
          </Text>
          <Text className="mt-1 text-lg font-bold text-navy">
            {!headingToPickup && order.recipient_name ? order.recipient_name : people?.shop_name ?? people?.client_name ?? '—'}
          </Text>
        </Card>

        <OrderChat orderId={order.id} mode="driver" active={order.status === 'ASSIGNED' || order.status === 'PICKED_UP'} />

        {proofStep && needsProof ? (
          <Card>
            <Text className="mb-2 font-bold text-navy">
              📸 {step?.key === 'PICKED_UP' ? t('driver.proofPickup') : t('driver.proofDropoff')}
            </Text>
            {proof ? (
              <Text className="font-semibold text-success">{t('driver.proofTaken')}</Text>
            ) : (
              <Row className="gap-2">
                <Button title={`📷 ${t('driver.takePhoto')}`} variant="outline" className="flex-1" onPress={async () => setProof(await captureProof('photo'))} />
                <Button title={`🎥 ${t('driver.takeVideo')}`} variant="outline" className="flex-1" onPress={async () => setProof(await captureProof('video'))} />
              </Row>
            )}
          </Card>
        ) : null}

        {step ? <SlideToConfirm label={step.label} tone={step.tone} onConfirm={advance} disabled={proofStep && needsProof && !proof} /> : null}
      </ScrollView>
    </View>
  );
}
