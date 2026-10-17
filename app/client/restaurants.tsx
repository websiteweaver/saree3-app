import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Image, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Card, Row } from '@/components/ui';
import { listRestaurants, logoUrl, restaurantName } from '@/lib/restaurants';
import { useI18n } from '@/providers/LanguageProvider';
import type { Restaurant } from '@/types/db';

/** Restaurants SAREE3 delivers from: logo, name, tap for the menu. No phone numbers. */
export default function Restaurants() {
  const { t, lang, textStart } = useI18n();
  const [list, setList] = useState<Restaurant[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setList(await listRestaurants());
  }, []);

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
          <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel={t('common.back')} className="h-10 w-10 items-center justify-center rounded-full bg-white">
            <Text className="text-lg text-navy">{lang === 'ar' ? '→' : '←'}</Text>
          </Pressable>
          <View className="flex-1">
            <Text className={`text-2xl font-black text-navy ${textStart}`}>{t('restaurants.title')}</Text>
            <Text className={`text-sm text-gray-500 ${textStart}`}>{t('restaurants.subtitle')}</Text>
          </View>
        </Row>

        {list && !list.length ? (
          <Card>
            <Text className="text-center text-gray-500">{t('restaurants.empty')}</Text>
          </Card>
        ) : null}

        {(['restaurant', 'pharmacy', 'shop'] as const).map((kind) => {
          const group = (list ?? []).filter((r) => (r.kind ?? 'restaurant') === kind);
          if (!group.length) return null;
          return (
            <View key={kind} className="gap-3">
              <Text className={`mt-2 text-lg font-black text-navy ${textStart}`}>{t(`restaurants.sections.${kind}`)}</Text>
              {group.map((r) => {
                const logo = logoUrl(r);
                return (
                  <Pressable key={r.id} onPress={() => router.push({ pathname: '/client/restaurant/[id]', params: { id: r.id } })}>
                    <Card>
                      <Row className="items-center gap-4">
                        <View className="h-20 w-20 overflow-hidden rounded-2xl bg-cream">
                          {logo ? <Image source={{ uri: logo }} style={{ width: '100%', height: '100%' }} resizeMode="cover" /> : <Text className="m-auto text-3xl">{kind === 'pharmacy' ? '💊' : '🍔'}</Text>}
                        </View>
                        <View className="flex-1">
                          <Text className={`text-lg font-black text-navy ${textStart}`}>{restaurantName(r, lang)}</Text>
                          {r.tagline ? <Text className={`text-sm text-gray-500 ${textStart}`}>{r.tagline}</Text> : null}
                          <Text className={`mt-1 text-sm font-bold text-brand-ink ${textStart}`}>{t(kind === 'pharmacy' ? 'restaurants.openPharmacy' : 'restaurants.open')} ›</Text>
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
