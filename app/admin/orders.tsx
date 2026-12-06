import { useCallback, useEffect, useState } from 'react';
import { Linking, Pressable, ScrollView, Text, View } from 'react-native';
import { askNumber, PageHeader } from '@/components/admin';
import { OrderMoney } from '@/components/OrderMoney';
import { Button, Chip, Row, StatusPill } from '@/components/ui';
import { formatLbp, formatTime } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { signedUrl } from '@/lib/uploads';
import { useI18n } from '@/providers/LanguageProvider';
import type { Driver, Order, OrderPrivate, OrderStatus, Profile } from '@/types/db';

type Filter = OrderStatus | 'ALL' | 'PAYMENTS';
type OnlineDriver = Pick<Driver, 'id' | 'plate_number' | 'current_zone_id'> & { profiles: Pick<Profile, 'full_name'> | null };

export default function AdminOrders() {
  const { t, lang } = useI18n();
  const [filter, setFilter] = useState<Filter>('PENDING');
  const [orders, setOrders] = useState<Order[]>([]);
  const [drivers, setDrivers] = useState<OnlineDriver[]>([]);
  const [assigning, setAssigning] = useState<string | null>(null);
  const [priv, setPriv] = useState<Record<string, OrderPrivate>>({});

  const load = useCallback(async () => {
    let q = supabase.from('orders').select('*').order('created_at', { ascending: false }).limit(200);
    if (filter === 'PAYMENTS') q = q.eq('payment_status', 'PENDING_VERIFICATION');
    else if (filter !== 'ALL') q = q.eq('status', filter);
    const { data } = await q;
    const list = (data as Order[]) ?? [];
    setOrders(list);
    // Real numbers (admins only) for Whish/OMT payment requests and support.
    if (list.length) {
      const { data: p } = await supabase.from('order_private').select('*').in('order_id', list.map((o) => o.id));
      setPriv(Object.fromEntries(((p as OrderPrivate[]) ?? []).map((x) => [x.order_id, x])));
    }
  }, [filter]);

  useEffect(() => {
    load();
    supabase
      .from('drivers')
      .select('id, plate_number, current_zone_id, profiles(full_name)')
      .eq('is_online', true)
      .eq('is_blocked', false)
      .then(({ data }) => setDrivers((data as unknown as OnlineDriver[]) ?? []));
    const ch = supabase.channel('admin-orders').on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, load).subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [load]);

  const act = async (fn: () => PromiseLike<{ error: { message: string } | null }>) => {
    const { error } = await fn();
    if (error && typeof window !== 'undefined') window.alert(error.message);
    load();
  };

  const filters: Filter[] = ['SCHEDULED', 'PENDING', 'ASSIGNED', 'PICKED_UP', 'COMPLETED', 'CANCELLED', 'PAYMENTS', 'ALL'];

  return (
    <View className="flex-1">
      <PageHeader title={t('admin.nav.orders')} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} className="grow-0" style={{ flexShrink: 0 }} contentContainerClassName="items-center gap-2 p-3">
        {filters.map((f) => (
          <Chip key={f} active={filter === f} onPress={() => setFilter(f)}
            label={f === 'PAYMENTS' ? t('admin.verifyPayment') : f === 'ALL' ? '∗' : t(`status.${f}`)} />
        ))}
      </ScrollView>
      <ScrollView contentContainerClassName="gap-3 p-4">
        {orders.map((o) => (
          <View key={o.id} className="rounded-2xl bg-white p-4">
            <Row className="flex-wrap justify-between gap-2">
              <Text className="font-black text-navy">#{o.id.slice(0, 8)} · {t(`services.${o.service_type}`)}</Text>
              <Row className="gap-2">
                <StatusPill label={t(`status.${o.status}`)} tone="brand" />
                <StatusPill label={`${o.payment_method} · ${t(`client.paymentStatus.${o.payment_status}`)}`}
                  tone={o.payment_status === 'PAID' ? 'success' : o.payment_status === 'PENDING_VERIFICATION' ? 'brand' : 'muted'} />
              </Row>
            </Row>
            <Text className="mt-2 text-sm text-navy">↑ {o.pickup_address}</Text>
            <Text className="text-sm text-navy">↓ {o.dropoff_address}</Text>
            {o.package_notes ? <Text className="text-sm text-gray-500">📝 {o.package_notes}</Text> : null}
            <Text className="text-sm text-gray-500">👤 {o.recipient_name} · {priv[o.id]?.recipient_phone ?? o.recipient_phone}</Text>
            <OrderMoney order={{ ...o, payer_wallet_phone: priv[o.id]?.payer_wallet_phone ?? o.payer_wallet_phone }} className="mt-2" />
            <Text className="mt-1 text-xs text-gray-500">
              {formatTime(o.created_at, lang)} · {o.pickup_zone_id ?? '—'} → {o.dropoff_zone_id ?? '—'} · {o.distance_km} km
              {o.discount_reason ? ` · 🎁 ${o.discount_reason}` : ''}
            </Text>
            <Text className="mt-1 font-bold text-navy">
              {formatLbp(o.total_lbp, lang)} ({t('client.deliveryFee')} {formatLbp(o.delivery_fee_lbp, lang)} · 25% {formatLbp(o.commission_lbp, lang)})
            </Text>
            {o.payment_reference ? <Text className="text-sm text-navy">TX: {o.payment_reference}</Text> : null}

            <Row className="mt-3 flex-wrap gap-2">
              {o.payment_receipt_path ? (
                <Button title="🧾 Receipt" variant="outline" className="h-10"
                  onPress={async () => { const u = await signedUrl('receipts', o.payment_receipt_path!); if (u) Linking.openURL(u); }} />
              ) : null}
              {o.pickup_proof_path ? (
                <Button title="📷 Pickup" variant="outline" className="h-10"
                  onPress={async () => { const u = await signedUrl('proofs', o.pickup_proof_path!); if (u) Linking.openURL(u); }} />
              ) : null}
              {o.dropoff_proof_path ? (
                <Button title="📷 Drop-off" variant="outline" className="h-10"
                  onPress={async () => { const u = await signedUrl('proofs', o.dropoff_proof_path!); if (u) Linking.openURL(u); }} />
              ) : null}
              {o.payment_status === 'PENDING_VERIFICATION' ? (
                <>
                  <Button title={`✓ ${t('admin.approve')}`} className="h-10"
                    onPress={() => act(() => supabase.rpc('admin_verify_payment', { p_order_id: o.id, p_approve: true }))} />
                  <Button title={t('admin.reject')} variant="danger" className="h-10"
                    onPress={() => act(() => supabase.rpc('admin_verify_payment', { p_order_id: o.id, p_approve: false }))} />
                </>
              ) : null}
              {o.status === 'PENDING' ? (
                <Button title={t('admin.assign')} variant="navy" className="h-10" onPress={() => setAssigning(assigning === o.id ? null : o.id)} />
              ) : null}
              {['PENDING', 'ASSIGNED', 'PICKED_UP'].includes(o.status) ? (
                <Button title={t('admin.overrideFee')} variant="outline" className="h-10"
                  onPress={async () => {
                    const fee = await askNumber(t('admin.overrideFee'), String(o.delivery_fee_lbp ?? ''));
                    if (fee != null) act(() => supabase.rpc('admin_override_fee', { p_order_id: o.id, p_fee_lbp: fee }));
                  }} />
              ) : null}
              {['ASSIGNED', 'PICKED_UP'].includes(o.status) && o.driver_id ? (
                <Button title={`✅ ${t('admin.markDelivered')}`} variant="navy" className="h-10"
                  onPress={() => act(() => supabase.rpc('admin_complete_order', { p_order_id: o.id }))} />
              ) : null}
              {['PENDING', 'ASSIGNED'].includes(o.status) ? (
                <Button title={t('client.track.cancelOrder')} variant="ghost" className="h-10"
                  onPress={() => act(() => supabase.rpc('cancel_order', { p_order_id: o.id }))} />
              ) : null}
            </Row>

            {assigning === o.id ? (
              <Row className="mt-3 flex-wrap gap-2">
                {drivers.map((d) => (
                  <Pressable key={d.id} className="rounded-xl bg-cream px-3 py-2"
                    onPress={() => { setAssigning(null); act(() => supabase.rpc('admin_assign_order', { p_order_id: o.id, p_driver_id: d.id })); }}>
                    <Text className="font-semibold text-navy">🏍️ {d.profiles?.full_name ?? d.plate_number} · {d.current_zone_id ?? '—'}</Text>
                  </Pressable>
                ))}
              </Row>
            ) : null}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}
