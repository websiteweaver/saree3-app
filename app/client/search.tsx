import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Image, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, Row } from '@/components/ui';
import { formatLbp } from '@/lib/format';
import { searchPlaces, type Place } from '@/lib/geocode';
import { dishOfferPct, offerPrice, type RestaurantOffer } from '@/lib/offers';
import { beirutToday, itemImageUrl, logoUrl, PHARMACY_HIDDEN } from '@/lib/restaurants';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/AuthProvider';
import { useI18n } from '@/providers/LanguageProvider';
import type { ServiceType } from '@/types/db';

type Hit = { kind: 'order' | 'area' | 'shop'; id: string; title: string; subtitle: string | null; extra: Record<string, any> };
type Help = { q: string; a: string };
/** search_dishes (migration 054): restaurants and dishes/products by name, section or description. */
type Food = {
  kind: 'restaurant' | 'item'; restaurant_id: string; restaurant_name: string; restaurant_name_ar: string; logo_path: string | null;
  item_id: string | null; name: string | null; name_en: string | null; category: string | null; price_lbp: number | null;
  image_path: string | null; is_available: boolean;
};

// Arabic-friendly folding, the same idea as normalize_search() in the database.
const fold = (s: string) =>
  s.toLowerCase().replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[ً-ْـ]/g, '').trim();

const SERVICE_WORDS: Array<{ service: ServiceType; words: string[] }> = [
  { service: 'URGENT', words: ['ride', 'moto', 'motorcycle', 'passenger', 'مشوار', 'موتو', 'توصيله شخص', 'ركوب'] },
  { service: 'STORE_ORDER', words: ['store', 'restaurant', 'buy', 'order from', 'shop', 'محل', 'مطعم', 'اشتري', 'اطلب من'] },
  { service: 'PICKUP_DROPOFF', words: ['send', 'parcel', 'package', 'envelope', 'deliver', 'ابعت', 'غرض', 'ظرف', 'طرد', 'وصل'] },
];

/** The same live offers the menu applies, so a dish costs the same in search as on the restaurant's page. */
async function withOffers(foods: Food[]): Promise<Food[]> {
  const ids = [...new Set(foods.filter((f) => f.kind === 'item').map((f) => f.restaurant_id))];
  if (!ids.length) return foods;
  const [{ data }, today] = await Promise.all([supabase.from('menu_offers').select('*').in('restaurant_id', ids).eq('is_active', true), beirutToday()]);
  const offers = (data as (RestaurantOffer & { restaurant_id: string })[]) ?? [];
  return foods.map((f) => {
    if (f.kind !== 'item' || !f.item_id || f.price_lbp == null) return f;
    const pct = dishOfferPct({ id: f.item_id, category: f.category ?? '' }, offers.filter((o) => o.restaurant_id === f.restaurant_id), today);
    return pct ? { ...f, price_lbp: offerPrice(Number(f.price_lbp), pct) } : f;
  });
}

/** "burger, fries, cola" (typed or pasted, one per line) searches each item and merges the results. */
async function searchDishes(q: string): Promise<{ data: Food[] }> {
  const terms = q.split(/[,\n،;+]/).map((x) => x.trim()).filter((x) => fold(x).length >= 2).slice(0, 6);
  if (terms.length < 2) {
    const { data } = await supabase.rpc('search_dishes', { p_q: q.trim(), p_limit: 30 });
    return { data: await withOffers((data as Food[]) ?? []) };
  }
  const all = await Promise.all(terms.map((x) => supabase.rpc('search_dishes', { p_q: x, p_limit: 12 })));
  const seen = new Set<string>();
  const out: Food[] = [];
  for (const { data } of all) for (const f of (data as Food[]) ?? []) {
    const key = `${f.restaurant_id}:${f.item_id ?? ''}`;
    if (!seen.has(key)) { seen.add(key); out.push(f); }
  }
  return { data: await withOffers(out) };
}

