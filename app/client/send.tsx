import * as Location from 'expo-location';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AreaPicker, areaLabel } from '@/components/AreaPicker';
import type { AreaOption } from '@/components/AddressDetails';
import { SupportFab } from '@/components/SupportFab';
import { ServicePicker } from '@/components/ServicePicker';
import { Button, Card, Row, useAndroidBottomInset } from '@/components/ui';
import { ADDRESS_ICON, addressLine, listAddresses, markUsed, partsFromSaved, type AddressParts } from '@/lib/addresses';
import { formatLbp } from '@/lib/format';
import { coordsLabel, isMachineAddress, reverseGeocode } from '@/lib/geocode';
import { BEIRUT_CENTER, inLebanon, type LatLng } from '@/lib/geo';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/AuthProvider';
import { useI18n } from '@/providers/LanguageProvider';
import type { ClientAddress, Quote, ServiceType } from '@/types/db';
import { SignInGate } from '@/components/SignInGate';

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

/** The map step of an order: pick service → drop pickup pin → drop drop-off pin (store orders: one pin). */
function SendMap() {
  const { t, row, lang, isRTL } = useI18n();
  const navBar = useAndroidBottomInset();
  const { session, settings } = useAuth();
  // Opened from search, a voice shortcut or the assistant: /client?service=URGENT&lat=..&lng=..
  const params = useLocalSearchParams<{
    service?: ServiceType; lat?: string; lng?: string;
    // From a restaurant menu: the restaurant is the pickup, the basket fills the order.
    pLat?: string; pLng?: string; pAddr?: string; store?: string; notes?: string; goods?: string; gcur?: string; k?: string;
    // "1" when the items come from the cart (client/cart).
    cart?: string;
  }>();
  const [service, setService] = useState<ServiceType>(params.service ?? 'PICKUP_DROPOFF');
  const isRide = service === 'URGENT';
  const [step, setStep] = useState<'pickup' | 'dropoff'>('pickup');
  const [center, setCenter] = useState<LatLng>(BEIRUT_CENTER);
  const [address, setAddress] = useState('');
  const [pickup, setPickup] = useState<Point | null>(null);
  const [centerOn, setCenterOn] = useState<LatLng | null>(null);
  const [showPromo, setShowPromo] = useState<false | 'FIRST' | 'SECOND'>(false);
  const [feeQuote, setFeeQuote] = useState<Quote | null>(null);
  const [saved, setSaved] = useState<ClientAddress[]>([]);
  const [savedLoaded, setSavedLoaded] = useState(false);
  // Where the phone is, so a store order can start right on the customer.
  const here = useRef<LatLng | null>(null);
  // Ordering from abroad (a gift for family): the map stays in Lebanon.
  const [abroad, setAbroad] = useState(false);

  const geoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Restaurant basket carried through to the order screen (cleared if the pickup changes).
  const [fromMenu, setFromMenu] = useState<{ store: string; notes: string; goods: string; gcur: string; cart: string } | null>(null);

  useEffect(() => {
    if (service !== 'STORE_ORDER') setFromMenu(null);
  }, [service]);

  useEffect(() => {
    const lat = Number(params.pLat), lng = Number(params.pLng);
    if (!params.k || !Number.isFinite(lat) || !Number.isFinite(lng)) return;
    setService('STORE_ORDER');
    setPickup({ latitude: lat, longitude: lng, address: params.pAddr ?? '' });
    setStep('dropoff');
    setFromMenu({ store: params.store ?? '', notes: params.notes ?? '', goods: params.goods ?? '', gcur: params.gcur ?? 'LBP', cart: params.cart ?? '' });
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
      const me = { latitude: pos.coords.latitude, longitude: pos.coords.longitude };
      if (!inLebanon(me)) { setAbroad(true); return; }
      here.current = me;
      // Opened on a place (search result, shop, menu): stay there, don't jump to the phone's location.
      if (params.k || params.lat) return;
      setCenterOn(here.current);
    })();
  }, []);

  // Store order (not from a restaurant menu): a single step, starting on the customer.
  useEffect(() => {
    // Opened from a menu or the cart (params.k): the restaurant is the pickup — keep it.
    if (service !== 'STORE_ORDER' || fromMenu || params.k) return;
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
    listAddresses(session.user.id).then((a) => { setSaved(a); setSavedLoaded(true); });
  }, [session]);

  // Like Toters: a restaurant basket goes to the "Deliver to" place shown on the home screen
  // (the customer's usual saved place), with no map and no dragging. Back from the order screen
  // returns here to pick another place.
  const autoPicked = useRef(false);
  useEffect(() => {
    if (autoPicked.current || !fromMenu || step !== 'dropoff' || !saved.length) return;
    const a = saved[0];
    if (!Number.isFinite(Number(a.lat)) || !Number.isFinite(Number(a.lng))) return;
    autoPicked.current = true;
    pickSaved(a);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saved, fromMenu, step]);

  // "My location": one tap and it's chosen (no dragging the map to confirm).
  const [locating, setLocating] = useState(false);
  const [locMsg, setLocMsg] = useState('');
  const say = (ar: string, en: string, fr: string) => (lang === 'ar' ? ar : lang === 'fr' ? fr : en);
  const pickMyLocation = async () => {
    setLocating(true);
    setLocMsg('');
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!perm.granted) {
        setLocMsg(say('فعّلي الموقع لسريع من إعدادات الجهاز أو المتصفح، أو اختاري مكان محفوظ.', 'Allow location for SAREE3 in your phone/browser settings, or pick a saved place.', 'Autorisez la localisation pour SAREE3 dans les réglages, ou choisissez un lieu enregistré.'));
        return;
      }
      // Fast path: a fresh fix, else the last one the phone knows (no waiting, no dragging).
      let pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }).catch(() => null);
      if (!pos) pos = await Location.getLastKnownPositionAsync().catch(() => null);
      if (!pos) {
        setLocMsg(say('ما قدرنا نحدد موقعك. شغّلي الـ GPS وجرّبي مرة تانية.', "Couldn't find your location. Turn on GPS and try again.", 'Position introuvable. Activez le GPS et réessayez.'));
        return;
      }
      const me = { latitude: pos.coords.latitude, longitude: pos.coords.longitude };
      if (!inLebanon(me)) { setAbroad(true); return; }
      // Chosen straight away: never asks the customer to move the pin.
      const address = await reverseGeocode(me).catch(() => coordsLabel(me));
      usePoint({ ...me, address: address || coordsLabel(me) });
    } catch {
      setLocMsg(say('صار خطأ بتحديد الموقع، جرّبي مرة تانية.', 'Something went wrong finding your location, try again.', 'Erreur de localisation, réessayez.'));
    } finally {
      setLocating(false);
    }
  };

  useEffect(() => {
    if (!session) return;
    supabase
      .from('orders')
      .select('id', { count: 'exact', head: true })
      .eq('client_id', session.user.id)
      .neq('status', 'CANCELLED')
      .then(({ count }) => {
        const n = count ?? 0;
        if (n === 0 && settings?.first_order_free !== false) setShowPromo('FIRST');
        else setShowPromo(n === 0 && settings?.second_order_free ? 'SECOND' : false);
      });
  }, [session, settings?.first_order_free, settings?.second_order_free]);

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
          ...(params.store ? { store: params.store } : {}),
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

  // Buying from a shop: no pin to move. The delivery place is the customer's saved place or where
  // they are right now; the details (street, building, floor) are filled in on the next screen.
  // If neither works the map stays for choosing by hand. Back from the order screen returns to the map.
  const autoStore = useRef(false);
  useEffect(() => {
    if (autoStore.current || service !== 'STORE_ORDER' || pickup || fromMenu || params.k || !savedLoaded) return;
    autoStore.current = true;
    const a = saved.find((x) => Number.isFinite(Number(x.lat)) && Number.isFinite(Number(x.lng)));
    if (a) pickSaved(a);
    else pickMyLocation();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [service, savedLoaded, pickup, fromMenu]);

  // The customer picks where, never a map: "My location", a saved place, or an area from the list.
  const [areaKey, setAreaKey] = useState(0);
  const pickArea = (z: AreaOption) => {
    setAreaKey((k) => k + 1);
    usePoint({ latitude: Number(z.center_lat), longitude: Number(z.center_lng), address: areaLabel(z, lang) });
  };

  return (
    <SafeAreaView className="flex-1 bg-cream">
      <ScrollView contentContainerClassName="gap-3 p-4" style={{ paddingBottom: 16 + navBar }} keyboardShouldPersistTaps="handled">
        <View className={`${row} items-center gap-2`}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('common.back')}
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/client'))}
            className="h-11 w-11 items-center justify-center rounded-2xl bg-white shadow"
          >
            <Text className="text-lg font-bold text-navy">{isRTL ? '→' : '←'}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="search"
            onPress={() => router.push('/client/search')}
            className="h-11 flex-1 justify-center rounded-2xl bg-white px-4 shadow"
          >
            <Text className="text-gray-400">🔍 {t('client.mapSearch')}</Text>
          </Pressable>
        </View>
        {/* Ordering a restaurant basket: no switching to a ride or a package here. */}
        {fromMenu ? null : <ServicePicker value={service} onChange={setService} />}
        {fromMenu && step === 'dropoff' ? (
          <View className="rounded-2xl bg-brand px-4 py-2">
            <Text className="text-center text-sm font-bold text-navy-deep">{t('restaurants.pickDropoff', { name: fromMenu.store })}</Text>
          </View>
        ) : null}
        {showPromo ? (
          <View className="rounded-2xl bg-navy px-4 py-2">
            <Text className="text-center text-sm font-bold text-white">{showPromo === 'FIRST' ? t('home.firstFreeTitle') : t('client.firstOrderPromo')}</Text>
          </View>
        ) : null}

        <Card className="gap-3">
          {pickup ? (
            <Pressable onPress={() => { setStep('pickup'); setPickup(null); setFromMenu(null); }}>
              <View className={`${row} items-center gap-3`}>
                <View className="h-3 w-3 rounded-full bg-brand" />
                <Text numberOfLines={1} className="flex-1 text-sm text-gray-500">{isMachineAddress(pickup.address) ? `📍 ${t('client.pinnedPlace')}` : pickup.address}</Text>
              </View>
            </Pressable>
          ) : null}
          <Row className="gap-3">
            <View className={`h-3 w-3 rounded-full ${!atDropoff ? 'bg-brand' : 'bg-navy'}`} />
            <Text className="flex-1 text-lg font-black text-navy">{abroad ? `🌍 ${t('gift.abroadHint')}` : pinLabel}</Text>
          </Row>

          <Button title={locating ? '…' : `📍 ${t('client.useMyLocation')}`} onPress={pickMyLocation} loading={locating} />
          {locMsg ? <Text className="text-center text-sm font-semibold text-navy">{locMsg}</Text> : null}

          {saved.length ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2 pe-2">
              {saved.slice(0, 8).map((a) => (
                <Pressable key={a.id} onPress={() => pickSaved(a)} className="rounded-full bg-cream px-4 py-2">
                  <Text className="font-bold text-navy">{ADDRESS_ICON[a.kind]} {a.title}</Text>
                </Pressable>
              ))}
              <Pressable onPress={() => router.push('/client/addresses')} className="rounded-full bg-navy px-4 py-2">
                <Text className="font-bold text-white">＋ {t('addresses.add')}</Text>
              </Pressable>
            </ScrollView>
          ) : null}

          <AreaPicker key={areaKey} value={null} onChange={(z) => pickArea(z)} hideLocate />
        </Card>
        <View className="items-start">
          <SupportFab inline context="home" />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

export default function SendMapScreen() {
  return (
    <SignInGate>
      <SendMap />
    </SignInGate>
  );
}
