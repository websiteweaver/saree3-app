import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Image, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { MophPrices, pickedLines, type PickedDrug } from '@/components/MophPrices';
import { PastOrders } from '@/components/PastOrders';
import { Button, Card, Chip, Field, Row } from '@/components/ui';
import { formatLbp } from '@/lib/format';
import { useFavorites } from '@/lib/favorites';
import {
  categoryName,
  sectionEmoji,
  beirutToday,
  getMenu,
  groupMenu,
  itemImageUrl,
  itemName,
  logoUrl,
  menuImageUrl,
  PHARMACY_HIDDEN,
  restaurantName,
} from '@/lib/restaurants';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/AuthProvider';
import { useCart } from '@/providers/CartProvider';
import { useI18n } from '@/providers/LanguageProvider';
import type { MenuItem, Restaurant } from '@/types/db';
import { hoursLabel, openNow } from '@/lib/hours';
import { dishOfferPct, getOffers, offerDaysLabel, offerLive, offerPrice, posterLive, posterUrl, type RestaurantOffer, type RestaurantPoster } from '@/lib/offers';

/** Yes/no question that also works on the website (Alert buttons don't). */
function confirm(title: string, body: string, yes: string, no: string, onYes: () => void) {
  if (Platform.OS === 'web') {
    if (globalThis.confirm?.(`${title}\n\n${body}`)) onYes();
    return;
  }
  Alert.alert(title, body, [{ text: no, style: 'cancel' }, { text: yes, style: 'destructive', onPress: onYes }]);
}

/**
 * One restaurant's menu. Items go into the cart (one restaurant at a time);
 * "View cart" leads to checkout. Nothing is booked here.
 */