/** One box for everything: orders, areas, shops, services and help. */
export default function Search() {
  const { t, list, lang, isRTL } = useI18n();
  const signedIn = !!useAuth().session;
  const params = useLocalSearchParams<{ q?: string; cat?: string }>();
  const [q, setQ] = useState(params.q ?? '');
  // The search tab stays open between visits: a new word from the home screen (Pizza, Coffee…) must replace the old one.
  // A category tile (Burger, Pizza…) searches inside the app without typing its word in the box.
  const [cat, setCat] = useState<string | null>(params.cat ? String(params.cat) : null);
  useEffect(() => { if (params.q != null) { setQ(String(params.q)); setCat(params.cat ? String(params.cat) : null); } }, [params.q, params.cat]);
  const [hits, setHits] = useState<Hit[]>([]);
  const [places, setPlaces] = useState<Place[]>([]);
  const [food, setFood] = useState<Food[]>([]);
  const [tab, setTab] = useState<'all' | 'places' | 'items' | 'buy'>('all');
  const [loading, setLoading] = useState(false);
  const help = list<Help>('search.help');
  const folded = fold(q);

  useEffect(() => {
    if (folded.length < 2) {
      setHits([]);
      setPlaces([]);
      setFood([]);
      return;
    }
    // Each source shows up as soon as it answers: the map lookup is the slow one and must not hold the dishes back.
    let alive = true;
    const handle = setTimeout(async () => {
      setLoading(true);
      let pharmacyIds = new Set<string>();
      if (PHARMACY_HIDDEN) {
        const { data: ph } = await supabase.from('restaurants').select('id').eq('kind', 'pharmacy');
        pharmacyIds = new Set(((ph as { id: string }[]) ?? []).map((p) => p.id));
      }
      const mine = signedIn ? supabase.rpc('app_search', { p_q: q.trim(), p_limit: 8 }) : Promise.resolve({ data: [] });
      const dishes = searchDishes(q);
      const map = searchPlaces(q.trim(), null, lang);
      // Dishes and your own data first (fast, our database).
      Promise.all([mine, dishes]).then(([{ data }, { data: f }]) => {
        if (!alive) return;
        setHits(((data as Hit[]) ?? []).filter((h) => !pharmacyIds.has(h.id)));
        setFood(((f as Food[]) ?? []).filter((x) => !pharmacyIds.has(x.restaurant_id)));
        setLoading(false);
      }).catch(() => alive && setLoading(false));
      // Real places from the map arrive later.
      map.then((found) => {
        if (!alive) return;
        // The map lists the same shop more than once: keep one per name + street (or per spot within ~100 m).
        const seen: Place[] = [];
        for (const f of found) {
          const name = f.label.trim().toLowerCase();
          const dup = seen.some((o) =>
            o.label.trim().toLowerCase() === name &&
            ((o.detail ?? '') === (f.detail ?? '') || (Math.abs(o.latitude - f.latitude) < 0.001 && Math.abs(o.longitude - f.longitude) < 0.001)));
          if (!dup) seen.push(f);
        }
        setPlaces(seen.slice(0, 8));
      }).catch(() => {});
    }, 300);
    return () => { alive = false; clearTimeout(handle); };
  }, [q, folded, lang, signedIn]);

  const services = useMemo(
    () => (folded.length < 2 ? [] : SERVICE_WORDS.filter((s) => s.service !== 'URGENT' && s.words.some((w) => folded.includes(fold(w))))),
    [folded],
  );
  const helpHits = useMemo(
    () => (folded.length < 2 ? [] : help.filter((h) => fold(h.q).includes(folded) || fold(h.a).includes(folded)).slice(0, 3)),
    [folded, help],
  );

  const orders = hits.filter((h) => h.kind === 'order');
  const areas = hits.filter((h) => h.kind === 'area');
  const shops = hits.filter((h) => h.kind === 'shop');
  const foodPlaces = food.filter((f) => f.kind === 'restaurant');
  const dishes = food.filter((f) => f.kind === 'item');
  const empty = folded.length >= 2 && !loading && !hits.length && !places.length && !services.length && !helpHits.length && !food.length;
  const openRestaurant = (id: string) => router.push({ pathname: '/client/restaurant/[id]', params: { id } });

  // A shop or café from the map (not on SAREE3 yet): "Buy for me" from it. The place is the pickup,
  // the customer writes what they want and picks where to deliver.
  const buyFrom = (p: { label: string; detail?: string; latitude: number; longitude: number }) =>
    router.push({ pathname: '/client/send', params: {
      pLat: String(p.latitude), pLng: String(p.longitude), pAddr: [p.label, p.detail].filter(Boolean).join('، '),
      store: p.label, k: String(Date.now()) } });

  const openMapAt = (lat: number, lng: number, service: ServiceType = 'PICKUP_DROPOFF') =>
    router.push({ pathname: '/client/send', params: { lat: String(lat), lng: String(lng), service } });

  return (
    <SafeAreaView className="flex-1 bg-cream">
      <View className="gap-2 px-5 pb-2 pt-3">
        <Row className="items-center gap-2">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('common.back')}
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/client'))}
            className="h-12 w-12 items-center justify-center rounded-2xl bg-white"
          >
            <Text className="text-xl font-bold text-navy">{isRTL ? '→' : '←'}</Text>
          </Pressable>
          <TextInput
            value={cat ? '' : q}
            onChangeText={(v) => { setCat(null); setQ(v); }}
            autoFocus={!cat}
            placeholder={cat ? t(`home.cuisine.${cat}`) : t('search.placeholder')}
            returnKeyType="search"
            className="h-12 flex-1 rounded-2xl border border-gray-200 bg-white px-4 text-navy"
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('assistant.title')}
            onPress={() => router.push('/client/assistant')}
            className="h-12 w-12 items-center justify-center rounded-2xl bg-navy"
          >
            <Text className="text-xl">🎤</Text>
          </Pressable>
        </Row>
        {folded.length < 2 ? <Text className="text-gray-500">{t('search.hint')}</Text> : null}
        {cat ? <Text className="text-xl font-black text-navy">{t(`home.cuisine.${cat}`)}</Text> : null}
      </View>

      {folded.length >= 2 ? (
        <Row className="gap-2 px-5 pb-2">
          {(['all', 'places', 'items', 'buy'] as const).map((k) => (
            <Pressable key={k} onPress={() => setTab(k)} className={`rounded-full px-4 py-2 ${tab === k ? 'bg-navy' : 'bg-white'}`}>
              <Text className={`font-bold ${tab === k ? 'text-white' : 'text-navy'}`}>{t(`search.tabs.${k}`)}</Text>
            </Pressable>
          ))}
        </Row>
      ) : null}

      <ScrollView contentContainerClassName="gap-4 p-5 pt-1" keyboardShouldPersistTaps="handled">
        {(tab === 'all' || tab === 'places') && foodPlaces.length ? (
          <View className="gap-2">
            <Text className="text-xs font-bold uppercase text-gray-400">{t('search.sections.restaurants')}</Text>
            {foodPlaces.map((r) => (
              <Pressable key={r.restaurant_id} onPress={() => openRestaurant(r.restaurant_id)} className="flex-row items-center gap-3 rounded-2xl bg-white px-4 py-3">
                {r.logo_path ? <Image source={{ uri: logoUrl({ logo_path: r.logo_path, updated_at: '' })! }} style={{ width: 52, height: 52, borderRadius: 14 }} resizeMode="cover" /> : <View className="h-[52px] w-[52px] items-center justify-center rounded-2xl bg-cream"><Text className="text-2xl">🍽️</Text></View>}
                <Text className="flex-1 font-bold text-navy">{lang === 'ar' ? r.restaurant_name_ar : r.restaurant_name}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        {(tab === 'all' || tab === 'items') && dishes.length ? (
          <View className="gap-2">
            <Text className="text-xs font-bold uppercase text-gray-400">{t('search.sections.items')}</Text>
            {dishes.map((d) => (
              <Pressable key={d.item_id!} onPress={() => openRestaurant(d.restaurant_id)} className={`flex-row items-center gap-3 rounded-2xl bg-white px-3 py-3 ${d.is_available ? '' : 'opacity-50'}`}>
                {d.image_path ? <Image source={{ uri: itemImageUrl({ image_path: d.image_path })! }} style={{ width: 56, height: 56, borderRadius: 12 }} /> : <View className="h-14 w-14 items-center justify-center rounded-xl bg-cream"><Text className="text-xl">🍽️</Text></View>}
                <View className="flex-1">
                  <Text numberOfLines={1} className="font-bold text-navy">{lang !== 'ar' && d.name_en ? d.name_en : d.name}</Text>
                  <Text numberOfLines={1} className="text-xs text-gray-500">{lang === 'ar' ? d.restaurant_name_ar : d.restaurant_name}{d.category ? ` · ${d.category}` : ''}</Text>
                  <Text className="text-sm font-black text-brand-ink">{d.is_available ? formatLbp(Number(d.price_lbp ?? 0), lang) : t('restaurants.soldOut')}</Text>
                </View>
              </Pressable>
            ))}
          </View>
        ) : null}

        {tab === 'all' ? <>
        {services.length ? (
          <View className="gap-2">
            <Text className="text-xs font-bold uppercase text-gray-400">{t('search.sections.actions')}</Text>
            {services.map((s) => (
              <Pressable
                key={s.service}
                onPress={() => router.push({ pathname: '/client/send', params: { service: s.service } })}
                className="rounded-2xl bg-white px-4 py-3"
              >
                <Text className="font-bold text-navy">
                  {s.service === 'URGENT' ? '🏍️ ' : s.service === 'STORE_ORDER' ? '🛍️ ' : '📦 '}
                  {t(`search.actions.${s.service === 'URGENT' ? 'ride' : s.service === 'STORE_ORDER' ? 'store' : 'parcel'}`)}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        {orders.length ? (
          <View className="gap-2">
            <Text className="text-xs font-bold uppercase text-gray-400">{t('search.sections.orders')}</Text>
            {orders.map((o) => (
              <Pressable
                key={o.id}
                onPress={() => router.push({ pathname: '/client/track/[id]', params: { id: o.id } })}
                className="rounded-2xl bg-white px-4 py-3"
              >
                <Row className="items-center justify-between">
                  <Text className="font-bold text-navy">{o.title}</Text>
                  <Text className="text-gray-500">{formatLbp(Number(o.extra?.total_lbp ?? 0), lang)}</Text>
                </Row>
                <Text numberOfLines={1} className="text-gray-500">{o.subtitle}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        {areas.length ? (
          <View className="gap-2">
            <Text className="text-xs font-bold uppercase text-gray-400">{t('search.sections.areas')}</Text>
            {areas.map((a) => (
              <Pressable key={a.id} onPress={() => openMapAt(Number(a.extra?.lat), Number(a.extra?.lng))} className="rounded-2xl bg-white px-4 py-3">
                <Text className="font-bold text-navy">📍 {a.title}</Text>
                <Text className="text-gray-500">{t('search.openArea')}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        {helpHits.length ? (
          <View className="gap-2">
            <Text className="text-xs font-bold uppercase text-gray-400">{t('search.sections.help')}</Text>
            {helpHits.map((h) => (
              <Card key={h.q}>
                <Text className="font-bold text-navy">{h.q}</Text>
                <Text className="mt-1 text-gray-600">{h.a}</Text>
              </Card>
            ))}
          </View>
        ) : null}

        {empty ? (
          <Card>
            <Text className="text-gray-600">{t('search.noResults')}</Text>
          </Card>
        ) : null}

        {/* Any shop, even one the map doesn't know: the captain finds it by name. Never a dead end. */}
        {folded.length >= 2 ? (
          <Pressable onPress={() => router.push({ pathname: '/client/send', params: { service: 'STORE_ORDER', store: cat ? '' : q.trim() } })}
            className="rounded-2xl border-2 border-dashed border-brand bg-white px-4 py-3">
            <Text className="font-bold text-navy">🛍️ {t('search.buyAnyShop')}</Text>
            <Text className="text-xs text-gray-500">{t('search.buyAnyShopSub')}</Text>
          </Pressable>
        ) : null}

        {places.length ? (
          <View className="gap-2">
            <Text className="text-xs font-bold uppercase text-gray-400">{t('search.sections.places')}</Text>
            {places.slice(0, 4).map((p) => (
              <Pressable key={p.id} onPress={() => buyFrom(p)} className="rounded-2xl bg-white px-4 py-3">
                <Text className="font-bold text-navy">🛍️ {p.label}</Text>
                {p.detail ? <Text numberOfLines={1} className="text-gray-500">{p.detail}</Text> : null}
              </Pressable>
            ))}
            {places.length > 4 ? <Pressable onPress={() => setTab('buy')}><Text className="px-1 font-bold text-brand-ink">{t('search.sections.places')} ›</Text></Pressable> : null}
          </View>
        ) : null}


        </> : null}

        {tab === 'buy' ? <>
        {shops.length ? (
          <View className="gap-2">
            <Text className="text-xs font-bold uppercase text-gray-400">{t('search.sections.shops')}</Text>
            {shops.map((m) => (
              <Pressable
                key={m.id}
                onPress={() => openMapAt(Number(m.extra?.lat), Number(m.extra?.lng), 'STORE_ORDER')}
                className="rounded-2xl bg-white px-4 py-3"
              >
                <Text className="font-bold text-navy">🛍️ {m.title}</Text>
                <Text className="text-gray-500">{m.subtitle}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        {/* Any shop, even one the map doesn't know: the captain finds it by name. Never a dead end. */}
        {folded.length >= 2 ? (
          <Pressable onPress={() => router.push({ pathname: '/client/send', params: { service: 'STORE_ORDER', store: cat ? '' : q.trim() } })}
            className="rounded-2xl border-2 border-dashed border-brand bg-white px-4 py-3">
            <Text className="font-bold text-navy">🛍️ {t('search.buyAnyShop')}</Text>
            <Text className="text-xs text-gray-500">{t('search.buyAnyShopSub')}</Text>
          </Pressable>
        ) : null}

        {places.length ? (
          <View className="gap-2">
            <Text className="text-xs font-bold uppercase text-gray-400">{t('search.sections.places')}</Text>
            {places.map((p) => (
              <Pressable key={p.id} onPress={() => buyFrom(p)} className="rounded-2xl bg-white px-4 py-3">
                <Text className="font-bold text-navy">🛍️ {p.label}</Text>
                {p.detail ? <Text numberOfLines={1} className="text-gray-500">{p.detail}</Text> : null}
              </Pressable>
            ))}
            <Text className="px-1 text-[10px] text-gray-400">{t('search.placesSource')}</Text>
          </View>
        ) : null}

        </> : null}
      </ScrollView>
    </SafeAreaView>
  );
}
