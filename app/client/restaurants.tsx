import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { Image, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Card, Row } from '@/components/ui';
import { closingSoon, openNow } from '@/lib/hours';
import { beirutToday, listRestaurants, logoUrl, restaurantName } from '@/lib/restaurants';
import { useI18n } from '@/providers/LanguageProvider';
import type { PlaceKind, Restaurant } from '@/types/db';

/** Restaurants SAREE3 delivers from: logo, name, tap for the menu. No phone numbers. */
export default function Restaurants() {
  const { t, lang, textStart } = useI18n();
  const [list, setList] = useState<Restaurant[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  // Opened from a home tile: only that kind of place (restaurants, bakeries or shops).
  const { kind: only, offers } = useLocalSearchParams<{ kind?: PlaceKind; offers?: string }>();
  // Opened from the home "Offers" button: only places with a live offer today.
  const [offerIds, setOfferIds] = useState<Set<string> | null>(null);
  // Each home row (restaurants, bakeries, shops) opens only its own kind; shops have their own row on the home screen.
  const kinds = (['restaurant', 'bakery', 'shop'] as const).filter((k) => !only || k === only);

  const load = useCallback(async () => {
    setList(await listRestaurants());
    if (offers) {
      const [{ data }, today] = await Promise.all([supabase.from('menu_offers').select('restaurant_id, ends_on, starts_on').eq('is_active', true), beirutToday()]);
      const day = today ?? new Date().toISOString().slice(0, 10);
      const rows = (data as { restaurant_id: string; ends_on: string | null; starts_on: string }[]) ?? [];
      setOfferIds(new Set(rows.filter((o) => (!o.ends_on || o.ends_on >= day) && o.starts_on <= day).map((o) => o.restaurant_id)));
    }
  }, [offers]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  return (
    <SafeAreaView edges={['top']} className="flex-1 bg-cream">
      <ScrollView
        contentContainerClassName="gap-3 p-4 pb-10"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
      >
        <Row className="items-center gap-3">
          <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/client'))} accessibilityRole="button" accessibilityLabel={t('common.back')} className="h-10 w-10 items-center justify-center rounded-full bg-white">
            <Text className="text-lg text-navy">{lang === 'ar' ? '→' : '←'}</Text>
          </Pressable>
          <View className="flex-1">
            <Text className={`text-2xl font-black text-navy ${textStart}`}>{offers ? `🏷️ ${t('home.offersPill')}` : only ? t(`home.kindTitle.${only}`) : t('restaurants.title')}</Text>
            <Text className={`text-sm text-gray-500 ${textStart}`}>{t('restaurants.subtitle')}</Text>
          </View>
        </Row>

        {list && !list.filter((r) => kinds.includes((r.kind ?? 'restaurant') as PlaceKind) && (!offers || offerIds?.has(r.id))).length ? (
          <Card>
            <Text className="text-center text-gray-500">{t('restaurants.empty')}</Text>
          </Card>
        ) : null}

        {kinds.map((kind) => {
          const group = (list ?? []).filter((r) => (r.kind ?? 'restaurant') === kind && (!offers || offerIds?.has(r.id)));
          if (!group.length) return null;
          return (
            <View key={kind} className="gap-3">
              <Text className={`mt-2 text-lg font-black text-navy ${textStart}`}>{t(`restaurants.sections.${kind}`)}</Text>
              {group.map((r) => {
                const logo = logoUrl(r);
                const isOpen = openNow(r);
                const soon = closingSoon(r);
                return (
                  <Pressable key={r.id} onPress={() => router.push({ pathname: '/client/restaurant/[id]', params: { id: r.id } })}>
                    <Card className={isOpen ? '' : 'opacity-60'}>
                      <Row className="items-center gap-4">
                        <View className="h-20 w-20 overflow-hidden rounded-2xl bg-cream">
                          {logo ? <Image source={{ uri: logo }} style={{ width: '100%', height: '100%' }} resizeMode="cover" /> : <Text className="m-auto text-3xl">{kind === 'bakery' ? '🥖' : kind === 'shop' ? '🛍️' : '🍔'}</Text>}
                        </View>
                        <View className="flex-1">
                          <Text className={`text-lg font-black text-navy ${textStart}`}>{restaurantName(r, lang)}</Text>
                          {r.tagline ? <Text className={`text-sm text-gray-500 ${textStart}`}>{r.tagline}</Text> : null}
                          <Text className={`mt-1 text-sm font-bold ${isOpen ? (soon ? 'text-amber-600' : 'text-success') : 'text-danger'} ${textStart}`}>
                            {isOpen ? (soon ? `🟠 ${t('restaurants.statusSoon')}` : `🟢 ${t('restaurants.statusOpen')}`) : `🔒 ${t('restaurants.statusClosed')}`}
                          </Text>
                        </View>
                      </Row>
                    </Card>
                  </Pressable>
                );
              })}
            </View>
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
}
