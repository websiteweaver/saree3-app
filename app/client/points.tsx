import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Card, Row, useAndroidBottomInset } from '@/components/ui';
import { formatDollars, formatTime } from '@/lib/format';
import { perDollar, usePoints } from '@/lib/points';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/AuthProvider';
import { useI18n } from '@/providers/LanguageProvider';
import type { PointsEntry } from '@/types/db';
import { SignInGate } from '@/components/SignInGate';

/** Balance, what it's worth, how to earn and spend, and every movement. */
function Points() {
  const { t, lang, textStart } = useI18n();
  const { session, settings } = useAuth();
  const navBar = useAndroidBottomInset();
  const { balance, reload } = usePoints();
  const [history, setHistory] = useState<PointsEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const per = perDollar(settings);
  const earn = settings?.points_per_usd ?? 10;

  const load = useCallback(async () => {
    if (!session) return;
    setLoading(true);
    const { data } = await supabase
      .from('points_ledger')
      .select('*')
      .eq('client_id', session.user.id)
      .order('created_at', { ascending: false })
      .limit(100);
    setHistory((data as PointsEntry[]) ?? []);
    setLoading(false);
  }, [session]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const pts = balance ?? 0;

  return (
    <SafeAreaView className="flex-1 bg-cream">
      <Row className="items-center gap-3 px-4 py-2">
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/client'))} accessibilityRole="button" accessibilityLabel={t('common.back')} className="h-10 w-10 items-center justify-center rounded-full bg-white">
          <Text className="text-lg text-navy">{lang === 'ar' ? '→' : '←'}</Text>
        </Pressable>
        <Text className={`flex-1 text-2xl font-black text-navy ${textStart}`}>{t('points.title')}</Text>
      </Row>
      <ScrollView
        contentContainerClassName="gap-4 p-4"
        contentContainerStyle={{ paddingBottom: 40 + navBar }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={() => { reload(); load(); }} />}
      >
        <View className="items-center gap-1 rounded-[28px] bg-navy-deep px-6 py-8">
          <Text className="text-5xl">⭐</Text>
          <Text className="text-4xl font-black text-white">{t('points.balance', { points: pts.toLocaleString('en-US') })}</Text>
          <Text className="text-base font-semibold text-brand">{t('points.worth', { usd: formatDollars(Math.floor(pts / per)) })}</Text>
        </View>

        <Card className="gap-2">
          <Text className={`text-lg font-black text-navy ${textStart}`}>{t('points.how')}</Text>
          <Text className={`text-sm text-navy-soft ${textStart}`}>🛵 {t('points.howEarn', { n: earn })}</Text>
          <Text className={`text-sm text-navy-soft ${textStart}`}>🎁 {t('points.howUse', { n: per })}</Text>
        </Card>

        <Text className={`text-lg font-black text-navy ${textStart}`}>{t('points.history')}</Text>
        {!history.length && !loading ? <Text className={`text-gray-500 ${textStart}`}>{t('points.none')}</Text> : null}
        {history.map((h) => (
          <Pressable
            key={h.id}
            disabled={!h.order_id}
            onPress={() => h.order_id && router.push({ pathname: '/client/track/[id]', params: { id: h.order_id } })}
          >
            <Card>
              <Row className="items-center justify-between">
                <View className="flex-1">
                  <Text className={`font-bold text-navy ${textStart}`}>{h.note || t(`points.reasons.${h.reason}`)}</Text>
                  <Text className={`text-xs text-gray-400 ${textStart}`}>{formatTime(h.created_at, lang)}</Text>
                </View>
                <Text className={`text-lg font-black ${h.points >= 0 ? 'text-success' : 'text-danger'}`}>
                  {h.points >= 0 ? '+' : '−'}{Math.abs(h.points)}
                </Text>
              </Row>
            </Card>
          </Pressable>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

export default function PointsScreen() {
  return (
    <SignInGate>
      <Points />
    </SignInGate>
  );
}
