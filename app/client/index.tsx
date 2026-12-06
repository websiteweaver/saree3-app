import * as Location from 'expo-location';
import { router, useFocusEffect, type Href } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Alert, Image, ImageBackground, Modal, Platform, Pressable, RefreshControl, ScrollView, Text, View, type ImageSourcePropType } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { SupportFab } from '@/components/SupportFab';
import { Row } from '@/components/ui';
import { ADDRESS_ICON, listAddresses } from '@/lib/addresses';
import { formatDollars, formatLbp, formatUsd } from '@/lib/format';
import { isMachineAddress, reverseGeocode } from '@/lib/geocode';
import { perDollar, pointsOn, usePoints } from '@/lib/points';
import { cartFromOrder, reorder } from '@/lib/reorder';
import { ASSISTANT_HIDDEN, beirutToday, listRestaurants, logoUrl, restaurantName } from '@/lib/restaurants';
import { OfferReels } from '@/components/OfferReels';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/AuthProvider';
import { useCart } from '@/providers/CartProvider';
import { useI18n } from '@/providers/LanguageProvider';
import type { ClientAddress, Order, PlaceKind, Restaurant } from '@/types/db';

const IMG = {
  restaurants: require('../../assets/home/restaurants.jpg'),
  bakeries: require('../../assets/home/bakeries.jpg'),
  laundry: require('../../assets/home/laundry.jpg'),
  buy: require('../../assets/home/buy.jpg'),
  package: require('../../assets/home/package.jpg'),
  ride: require('../../assets/home/ride.jpg'),
  assistant: require('../../assets/home/assistant.jpg'),
};

/**
 * Customer home, Toters-style: where we deliver, a search bar, the services as
 * big picture tiles, then the restaurants, bakeries and shops. The map only opens
 * once the customer picks something that needs a location (client/send).
 */
