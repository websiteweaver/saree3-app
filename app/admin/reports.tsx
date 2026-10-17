import { useEffect, useState } from 'react';
import { Platform, ScrollView, Share, Text, View } from 'react-native';
import { Kpi, PageHeader } from '@/components/admin';
import { Button, Row } from '@/components/ui';
import { formatLbp } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { useI18n } from '@/providers/LanguageProvider';
import type { DailyReportRow } from '@/types/db';

const COLS: (keyof DailyReportRow)[] = [
  'day', 'completed_orders', 'pickup_dropoff', 'store_orders', 'urgent_orders', 'gross_fees_lbp', 'discounts_lbp',
  'net_commission_lbp', 'driver_payouts_lbp', 'tips_lbp', 'cash_collected_lbp', 'whish_lbp', 'omt_lbp', 'avg_rating',
];

export default function AdminReports() {
  const { t, lang } = useI18n();
  const [rows, setRows] = useState<DailyReportRow[]>([]);

  useEffect(() => {
    supabase.from('daily_report').select('*').limit(90).then(({ data }) => setRows((data as DailyReportRow[]) ?? []));
  }, []);

  const exportCsv = async () => {
    const csv = [COLS.join(','), ...rows.map((r) => COLS.map((c) => r[c] ?? '').join(','))].join('\n');
    if (Platform.OS === 'web') {
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `saree3-daily-report-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } else {
      await Share.share({ message: csv });
    }
  };

  const today = rows[0];
  return (
    <View className="flex-1">
      <PageHeader title={t('admin.nav.reports')} right={<Button title={t('admin.exportCsv')} variant="navy" onPress={exportCsv} className="h-11" />} />
      {today ? (
        <Row className="flex-wrap gap-3 p-4">
          <Kpi label={`${today.day} · orders`} value={today.completed_orders} />
          <Kpi label="Net commission" value={formatLbp(today.net_commission_lbp, lang)} tone="success" />
          <Kpi label="Cash collected" value={formatLbp(today.cash_collected_lbp, lang)} />
          <Kpi label="Whish + OMT" value={formatLbp(Number(today.whish_lbp) + Number(today.omt_lbp), lang)} tone="brand" />
        </Row>
      ) : null}
      <ScrollView horizontal>
        <ScrollView contentContainerClassName="p-4">
          <Row className="border-b border-navy/10 pb-2">
            {COLS.map((c) => <Text key={c} className="w-36 text-xs font-bold uppercase text-navy-soft">{c.replace(/_lbp$/, '')}</Text>)}
          </Row>
          {rows.map((r) => (
            <Row key={r.day} className="border-b border-navy/5 py-2">
              {COLS.map((c) => (
                <Text key={c} className="w-36 text-sm text-navy">
                  {c.endsWith('_lbp') ? Number(r[c]).toLocaleString('en-US') : String(r[c] ?? '—')}
                </Text>
              ))}
            </Row>
          ))}
        </ScrollView>
      </ScrollView>
    </View>
  );
}
