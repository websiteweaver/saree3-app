import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import * as Notifications from 'expo-notifications';
import { Linking, Modal, Platform, Pressable, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppMap } from '@/components/AppMap';
import { PendingSync } from '@/components/PendingSync';
import { IncomingOrderModal } from '@/components/IncomingOrderModal';
import { Button, Row } from '@/components/ui';
import { useIncomingOffers } from '@/hooks/useIncomingOffers';
import { notify } from '@/lib/alert';
import { formatLbp } from '@/lib/format';
import { toLatLng } from '@/lib/geo';
import { startDriverTracking, stopDriverTracking } from '@/lib/location-task';
import { rpcErrorKey, supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/AuthProvider';
import { useI18n } from '@/providers/LanguageProvider';
import type { Order } from '@/types/db';

export default function DriverHome() {
  const { t, lang } = useI18n();
  const { session, driver, refresh } = useAuth();
  const [toggling, setToggling] = useState(false);
  const [activeJob, setActiveJob] = useState<Order | null>(null);
  const [showDisclosure, setShowDisclosure] = useState(false);
  const uid = session?.user.id;

  const ringText = useCallback(
    (o: Order): [string, string] => [
      o.service_type === 'URGENT' ? t('ride.newRide') : o.service_type === 'STORE_ORDER' ? t('driver.newStoreOrder') : t('driver.newOrder'),
      `${formatLbp(o.driver_payout_lbp, lang)} · ${o.pickup_address}`,
    ],
    [t, lang],
  );
  const { current, dismiss } = useIncomingOffers(uid, !!driver?.is_online && !activeJob, ringText);

  useFocusEffect(
    useCallback(() => {
      if (!uid) return;
      supabase
        .from('orders')
        .select('*')
        .eq('driver_id', uid)
        .in('status', ['ASSIGNED', 'PICKED_UP'])
        .maybeSingle()
        .then(({ data }) => setActiveJob((data as Order) ?? null));
    }, [uid]),
  );

  const toggleOnline = async (next: boolean, disclosed = false) => {
    if (!uid) return;
    // Google Play "prominent disclosure": explain background location before the OS prompt.
    if (next && !disclosed && (await AsyncStorage.getItem('saree3.bgLocationDisclosure')) !== 'yes') {
      setShowDisclosure(true);
      return;
    }
    setToggling(true);
    try {
      const perm = next ? await startDriverTracking('idle') : null;
      const { error } = await supabase.from('drivers').update({ is_online: next }).eq('id', uid);
      if (error) throw new Error(rpcErrorKey(error.message));
      if (!next) await stopDriverTracking();
      await refresh();
      if (next) {
        // Online, but orders won't reach them with the screen locked: say so, with a way to fix it.
        const notif = Platform.OS === 'web' ? null : await Notifications.getPermissionsAsync().catch(() => null);
        const warn = perm === 'foreground-only' && Platform.OS !== 'ios' ? 'errors.backgroundDenied' : notif && !notif.granted ? 'errors.notificationsOff' : null;
        if (warn) {
          notify(t(warn), '', [
            { text: t('common.cancel'), style: 'cancel' },
            { text: t('driver.openSettings'), onPress: () => Linking.openSettings() },
          ]);
        }
      }
    } catch (e) {
      const key = e instanceof Error ? e.message : 'GENERIC';
      notify(t(key === 'locationDenied' ? 'errors.locationDenied' : `errors.${key}`));
    } finally {
      setToggling(false);
    }
  };

  const accept = async (orderId: string) => {
    const { data, error } = await supabase.rpc('accept_order', { p_order_id: orderId }).single();
    if (error) {
      notify(t(`errors.${rpcErrorKey(error.message)}`));
      if (current) dismiss(current.offer.id);
      return;
    }
    if (current) dismiss(current.offer.id);
    setActiveJob(data as Order);
    // The job is ours already: a GPS hiccup must not keep the captain off its screen.
    startDriverTracking('active').catch(() => {});
    router.push({ pathname: '/driver/job/[id]', params: { id: (data as Order).id } });
  };

  const decline = (orderId: string, offerId: number) => {
    supabase.rpc('decline_order', { p_order_id: orderId }).then(() => {});
    dismiss(offerId);
  };

  const pos = toLatLng(driver?.current_lat, driver?.current_lng);
  const online = !!driver?.is_online;
  const availableCredit = driver ? driver.credit_limit_lbp + Math.min(driver.wallet_balance_lbp, 0) : 0;

  return (
    <View className="flex-1 bg-navy-deep">
      <AppMap
        className="flex-1"
        showsUserLocation
        centerOn={pos}
        markers={pos ? [{ id: 'me', coordinate: pos, kind: online ? 'driverIdle' : 'driverBusy' }] : []}
      />

      <SafeAreaView edges={['top']} className="absolute left-0 right-0 top-0 p-4">
        <View className={`rounded-3xl p-4 ${online ? 'bg-success' : 'bg-navy'}`}>
          <Row className="justify-between">
            <View className="flex-1">
              <Text className="text-xl font-black text-white">{online ? t('driver.online') : t('driver.offline')}</Text>
              <Text className="text-sm text-white/80">{online ? t('driver.onlineHint') : t('driver.offlineHint')}</Text>
            </View>
            <Switch
              value={online}
              disabled={toggling || !driver?.is_approved || driver?.is_blocked}
              onValueChange={toggleOnline}
              trackColor={{ true: '#0A0A0A', false: '#3A3A3A' }}
              thumbColor={online ? '#F86205' : '#fff'}
              style={{ transform: [{ scale: 1.3 }] }}
            />
          </Row>
        </View>

        <PendingSync className="mt-3" />

        {!driver?.is_approved ? (
          <View className="mt-3 rounded-2xl bg-white p-3">
            <Text className="text-center font-bold text-navy">{t('driver.pendingApproval')}</Text>
          </View>
        ) : null}
        {driver?.is_blocked && driver.block_reason ? (
          <View className="mt-3 rounded-2xl bg-danger p-3">
            <Text className="text-center font-bold text-white">{t(`driver.blocked.${driver.block_reason}`)}</Text>
          </View>
        ) : null}
      </SafeAreaView>

      <View className="absolute bottom-0 left-0 right-0 gap-3 p-4">
        {activeJob ? (
          <Pressable
            onPress={() => router.push({ pathname: '/driver/job/[id]', params: { id: activeJob.id } })}
            className="rounded-3xl bg-brand p-4"
          >
            <Row className="justify-between">
              <View className="flex-1">
                <Text className="text-lg font-black text-navy-deep">{t('driver.activeJob')}</Text>
                <Text numberOfLines={1} className="text-navy-deep/80">{activeJob.status === 'ASSIGNED' ? activeJob.pickup_address : activeJob.dropoff_address}</Text>
              </View>
              <Text className="text-lg font-black text-navy-deep">{t('driver.openJob')} ›</Text>
            </Row>
          </Pressable>
        ) : null}
        {driver ? (
          <Row className="gap-3">
            <View className="flex-1 rounded-2xl bg-white p-3">
              <Text className="text-xs text-gray-500">{t('driver.wallet.availableCredit')}</Text>
              <Text className="font-black text-navy">{formatLbp(availableCredit, lang)}</Text>
            </View>
            <View className="flex-1 rounded-2xl bg-white p-3">
              <Text className="text-xs text-gray-500">{t('driver.rating')}</Text>
              <Text className="font-black text-navy">⭐ {driver.rating_avg ? Number(driver.rating_avg).toFixed(2) : '—'}</Text>
            </View>
          </Row>
        ) : null}
        {driver?.is_approved && !driver.is_blocked && !activeJob ? (
          <Button title={`🍕 ${t('driver.logShopOrder')}`} variant="outline" onPress={() => router.push('/driver/log-order')} />
        ) : null}
        {!online && driver?.is_approved && !driver.is_blocked ? (
          <Button title={t('driver.goOnline')} onPress={() => toggleOnline(true)} loading={toggling} />
        ) : null}
      </View>

      <IncomingOrderModal incoming={current} onAccept={accept} onDecline={decline} />

      <Modal visible={showDisclosure} transparent animationType="fade">
        <View className="flex-1 items-center justify-center bg-navy-deep/70 p-6">
          <View className="w-full rounded-3xl bg-white p-6">
            <Text className="text-4xl">📍</Text>
            <Text className="mt-3 text-xl font-black text-navy">{t('disclosure.title')}</Text>
            <Text className="mt-2 leading-6 text-navy-soft">{t('disclosure.body')}</Text>
            <View className="mt-5 gap-2">
              <Button
                title={t('disclosure.allow')}
                onPress={async () => {
                  await AsyncStorage.setItem('saree3.bgLocationDisclosure', 'yes');
                  setShowDisclosure(false);
                  toggleOnline(true, true);
                }}
              />
              <Button title={t('disclosure.notNow')} variant="ghost" onPress={() => setShowDisclosure(false)} />
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}
