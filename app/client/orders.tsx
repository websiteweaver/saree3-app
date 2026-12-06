import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, RefreshControl, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { SupportFab } from '@/components/SupportFab';
import { OrderMoney } from '@/components/OrderMoney';
import { Button, Row, StatusPill } from '@/components/ui';
import { formatLbp, formatTime } from '@/lib/format';
import { reorder } from '@/lib/reorder';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/AuthProvider';
import { useI18n } from '@/providers/LanguageProvider';
import type { Order } from '@/types/db';
import { SignInGate } from '@/components/SignInGate';

const ICON = { PICKUP_DROPOFF: '📦', STORE_ORDER: '🛍️', URGENT: '🏍️' } as const;

function Orders() {
  const { t, lang } = useI18n();
  const { session } = useAuth();
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(false);
  const [repeating, setRepeating] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!session) return;
    setLoading(true);
    const { data } = await supabase
      .from('orders')
      .select('*')
      .eq('client_id', session.user.id)
      .order('created_at', { ascending: false })
      .limit(50);
    setOrders((data as Order[]) ?? []);
    setLoading(false);
  }, [session]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  return (
    <SafeAreaView className="flex-1 bg-cream">
      <Text className="px-5 pb-2 pt-4 text-2xl font-black text-navy">{t('client.tabs.orders')}</Text>
      <FlatList
        data={orders}
        keyExtractor={(o) => o.id}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}
        contentContainerClassName="p-4 gap-3"
        ListEmptyComponent={<Text className="mt-20 text-center text-gray-500">{t('client.noOrders')}</Text>}
        renderItem={({ item }) => (
          <Pressable
            onPress={() => router.push({ pathname: '/client/track/[id]', params: { id: item.id } })}
            className="rounded-3xl bg-white p-4"
          >
            <Row className="justify-between">
              <Text numberOfLines={1} className="flex-1 pe-2 text-base font-bold text-navy">{ICON[item.service_type]} {item.store_name?.trim() || t(`services.${item.service_type}`)}</Text>
              <StatusPill
                label={t(`status.${item.status}`)}
                tone={
                  item.status === 'COMPLETED'
                    ? 'success'
                    : item.status === 'CANCELLED'
                      ? 'danger'
                      : item.status === 'SCHEDULED'
                        ? 'navy'
                        : 'brand'
                }
              />
            </Row>
            {item.scheduled_for ? (
              <Text className="mt-1 text-sm font-bold text-navy">🕒 {t('schedule.bookedFor', { when: formatTime(item.scheduled_for, lang) })}</Text>
            ) : null}
            <Text numberOfLines={1} className="mt-2 text-sm text-gray-500">↑ {item.pickup_address}</Text>
            <Text numberOfLines={1} className="text-sm text-gray-500">↓ {item.dropoff_address}</Text>
            <OrderMoney order={item} className="mt-2" />
            <Row className="mt-1 justify-between">
              <Text className="text-xs text-gray-400">{formatTime(item.created_at, lang)}</Text>
              <Text className="font-black text-navy">{formatLbp(item.total_lbp, lang)}</Text>
            </Row>
            {item.status === 'COMPLETED' || item.status === 'CANCELLED' ? (
              <Button
                title={t('client.reorder')}
                variant="outline"
                className="mt-3 h-10"
                loading={repeating === item.id}
                onPress={async () => {
                  setRepeating(item.id);
                  await reorder(item.id);
                  setRepeating(null);
                }}
              />
            ) : null}
          </Pressable>
        )}
      />
      <SupportFab context="orders" />
    </SafeAreaView>
  );
}

export default function OrdersScreen() {
  return (
    <SignInGate>
      <Orders />
    </SignInGate>
  );
}
