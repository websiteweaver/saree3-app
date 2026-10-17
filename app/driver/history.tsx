import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, RefreshControl, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Row, StatusPill } from '@/components/ui';
import { formatLbp, formatTime } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/AuthProvider';
import { useI18n } from '@/providers/LanguageProvider';
import type { Order } from '@/types/db';

export default function History() {
  const { t, lang } = useI18n();
  const { session } = useAuth();
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!session) return;
    setLoading(true);
    const { data } = await supabase
      .from('orders')
      .select('*')
      .eq('driver_id', session.user.id)
      .order('created_at', { ascending: false })
      .limit(100);
    setOrders((data as Order[]) ?? []);
    setLoading(false);
  }, [session]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  return (
    <SafeAreaView className="flex-1 bg-cream">
      <Text className="px-5 pb-2 pt-4 text-2xl font-black text-navy">{t('driver.tabs.history')}</Text>
      <FlatList
        data={orders}
        keyExtractor={(o) => o.id}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}
        contentContainerClassName="p-4 gap-3"
        renderItem={({ item }) => (
          <Row className="justify-between rounded-3xl bg-white p-4">
            <Text className="flex-1 text-sm text-navy" numberOfLines={2}>
              {t(`services.${item.service_type}`)} · {formatTime(item.completed_at ?? item.created_at, lang)}
              {item.rating ? `  ${'⭐'.repeat(item.rating)}` : ''}
            </Text>
            <Text className="mx-2 font-black text-success">{formatLbp(Number(item.driver_payout_lbp) + Number(item.tip_lbp), lang)}</Text>
            <StatusPill label={t(`status.${item.status}`)} tone={item.status === 'COMPLETED' ? 'success' : 'muted'} />
          </Row>
        )}
      />
    </SafeAreaView>
  );
}
