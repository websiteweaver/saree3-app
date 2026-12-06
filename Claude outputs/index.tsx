import * as Location from 'expo-location';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppMap } from '@/components/AppMap';
import { SupportFab } from '@/components/SupportFab';
import { ServicePicker } from '@/components/ServicePicker';
import { Button, Card, Row } from '@/components/ui';
import { ADDRESS_ICON, addressLine, listAddresses, markUsed, partsFromSaved, type AddressParts } from '@/lib/addresses';
import { formatLbp } from '@/lib/format';
import { coordsLabel, isMachineAddress, reverseGeocode } from '@/lib/geocode';
import { BEIRUT_CENTER, type LatLng } from '@/lib/geo';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/AuthProvider';
import { useI18n } from '@/providers/LanguageProvider';
import type { ClientAddress, Quote, ServiceType } from '@/types/db';

type Point = LatLng & { address: string; recipientName?: string; recipientPhone?: string; parts?: AddressParts };

/** Saved-place details travel to the order screen so the customer doesn't type them again. */
const partParams = (prefix: 'p' | 'd', parts?: AddressParts) =>
  parts
    ? {
        [`${prefix}Street`]: parts.street,
        [`${prefix}Bldg`]: parts.building,
        [`${prefix}Floor`]: parts.floor,
        [`${prefix}Apt`]: parts.apartment,
        [`${prefix}Lm`]: parts.landmark,
      }
    : {};

