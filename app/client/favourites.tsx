import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Image, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Card, Row, useAndroidBottomInset } from '@/components/ui';
import { listFavoriteDetails, type FavoriteRow } from '@/lib/favorites';
import { formatLbp } from '@/lib/format';
import { itemImageUrl, itemName, logoUrl, restaurantName } from '@/lib/restaurants';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/AuthProvider';
import { useCart } from '@/providers/CartProvider';
import { useI18n } from '@/providers/LanguageProvider';
import { SignInGate } from '@/components/SignInGate';

/** The places and dishes the customer hearted. A dish goes straight into the cart. */
function Favourites() {
  const { t, lang, textStart } = useI18n();
  const { session } = useAuth();
  const cart = useCart();
  const navBar = useAndroidBottomInset();
  const [rows, setRows] = useState<FavoriteRow[]>([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!session) return;
    setLoading(true);
    setRows(await listFavoriteDetails(session.user.id));
    setLoading(false);
  }, [session]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const unheart = async (id: number) => {
    setRows((r) => r.filter((x) => x.id !== id));
    await supabase.from('favorites').delete().eq('id', id);
  };

  const places = rows.filter((r) => r.restaurants && r.restaurants.is_active !== false);
  const dishes = rows.filter((r) => r.menu_items?.restaurants);

  return (
    <SafeAreaView className="flex-1 bg-cream">
      <Row className="items-center gap-3 px-4 py-2">
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/client'))} accessibilityRole="button" accessibilityLabel={t('common.back')} className="h-10 w-10 items-center justify-center rounded-full bg-white">
          <Text className="text-lg text-navy">{lang === 'ar' ? '→' : '←'}</Text>
        </Pressable>
        <Text className={`flex-1 text-2xl font-black text-navy ${textStart}`}>❤️ {t('fav.title')}</Text>
      </Row>
      <ScrollView
        contentContainerClassName="gap-4 p-4"
        contentContainerStyle={{ paddingBottom: 40 + navBar }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}
      >
        {!rows.length && !loading ? (
          <View className="mt-16 items-center gap-3 px-6">
            <Text className="text-6xl">🤍</Text>
            <Text className="text-center text-base text-gray-500">{t('fav.empty')}</Text>
          </View>
        ) : null}

        {places.length ? <Text className={`text-xl font-black text-navy ${textStart}`}>{t('fav.places')}</Text> : null}
        {places.map((f) => {
          const r = f.restaurants!;
          const logo = logoUrl(r);
          return (
            <Pressable key={f.id} onPress={() => router.push({ pathname: '/client/restaurant/[id]', params: { id: r.id } })}>
              <Card>
                <Row className="items-center gap-3">
                  <View className="h-14 w-14 overflow-hidden rounded-2xl bg-navy-deep">
                    {logo ? <Image source={{ uri: logo }} style={{ width: '100%', height: '100%' }} /> : null}
                  </View>
                  <View className="flex-1">
                    <Text className={`text-base font-black text-navy ${textStart}`}>{restaurantName(r, lang)}</Text>
                    {r.tagline ? <Text numberOfLines={1} className={`text-sm text-gray-500 ${textStart}`}>{r.tagline}</Text> : null}
                  </View>
                  <Pressable onPress={() => unheart(f.id)} hitSlop={10}>
                    <Text className="text-xl">❤️</Text>
                  </Pressable>
                </Row>
              </Card>
            </Pressable>
          );
        })}

        {dishes.length ? <Text className={`mt-2 text-xl font-black text-navy ${textStart}`}>{t('fav.dishes')}</Text> : null}
        {dishes.map((f) => {
          const it = f.menu_items!;
          const r = it.restaurants!;
          const img = itemImageUrl(it);
          return (
            <Card key={f.id} className={it.is_available ? '' : 'opacity-50'}>
              <Row className="items-center gap-3">
                {img ? <Image source={{ uri: img }} style={{ width: 64, height: 64, borderRadius: 14 }} /> : null}
                <Pressable className="flex-1" onPress={() => router.push({ pathname: '/client/restaurant/[id]', params: { id: r.id } })}>
                  <Text className={`text-base font-bold text-navy ${textStart}`}>{itemName(it, lang)}</Text>
                  <Text className={`text-xs text-gray-500 ${textStart}`}>{restaurantName(r, lang)}</Text>
                  <Text className={`mt-1 font-black text-brand-ink ${textStart}`}>{formatLbp(it.price_lbp, lang)}</Text>
                </Pressable>
                <View className="items-center gap-2">
                  <Pressable onPress={() => unheart(f.id)} hitSlop={10}>
                    <Text className="text-lg">❤️</Text>
                  </Pressable>
                  {it.is_available && r.lat != null ? (
                    <Pressable
                      onPress={() => {
                        // Another restaurant's cart: open the menu, which asks before replacing it.
                        if (cart.add(r, it, 1)) router.push('/client/cart');
                        else router.push({ pathname: '/client/restaurant/[id]', params: { id: r.id } });
                      }}
                      className="rounded-full bg-brand px-3 py-1.5"
                    >
                      <Text className="font-bold text-navy-deep">＋ {t('fav.add')}</Text>
                    </Pressable>
                  ) : null}
                </View>
              </Row>
            </Card>
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
}

export default function FavouritesScreen() {
  return (
    <SignInGate>
      <Favourites />
    </SignInGate>
  );
}
