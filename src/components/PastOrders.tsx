import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, Alert, Text, View } from 'react-native';
import { Button, Card } from '@/components/ui';
import { formatLbp } from '@/lib/format';
import { cartFromOrder } from '@/lib/reorder';
import { supabase } from '@/lib/supabase';
import { useCart } from '@/providers/CartProvider';
import { useI18n } from '@/providers/LanguageProvider';
import type { Order } from '@/types/db';

type Past = Pick<Order, 'id' | 'restaurant_id' | 'cart_items' | 'created_at' | 'item_price_lbp'>;

/** Inside a restaurant (like Toters / noknok): "Your last order here" with one-tap Order again. */
export function PastOrders({ restaurantId, userId }: { restaurantId: string; userId?: string }) {
  const { t, lang, textStart } = useI18n();
  const cart = useCart();
  const [past, setPast] = useState<Past[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    setPast([]);
    if (!userId) return;
    supabase.from('orders').select('id, restaurant_id, cart_items, created_at, item_price_lbp')
      .eq('client_id', userId).eq('restaurant_id', restaurantId).neq('status', 'CANCELLED')
      .not('cart_items', 'is', null).order('created_at', { ascending: false }).limit(2)
      .then(({ data }) => setPast(((data as Past[]) ?? []).filter((o) => o.cart_items?.length)));
  }, [restaurantId, userId]);

  if (!past.length) return null;
  const tell = (m: string) => (Platform.OS === 'web' ? globalThis.alert?.(m) : Alert.alert('🔁', m));

  const again = async (o: Past) => {
    setBusy(o.id);
    try {
      const rebuilt = await cartFromOrder(o);
      if (!rebuilt?.lines.length) return tell(t('again.nothing'));
      cart.fill(rebuilt.place, rebuilt.lines);
      if (rebuilt.missing) tell(t('again.partly'));
      router.push('/client/cart');
    } finally {
      setBusy(null);
    }
  };

  return (
    <View className="gap-2">
      <Text className={`text-lg font-black text-navy ${textStart}`}>🔁 {t('again.lastHere')}</Text>
      {past.map((o) => (
        <Card key={o.id} className="gap-2">
          <Text numberOfLines={3} className={`font-semibold text-navy ${textStart}`}>
            {(o.cart_items ?? []).map((l) => `${l.qty}× ${l.name}`).join(' · ')}
          </Text>
          <Text className={`text-xs text-gray-500 ${textStart}`}>
            {new Date(o.created_at).toLocaleDateString(lang === 'ar' ? 'ar-LB' : lang === 'fr' ? 'fr-FR' : 'en-GB', { day: 'numeric', month: 'short' })}
            {o.item_price_lbp ? ` · ${formatLbp(Number(o.item_price_lbp), lang)}` : ''}
          </Text>
          <Button title={`🔁 ${t('again.button')}`} variant="navy" className="h-11" loading={busy === o.id} onPress={() => again(o)} />
        </Card>
      ))}
    </View>
  );
}
