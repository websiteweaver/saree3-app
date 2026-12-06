import { useEffect, useMemo, useState } from 'react';
import { router } from 'expo-router';
import { Linking, Pressable, ScrollView, Text, View } from 'react-native';
import { AppMap, type MapMarker } from '@/components/AppMap';
import { Kpi, PageHeader } from '@/components/admin';
import { OrderMoney } from '@/components/OrderMoney';
import { Row } from '@/components/ui';
import { formatLbp, formatTime } from '@/lib/format';
import { LEBANON_REGION, BEIRUT_REGION } from '@/lib/geo';
import { supabase } from '@/lib/supabase';
import { useI18n } from '@/providers/LanguageProvider';
import type { Driver, Order, Profile } from '@/types/db';

type DriverRow = Driver & { profiles: Pick<Profile, 'full_name' | 'phone_number'> | null };

/** Fleet monitoring: every online driver + every open order, live. */
export default function AdminDashboard() {
  const { t, lang } = useI18n();
  const [drivers, setDrivers] = useState<Record<string, DriverRow>>({});
  const [orders, setOrders] = useState<Record<string, Order>>({});
  const [completedToday, setCompletedToday] = useState(0);
  // What was tapped on the map: a driver or an order.
  const [picked, setPicked] = useState<{ kind: 'driver' | 'order'; id: string } | null>(null);

  useEffect(() => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    supabase.from('drivers').select('*, profiles(full_name, phone_number)').eq('is_approved', true).then(({ data }) =>
      setDrivers(Object.fromEntries(((data as DriverRow[]) ?? []).map((d) => [d.id, d]))),
    );
    supabase.from('orders').select('*').in('status', ['PENDING', 'ASSIGNED', 'PICKED_UP']).then(({ data }) =>
      setOrders(Object.fromEntries(((data as Order[]) ?? []).map((o) => [o.id, o]))),
    );
    supabase
      .from('orders')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'COMPLETED')
      .gte('completed_at', start.toISOString())
      .then(({ count }) => setCompletedToday(count ?? 0));

    const ch = supabase
      .channel('admin-fleet')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'drivers' }, (p) => {
        const d = p.new as Driver;
        if (d?.id) setDrivers((prev) => ({ ...prev, [d.id]: { ...prev[d.id], ...d } }));
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, (p) => {
        const o = p.new as Order;
        if (!o?.id) return;
        setOrders((prev) => {
          const next = { ...prev };
          if (['PENDING', 'ASSIGNED', 'PICKED_UP'].includes(o.status)) next[o.id] = o;
          else delete next[o.id];
          return next;
        });
        if (o.status === 'COMPLETED') setCompletedToday((c) => c + 1);
      })
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, []);

  const online = Object.values(drivers).filter((d) => d.is_online && d.current_lat != null);
  const openOrders = Object.values(orders);
  const busyDriverIds = new Set(openOrders.filter((o) => o.status !== 'PENDING').map((o) => o.driver_id));

  const markers = useMemo<MapMarker[]>(
    () => [
      ...online.map((d) => ({
        id: `d-${d.id}`,
        coordinate: { latitude: Number(d.current_lat), longitude: Number(d.current_lng) },
        kind: busyDriverIds.has(d.id) ? ('driverBusy' as const) : ('driverIdle' as const),
        title: d.profiles?.full_name ?? d.plate_number ?? 'Driver',
        description: `${d.current_zone_id ?? ''} · ${formatLbp(d.wallet_balance_lbp, lang)}`,
        onPress: () => setPicked({ kind: 'driver', id: d.id }),
      })),
      ...openOrders.map((o) => ({
        id: `o-${o.id}`,
        coordinate: { latitude: Number(o.pickup_lat), longitude: Number(o.pickup_lng) },
        kind: o.status === 'PENDING' ? ('order' as const) : ('pickup' as const),
        title: `${t(`services.${o.service_type}`)} · ${t(`status.${o.status}`)}`,
        description: o.pickup_address,
        onPress: () => setPicked({ kind: 'order', id: o.id }),
      })),
    ],
    [drivers, orders],
  );

  return (
    <View className="flex-1">
      <PageHeader title={t('admin.nav.dashboard')} />
      <Row className="flex-wrap gap-3 p-4">
        <Kpi label={t('admin.onlineDrivers')} value={online.length} tone="success" />
        <Kpi label={t('admin.pendingOrders')} value={openOrders.filter((o) => o.status === 'PENDING').length} tone="brand" />
        <Kpi label={t('admin.activeOrders')} value={openOrders.filter((o) => o.status !== 'PENDING').length} />
        <Kpi label={t('admin.completedToday')} value={completedToday} />
      </Row>
      <View className="mx-4 mb-4 flex-1 overflow-hidden rounded-3xl">
        <AppMap className="flex-1" initialRegion={online.length ? BEIRUT_REGION : LEBANON_REGION} markers={markers} />
      </View>
      {picked ? <MapDetails picked={picked} drivers={drivers} orders={orders} onClose={() => setPicked(null)} /> : null}
      <ScrollView horizontal className="max-h-36 grow-0" contentContainerClassName="gap-3 px-4 pb-4">
        {openOrders.filter((o) => o.status === 'PENDING').map((o) => (
          <View key={o.id} className="w-64 rounded-2xl bg-white p-3">
            <Text className="font-bold text-brand-ink">{t(`services.${o.service_type}`)}</Text>
            <Text numberOfLines={1} className="text-xs text-navy">{o.pickup_address}</Text>
            <OrderMoney order={o} className="mt-1" />
            <Text className="text-xs text-gray-500">round {o.dispatch_round} · {formatLbp(o.total_lbp, lang)}</Text>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

/** The card under the map: the driver or the order that was tapped, with a Track button. */
function MapDetails({ picked, drivers, orders, onClose }: {
  picked: { kind: 'driver' | 'order'; id: string };
  drivers: Record<string, DriverRow>;
  orders: Record<string, Order>;
  onClose: () => void;
}) {
  const { t, lang, textStart } = useI18n();
  const driver = picked.kind === 'driver' ? drivers[picked.id] : null;
  const order = picked.kind === 'order' ? orders[picked.id] : Object.values(orders).find((o) => o.driver_id === picked.id && o.status !== 'PENDING') ?? null;
  const orderDriver = order?.driver_id ? drivers[order.driver_id] : null;
  const who = driver ?? orderDriver;
  const call = (phone?: string | null) => phone && Linking.openURL(`tel:${phone}`);
  const track = (id: string) => router.push({ pathname: '/client/track/[id]', params: { id } });
  const line = (label: string, value?: string | null) => (value ? (
    <Text className={`text-sm text-navy ${textStart}`}><Text className="font-bold">{label}: </Text>{value}</Text>
  ) : null);

  return (
    <View className="mx-4 mb-3 gap-1 rounded-2xl bg-white p-4 shadow">
      <Row className="items-center justify-between">
        <Text className={`flex-1 text-base font-black text-navy ${textStart}`}>
          {picked.kind === 'driver' ? `🏍️ ${driver?.profiles?.full_name ?? driver?.plate_number ?? t('mapDetails.driver')}` : `📦 ${order ? t(`services.${order.service_type}`) : t('mapDetails.order')}`}
        </Text>
        <Pressable onPress={onClose} accessibilityLabel={t('common.close')} className="h-8 w-8 items-center justify-center rounded-full bg-cream">
          <Text className="font-black text-navy">✕</Text>
        </Pressable>
      </Row>

      {who ? (
        <>
          {line(t('mapDetails.phone'), who.profiles?.phone_number)}
          {line(t('mapDetails.vehicle'), [who.vehicle_type, who.plate_number].filter(Boolean).join(' · '))}
          {line(t('mapDetails.status'), order ? t('mapDetails.busy') : t('mapDetails.free'))}
          {line(t('mapDetails.zone'), who.current_zone_id)}
          {line(t('mapDetails.wallet'), formatLbp(who.wallet_balance_lbp, lang))}
          {line(t('mapDetails.rating'), who.rating_avg != null ? `${Number(who.rating_avg).toFixed(1)} (${who.rating_count})` : null)}
          {line(t('mapDetails.lastSeen'), who.last_seen_at ? formatTime(who.last_seen_at, lang) : null)}
        </>
      ) : null}

      {order ? (
        <View className="mt-1 gap-1 rounded-xl bg-cream p-3">
          <Text className={`font-bold text-brand-ink ${textStart}`}>{t(`services.${order.service_type}`)} · {t(`status.${order.status}`)}</Text>
          {line(t('mapDetails.pickup'), order.pickup_address)}
          {line(t('mapDetails.dropoff'), order.dropoff_address)}
          {line(t('mapDetails.recipient'), order.recipient_name)}
          {line(t('mapDetails.total'), formatLbp(order.total_lbp, lang))}
        </View>
      ) : null}

      <Row className="mt-2 gap-2">
        {order ? (
          <Pressable onPress={() => track(order.id)} className="flex-1 items-center rounded-xl bg-brand py-2.5" accessibilityRole="button">
            <Text className="font-black text-white">📍 {t('mapDetails.track')}</Text>
          </Pressable>
        ) : null}
        {who?.profiles?.phone_number ? (
          <Pressable onPress={() => call(who.profiles?.phone_number)} className="flex-1 items-center rounded-xl bg-navy py-2.5" accessibilityRole="button">
            <Text className="font-black text-white">📞 {t('mapDetails.call')}</Text>
          </Pressable>
        ) : null}
      </Row>
    </View>
  );
}
