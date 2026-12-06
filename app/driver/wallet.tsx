import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { FlatList, RefreshControl, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Row } from '@/components/ui';
import { formatLbp, formatTime } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/AuthProvider';
import { useI18n } from '@/providers/LanguageProvider';
import type { WalletTransaction } from '@/types/db';

export default function Wallet() {
  const { t, lang } = useI18n();
  const { session, driver, refresh } = useAuth();
  const [txs, setTxs] = useState<WalletTransaction[]>([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!session) return;
    setLoading(true);
    const { data } = await supabase
      .from('wallet_transactions')
      .select('*')
      .eq('driver_id', session.user.id)
      .order('created_at', { ascending: false })
      .limit(100);
    setTxs((data as WalletTransaction[]) ?? []);
    await refresh();
    setLoading(false);
  }, [session]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const today = useMemo(() => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const list = txs.filter((x) => new Date(x.created_at) >= start);
    return {
      cash: list.reduce((s, x) => s + Number(x.cash_collected_lbp), 0),
      electronic: list.reduce((s, x) => s + Number(x.electronic_lbp), 0),
      count: list.filter((x) => x.kind === 'ORDER_SETTLEMENT').length,
    };
  }, [txs]);

  const balance = Number(driver?.wallet_balance_lbp ?? 0);
  const limit = Number(driver?.credit_limit_lbp ?? 0);
  const owed = Math.max(-balance, 0);
  const usedPct = limit ? Math.min(owed / limit, 1) : 0;

  return (
    <SafeAreaView className="flex-1 bg-cream">
      <FlatList
        data={txs}
        keyExtractor={(x) => String(x.id)}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}
        contentContainerClassName="p-4 gap-2"
        ListHeaderComponent={
          <View className="mb-3 gap-3">
            <View className="rounded-3xl bg-navy p-5">
              <Text className="text-sm text-white/70">{balance >= 0 ? t('driver.wallet.owesYou') : t('driver.wallet.youOwe')}</Text>
              <Text className={`text-4xl font-black ${balance >= 0 ? 'text-white' : 'text-brand'}`}>{formatLbp(Math.abs(balance), lang)}</Text>
              <View className="mt-4 h-2 overflow-hidden rounded-full bg-glass/20">
                <View style={{ width: `${usedPct * 100}%` }} className={`h-2 ${usedPct > 0.8 ? 'bg-danger' : 'bg-brand'}`} />
              </View>
              <Row className="mt-2 justify-between">
                <Text className="text-xs text-white/70">{t('driver.wallet.creditLimit')}: {formatLbp(limit, lang)}</Text>
                <Text className="text-xs text-white/70">{t('driver.wallet.availableCredit')}: {formatLbp(limit - owed, lang)}</Text>
              </Row>
            </View>
            <Row className="gap-3">
              <View className="flex-1 rounded-2xl bg-white p-3">
                <Text className="text-xs text-gray-500">{t('driver.wallet.cashToday')}</Text>
                <Text className="font-black text-navy">{formatLbp(today.cash, lang)}</Text>
              </View>
              <View className="flex-1 rounded-2xl bg-white p-3">
                <Text className="text-xs text-gray-500">{t('driver.wallet.electronicToday')}</Text>
                <Text className="font-black text-navy">{formatLbp(today.electronic, lang)}</Text>
              </View>
            </Row>
            <Text className="mt-2 text-lg font-bold text-navy">{t('driver.wallet.transactions')}</Text>
          </View>
        }
        renderItem={({ item }) => (
          <Row className="justify-between rounded-2xl bg-white p-3">
            <View className="flex-1">
              <Text className="font-semibold text-navy">{t(`driver.wallet.kinds.${item.kind}`)}{item.note ? ` · ${item.note}` : ''}</Text>
              <Text className="text-xs text-gray-400">{formatTime(item.created_at, lang)}</Text>
            </View>
            <Text className={`font-black ${item.amount_lbp >= 0 ? 'text-success' : 'text-danger'}`}>
              {item.amount_lbp >= 0 ? '+' : '−'}{formatLbp(Math.abs(item.amount_lbp), lang)}
            </Text>
          </Row>
        )}
      />
    </SafeAreaView>
  );
}