export default function ClientHome() {
  const { t, lang, row, textStart } = useI18n();
  const { session, settings, profile } = useAuth();
  const [places, setPlaces] = useState<Restaurant[]>([]);
  const [saved, setSaved] = useState<ClientAddress[]>([]);
  const [here, setHere] = useState('');
  // 'FIRST': no order yet and the first one is free · 'SECOND': one order done, the 2nd is free.
  const [showPromo, setShowPromo] = useState<false | 'FIRST' | 'SECOND'>(false);
  const [welcome, setWelcome] = useState(false);
  // Category chips (All / Restaurants / Bakeries / Shops) and the "Offers" filter, Toters-style.
  const [cat, setCat] = useState<'all' | PlaceKind>('all');
  const [offerIds, setOfferIds] = useState<Set<string>>(new Set());
  useEffect(() => {
    supabase.from('menu_offers').select('restaurant_id, ends_on, starts_on').eq('is_active', true).then(async ({ data }) => {
      const today = (await beirutToday()) ?? new Date().toISOString().slice(0, 10);
      const rows = (data as { restaurant_id: string; ends_on: string | null; starts_on: string }[]) ?? [];
      setOfferIds(new Set(rows.filter((o) => (!o.ends_on || o.ends_on >= today) && o.starts_on <= today).map((o) => o.restaurant_id)));
    });
  }, []);
  const [refreshing, setRefreshing] = useState(false);
  const [recent, setRecent] = useState<Order[]>([]);
  const [again, setAgain] = useState<string | null>(null);
  const cart = useCart();
  const showPoints = pointsOn(settings) && !!profile && profile.role !== 'company';
  const { balance, reload: reloadPoints } = usePoints(showPoints);

  const load = useCallback(async () => {
    const [list, mine, past] = await Promise.all([
      listRestaurants(),
      session ? listAddresses(session.user.id) : Promise.resolve([] as ClientAddress[]),
      session
        ? supabase.from('orders').select('*').eq('client_id', session.user.id).eq('status', 'COMPLETED')
            .order('created_at', { ascending: false }).limit(30)
        : Promise.resolve({ data: [] }),
    ]);
    setPlaces(list);
    setSaved(mine);
    // One card per restaurant (or per trip), newest first.
    const seen = new Set<string>();
    const cards: Order[] = [];
    for (const o of ((past.data as Order[]) ?? [])) {
      const key = o.restaurant_id ?? `${o.service_type}|${o.pickup_address}|${o.dropoff_address}`;
      if (seen.has(key)) continue;
      seen.add(key);
      cards.push(o);
      if (cards.length >= 6) break;
    }
    setRecent(cards);
  }, [session]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  // "Deliver to": the street the phone is on (never a map code).
  useEffect(() => {
    (async () => {
      try {
        const perm = await Location.requestForegroundPermissionsAsync();
        if (!perm.granted) return;
        const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        const line = await reverseGeocode({ latitude: pos.coords.latitude, longitude: pos.coords.longitude });
        if (!isMachineAddress(line)) setHere(line.split('، ').slice(0, 2).join('، '));
      } catch {
        // no location: the header just says "Current location"
      }
    })();
  }, []);

  useEffect(() => {
    if (!session) { setShowPromo(settings?.first_order_free !== false ? 'FIRST' : false); return; }
    // Free-delivery offers are for customers only. Wait until the account type is known: right after a
    // restaurant, shop or captain signs in this screen opens for a moment before they are sent to their own.
    if (!profile || profile.role !== 'client') return;
    (async () => {
      const { count } = await supabase
        .from('orders')
        .select('id', { count: 'exact', head: true })
        .eq('client_id', session.user.id)
        .neq('status', 'CANCELLED');
      const n = count ?? 0;
      if (n === 0 && settings?.first_order_free !== false) {
        setShowPromo('FIRST');
        // Welcome pop-up, once per account on this phone.
        const key = `saree3:welcome-first-free:${session.user.id}`;
        try {
          if (!(await AsyncStorage.getItem(key))) { setWelcome(true); await AsyncStorage.setItem(key, '1'); }
        } catch { /* storage unavailable: the banner still shows */ }
      } else if (settings?.second_order_free) {
        const { count: done } = await supabase
          .from('orders')
          .select('id', { count: 'exact', head: true })
          .eq('client_id', session.user.id)
          .eq('status', 'COMPLETED');
        setShowPromo((done ?? 0) <= 1 && n <= 1 ? 'SECOND' : false);
      } else setShowPromo(false);
    })();
  }, [session, profile?.role, settings?.first_order_free, settings?.second_order_free]);

  const go = (href: Href) => router.push(href);
  const tell = (msg: string) => (Platform.OS === 'web' ? globalThis.alert?.(msg) : Alert.alert('', msg));

  // Order again: a restaurant order refills the cart with today's menu; anything else reopens the order screen.
  const orderAgain = async (o: Order) => {
    setAgain(o.id);
    try {
      if (o.restaurant_id && o.cart_items?.length) {
        const rebuilt = await cartFromOrder(o);
        if (!rebuilt || !rebuilt.lines.length) {
          tell(t('again.nothing'));
          if (rebuilt) go({ pathname: '/client/restaurant/[id]', params: { id: rebuilt.place.id } });
          return;
        }
        cart.fill(rebuilt.place, rebuilt.lines);
        if (rebuilt.missing) tell(t('again.partly'));
        go('/client/cart');
        return;
      }
      await reorder(o.id);
    } finally {
      setAgain(null);
    }
  };
  const send = (service: 'PICKUP_DROPOFF' | 'STORE_ORDER' | 'URGENT') => go({ pathname: '/client/send', params: { service } });
  const listOf = (kind: PlaceKind) => go({ pathname: '/client/restaurants', params: { kind } });
  // Places charge by distance, starting at their minimum; fall back to the flat Beirut price.
  const minUsd = Number((settings as { restaurant_min_usd?: number | string } | null)?.restaurant_min_usd);
  const fee = settings?.usd_rate_lbp && Number.isFinite(minUsd) && minUsd > 0
    ? formatUsd(Math.round(minUsd * settings.usd_rate_lbp), settings.usd_rate_lbp)
    : settings?.beirut_flat_lbp ? formatUsd(settings.beirut_flat_lbp, settings.usd_rate_lbp) : null;
  const firstName = (profile?.full_name ?? '').trim().split(/\s+/)[0];
  const ofKind = (k: PlaceKind) => places.filter((p) => (p.kind ?? 'restaurant') === k);
  const laundries = places.filter((p) => p.flow === 'laundry');
  // Best live offer at a laundry, shown on the tile ("-20%").
  const [laundryDeal, setLaundryDeal] = useState(0);
  useEffect(() => {
    if (!laundries.length) return;
    supabase.from('menu_offers').select('pct').in('restaurant_id', laundries.map((l) => l.id)).eq('is_active', true)
      .then(({ data }) => setLaundryDeal(Math.max(0, ...((data as { pct: number }[]) ?? []).map((o) => o.pct))));
  }, [laundries.map((l) => l.id).join()]);

  const tile = (key: string, image: ImageSourcePropType, title: string, sub: string, onPress: () => void, big = false) => (
    <Pressable
      key={key}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={title}
      className="flex-1 overflow-hidden rounded-3xl bg-navy-deep"
      style={{ height: big ? 150 : 128 }}
    >
      <ImageBackground source={image} resizeMode="cover" style={{ flex: 1 }}>
        <View className="flex-1 justify-end p-3" style={{ backgroundColor: 'rgba(0,0,0,0.25)' }}>
          <Text className={`${big ? 'text-lg' : 'text-sm leading-4'} font-black text-white ${textStart}`} numberOfLines={big ? 1 : 2}>{title}</Text>
          <Text className={`text-xs text-white/80 ${textStart}`} numberOfLines={1}>{sub}</Text>
        </View>
      </ImageBackground>
    </Pressable>
  );

  const placeRow = (kind: PlaceKind, title: string) => {
    const list = ofKind(kind);
    if (!list.length) return null;
    return (
      <View key={kind} className="gap-3">
        <Row className="items-center justify-between">
          <Text className={`text-xl font-black text-navy ${textStart}`}>{title}</Text>
          <Pressable onPress={() => listOf(kind)} hitSlop={8}>
            <Text className="font-bold text-brand-ink">{t('home.seeAll')}</Text>
          </Pressable>
        </Row>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-3 pe-2">
          {list.map((r) => {
            const logo = logoUrl(r);
            return (
              <Pressable
                key={r.id}
                onPress={() => go({ pathname: '/client/restaurant/[id]', params: { id: r.id } })}
                className="w-44 overflow-hidden rounded-3xl bg-white shadow-sm"
              >
                <View className="h-28 w-full items-center justify-center bg-navy-deep">
                  {kind === 'bakery' ? (
                    <ImageBackground source={IMG.bakeries} resizeMode="cover" style={{ width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center' }}>
                      {logo ? (
                        <View style={{ width: 64, height: 64, borderRadius: 32, overflow: 'hidden', backgroundColor: '#fff', borderWidth: 2, borderColor: '#fff' }}>
                          <Image source={{ uri: logo }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
                        </View>
                      ) : null}
                    </ImageBackground>
                  ) : logo ? (
                    <Image source={{ uri: logo }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
                  ) : (
                    <Text className="text-4xl">{kind === 'bakery' ? '🥖' : kind === 'shop' ? '🛍️' : '🍔'}</Text>
                  )}
                </View>
                <View className="gap-0.5 p-3">
                  <Text numberOfLines={1} className={`text-base font-black text-navy ${textStart}`}>{restaurantName(r, lang)}</Text>
                  {r.tagline ? <Text numberOfLines={1} className={`text-xs text-gray-500 ${textStart}`}>{r.tagline}</Text> : null}
                  {fee ? <Text className={`mt-1 text-xs font-bold text-brand-ink ${textStart}`}>🛵 {t('home.deliveryFrom', { fee })}</Text> : null}
                </View>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
    );
  };

  return (
    <SafeAreaView edges={['top']} className="flex-1 bg-navy-deep">
      <ScrollView
        className="flex-1 bg-cream"
        contentContainerClassName="pb-28"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await Promise.all([load(), reloadPoints()]); setRefreshing(false); }} />}
      >
        {/* Header: where we deliver + search */}
        <View className="gap-4 rounded-b-[28px] bg-navy-deep px-4 pb-5 pt-3">
          <Row className="items-center justify-between gap-3">
            <Pressable onPress={() => go('/client/addresses')} className="flex-1" accessibilityRole="button">
              <Text className={`text-xs font-semibold text-white/60 ${textStart}`}>📍 {t('home.deliverTo')} ▾</Text>
              <Text numberOfLines={1} className={`text-base font-black text-white ${textStart}`}>
                {saved[0] ? `${ADDRESS_ICON[saved[0].kind]} ${saved[0].title}` : here || t('home.currentLocation')}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => go('/client/favourites')}
              accessibilityRole="button"
              accessibilityLabel={t('fav.title')}
              className="h-11 w-11 items-center justify-center rounded-full bg-glass/10"
            >
              <Text className="text-lg">❤️</Text>
            </Pressable>
            {ASSISTANT_HIDDEN ? null : (
              <Pressable
                onPress={() => go('/client/assistant')}
                accessibilityRole="button"
                accessibilityLabel={t('assistant.title')}
                className="h-11 w-11 items-center justify-center rounded-full bg-brand"
              >
                <Text className="text-lg">🎤</Text>
              </Pressable>
            )}
          </Row>
          {firstName ? <Text className={`text-2xl font-black text-white ${textStart}`}>{t('home.hello', { name: firstName })}</Text> : null}
          <Pressable
            accessibilityRole="search"
            onPress={() => go('/client/search')}
            className={`${row} h-12 items-center gap-2 rounded-2xl bg-white px-4`}
          >
            <Text className="text-base">🔍</Text>
            <Text className="flex-1 text-gray-400" numberOfLines={1}>{t('home.search')}</Text>
          </Pressable>
        </View>

        <View className="gap-5 px-4 pt-5">
          {showPromo ? (
            <View className="rounded-3xl bg-brand px-5 py-4">
              <Text className={`text-lg font-black text-navy-deep ${textStart}`}>
                {showPromo === 'FIRST' ? t('home.firstFreeTitle') : t('home.promoTitle')}
              </Text>
              <Text className={`text-sm font-semibold text-navy-deep ${textStart}`}>
                {showPromo === 'FIRST' ? t('home.firstFreeBody') : t('client.firstOrderPromo')}
              </Text>
            </View>
          ) : null}

          <Modal visible={welcome} transparent animationType="fade" onRequestClose={() => setWelcome(false)}>
            <View className="flex-1 items-center justify-center bg-black/60 p-6">
              <View className="w-full max-w-sm items-center gap-3 rounded-3xl bg-brand p-6">
                <Text className="text-6xl">🎁</Text>
                <Text className="text-center text-2xl font-black text-navy-deep">{t('home.firstFreeTitle')}</Text>
                <Text className="text-center text-base font-semibold text-navy-deep">{t('home.firstFreePopup')}</Text>
                <Pressable onPress={() => setWelcome(false)} accessibilityRole="button" className="mt-2 w-full rounded-2xl bg-navy-deep py-4">
                  <Text className="text-center text-lg font-black text-white">{t('home.firstFreeCta')}</Text>
                </Pressable>
              </View>
            </View>
          </Modal>

          {cart.count && cart.place ? (
            <Pressable onPress={() => go('/client/cart')} className="rounded-3xl bg-navy px-5 py-4">
              <Row className="items-center justify-between">
                <Row className="flex-1 items-center gap-2">
                  <View className="h-8 min-w-[32px] items-center justify-center rounded-full bg-brand px-2">
                    <Text className="font-black text-navy-deep">{cart.count}</Text>
                  </View>
                  <Text numberOfLines={1} className="flex-1 text-base font-black text-white">
                    🛒 {t('cart.viewCart')} · {restaurantName(cart.place, lang)}
                  </Text>
                </Row>
                <Text className="font-black text-white">{formatUsd(cart.total)}</Text>
              </Row>
            </Pressable>
          ) : null}

          {/* Categories, like Toters: tap one to open that kind of place (All stays on this page) */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2 pe-2">
            {([['all', '✨', t('home.catAll')], ['restaurant', '🍔', t('home.services.restaurants')], ['bakery', '🥖', t('home.services.bakeries')], ['shop', '🛍️', t('home.shopsRow')]] as [('all' | PlaceKind), string, string][])
              .filter(([k]) => k === 'all' || places.some((p) => (p.kind ?? 'restaurant') === k))
              .map(([k, emoji, label]) => (
                <Pressable
                  key={k}
                  onPress={() => (k === 'all' ? setCat('all') : listOf(k))}
                  accessibilityRole="button"
                  accessibilityState={{ selected: cat === k }}
                  className={`flex-row items-center gap-2 rounded-full px-4 py-2.5 ${cat === k ? 'bg-navy-deep' : 'bg-white'}`}
                >
                  <Text className="text-lg">{emoji}</Text>
                  <Text className={`font-black ${cat === k ? 'text-white' : 'text-navy'}`}>{label}</Text>
                </Pressable>
              ))}
          </ScrollView>

          {/* Kinds of food: each one opens the search for it */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-4 pe-2">
            {([['🍔', 'burger', 'burger'], ['🍕', 'pizza', 'pizza'], ['🍗', 'fast', 'chicken'], ['🥙', 'lebanese', 'shawarma'], ['🥪', 'sandwich', 'sandwich'], ['🍰', 'sweets', 'cake'], ['☕', 'coffee', 'coffee']] as [string, string, string][]).map(([emoji, key, q]) => (
              <Pressable key={key} onPress={() => go({ pathname: '/client/search', params: { q, cat: key } })} accessibilityRole="button" className="w-20 items-center gap-1.5">
                <View className="h-16 w-16 items-center justify-center rounded-full bg-white shadow-sm">
                  <Text style={{ fontSize: 32 }}>{emoji}</Text>
                </View>
                <Text numberOfLines={1} className="text-xs font-bold text-navy">{t(`home.cuisine.${key}`)}</Text>
              </Pressable>
            ))}
          </ScrollView>

          {/* Quick filters */}
          <Row className="gap-2">
            <Pressable
              onPress={() => go({ pathname: '/client/restaurants', params: { offers: '1' } })}
              accessibilityRole="button"
                            className={`flex-row items-center gap-2 rounded-full border px-4 py-2 border-gray-200 bg-white`}
            >
              <Text>🏷️</Text>
              <Text className={`font-bold text-navy`}>{t('home.offersPill')}</Text>
            </Pressable>
          </Row>

          {/* Services: two big tiles, then three smaller ones */}
          <Row className="gap-3">
            {tile('restaurants', IMG.restaurants, t('home.services.restaurants'), t('home.services.restaurantsSub'), () => listOf('restaurant'), true)}
            {places.some((p) => p.kind === 'bakery') ? tile('bakeries', IMG.bakeries, t('home.services.bakeries'), t('home.services.bakeriesSub'), () => listOf('bakery'), true) : null}
          </Row>
          {/* Laundry: one wide tile under restaurants & bakeries. One laundry → straight to it. */}
          {laundries.length ? (
            <Pressable
              onPress={() => (laundries.length === 1 ? go({ pathname: '/client/restaurant/[id]', params: { id: laundries[0].id } }) : listOf('shop'))}
              accessibilityRole="button"
              accessibilityLabel={t('home.services.laundry')}
              className="overflow-hidden rounded-3xl bg-navy-deep"
              style={{ height: 150 }}
            >
              <ImageBackground source={IMG.laundry} resizeMode="cover" style={{ flex: 1 }}>
                <View className="flex-1 justify-end p-3" style={{ backgroundColor: 'rgba(0,0,0,0.3)' }}>
                  {laundryDeal ? (
                    <View className="absolute start-3 top-3 rounded-full bg-brand px-3 py-1"><Text className="text-xs font-black text-navy-deep">-{laundryDeal}%</Text></View>
                  ) : null}
                  <Text className={`text-lg font-black text-white ${textStart}`} numberOfLines={1}>{t('home.services.laundry')}</Text>
                  <Text className={`text-xs text-white/80 ${textStart}`} numberOfLines={2}>{t('home.services.laundrySub')}</Text>
                </View>
              </ImageBackground>
            </Pressable>
          ) : null}
          <OfferReels />
          <Row className="gap-3">
            {tile('buy', IMG.buy, t('home.services.buy'), t('home.services.buySub'), () => send('STORE_ORDER'))}
            {tile('package', IMG.package, t('home.services.package'), t('home.services.packageSub'), () => send('PICKUP_DROPOFF'))}
          </Row>

          {showPoints && balance != null ? (
            <Pressable onPress={() => go('/client/points')} accessibilityRole="button">
              <Row className="items-center gap-3 rounded-3xl bg-white p-4 shadow-sm">
                <View className="h-12 w-12 items-center justify-center rounded-full bg-brand-light">
                  <Text className="text-2xl">⭐</Text>
                </View>
                <View className="flex-1">
                  <Text className={`text-base font-black text-navy ${textStart}`}>{t('points.homeCard', { points: balance.toLocaleString('en-US') })}</Text>
                  <Text className={`text-sm text-navy-soft ${textStart}`}>
                    {balance >= perDollar(settings)
                      ? t('points.homeCardSub', { usd: formatDollars(Math.floor(balance / perDollar(settings))) })
                      : t('points.homeCardSubNone')}
                  </Text>
                </View>
                <Text className="text-2xl text-brand">›</Text>
              </Row>
            </Pressable>
          ) : null}

          {recent.length ? (
            <View className="gap-3">
              <Text className={`text-xl font-black text-navy ${textStart}`}>🔁 {t('again.title')}</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-3 pe-2">
                {recent.map((o) => {
                  const place = o.restaurant_id ? places.find((p) => p.id === o.restaurant_id) : undefined;
                  const logo = place ? logoUrl(place) : null;
                  const firstLine = String(o.package_notes ?? '').split('\n')[0];
                  return (
                    <View key={o.id} className="w-56 gap-2 rounded-3xl bg-white p-3 shadow-sm">
                      <Row className="items-center gap-2">
                        <View className="h-10 w-10 items-center justify-center overflow-hidden rounded-xl bg-navy-deep">
                          {logo ? (
                            <Image source={{ uri: logo }} style={{ width: '100%', height: '100%' }} />
                          ) : (
                            <Text className="text-lg">{o.service_type === 'URGENT' ? '🏍️' : o.service_type === 'STORE_ORDER' ? '🛍️' : '📦'}</Text>
                          )}
                        </View>
                        <Text numberOfLines={1} className={`flex-1 font-black text-navy ${textStart}`}>
                          {place ? restaurantName(place, lang) : o.store_name || o.dropoff_address}
                        </Text>
                      </Row>
                      <Text numberOfLines={2} className={`min-h-[34px] text-xs text-gray-500 ${textStart}`}>{firstLine}</Text>
                      <Row className="items-center justify-between">
                        <Text className="text-xs font-bold text-navy-soft">{formatLbp(o.total_lbp, lang).split(' · ')[0]}</Text>
                        <Pressable
                          onPress={() => orderAgain(o)}
                          disabled={again === o.id}
                          className={`rounded-full px-3 py-1.5 ${again === o.id ? 'bg-cream' : 'bg-brand'}`}
                        >
                          <Text className="text-xs font-black text-navy-deep">{again === o.id ? '…' : t('again.button')}</Text>
                        </Pressable>
                      </Row>
                    </View>
                  );
                })}
              </ScrollView>
            </View>
          ) : null}

          {cat === 'all' || cat === 'restaurant' ? placeRow('restaurant', t('home.restaurantsRow')) : null}
          {cat === 'all' || cat === 'bakery' ? placeRow('bakery', t('home.bakeriesRow')) : null}
          {cat === 'all' || cat === 'shop' ? placeRow('shop', t('home.shopsRow')) : null}

          {/* Talk to SAREE3 */}
          {ASSISTANT_HIDDEN ? null : <Pressable onPress={() => go('/client/assistant')} className="overflow-hidden rounded-3xl bg-navy-deep">
            <Row className="items-center gap-4 p-4">
              <Image source={IMG.assistant} style={{ width: 72, height: 72, borderRadius: 36 }} />
              <View className="flex-1">
                <Text className={`text-lg font-black text-white ${textStart}`}>🎤 {t('home.assistantTitle')}</Text>
                <Text className={`text-sm text-white/70 ${textStart}`}>{t('home.assistantSub')}</Text>
              </View>
              <Text className="text-2xl text-brand">›</Text>
            </Row>
          </Pressable>}
        </View>
      </ScrollView>
      <SupportFab context="home" />
    </SafeAreaView>
  );
}