/** Client home: pick service → drop pickup pin → drop drop-off pin. */
export default function ClientHome() {
  const { t, row, lang } = useI18n();
  const { session, settings } = useAuth();
  // Opened from search, a voice shortcut or the assistant: /client?service=URGENT&lat=..&lng=..
  const params = useLocalSearchParams<{
    service?: ServiceType; lat?: string; lng?: string;
    // From a restaurant menu: the restaurant is the pickup, the basket fills the order.
    pLat?: string; pLng?: string; pAddr?: string; store?: string; notes?: string; goods?: string; gcur?: string; k?: string;
  }>();
  const [service, setService] = useState<ServiceType>(params.service ?? 'PICKUP_DROPOFF');
  const isRide = service === 'URGENT';
  const [step, setStep] = useState<'pickup' | 'dropoff'>('pickup');
  const [center, setCenter] = useState<LatLng>(BEIRUT_CENTER);
  const [address, setAddress] = useState('');
  const [pickup, setPickup] = useState<Point | null>(null);
  const [centerOn, setCenterOn] = useState<LatLng | null>(null);
  const [showPromo, setShowPromo] = useState(false);
  const [feeQuote, setFeeQuote] = useState<Quote | null>(null);
  const [saved, setSaved] = useState<ClientAddress[]>([]);
  // Where the phone is, so a store order can start right on the customer.
  const here = useRef<LatLng | null>(null);

  // Transparent price while choosing the drop-off: "Delivery fee: 300,000 LBP + goods value".
  useEffect(() => {
    // A store order without a restaurant is one stop: the pin is where it's delivered.
    const from = pickup ?? (service === 'STORE_ORDER' ? center : null);
    if (!from) {
      setFeeQuote(null);
      return;
    }
    const h = setTimeout(async () => {
      const { data } = await supabase
        .rpc('quote_order', {
          p_service_type: service,
          p_pickup_lat: from.latitude,
          p_pickup_lng: from.longitude,
          p_dropoff_lat: center.latitude,
          p_dropoff_lng: center.longitude,
          p_item_amount: 0,
          p_item_currency: 'LBP',
        })
        .single();
      setFeeQuote((data as Quote) ?? null);
    }, 450);
    return () => clearTimeout(h);
  }, [pickup, center.latitude, center.longitude, service]);
  const geoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Restaurant basket carried through to the order screen (cleared if the pickup changes).
  const [fromMenu, setFromMenu] = useState<{ store: string; notes: string; goods: string; gcur: string } | null>(null);

  useEffect(() => {
    if (service !== 'STORE_ORDER') setFromMenu(null);
  }, [service]);

  useEffect(() => {
    const lat = Number(params.pLat), lng = Number(params.pLng);
    if (!params.k || !Number.isFinite(lat) || !Number.isFinite(lng)) return;
    setService('STORE_ORDER');
    setPickup({ latitude: lat, longitude: lng, address: params.pAddr ?? '' });
    setStep('dropoff');
    setFromMenu({ store: params.store ?? '', notes: params.notes ?? '', goods: params.goods ?? '', gcur: params.gcur ?? 'LBP' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.k]);

  // A search result or a shortcut can point the map at an area.
  useEffect(() => {
    if (params.service) setService(params.service);
    const lat = Number(params.lat), lng = Number(params.lng);
    if (Number.isFinite(lat) && Number.isFinite(lng)) setCenterOn({ latitude: lat, longitude: lng });
  }, [params.service, params.lat, params.lng]);

  useEffect(() => {
    (async () => {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!perm.granted) return;
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      here.current = { latitude: pos.coords.latitude, longitude: pos.coords.longitude };
      setCenterOn(here.current);
    })();
  }, []);

  // Store order (not from a restaurant menu): a single step, starting on the customer.
  useEffect(() => {
    if (service !== 'STORE_ORDER' || fromMenu) return;
    setPickup(null);
    setStep('pickup');
    if (here.current) setCenterOn({ ...here.current });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [service]);

  // Store order: one stop, the pin is the delivery location. Everything else: pickup, then drop-off.
  const oneStop = service === 'STORE_ORDER' && !pickup;
  const atDropoff = step === 'dropoff' || oneStop;
  const pinLabel =
    service === 'STORE_ORDER' && atDropoff
      ? t('client.deliveryLocation')
      : atDropoff
        ? t(isRide ? 'ride.whereTo' : 'client.whereTo')
        : t(isRide ? 'ride.whereFrom' : 'client.whereFrom');
  const ctaLabel =
    service === 'STORE_ORDER' && atDropoff
      ? t('client.deliverHere')
      : atDropoff
        ? t(isRide ? 'ride.setDropoff' : 'client.setDropoff')
        : t(isRide ? 'ride.setPickup' : 'client.setPickup');

  // The customer's own places: one tap instead of hunting for the building again.
  useEffect(() => {
    if (!session) return;
    listAddresses(session.user.id).then(setSaved);
  }, [session]);

  useEffect(() => {
    if (!session || !settings?.second_order_free) return;
    supabase
      .from('orders')
      .select('id', { count: 'exact', head: true })
      .eq('client_id', session.user.id)
      .eq('status', 'COMPLETED')
      .then(({ count }) => setShowPromo((count ?? 0) === 0));
  }, [session, settings?.second_order_free]);

  const onRegion = (c: LatLng) => {
    setCenter(c);
    if (geoTimer.current) clearTimeout(geoTimer.current);
    geoTimer.current = setTimeout(async () => setAddress(await reverseGeocode(c)), 400);
  };

  const usePoint = (point: Point) => {
    if (service === 'STORE_ORDER' && !pickup) {
      // One stop: the shop is named on the next screen; the captain buys near the customer.
      router.push({
        pathname: '/client/new-order',
        params: {
          service,
          oneStop: '1',
          pLat: String(point.latitude),
          pLng: String(point.longitude),
          pAddr: '',
          dLat: String(point.latitude),
          dLng: String(point.longitude),
          dAddr: point.address,
          rname: point.recipientName ?? '',
          rphone: point.recipientPhone ?? '',
          ...partParams('d', point.parts),
        },
      });
      return;
    }
    if (step === 'pickup') {
      setPickup(point);
      setStep('dropoff');
      setCenterOn({ latitude: point.latitude, longitude: point.longitude });
      return;
    }
    router.push({
      pathname: '/client/new-order',
      params: {
        service,
        pLat: String(pickup!.latitude),
        pLng: String(pickup!.longitude),
        pAddr: pickup!.address,
        dLat: String(point.latitude),
        dLng: String(point.longitude),
        dAddr: point.address,
        rname: point.recipientName ?? '',
        rphone: point.recipientPhone ?? '',
        ...partParams('p', pickup!.parts),
        ...partParams('d', point.parts),
        ...(fromMenu ?? {}),
      },
    });
    setStep('pickup');
    setPickup(null);
    setFromMenu(null);
  };

  const pickSaved = (a: ClientAddress) => {
    markUsed(a.id);
    usePoint({
      latitude: Number(a.lat),
      longitude: Number(a.lng),
      address: addressLine(a, lang),
      recipientName: a.recipient_name ?? undefined,
      recipientPhone: a.recipient_phone ?? undefined,
      parts: partsFromSaved(a),
    });
  };

  const confirmPoint = () => {
    const point = { ...center, address: address || coordsLabel(center) };
    usePoint(point);
  };

  return (
    <View className="flex-1">
      <AppMap
        className="flex-1"
        showsUserLocation
        centerOn={centerOn}
        onRegionChangeComplete={onRegion}
        markers={pickup ? [{ id: 'pickup', coordinate: pickup, kind: 'pickup' }] : []}
      />

      {/* Fixed centre pin */}
      <View pointerEvents="none" className="absolute inset-0 items-center justify-center">
        <View className="mb-10 items-center">
          <View className={`rounded-full px-3 py-1 ${!atDropoff ? 'bg-brand' : 'bg-navy'}`}>
            <Text className={`text-xs font-bold ${!atDropoff ? 'text-navy-deep' : 'text-white'}`}>{pinLabel}</Text>
          </View>
          <View className={`h-6 w-1 ${!atDropoff ? 'bg-brand' : 'bg-navy'}`} />
          <View className={`h-3 w-3 rounded-full ${!atDropoff ? 'bg-brand' : 'bg-navy'}`} />
        </View>
      </View>

      <SafeAreaView edges={['top']} className="absolute left-0 right-0 top-0 px-4">
        <View className={`${row} mb-2 items-center gap-2`}>
          <Pressable
            accessibilityRole="search"
            onPress={() => router.push('/client/search')}
            className="h-11 flex-1 justify-center rounded-2xl bg-white px-4 shadow"
          >
            <Text className="text-gray-400">🔍 {t('search.placeholder')}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('restaurants.title')}
            onPress={() => router.push('/client/restaurants')}
            className="h-11 flex-row items-center justify-center gap-1 rounded-2xl bg-brand px-3 shadow"
          >
            <Text className="text-lg">🍔</Text>
            <Text className="font-bold text-navy-deep">{t('restaurants.button')}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('assistant.title')}
            onPress={() => router.push('/client/assistant')}
            className="h-11 w-11 items-center justify-center rounded-2xl bg-navy shadow"
          >
            <Text className="text-lg">🎤</Text>
          </Pressable>
        </View>
        <ServicePicker value={service} onChange={setService} />
        {fromMenu && step === 'dropoff' ? (
          <View className="mt-2 rounded-2xl bg-brand px-4 py-2">
            <Text className="text-center text-sm font-bold text-navy-deep">{t('restaurants.pickDropoff', { name: fromMenu.store })}</Text>
          </View>
        ) : null}
        {showPromo ? (
          <View className="mt-2 rounded-2xl bg-navy px-4 py-2">
            <Text className="text-center text-sm font-bold text-white">{t('client.firstOrderPromo')}</Text>
          </View>
        ) : null}
      </SafeAreaView>

      <View className="absolute bottom-0 left-0 right-0 p-4">
        <View className={`${row} mb-3 items-center justify-between`}>
          <SupportFab inline context="home" />
          <Pressable
          onPress={async () => {
            const pos = await Location.getCurrentPositionAsync({});
            setCenterOn({ latitude: pos.coords.latitude, longitude: pos.coords.longitude });
          }}
          className="rounded-full bg-white px-4 py-2 shadow"
        >
          <Text className="font-bold text-navy">📍 {t('client.useMyLocation')}</Text>
        </Pressable>
        </View>
        {saved.length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2 pb-3 pe-2">
            {saved.slice(0, 8).map((a) => (
              <Pressable key={a.id} onPress={() => pickSaved(a)} className="rounded-full bg-white px-4 py-2 shadow">
                <Text className="font-bold text-navy">{ADDRESS_ICON[a.kind]} {a.title}</Text>
              </Pressable>
            ))}
            <Pressable onPress={() => router.push('/client/addresses')} className="rounded-full bg-navy px-4 py-2 shadow">
              <Text className="font-bold text-white">＋ {t('addresses.add')}</Text>
            </Pressable>
          </ScrollView>
        ) : null}

        <Card className="gap-3">
          {pickup ? (
            <Pressable onPress={() => { setStep('pickup'); setCenterOn(pickup); setPickup(null); setFromMenu(null); }}>
              <View className={`${row} items-center gap-3`}>
                <View className="h-3 w-3 rounded-full bg-brand" />
                <Text numberOfLines={1} className="flex-1 text-sm text-gray-500">{isMachineAddress(pickup.address) ? `📍 ${t('client.pinnedPlace')}` : pickup.address}</Text>
              </View>
            </Pressable>
          ) : null}
          <Row className="gap-3">
            <View className={`h-3 w-3 rounded-full ${!atDropoff ? 'bg-brand' : 'bg-navy'}`} />
            <View className="flex-1">
              <Text className="text-xs font-semibold text-gray-400">{pinLabel}</Text>
              <Text numberOfLines={2} className="text-base font-bold text-navy">
                {!address ? t('client.moveMap') : isMachineAddress(address) ? `📍 ${t('client.pinnedPlace')}` : address}
              </Text>
            </View>
          </Row>
          {(pickup || oneStop) && feeQuote ? (
            <View className="rounded-2xl bg-brand-light px-4 py-3">
              <Text className="text-center text-base font-black text-navy">
                {feeQuote.discount_lbp >= feeQuote.delivery_fee_lbp && feeQuote.delivery_fee_lbp > 0
                  ? t(isRide ? 'ride.feeLineFree' : 'client.feeLineFree')
                  : t(isRide ? 'ride.feeLine' : 'client.feeLine', { fee: formatLbp(feeQuote.delivery_fee_lbp - feeQuote.discount_lbp, lang) })}
              </Text>
            </View>
          ) : null}
          <Button
            title={ctaLabel}
            variant={!atDropoff ? 'primary' : 'navy'}
            onPress={confirmPoint}
          />
          <Pressable
            onPress={() =>
              router.push({
                pathname: '/client/addresses',
                params: { lat: String(center.latitude), lng: String(center.longitude), addr: address },
              })
            }
          >
            <Text className="text-center text-sm font-semibold text-navy-soft">⭐ {t('addresses.saveThisPlace')}</Text>
          </Pressable>
        </Card>
      </View>
    </View>
  );
}
