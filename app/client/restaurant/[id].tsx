import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Image, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Card, Field, Row } from '@/components/ui';
import { formatLbp } from '@/lib/format';
import {
  basketLines,
  basketNotes,
  basketTotal,
  categoryName,
  getMenu,
  groupMenu,
  itemImageUrl,
  itemName,
  logoUrl,
  menuImageUrl,
  restaurantName,
  type Basket,
} from '@/lib/restaurants';
import { supabase } from '@/lib/supabase';
import { useI18n } from '@/providers/LanguageProvider';
import type { MenuItem, Restaurant } from '@/types/db';

/**
 * One restaurant's menu. The customer fills a basket; "Choose delivery address"
 * opens the map with the restaurant already set as the pickup, then the normal
 * order screen with the items and food total filled in. Nothing is booked here.
 */
export default function RestaurantMenu() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, lang, textStart } = useI18n();
  const insets = useSafeAreaInsets();
  const [restaurant, setRestaurant] = useState<Restaurant | null>(null);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [basket, setBasket] = useState<Basket>({});
  const [extra, setExtra] = useState('');
  const [request, setRequest] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [menuRatio, setMenuRatio] = useState(1.6);
  const { width: screenW } = useWindowDimensions();

  useEffect(() => {
    if (!id) return;
    setBasket({});
    setExtra('');
    setRequest('');
    setLoaded(false);
    supabase.from('restaurants').select('*').eq('id', id).maybeSingle().then(({ data }) => setRestaurant((data as Restaurant) ?? null));
    getMenu(id).then((m) => { setItems(m); setLoaded(true); });
  }, [id]);

  const sections = useMemo(() => groupMenu(items), [items]);
  const lines = basketLines(basket, items);
  const count = lines.reduce((n, l) => n + l.qty, 0);
  const total = basketTotal(basket, items);
  const canOrder = !!restaurant && restaurant.lat != null && restaurant.lng != null;
  // Pharmacies (and any place without a menu): the customer writes what they need.
  const freeText = !!restaurant && (restaurant.kind === 'pharmacy' || (loaded && !items.length));

  const change = (itemId: string, by: number) =>
    setBasket((b) => {
      const qty = Math.max(0, Math.min(20, (b[itemId] ?? 0) + by));
      const next = { ...b, [itemId]: qty };
      if (!qty) delete next[itemId];
      return next;
    });

  const orderRequest = () => {
    if (!restaurant || !canOrder || !request.trim()) return;
    router.push({
      pathname: '/client',
      params: {
        service: 'STORE_ORDER',
        pLat: String(restaurant.lat),
        pLng: String(restaurant.lng),
        pAddr: restaurant.address || restaurant.name_ar,
        store: restaurant.name,
        notes: request.trim(),
        goods: '', // unknown until the receipt: the customer gives an estimate on the order screen
        gcur: 'LBP',
        k: String(Date.now()),
      },
    });
  };

  const order = () => {
    if (!restaurant || !canOrder || !count) return;
    router.push({
      pathname: '/client',
      params: {
        service: 'STORE_ORDER',
        pLat: String(restaurant.lat),
        pLng: String(restaurant.lng),
        pAddr: restaurant.address || restaurant.name_ar,
        store: restaurant.name,
        notes: basketNotes(basket, items, extra),
        goods: String(total),
        gcur: 'LBP',
        k: String(Date.now()), // a fresh value so the map picks it up every time
      },
    });
  };

  const logo = restaurant ? logoUrl(restaurant) : null;

  return (
    <SafeAreaView edges={['top']} className="flex-1 bg-cream">
      <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerClassName="gap-4 p-4" contentContainerStyle={{ paddingBottom: (count ? 280 : 40) + (Platform.OS === 'android' ? insets.bottom : 0) }}>
          <Row className="items-center gap-3">
            <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel={t('common.back')} className="h-10 w-10 items-center justify-center rounded-full bg-white">
              <Text className="text-lg text-navy">{lang === 'ar' ? '→' : '←'}</Text>
            </Pressable>
            <View className="h-16 w-16 overflow-hidden rounded-2xl bg-white">
              {logo ? <Image source={{ uri: logo }} style={{ width: '100%', height: '100%' }} resizeMode="cover" /> : null}
            </View>
            <View className="flex-1">
              <Text className={`text-2xl font-black text-navy ${textStart}`}>{restaurant ? restaurantName(restaurant, lang) : ''}</Text>
              {restaurant?.tagline ? <Text className={`text-sm text-gray-500 ${textStart}`}>{restaurant.tagline}</Text> : null}
            </View>
          </Row>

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
              <Button title={t('restaurants.continue')} onPress={orderRequest} disabled={!request.trim()} />
            </Card>
          ) : null}

          {sections.map((s) => (
            <View key={s.key} className="gap-2">
              <Text className={`text-lg font-black text-navy ${textStart}`}>{categoryName(s.items[0], lang)}</Text>
              {s.items.map((it) => {
                const qty = basket[it.id] ?? 0;
                return (
                  <Card key={it.id} className={it.is_available ? '' : 'opacity-50'}>
                    <Row className="items-center gap-3">
                      {it.image_path ? (
                        <Image source={{ uri: itemImageUrl(it)! }} style={{ width: 64, height: 64, borderRadius: 14 }} resizeMode="cover" />
                      ) : null}
                      <View className="flex-1">
                        <Text className={`text-base font-bold text-navy ${textStart}`}>{itemName(it, lang)}</Text>
                        {it.description ? <Text className={`text-sm text-gray-500 ${textStart}`}>{it.description}</Text> : null}
                        <Text className={`mt-1 font-black text-brand-ink ${textStart}`}>{formatLbp(it.price_lbp, lang)}</Text>
                      </View>
                      {!it.is_available ? (
                        <Text className="font-bold text-gray-500">{t('restaurants.soldOut')}</Text>
                      ) : qty ? (
                        <Row className="items-center gap-2">
                          <Pressable onPress={() => change(it.id, -1)} accessibilityLabel="−" className="h-9 w-9 items-center justify-center rounded-full bg-cream">
                            <Text className="text-lg font-black text-navy">−</Text>
                          </Pressable>
                          <Text className="min-w-[20px] text-center text-base font-black text-navy">{qty}</Text>
                          <Pressable onPress={() => change(it.id, 1)} accessibilityLabel="+" className="h-9 w-9 items-center justify-center rounded-full bg-brand">
                            <Text className="text-lg font-black text-navy-deep">+</Text>
                          </Pressable>
                        </Row>
                      ) : (
                        <Pressable onPress={() => change(it.id, 1)} disabled={!canOrder} className={`rounded-full px-4 py-2 ${canOrder ? 'bg-brand' : 'bg-cream'}`}>
                          <Text className="font-bold text-navy-deep">＋ {t('restaurants.add')}</Text>
                        </Pressable>
                      )}
                    </Row>
                  </Card>
                );
              })}
            </View>
          ))}
        </ScrollView>

        {count ? (
          <View className="absolute bottom-0 left-0 right-0 px-4 pt-2" style={{ paddingBottom: Math.max(insets.bottom, 12) }}>
            <Card className="gap-3 bg-navy">
              <Row className="items-center justify-between">
                <Text className="text-base font-black text-white">
                  {t('restaurants.basket')} · {t('restaurants.items', { n: count })}
                </Text>
                <Pressable onPress={() => setBasket({})}>
                  <Text className="font-bold text-white/70">{t('restaurants.clear')}</Text>
                </Pressable>
              </Row>
              <Text className={`text-lg font-black text-white ${textStart}`}>{t('restaurants.total', { total: formatLbp(total, lang) })}</Text>
              <View className="rounded-2xl bg-white px-3 pt-2">
                <Field label={t('restaurants.extra')} placeholder={t('restaurants.extraPlaceholder')} value={extra} onChangeText={setExtra} maxLength={200} />
              </View>
              <Text className={`text-xs text-white/70 ${textStart}`}>{t('restaurants.howItWorks')}</Text>
              <Button title={t('restaurants.orderNow')} onPress={order} disabled={!canOrder} />
            </Card>
          </View>
        ) : null}
      </KeyboardAvoidingView>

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
