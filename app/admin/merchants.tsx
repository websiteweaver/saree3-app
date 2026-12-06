import { useCallback, useEffect, useState } from 'react';
import { Platform, Pressable, ScrollView, Share, Text, View } from 'react-native';
import { askNumber, Kpi, PageHeader } from '@/components/admin';
import { Button, Row, StatusPill } from '@/components/ui';
import { callPhone } from '@/lib/deeplinks';
import { formatLbp } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { useI18n } from '@/providers/LanguageProvider';
import type { Merchant, MerchantStatement } from '@/types/db';

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;

/** Shops/companies: approval, negotiated fee, and everyone's monthly statement in one table. */
export default function AdminMerchants() {
  const { t, lang } = useI18n();
  const [merchants, setMerchants] = useState<Merchant[]>([]);
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [statements, setStatements] = useState<Record<string, MerchantStatement>>({});

  const load = useCallback(async () => {
    const [{ data: m }, { data: s }] = await Promise.all([
      supabase.from('merchants').select('*').order('created_at', { ascending: false }),
      supabase.rpc('admin_merchant_statements', { p_month: iso(month) }),
    ]);
    setMerchants((m as Merchant[]) ?? []);
    setStatements(Object.fromEntries(((s as MerchantStatement[]) ?? []).map((x) => [x.merchant_id, x])));
  }, [month]);

  useEffect(() => { load(); }, [load]);

  const act = async (fn: () => PromiseLike<{ error: { message: string } | null }>) => {
    const { error } = await fn();
    if (error && typeof window !== 'undefined') window.alert(error.message);
    load();
  };

  const all = Object.values(statements);
  const totals = {
    deliveries: all.reduce((a, s) => a + Number(s.deliveries), 0),
    fees: all.reduce((a, s) => a + Number(s.delivery_fees_lbp), 0),
    collected: all.reduce((a, s) => a + Number(s.cash_collected_lbp), 0),
  };
  const label = month.toLocaleDateString(lang === 'ar' ? 'ar-LB' : lang === 'fr' ? 'fr-LB' : 'en-LB', { month: 'long', year: 'numeric' });

  const exportCsv = async () => {
    const rows = [['business', 'email', 'deliveries', 'delivery_fees_lbp', 'cash_collected_lbp', 'balance_lbp'].join(',')];
    merchants.forEach((m) => {
      const s = statements[m.id];
      rows.push([`"${m.business_name}"`, m.email ?? '', s?.deliveries ?? 0, s?.delivery_fees_lbp ?? 0, s?.cash_collected_lbp ?? 0, s?.balance_lbp ?? 0].join(','));
    });
    const csv = rows.join('\n');
    if (Platform.OS === 'web') {
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `saree3-statements-${iso(month).slice(0, 7)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } else {
      await Share.share({ message: csv });
    }
  };

  return (
    <View className="flex-1">
      <PageHeader
        title={t('admin.nav.merchants')}
        right={
          <Row className="gap-2">
            <Pressable onPress={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))} className="rounded-full bg-cream px-3 py-2"><Text className="font-bold text-navy">‹</Text></Pressable>
            <Text className="font-bold text-navy">{label}</Text>
            <Pressable onPress={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))} className="rounded-full bg-cream px-3 py-2"><Text className="font-bold text-navy">›</Text></Pressable>
            <Button title={t('admin.exportCsv')} variant="navy" onPress={exportCsv} className="h-10" />
          </Row>
        }
      />
      <Row className="flex-wrap gap-3 p-4">
        <Kpi label={t('merchant.deliveries')} value={totals.deliveries} />
        <Kpi label={t('merchant.fees')} value={formatLbp(totals.fees, lang)} tone="success" />
        <Kpi label={t('merchant.collected')} value={formatLbp(totals.collected, lang)} tone="brand" />
      </Row>
      <ScrollView contentContainerClassName="gap-3 px-4 pb-8">
        {merchants.map((m) => {
          const s = statements[m.id];
          const bal = Number(s?.balance_lbp ?? 0);
          return (
            <View key={m.id} className="rounded-2xl bg-white p-4">
              <Row className="flex-wrap justify-between gap-2">
                <View>
                  <Text className="text-lg font-black text-navy">🏪 {m.business_name}</Text>
                  <Text className="text-sm text-gray-500">{m.contact_name} · {m.phone} · {m.email}</Text>
                  <Text className="text-xs text-gray-400">📍 {m.address} {m.zone_id ? `· ${m.zone_id}` : ''}</Text>
                </View>
                {m.is_approved ? <StatusPill label="APPROVED" tone="success" /> : <StatusPill label="PENDING" tone="brand" />}
              </Row>
              <Row className="mt-3 flex-wrap gap-4">
                <Text className="text-navy">{t('merchant.deliveries')}: <Text className="font-black">{s?.deliveries ?? 0}</Text></Text>
                <Text className="text-navy">{t('merchant.fees')}: <Text className="font-black">{formatLbp(s?.delivery_fees_lbp ?? 0, lang)}</Text></Text>
                <Text className="text-navy">{t('merchant.collected')}: <Text className="font-black">{formatLbp(s?.cash_collected_lbp ?? 0, lang)}</Text></Text>
                <Text className={`font-black ${bal >= 0 ? 'text-success' : 'text-danger'}`}>
                  {bal >= 0 ? t('merchant.saree3PaysYou') : t('merchant.youPaySaree3')}: {formatLbp(Math.abs(bal), lang)}
                </Text>
              </Row>
              <Row className="mt-3 flex-wrap gap-2">
                {!m.is_approved ? (
                  <Button title={`✓ ${t('admin.approve')}`} className="h-10" onPress={() => act(() => supabase.rpc('admin_set_merchant', { p_merchant_id: m.id, p_approved: true, p_fee_override_lbp: null }))} />
                ) : null}
                <Button
                  title={m.delivery_fee_override_lbp ? `Fee: ${formatLbp(m.delivery_fee_override_lbp, lang)}` : 'Set fixed fee'}
                  variant="outline"
                  className="h-10"
                  onPress={async () => {
                    const fee = await askNumber('Fixed delivery fee for this shop (LBP). 0 = use normal zone pricing', String(m.delivery_fee_override_lbp ?? 0));
                    if (fee != null) act(() => supabase.rpc('admin_set_merchant', { p_merchant_id: m.id, p_approved: null, p_fee_override_lbp: fee }));
                  }}
                />
                <Button title={t('common.call')} variant="ghost" className="h-10" onPress={() => callPhone(m.phone)} />
              </Row>
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}
