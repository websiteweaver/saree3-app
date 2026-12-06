import { router, useLocalSearchParams } from 'expo-router';
import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { useEffect, useMemo, useState } from 'react';
import { Image, Linking, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppMap, type MapMarker } from '@/components/AppMap';
import { OrderChat } from '@/components/OrderChat';
import { OrderMoney } from '@/components/OrderMoney';
import { PendingSync } from '@/components/PendingSync';
import { ScreenLoader } from '@/components/ScreenLoader';
import { SlideToConfirm } from '@/components/SlideToConfirm';
import { SubstitutionsForDriver } from '@/components/Substitutions';
import { Button, Card, Field, Row, StatusPill, useAndroidBottomInset } from '@/components/ui';
import { notify } from '@/lib/alert';
import { openGoogleMaps, openWaze } from '@/lib/deeplinks';
import { formatLbp } from '@/lib/format';
import { toLatLng } from '@/lib/geo';
import { startDriverTracking } from '@/lib/location-task';
import { flush, isNetworkish, queueAdvance } from '@/lib/offline-queue';
import { rpcErrorKey, supabase } from '@/lib/supabase';
import { captureProof, pickProofFromGallery, recoverPendingProof, signedUrl, uploadMedia, type PickedMedia } from '@/lib/uploads';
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
  // The customer's photo of the entrance and voice note (migration 091), as short-lived links.
  const [hintPhotoUrl, setHintPhotoUrl] = useState<string | null>(null);
  const [hintVoiceUrl, setHintVoiceUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    if (order?.dropoff_hint_photo) signedUrl('address-hints', order.dropoff_hint_photo).then((u) => live && setHintPhotoUrl(u));
    if (order?.dropoff_hint_voice) signedUrl('address-hints', order.dropoff_hint_voice).then((u) => live && setHintVoiceUrl(u));
    return () => { live = false; };
  }, [order?.dropoff_hint_photo, order?.dropoff_hint_voice]);
  const playHint = async () => {
    if (!hintVoiceUrl) return;
    try {
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
      createAudioPlayer({ uri: hintVoiceUrl }).play();
    } catch {}
  };
  const navBar = useAndroidBottomInset();

  // The phone closed the app while the camera was open: pick the photo back up.
  useEffect(() => {
    recoverPendingProof().then((m) => m && setProof(m));
  }, []);

  const takeProof = async (kind: 'photo' | 'video') => {
    const r = await captureProof(kind);
    if (!r) return;
    if ('media' in r) {
      setProof(r.media);
      return;
    }
    if (r.error === 'DENIED') {
      notify(t('driver.proofDenied'), t('driver.proofDeniedBody'), [
        { text: t('common.cancel'), style: 'cancel' },
        { text: t('driver.openSettings'), onPress: () => Linking.openSettings() },
      ]);
      return;
    }
    notify(t('driver.proofFailed'), '', [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('driver.fromGallery'), onPress: async () => { const m = await pickProofFromGallery(); if (m) setProof(m); } },
    ]);
  };

  // "Buy for me" with a maximum budget: the captain enters the real price paid at the store.
  const [actual, setActual] = useState('');
  const [savingPrice, setSavingPrice] = useState(false);
  const saveActualPrice = async () => {
    if (!order) return;
    const amount = Number(actual.replace(/[^\d.]/g, ''));
    if (!Number.isFinite(amount) || amount <= 0) return;
    setSavingPrice(true);
    const currency = order.item_currency === 'USD' && amount < 10000 ? 'USD' : 'LBP';
    // Above the customer's estimate: allowed, but the captain is told to confirm with them.
    if (order.budget_lbp && amount * (currency === 'USD' ? 89500 : 1) > order.budget_lbp) notify(t('driver.actualPriceOver'));
    const { error } = await supabase.rpc('driver_set_actual_price', { p_order: order.id, p_amount: amount, p_currency: currency });
    setSavingPrice(false);
    if (error) {
      notify(t('errors.GENERIC'));
      return;
    }
    setActual('');
    notify(t('driver.actualPriceSaved'));
    supabase.from('orders').select('*').eq('id', order.id).single().then(({ data }) => data && setOrder(data as Order));
  };

  const [reload, setReload] = useState(0);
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
  }, [id, reload]);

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

  if (!order || !pickup || !dropoff || !target) {
    return <ScreenLoader onRetry={() => setReload((n) => n + 1)} onBack={() => router.replace('/driver')} />;
  }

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
      startDriverTracking('idle').catch(() => {});
      notify('🎉', t(isRide ? 'ride.jobDone' : 'driver.jobDone'));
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
      if (key !== 'GENERIC' || !isNetworkish(message)) {
        notify(t(`errors.${key}`));
        return;
      }
      // No answer at all: keep the step on the phone and send it when the
      // signal is back. The captain carries on to the next step meanwhile.
      await queueAdvance(order.id, step.key, needed);
      const now = new Date().toISOString();
      setOrder((o) =>
        !o ? o
          : step.key === 'ARRIVED' ? { ...o, arrived_at: o.arrived_at ?? now }
          : step.key === 'PICKED_UP' ? { ...o, status: 'PICKED_UP', picked_up_at: now, arrived_at: o.arrived_at ?? now }
          : o,
      );
      notify(t('driver.sync.saved'), t('driver.sync.body'));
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
          {hintPhotoUrl ? <Image source={{ uri: hintPhotoUrl }} style={{ width: '100%', height: 200, borderRadius: 12 }} resizeMode="cover" /> : null}
          {hintVoiceUrl ? (
            <Pressable onPress={playHint} className="self-start rounded-full bg-brand px-4 py-2" accessibilityRole="button">
              <Text className="font-bold text-navy-deep">▶️ {t('hints.play')}</Text>
            </Pressable>
          ) : null}
          {order.service_type === 'STORE_ORDER' && order.item_price_lbp > 0 ? (
            <Text className="font-bold text-danger">{t('driver.payStore')}: {formatLbp(order.item_price_lbp, lang)}</Text>
          ) : null}
          <Text className="font-bold text-navy">
            {cashToCollect > 0 ? `💵 ${t('driver.collect')}: ${formatLbp(cashToCollect, lang)}` : `✅ ${t(`client.payments.${order.payment_method}`)}`}
          </Text>
          <Text className="text-success">{t('driver.payout')}: {formatLbp(order.driver_payout_lbp, lang)}</Text>
        </Card>

        {order.is_budget && order.payment_method === 'CASH' && (order.status === 'ASSIGNED' || order.status === 'PICKED_UP') ? (
          <Card className="gap-2">
            <Text className="text-base font-bold text-navy">🧾 {t('driver.actualPrice')}</Text>
            <Text className="text-xs text-gray-500">{t('driver.actualPriceHint', { max: formatLbp(order.budget_lbp ?? 0, lang) })}</Text>
            <Field value={actual} onChangeText={setActual} keyboardType="decimal-pad" placeholder={order.item_currency === 'USD' ? '$' : 'ل.ل'} className="mb-0" />
            <Button title={t('driver.actualPriceSave')} onPress={saveActualPrice} loading={savingPrice} />
          </Card>
        ) : null}

        <Card>
          <Text className="text-xs font-semibold text-gray-400">
            {isRide ? t('ride.passenger') : !headingToPickup && order.recipient_name ? t('driver.recipient') : people?.shop_name ? '🏪' : t('driver.customer')}
          </Text>
          <Text className="mt-1 text-lg font-bold text-navy">
            {!headingToPickup && order.recipient_name ? order.recipient_name : people?.shop_name ?? people?.client_name ?? '—'}
          </Text>
        </Card>

        <SubstitutionsForDriver order={order} />

        <OrderChat orderId={order.id} mode="driver" active={order.status === 'ASSIGNED' || order.status === 'PICKED_UP'} />

        {proofStep && needsProof ? (
          <Card>
            <Text className="mb-2 font-bold text-navy">
              📸 {step?.key === 'PICKED_UP' ? t('driver.proofPickup') : t('driver.proofDropoff')}
            </Text>
            {proof ? (
              <Row className="items-center justify-between">
                <Text className="font-semibold text-success">{t('driver.proofTaken')}</Text>
                <Pressable onPress={() => setProof(null)} hitSlop={8}>
                  <Text className="font-bold text-gray-500">↺ {t('driver.retake')}</Text>
                </Pressable>
              </Row>
            ) : (
              <View className="gap-2">
                <Row className="gap-2">
                  <Button title={`📷 ${t('driver.takePhoto')}`} variant="outline" className="flex-1" onPress={() => takeProof('photo')} />
                  <Button title={`🎥 ${t('driver.takeVideo')}`} variant="outline" className="flex-1" onPress={() => takeProof('video')} />
                </Row>
                <Button
                  title={`🖼️ ${t('driver.fromGallery')}`}
                  variant="ghost"
                  onPress={async () => { const m = await pickProofFromGallery(); if (m) setProof(m); }}
                />
              </View>
            )}
          </Card>
        ) : null}

        {step ? <SlideToConfirm label={step.label} tone={step.tone} onConfirm={advance} disabled={proofStep && needsProof && !proof} /> : null}
      </ScrollView>
    </View>
  );
}
