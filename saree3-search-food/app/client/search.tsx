import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Image, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, Row } from '@/components/ui';
import { formatLbp } from '@/lib/format';
import { searchPlaces, type Place } from '@/lib/geocode';
import { itemImageUrl, logoUrl } from '@/lib/restaurants';
import { supabase } from '@/lib/supabase';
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

/** One box for everything: orders, areas, shops, services and help. */
export default function Search() {
  const { t, list, lang } = useI18n();
  const params = useLocalSearchParams<{ q?: string }>();
  const [q, setQ] = useState(params.q ?? '');
  const [hits, setHits] = useState<Hit[]>([]);
  const [places, setPlaces] = useState<Place[]>([]);
  const [food, setFood] = useState<Food[]>([]);
  const [tab, setTab] = useState<'all' | 'places' | 'items'>('all');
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
    const handle = setTimeout(async () => {
      setLoading(true);
      // Our own data first (orders, zones, shops), then real places from the map.
      const [{ data }, found, { data: f }] = await Promise.all([
        supabase.rpc('app_search', { p_q: q.trim(), p_limit: 8 }),
        searchPlaces(q.trim(), null, lang),
        supabase.rpc('search_dishes', { p_q: q.trim(), p_limit: 30 }),
      ]);
      setLoading(false);
      setHits((data as Hit[]) ?? []);
      setFood((f as Food[]) ?? []);
      setPlaces(found.slice(0, 5));
    }, 300);
    return () => clearTimeout(handle);
  }, [q, folded, lang]);

  const services = useMemo(
    () => (folded.length < 2 ? [] : SERVICE_WORDS.filter((s) => s.words.some((w) => folded.includes(fold(w))))),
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

  const openMapAt = (lat: number, lng: number, service: ServiceType = 'PICKUP_DROPOFF') =>
    router.push({ pathname: '/client/send', params: { lat: String(lat), lng: String(lng), service } });

  return (
    <SafeAreaView className="flex-1 bg-cream">
      <View className="gap-2 px-5 pb-2 pt-3">
        <Row className="gap-2">
          <TextInput
            value={q}
            onChangeText={setQ}
            autoFocus
            placeholder={t('search.placeholder')}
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
      </View>

      {folded.length >= 2 ? (
        <Row className="gap-2 px-5 pb-2">
          {(['all', 'places', 'items'] as const).map((k) => (
            <Pressable key={k} onPress={() => setTab(k)} className={`rounded-full px-4 py-2 ${tab === k ? 'bg-navy' : 'bg-white'}`}>
              <Text className={`font-bold ${tab === k ? 'text-white' : 'text-navy'}`}>{t(`search.tabs.${k}`)}</Text>
            </Pressable>
          ))}
        </Row>
      ) : null}

      <ScrollView contentContainerClassName="gap-4 p-5 pt-1" keyboardShouldPersistTaps="handled">
        {tab !== 'items' && foodPlaces.length ? (
          <View className="gap-2">
            <Text className="text-xs font-bold uppercase text-gray-400">{t('search.sections.restaurants')}</Text>
            {foodPlaces.map((r) => (
              <Pressable key={r.restaurant_id} onPress={() => openRestaurant(r.restaurant_id)} className="flex-row items-center gap-3 rounded-2xl bg-white px-4 py-3">
                {r.logo_path ? <Image source={{ uri: logoUrl({ logo_path: r.logo_path, updated_at: '' })! }} style={{ width: 44, height: 44, borderRadius: 22 }} /> : <Text className="text-2xl">🍽️</Text>}
                <Text className="flex-1 font-bold text-navy">{lang === 'ar' ? r.restaurant_name_ar : r.restaurant_name}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        {tab !== 'places' && dishes.length ? (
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

        {places.length ? (
          <View className="gap-2">
            <Text className="text-xs font-bold uppercase text-gray-400">{t('search.sections.places')}</Text>
            {places.map((p) => (
              <Pressable key={p.id} onPress={() => openMapAt(p.latitude, p.longitude)} className="rounded-2xl bg-white px-4 py-3">
                <Text className="font-bold text-navy">📌 {p.label}</Text>
                {p.detail ? <Text numberOfLines={1} className="text-gray-500">{p.detail}</Text> : null}
              </Pressable>
            ))}
            <Text className="px-1 text-[10px] text-gray-400">{t('search.placesSource')}</Text>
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
            <Button
              title={t('search.askAssistant')}
              className="mt-3"
              onPress={() => router.push({ pathname: '/client/assistant', params: { q } })}
            />
          </Card>
        ) : null}
        </> : null}
      </ScrollView>
    </SafeAreaView>
  );
}
