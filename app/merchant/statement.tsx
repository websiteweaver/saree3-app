import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, Share, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, Row } from '@/components/ui';
import { formatGoods, formatLbp, formatTime } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/AuthProvider';
import { useI18n } from '@/providers/LanguageProvider';
import type { MerchantStatement, Order } from '@/types/db';

const monthStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), 1);
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;

/** Monthly statement of account (كشف حساب شهري). */
export default function MerchantStatementScreen() {
  const { t, lang } = useI18n();
  const { session, merchant } = useAuth();
  const [month, setMonth] = useState(monthStart(new Date()));
  const [st, setSt] = useState<MerchantStatement | null>(null);
  const [lines, setLines] = useState<Order[]>([]);

  const load = useCallback(async () => {
    if (!session) return;
    const next = new Date(month.getFullYear(), month.getMonth() + 1, 1);
    const [{ data: s }, { data: o }] = await Promise.all([
      supabase.rpc('merchant_statement', { p_merchant_id: session.user.id, p_month: iso(month) }).single(),
      supabase
        .from('orders')
        .select('*')
        .eq('merchant_id', session.user.id)
        .eq('status', 'COMPLETED')
        .gte('created_at', month.toISOString())
        .lt('created_at', next.toISOString())
        .order('created_at', { ascending: false }),
    ]);
    setSt((s as MerchantStatement) ?? null);
    setLines((o as Order[]) ?? []);
  }, [session, month]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const label = month.toLocaleDateString(lang === 'ar' ? 'ar-LB' : lang === 'fr' ? 'fr-LB' : 'en-LB', { month: 'long', year: 'numeric' });
  const balance = Number(st?.balance_lbp ?? 0);

  const share = () => {
    if (!st) return;
    const text = [
      `SAREE3 · ${merchant?.business_name} · ${label}`,
      `${t('merchant.deliveries')}: ${st.deliveries}`,
      `${t('merchant.fees')}: ${formatLbp(st.delivery_fees_lbp, lang)}`,
      `${t('merchant.collected')}: ${formatLbp(st.cash_collected_lbp, lang)}`,
      `${balance >= 0 ? t('merchant.saree3PaysYou') : t('merchant.youPaySaree3')}: ${formatLbp(Math.abs(balance), lang)}`,
      '',
      ...lines.map((o) => `${formatTime(o.completed_at, lang)} · ${o.recipient_name} · ${formatGoods(Number(o.item_price_amount), o.item_currency, lang)} · ${formatLbp(o.delivery_fee_lbp, lang)}`),
    ].join('\n');
    Share.share({ message: text });
  };

  return (
    <SafeAreaView className="flex-1 bg-cream">
      <ScrollView contentContainerClassName="p-4 gap-4 pb-12">
        <Row className="justify-between">
          <Pressable onPress={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))} className="rounded-full bg-white px-4 py-2">
            <Text className="font-bold text-navy">‹</Text>
          </Pressable>
          <Text className="text-xl font-black text-navy">{label}</Text>
          <Pressable onPress={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))} className="rounded-full bg-white px-4 py-2">
            <Text className="font-bold text-navy">›</Text>
          </Pressable>
        </Row>

        <View className="gap-2 rounded-3xl bg-navy p-5">
          <Text className="text-white/70">{balance >= 0 ? t('merchant.saree3PaysYou') : t('merchant.youPaySaree3')}</Text>
          <Text className={`text-4xl font-black ${balance >= 0 ? 'text-white' : 'text-brand'}`}>{formatLbp(Math.abs(balance), lang)}</Text>
        </View>

        <Row className="gap-3">
          <Card className="flex-1"><Text className="text-xs text-gray-500">{t('merchant.deliveries')}</Text><Text className="text-2xl font-black text-navy">{st?.deliveries ?? 0}</Text></Card>
          <Card className="flex-1"><Text className="text-xs text-gray-500">{t('merchant.fees')}</Text><Text className="font-black text-navy">{formatLbp(st?.delivery_fees_lbp ?? 0, lang)}</Text></Card>
        </Row>
        <Card><Text className="text-xs text-gray-500">{t('merchant.collected')}</Text><Text className="text-lg font-black text-navy">{formatLbp(st?.cash_collected_lbp ?? 0, lang)}</Text></Card>

        <Button title={`📤 ${t('merchant.share')}`} variant="navy" onPress={share} />

        <Text className="text-lg font-black text-navy">{t('merchant.statementLines')}</Text>
        {lines.map((o) => (
          <Row key={o.id} className="justify-between rounded-2xl bg-white p-3">
            <View className="flex-1">
              <Text className="font-semibold text-navy">{o.recipient_name}</Text>
              <Text className="text-xs text-gray-400">{formatTime(o.completed_at, lang)}</Text>
            </View>
            <View className="items-end">
              <Text className="text-sm font-bold text-navy">💵 {formatGoods(Number(o.item_price_amount), o.item_currency, lang)}</Text>
              <Text className="text-xs text-gray-500">🧾 {formatLbp(o.delivery_fee_lbp, lang)}</Text>
            </View>
          </Row>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}
