import { router } from 'expo-router';
import { Image, KeyboardAvoidingView, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, Chip, Field, Row, useAndroidBottomInset } from '@/components/ui';
import { formatLbp, formatUsd } from '@/lib/format';
import { perDollar, pointsOn, usePoints } from '@/lib/points';
import { itemImageUrl, itemName, logoUrl, restaurantName } from '@/lib/restaurants';
import { useAuth } from '@/providers/AuthProvider';
import { cartNotes, useCart, type IfUnavailable } from '@/providers/CartProvider';
import { useI18n } from '@/providers/LanguageProvider';

const CHOICES: IfUnavailable[] = ['CALL', 'REPLACE', 'REMOVE'];

/**
 * Checkout, step 1: everything picked from one restaurant, in one place.
 * Quantities, a note for the kitchen and what to do if something is sold out;
 * then the map (delivery point) and the order screen (price, payment, points).
 */
function Cart() {
  const { t, lang, textStart } = useI18n();
  const { settings, session } = useAuth();
  const cart = useCart();
  const navBar = useAndroidBottomInset();
  const { balance } = usePoints(pointsOn(settings) && !!session);
  const place = cart.place;

  const checkout = () => {
    if (!place || place.lat == null || place.lng == null || !cart.count) return;
    router.push({
      pathname: '/client/send',
      params: {
        service: 'STORE_ORDER',
        pLat: String(place.lat),
        pLng: String(place.lng),
        pAddr: place.address || place.name_ar,
        store: place.name,
        notes: cartNotes(cart.lines, cart.note),
        goods: String(cart.total),
        gcur: 'LBP',
        cart: '1',
        k: String(Date.now()), // a fresh value so the map picks it up every time
      },
    });
  };

  const header = (
    <Row className="items-center gap-3 px-4 py-2">
      <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/client'))} accessibilityRole="button" accessibilityLabel={t('common.back')} className="h-10 w-10 items-center justify-center rounded-full bg-white">
        <Text className="text-lg text-navy">{lang === 'ar' ? '→' : '←'}</Text>
      </Pressable>
      <Text className={`flex-1 text-2xl font-black text-navy ${textStart}`}>{t('cart.title')}</Text>
      {cart.count ? (
        <Pressable onPress={cart.clear} hitSlop={8}>
          <Text className="font-bold text-gray-500">{t('cart.clear')}</Text>
        </Pressable>
      ) : null}
    </Row>
  );

  if (!place || !cart.count) {
    return (
      <SafeAreaView className="flex-1 bg-cream">
        {header}
        <View className="flex-1 items-center justify-center gap-4 p-8">
          <Text className="text-6xl">🛒</Text>
          <Text className="text-lg font-bold text-navy">{t('cart.empty')}</Text>
          <Button title={t('cart.browse')} onPress={() => router.replace({ pathname: '/client/restaurants', params: { kind: 'restaurant' } })} />
        </View>
      </SafeAreaView>
    );
  }

  const logo = logoUrl(place);
  const per = perDollar(settings);

  return (
    <SafeAreaView className="flex-1 bg-cream">
      <KeyboardAvoidingView className="flex-1" behavior="padding">
        {header}
        <ScrollView contentContainerClassName="gap-4 p-4" contentContainerStyle={{ paddingBottom: 200 + navBar }} keyboardShouldPersistTaps="handled">
          <Pressable onPress={() => router.push({ pathname: '/client/restaurant/[id]', params: { id: place.id } })}>
            <Card>
              <Row className="items-center gap-3">
                <View className="h-12 w-12 overflow-hidden rounded-2xl bg-navy-deep">
                  {logo ? <Image source={{ uri: logo }} style={{ width: '100%', height: '100%' }} /> : null}
                </View>
                <Text className={`flex-1 text-lg font-black text-navy ${textStart}`}>{restaurantName(place, lang)}</Text>
                <Text className="font-bold text-brand-ink">＋</Text>
              </Row>
            </Card>
          </Pressable>

          <Card className="gap-3">
            {cart.lines.map((l) => {
              const img = itemImageUrl(l);
              return (
                <Row key={l.id} className="items-center gap-3">
                  {img ? <Image source={{ uri: img }} style={{ width: 56, height: 56, borderRadius: 14 }} /> : null}
                  <View className="flex-1">
                    <Text className={`font-bold text-navy ${textStart}`} numberOfLines={2}>{itemName(l, lang)}</Text>
                    <Text className={`text-sm font-black text-brand-ink ${textStart}`}>{formatLbp(l.qty * Number(l.price_lbp), lang)}</Text>
                  </View>
                  <Row className="items-center gap-2">
                    <Pressable onPress={() => cart.setQty(l.id, l.qty - 1)} accessibilityLabel="−" className="h-9 w-9 items-center justify-center rounded-full bg-cream">
                      <Text className="text-lg font-black text-navy">−</Text>
                    </Pressable>
                    <Text className="min-w-[20px] text-center text-base font-black text-navy">{l.qty}</Text>
                    <Pressable onPress={() => cart.setQty(l.id, l.qty + 1)} accessibilityLabel="+" className="h-9 w-9 items-center justify-center rounded-full bg-brand">
                      <Text className="text-lg font-black text-navy-deep">+</Text>
                    </Pressable>
                  </Row>
                </Row>
              );
            })}
          </Card>

          <Card>
            <Field label={t('cart.note')} placeholder={t('cart.notePlaceholder')} value={cart.note} onChangeText={cart.setNote} maxLength={200} />
            <Text className={`mb-2 text-sm font-semibold text-navy-soft ${textStart}`}>{t('cart.ifUnavailable')}</Text>
            <Row className="flex-wrap gap-2">
              {CHOICES.map((c) => (
                <Chip key={c} label={t(`cart.ifOptions.${c}`)} active={cart.ifUnavailable === c} onPress={() => cart.setIfUnavailable(c)} />
              ))}
            </Row>
          </Card>

          {balance != null && balance >= per ? (
            <Pressable onPress={() => router.push('/client/points')}>
              <Card className="bg-brand-light">
                <Text className={`font-bold text-navy ${textStart}`}>{t('cart.pointsHint', { points: balance })}</Text>
              </Card>
            </Pressable>
          ) : null}
        </ScrollView>

        <View className="absolute bottom-0 left-0 right-0 px-4 pt-2" style={{ paddingBottom: Math.max(navBar, 12) + 4 }}>
          <Card className="gap-2 bg-navy">
            <Row className="items-center justify-between">
              <Text className="text-base font-bold text-white/80">{t('cart.subtotal')}</Text>
              <Text className="text-lg font-black text-white">{formatLbp(cart.total, lang)}</Text>
            </Row>
            <Text className={`text-xs text-white/60 ${textStart}`}>{t('cart.deliveryLater')}</Text>
            <Button title={`${t('cart.checkout')} · ${formatUsd(cart.total)}`} onPress={checkout} disabled={place.lat == null} />
          </Card>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

// Guests can look at their cart (like noknok); signing in is asked at checkout (the order screen is gated).
export default function CartScreen() {
  return <Cart />;
}
