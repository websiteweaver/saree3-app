import { useCallback, useEffect, useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { Button, Card } from '@/components/ui';
import { formatLbp, formatTime } from '@/lib/format';
import { rpcErrorKey, supabase } from '@/lib/supabase';
import { useI18n } from '@/providers/LanguageProvider';

type Row = {
  id: string; status: string; created_at: string; customer_name: string | null; pickup_address: string | null;
  cart_items: { name: string; qty: number }[] | null; total_lbp: number | null; notes: string | null;
};

/** In the laundry's shop app: clothes coming in / at the laundry. "Ready" books the trip back with the final bill. */
export function LaundryOrders() {
  const { t, lang, textStart } = useI18n();
  const [rows, setRows] = useState<Row[]>([]);
  const [bill, setBill] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    const { data } = await supabase.rpc('laundry_orders');
    setRows((data as Row[]) ?? []);
  }, []);
  useEffect(() => {
    load();
    const h = setInterval(load, 30000);
    return () => clearInterval(h);
  }, [load]);

  if (!rows.length) return null;

  const ready = async (r: Row) => {
    const amount = Number((bill[r.id] ?? String(r.total_lbp ?? '')).replace(/\D/g, ''));
    setBusy(r.id);
    const { error } = await supabase.rpc('laundry_ready', { p_order: r.id, p_total_lbp: amount });
    setBusy(null);
    if (error) return setMsg((m) => ({ ...m, [r.id]: t(`errors.${rpcErrorKey(error.message)}`) }));
    load();
  };

  return (
    <View className="gap-3">
      <Text className={`text-lg font-black text-navy ${textStart}`}>🧺 {t('laundry.listTitle')}</Text>
      {rows.map((r) => {
        const here = r.status === 'COMPLETED';
        return (
          <Card key={r.id} className="gap-2">
            <Text className={`font-bold text-navy ${textStart}`}>👤 {r.customer_name ?? '—'} · {formatTime(r.created_at, lang)}</Text>
            <Text className={`text-sm text-gray-600 ${textStart}`}>{(r.cart_items ?? []).map((l) => `${l.qty}× ${l.name}`).join(' · ')}</Text>
            <Text className={`text-xs font-bold ${here ? 'text-success' : 'text-brand-ink'} ${textStart}`}>
              {here ? `✅ ${t('laundry.atShop')}` : `🛵 ${t('laundry.onTheWay')}`}
            </Text>
            {here ? (
              <>
                <Text className={`text-sm font-semibold text-navy-soft ${textStart}`}>{t('laundry.finalBill')}</Text>
                <TextInput value={bill[r.id] ?? String(r.total_lbp ?? '')} onChangeText={(v) => setBill((b) => ({ ...b, [r.id]: v }))}
                  keyboardType="number-pad" className="rounded-xl bg-cream px-3 py-2 text-lg font-black text-navy" />
                <Text className="text-xs text-gray-500">{formatLbp(Number((bill[r.id] ?? String(r.total_lbp ?? 0)).replace(/\D/g, '')), lang)}</Text>
                <Button title={`🛵 ${t('laundry.readyButton')}`} loading={busy === r.id} onPress={() => ready(r)} />
              </>
            ) : null}
            {msg[r.id] ? <Text className="text-xs text-danger">{msg[r.id]}</Text> : null}
          </Card>
        );
      })}
    </View>
  );
}