export default function RestaurantMenu() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, lang, textStart } = useI18n();
  const insets = useSafeAreaInsets();
  const [restaurant, setRestaurant] = useState<Restaurant | null>(null);
  const [items, setItems] = useState<MenuItem[]>([]);
  const { session } = useAuth();
  const cart = useCart();
  const fav = useFavorites(session?.user.id);
  const [request, setRequest] = useState('');
  const [drugs, setDrugs] = useState<PickedDrug[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [selId, setSelId] = useState<string | null>(null);
  const [menuRatio, setMenuRatio] = useState(1.6);
  const { width: screenW } = useWindowDimensions();

  useEffect(() => {
    if (!id) return;
    setRequest('');
    setDrugs([]);
    setLoaded(false);
    supabase.from('restaurants').select('*').eq('id', id).maybeSingle().then(({ data }) => {
      const r = (data as Restaurant) ?? null;
      // A link, a notification or an old favourite to a pharmacy: the app doesn't offer pharmacies (pharmacies are switched off, see PHARMACY_HIDDEN).
      if (PHARMACY_HIDDEN && r?.kind === 'pharmacy') { router.replace('/client'); return; }
      setRestaurant(r);
    });
    getMenu(id, true, true).then((m) => { setItems(m); setLoaded(true); });
    getOffers(id).then(setOffers);
    supabase.from('restaurant_posters').select('*').eq('restaurant_id', id).eq('is_active', true).order('created_at', { ascending: false })
      .then(({ data }) => setPosters((data as RestaurantPoster[]) ?? []));
    beirutToday().then(setToday);
  }, [id]);

  // The restaurant's own offers (e.g. 25% Mon–Thu): live ones lower the dish price right here.
  const [offers, setOffers] = useState<RestaurantOffer[]>([]);
  const [posters, setPosters] = useState<RestaurantPoster[]>([]);
  const [today, setToday] = useState<string | null>(null);
  const liveOffers = useMemo(() => offers.filter((o) => offerLive(o, today)), [offers, today]);
  // The crossed-out price: the dish's "before" price when it has one (compare_lbp), else its normal price.
  const basePrice = useMemo(() => new Map(items.map((i) => [i.id, Math.max(Number(i.price_lbp), Number(i.compare_lbp ?? 0))])), [items]);
  const pricedItems = useMemo(() => items.map((i) => {
    const pct = dishOfferPct(i, liveOffers, today);
    return pct ? { ...i, price_lbp: offerPrice(Number(i.price_lbp), pct) } : i;
  }), [items, liveOffers, today]);

  // First-order offer for this customer here (0 = none).
  const [offerPct, setOfferPct] = useState(0);
  useEffect(() => {
    if (!id || !session?.user.id) { setOfferPct(0); return; }
    supabase.rpc('my_first_order_offer', { p_restaurant: id }).then(({ data }) => setOfferPct(Number(data ?? 0)));
  }, [id, session?.user.id]);

  const sections = useMemo(() => {
    const all = groupMenu(pricedItems);
    // Dishes on a live offer (not the whole menu) get their own section at the very top.
    const onOffer = pricedItems.filter((i) => i.is_available && Number(i.price_lbp) < (basePrice.get(i.id) ?? 0));
    // A section holding a dish that a live offer image points at (e.g. "Crazy Offer") goes first too.
    const posterCats = new Set(posters.filter((p) => posterLive(p, today) && p.menu_item_id).map((p) => items.find((i) => i.id === p.menu_item_id)?.category).filter(Boolean));
    const ordered = [...all.filter((s) => s.items.some((i) => posterCats.has(i.category))), ...all.filter((s) => !s.items.some((i) => posterCats.has(i.category)))];
    return onOffer.length && onOffer.length < pricedItems.length * 0.6 ? [{ key: '__offers', items: onOffer }, ...ordered] : ordered;
  }, [pricedItems, basePrice, posters, items, today]);
  const inCart = !!restaurant && cart.place?.id === restaurant.id;
  const count = inCart ? cart.count : 0;
  const canOrder = !!restaurant && restaurant.lat != null && restaurant.lng != null;
  // Pharmacies (and any place without a menu): the customer writes what they need.
  // A restaurant with nothing on today (e.g. all its dishes are "daily" and none is switched on) says so;
  // only pharmacies and shops without a menu get the "write what you need" form.
  const freeText = !!restaurant && (restaurant.kind === 'pharmacy' || (restaurant.kind === 'shop' && loaded && !items.length));
  const noMenuToday = !!restaurant && !freeText && loaded && !items.length;

  const change = (item: MenuItem, by: number) => {
    if (!restaurant) return;
    if (cart.add(restaurant, item, by)) return;
    confirm(
      t('cart.otherTitle'),
      t('cart.otherBody', { name: cart.place ? restaurantName(cart.place, lang) : '' }),
      t('cart.otherYes'),
      t('common.cancel'),
      () => {
        cart.clear();
        cart.fill(restaurant, [{ id: item.id, name: item.name, name_en: item.name_en, category: item.category, price_lbp: Number(item.price_lbp), image_path: item.image_path, qty: 1 }]);
      },
    );
  };

  const orderRequest = () => {
    if (!restaurant || !canOrder || (!request.trim() && !drugs.length)) return;
    // Drugs picked from the Ministry price list go first, with their official prices; the total is the goods estimate.
    const notes = [drugs.length ? pickedLines(drugs, lang) : '', request.trim()].filter(Boolean).join('\n');
    const drugTotal = drugs.reduce((s, d) => s + d.price_lbp * d.qty, 0);
    router.push({
      pathname: '/client/send',
      params: {
        service: 'STORE_ORDER',
        pLat: String(restaurant.lat),
        pLng: String(restaurant.lng),
        pAddr: restaurant.address || restaurant.name_ar,
        store: restaurant.name,
        notes,
        goods: drugTotal ? String(drugTotal) : '', // else unknown until the receipt: the customer gives an estimate on the order screen
        gcur: 'LBP',
        k: String(Date.now()),
      },
    });
  };

  const logo = restaurant ? logoUrl(restaurant) : null;

  // Section tabs (like noknok/Toters): appear once you scroll into the menu, tap one to jump to it.
  const scrollRef = useRef<ScrollView>(null);
  const tabsRef = useRef<ScrollView>(null);
  const sectionY = useRef<Record<string, number>>({});
  const [scrollY, setScrollY] = useState(0);
  const [activeSection, setActiveSection] = useState<string | null>(null);
  const sectionLabel = (s: (typeof sections)[number]) =>
    s.key === '__offers' ? `🔥 ${t('restaurants.onOffer')}` : `${sectionEmoji(s.items[0].category_en, s.items[0].category)} ${categoryName(s.items[0], lang)}`;
  const firstY = sections.length ? sectionY.current[sections[0].key] : undefined;
  // The bar (with a back button) shows as soon as the header scrolls away, so going back never needs a scroll up.
  const showTabs = scrollY > 90 || (firstY != null && sections.length > 1 && scrollY > firstY - 12);
  // Same screen reused for another restaurant: start from the top, not where the last menu was left.
  useEffect(() => {
    sectionY.current = {};
    setScrollY(0);
    setActiveSection(null);
    scrollRef.current?.scrollTo({ y: 0, animated: false });
    tabsRef.current?.scrollTo({ x: 0, animated: false });
  }, [id]);
  const onScroll = (y: number) => {
    setScrollY(y);
    let cur: string | null = null;
    for (const s of sections) {
      const sy = sectionY.current[s.key];
      if (sy != null && sy <= y + 70) cur = s.key;
    }
    if (cur !== activeSection) setActiveSection(cur);
  };

  return (
    <SafeAreaView edges={['top']} className="flex-1 bg-cream">
      <KeyboardAvoidingView className="flex-1" behavior="padding">
        <ScrollView
          key={id}
          ref={scrollRef}
          onScroll={(e) => onScroll(e.nativeEvent.contentOffset.y)}
          scrollEventThrottle={64}
          contentContainerClassName="gap-4 p-4" contentContainerStyle={{ paddingBottom: (count ? 120 : 40) + (Platform.OS === 'android' ? insets.bottom : 0) }}>
          {!session ? (
            <Pressable onPress={() => router.push('/auth/sign-in')} accessibilityRole="button" className="rounded-2xl bg-brand-light px-4 py-3">
              <Text className={`font-bold text-navy ${textStart}`}>{t('guest.cartNotice')}</Text>
            </Pressable>
          ) : null}
          <Row className="items-center gap-3">
            <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/client'))} accessibilityRole="button" accessibilityLabel={t('common.back')} className="h-10 w-10 items-center justify-center rounded-full bg-white">
              <Text className="text-lg text-navy">{lang === 'ar' ? '→' : '←'}</Text>
            </Pressable>
            <View className="h-16 w-16 overflow-hidden rounded-2xl bg-white">
              {logo ? <Image source={{ uri: logo }} style={{ width: '100%', height: '100%' }} resizeMode="cover" /> : null}
            </View>
            <View className="flex-1">
              <Text className={`text-2xl font-black text-navy ${textStart}`}>{restaurant ? restaurantName(restaurant, lang) : ''}</Text>
              {restaurant?.tagline ? <Text className={`text-sm text-gray-500 ${textStart}`}>{restaurant.tagline}</Text> : null}
            </View>
            {restaurant ? (
              <Pressable
                onPress={() => fav.toggle({ restaurantId: restaurant.id })}
                accessibilityRole="button"
                accessibilityLabel={t('fav.title')}
                className="h-10 w-10 items-center justify-center rounded-full bg-white"
              >
                <Text className="text-xl">{fav.isFav({ restaurantId: restaurant.id }) ? '❤️' : '🤍'}</Text>
              </Pressable>
            ) : null}
          </Row>
          {restaurant && !openNow(restaurant) ? (
            <Card className="bg-danger/10">
              <Text className={`font-black text-danger ${textStart}`}>🔒 {t('kitchen.customer.closedNow')}</Text>
              <Text className={`mt-1 text-sm font-semibold text-navy ${textStart}`}>🕒 {t('schedule.closedPreorder')}</Text>
              {hoursLabel(restaurant, lang) ? <Text className={`mt-1 text-sm text-danger ${textStart}`}>🕙 {t('kitchen.customer.hours', { hours: hoursLabel(restaurant, lang)! })}</Text> : null}
            </Card>
          ) : hoursLabel(restaurant, lang) ? (
            <Text className={`text-sm font-semibold text-gray-500 ${textStart}`}>🕙 {t('kitchen.customer.hours', { hours: hoursLabel(restaurant, lang)! })}</Text>
          ) : null}

          {posters.filter((p) => posterLive(p, today)).length ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-3">
              {posters.filter((p) => posterLive(p, today)).map((p) => {
                const linked = p.menu_item_id ? items.find((i) => i.id === p.menu_item_id && i.is_available) : undefined;
                return (
                  <View key={p.id} style={{ width: 200 }} className="gap-2">
                    <Image source={{ uri: posterUrl(p.image_path) }} style={{ width: 200, height: 356, borderRadius: 20 }} resizeMode="cover" />
                    {linked ? (
                      <Pressable onPress={() => change(linked, 1)} disabled={!canOrder} className={`items-center rounded-full px-4 py-3 ${canOrder ? 'bg-brand' : 'bg-cream'}`}>
                        <Text className="font-black text-navy-deep">＋ {t('offers.posterOrder')} · {formatLbp(linked.price_lbp, lang)}</Text>
                      </Pressable>
                    ) : null}
                  </View>
                );
              })}
            </ScrollView>
          ) : null}

          {liveOffers.map((o) => (
            <View key={o.id} className="rounded-2xl bg-danger px-4 py-3">
              <Text className={`text-base font-black text-white ${textStart}`}>🔥 {t('restaurants.offerBanner', { pct: o.pct, days: offerDaysLabel(o.days, lang) })}{o.applies_to === 'ALL' ? '' : ` · ${o.applies_to === 'CATEGORY' ? o.category : t('restaurants.offerSelected')}`}</Text>
              {o.ends_on || o.note_ar || o.note_en ? (
                <Text className={`text-xs text-white ${textStart}`}>{[(lang === 'ar' ? o.note_ar : o.note_en) || o.note_ar, o.ends_on ? t('restaurants.offerUntil', { date: new Date(`${o.ends_on}T12:00:00`).toLocaleDateString(lang === 'ar' ? 'ar-LB' : lang === 'fr' ? 'fr-FR' : 'en-GB', { day: 'numeric', month: 'short' }) }) : ''].filter(Boolean).join(' · ')}</Text>
              ) : null}
            </View>
          ))}
          {offerPct > 0 ? (
            <View className="rounded-2xl bg-brand px-4 py-3">
              <Text className={`text-base font-black text-white ${textStart}`}>{t('offer.firstOrderTitle', { pct: offerPct })}</Text>
              <Text className={`text-xs text-white ${textStart}`}>{t('offer.firstOrderBody')}</Text>
            </View>
          ) : null}

          {restaurant?.kind === 'pharmacy' ? (
            <Pressable onPress={() => router.push({ pathname: '/client/chat/[place]', params: { place: restaurant.id, q: request.trim() || undefined } })}
              className="flex-row items-center gap-3 rounded-2xl bg-navy px-4 py-3" accessibilityRole="button">
              <Text className="text-2xl">💬</Text>
              <View className="flex-1">
                <Text className={`font-black text-white ${textStart}`}>{t('placeChat.askPharmacy')}</Text>
                <Text className={`text-xs text-white/80 ${textStart}`}>{t('placeChat.askPharmacySub')}</Text>
              </View>
            </Pressable>
          ) : null}

          {restaurant?.flow === 'laundry' ? (
            <View className="rounded-2xl bg-navy px-4 py-3">
              <Text className={`text-base font-black text-white ${textStart}`}>🧺 {t('laundry.howTitle')}</Text>
              <Text className={`mt-1 text-sm leading-5 text-white ${textStart}`}>{t('laundry.howBody')}</Text>
            </View>
          ) : null}

          {id && canOrder ? <PastOrders restaurantId={id} userId={session?.user.id} /> : null}

          {restaurant && menuImageUrl(restaurant) ? (
            <Pressable onPress={() => setShowMenu(true)} className="items-center rounded-2xl border-2 border-brand bg-white py-3">
              <Text className="font-black text-brand-ink">{t('restaurants.fullMenu')}</Text>
            </Pressable>
          ) : null}

          {restaurant && !canOrder ? (
            <Card className="bg-brand-light">
              <Text className="text-center font-bold text-navy">{t('restaurants.notReady')}</Text>
            </Card>
          ) : null}

          {restaurant?.kind === 'pharmacy' && canOrder ? <MophPrices picked={drugs} onChange={setDrugs} /> : null}

          {noMenuToday ? (
            <Card>
              <Text className={`text-center text-base font-bold text-navy ${textStart}`}>🍽️ {t('restaurants.noMenuToday')}</Text>
            </Card>
          ) : null}

          {freeText && canOrder ? (
            <Card className="gap-3">
              <Field
                label={t('restaurants.request')}
                placeholder={t('restaurants.requestPlaceholder')}
                value={request}
                onChangeText={setRequest}
                multiline
                numberOfLines={5}
                maxLength={600}
                style={{ minHeight: 110, textAlignVertical: 'top' }}
              />
              <Text className={`text-sm text-gray-500 ${textStart}`}>{t('restaurants.requestHow')}</Text>
              <Button title={t('restaurants.continue')} onPress={orderRequest} disabled={!request.trim() && !drugs.length} />
            </Card>
          ) : null}

          {sections.map((s) => (
            <View key={s.key} className="gap-2" onLayout={(e) => { sectionY.current[s.key] = e.nativeEvent.layout.y; }}>
              <Text className={`text-lg font-black text-navy ${textStart}`}>{sectionLabel(s)}</Text>
              {s.items.map((it) => {
                const was = basePrice.get(it.id) ?? Number(it.price_lbp);
                const qty = inCart ? cart.qtyOf(it.id) : 0;
                const hearted = fav.isFav({ itemId: it.id });
                return (
                  <Pressable key={`${s.key}-${it.id}`} onPress={() => setSelId(it.id)} accessibilityRole="button" accessibilityLabel={itemName(it, lang)}>
                  <Card className={it.is_available ? '' : 'opacity-50'}>
                    <Row className="items-center gap-3">
                      {it.image_path ? (
                        <Image source={{ uri: itemImageUrl(it)! }} style={{ width: 64, height: 64, borderRadius: 14 }} resizeMode="cover" />
                      ) : null}
                      <View className="flex-1">
                        <Row className="items-start gap-1">
                          <Text className={`flex-1 text-base font-bold text-navy ${textStart}`}>{itemName(it, lang)}</Text>
                          <Pressable onPress={() => fav.toggle({ itemId: it.id })} hitSlop={10} accessibilityLabel={t('fav.title')}>
                            <Text className="text-base">{hearted ? '❤️' : '🤍'}</Text>
                          </Pressable>
                        </Row>
                        {it.description ? <Text className={`text-sm text-gray-500 ${textStart}`}>{it.description}</Text> : null}
                        {Number(it.price_lbp) < was ? (
                          <Row className="mt-1 flex-wrap items-center gap-2">
                            <Text className="font-black text-brand-ink">{formatLbp(it.price_lbp, lang)}</Text>
                            <Text className="text-sm text-gray-400 line-through">{formatLbp(was, lang)}</Text>
                            <View className="rounded-md bg-danger px-1.5 py-0.5"><Text className="text-[11px] font-black text-white">-{Math.round((1 - Number(it.price_lbp) / was) * 100)}%</Text></View>
                          </Row>
                        ) : (
                          <Text className={`mt-1 font-black text-brand-ink ${textStart}`}>{formatLbp(it.price_lbp, lang)}</Text>
                        )}
                      </View>
                      {!it.is_available ? (
                        <View className="rounded-full bg-navy/10 px-3 py-1.5"><Text className="text-xs font-black text-gray-500">{t('restaurants.soldOut')}</Text></View>
                      ) : qty ? (
                        <Row className="items-center gap-2">
                          <Pressable onPress={() => change(it, -1)} accessibilityLabel="−" className="h-9 w-9 items-center justify-center rounded-full bg-cream">
                            <Text className="text-lg font-black text-navy">−</Text>
                          </Pressable>
                          <Text className="min-w-[20px] text-center text-base font-black text-navy">{qty}</Text>
                          <Pressable onPress={() => change(it, 1)} accessibilityLabel="+" className="h-9 w-9 items-center justify-center rounded-full bg-brand">
                            <Text className="text-lg font-black text-navy-deep">+</Text>
                          </Pressable>
                        </Row>
                      ) : (
                        <Pressable onPress={() => change(it, 1)} disabled={!canOrder} className={`rounded-full px-4 py-2 ${canOrder ? 'bg-brand' : 'bg-cream'}`}>
                          <Text className="font-bold text-navy-deep">＋ {t('restaurants.add')}</Text>
                        </Pressable>
                      )}
                    </Row>
                  </Card>
                  </Pressable>
                );
              })}
            </View>
          ))}
        </ScrollView>

        {showTabs ? (
          <View className="absolute left-0 right-0 top-0 flex-row items-center border-b border-black/10 bg-cream py-2 ps-3 shadow-sm">
            <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/client'))} accessibilityRole="button" accessibilityLabel={t('common.back')} className="h-10 w-10 items-center justify-center rounded-full bg-white">
              <Text className="text-lg text-navy">{lang === 'ar' ? '→' : '←'}</Text>
            </Pressable>
            <ScrollView ref={tabsRef} horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2 px-3" className="flex-1">
              {sections.map((s) => (
                <Chip
                  key={s.key}
                  label={sectionLabel(s)}
                  active={activeSection === s.key}
                  onPress={() => scrollRef.current?.scrollTo({ y: Math.max(0, (sectionY.current[s.key] ?? 0) - 56), animated: true })}
                />
              ))}
            </ScrollView>
          </View>
        ) : null}

        {count ? (
          <View className="absolute bottom-0 left-0 right-0 px-4 pt-2" style={{ paddingBottom: Math.max(insets.bottom, 12) }}>
            <Pressable onPress={() => router.push('/client/cart')} accessibilityRole="button" className="rounded-3xl bg-navy px-5 py-4">
              <Row className="items-center justify-between">
                <Row className="items-center gap-2">
                  <View className="h-8 min-w-[32px] items-center justify-center rounded-full bg-brand px-2">
                    <Text className="font-black text-navy-deep">{count}</Text>
                  </View>
                  <Text className="text-lg font-black text-white">{t('cart.viewCart')}</Text>
                </Row>
                <Text className="text-base font-black text-white">{formatLbp(cart.total, lang)}</Text>
              </Row>
            </Pressable>
          </View>
        ) : null}
      </KeyboardAvoidingView>

      {(() => {
          const it = selId ? pricedItems.find((i) => i.id === selId) : undefined;
          if (!it) return null;
          const was = basePrice.get(it.id) ?? Number(it.price_lbp);
          const qty = inCart ? cart.qtyOf(it.id) : 0;
          return (
            <Modal visible animationType="slide" onRequestClose={() => setSelId(null)}>
              <View className="flex-1 bg-cream">
                <ScrollView contentContainerClassName="pb-6">
                  {it.image_path ? (
                    <Image source={{ uri: itemImageUrl(it)! }} style={{ width: '100%', height: 320 }} resizeMode="cover" />
                  ) : (
                    <View style={{ width: '100%', height: 200 }} className="items-center justify-center bg-brand/20"><Text style={{ fontSize: 64 }}>🍽️</Text></View>
                  )}
                  <View className="gap-3 p-5">
                    <Text className={`text-2xl font-black text-navy ${textStart}`}>{itemName(it, lang)}</Text>
                    {Number(it.price_lbp) < was ? (
                      <Row className="items-center gap-2">
                        <Text className="text-xl font-black text-brand-ink">{formatLbp(it.price_lbp, lang)}</Text>
                        <Text className="text-base text-gray-400 line-through">{formatLbp(was, lang)}</Text>
                      </Row>
                    ) : (
                      <Text className={`text-xl font-black text-brand-ink ${textStart}`}>{formatLbp(it.price_lbp, lang)}</Text>
                    )}
                    {it.description ? <Text className={`text-base leading-6 text-gray-600 ${textStart}`}>{it.description}</Text> : null}
                  </View>
                </ScrollView>
                <Pressable onPress={() => setSelId(null)} accessibilityRole="button" accessibilityLabel={t('common.back')}
                  className="absolute left-4 top-12 h-11 w-11 items-center justify-center rounded-full bg-white shadow">
                  <Text className="text-xl font-black text-navy">✕</Text>
                </Pressable>
                <View className="border-t border-black/10 bg-white p-4">
                  {!it.is_available ? (
                    <View className="items-center rounded-full bg-navy/10 py-4"><Text className="font-black text-gray-500">{t('restaurants.soldOut')}</Text></View>
                  ) : qty ? (
                    <Row className="items-center justify-between gap-3">
                      <Row className="items-center gap-4">
                        <Pressable onPress={() => change(it, -1)} accessibilityLabel="−" className="h-12 w-12 items-center justify-center rounded-full bg-cream"><Text className="text-2xl font-black text-navy">−</Text></Pressable>
                        <Text className="min-w-[28px] text-center text-xl font-black text-navy">{qty}</Text>
                        <Pressable onPress={() => change(it, 1)} accessibilityLabel="+" className="h-12 w-12 items-center justify-center rounded-full bg-brand"><Text className="text-2xl font-black text-navy-deep">+</Text></Pressable>
                      </Row>
                      <Pressable onPress={() => setSelId(null)} className="flex-1 items-center rounded-full bg-brand py-4"><Text className="font-black text-navy-deep">✓ {formatLbp(Number(it.price_lbp) * qty, lang)}</Text></Pressable>
                    </Row>
                  ) : (
                    <Pressable onPress={() => change(it, 1)} disabled={!canOrder} className={`items-center rounded-full py-4 ${canOrder ? 'bg-brand' : 'bg-cream'}`}>
                      <Text className="text-base font-black text-navy-deep">＋ {t('restaurants.add')} · {formatLbp(it.price_lbp, lang)}</Text>
                    </Pressable>
                  )}
                </View>
              </View>
            </Modal>
          );
      })()}

      {restaurant && menuImageUrl(restaurant) ? (
        <Modal visible={showMenu} animationType="slide" onRequestClose={() => setShowMenu(false)}>
          <SafeAreaView className="flex-1 bg-black">
            <Pressable onPress={() => setShowMenu(false)} className="self-end px-5 py-3" accessibilityRole="button" accessibilityLabel={t('common.close')}>
              <Text className="text-2xl font-black text-white">✕</Text>
            </Pressable>
            <ScrollView maximumZoomScale={3} minimumZoomScale={1} contentContainerStyle={{ paddingBottom: 40 }}>
              <Image
                source={{ uri: menuImageUrl(restaurant)! }}
                style={{ width: screenW, height: screenW * menuRatio }}
                resizeMode="contain"
                onLoad={(e) => {
                  const { width, height } = e.nativeEvent.source;
                  if (width && height) setMenuRatio(height / width);
                }}
              />
            </ScrollView>
          </SafeAreaView>
        </Modal>
      ) : null}
    </SafeAreaView>
  );
}
