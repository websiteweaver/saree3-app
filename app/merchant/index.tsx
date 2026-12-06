import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { KeyboardAvoidingView, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { AreaOption } from '@/components/AddressDetails';
import { AreaPicker, areaLabel } from '@/components/AreaPicker';
import { LaundryOrders } from '@/components/LaundryOrders';
import { SupportFab } from '@/components/SupportFab';
import { Button, Card, Chip, Field, Row, StatusPill } from '@/components/ui';
import { formatGoods, formatLbp, formatTime } from '@/lib/format';
import { rpcErrorKey, supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/AuthProvider';
import { useI18n } from '@/providers/LanguageProvider';
import type { Currency, Order, Quote } from '@/types/db';

/** Restaurant / snack / company portal: request a captain now + today's live deliveries. */
export default function MerchantHome() {
  const { t, lang } = useI18n();
  const { session, merchant } = useAuth();
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  // The customer's area comes from a list (no street typed); the place and details go in the notes.
  const [area, setArea] = useState<AreaOption | null>(null);
  // Building and floor, only when the customer is in a building.
  const [details, setDetails] = useState('');
  const [invoice, setInvoice] = useState('');
  const [currency, setCurrency] = useState<Currency>('USD');
  const [notes, setNotes] = useState('');
  const [quote, setQuote] = useState<Quote | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const uid = session?.user.id;

  const invoiceAmount = invoice.trim() === '' ? NaN : Number(invoice.replace(/[^\d.]/g, ''));

  // Delivery fee preview (negotiated fee if SAREE3 set one for this shop).
  useEffect(() => {
    if (!merchant?.lat || !area) { setQuote(null); return; }
    const h = setTimeout(async () => {
      const { data } = await supabase
        .rpc('quote_order', {
          p_service_type: 'PICKUP_DROPOFF',
          p_pickup_lat: Number(merchant.lat),
          p_pickup_lng: Number(merchant.lng),
          p_dropoff_lat: Number(area.center_lat),
          p_dropoff_lng: Number(area.center_lng),
          p_item_amount: 0,
          p_item_currency: 'LBP',
        })
        .single();
      setQuote((data as Quote) ?? null);
    }, 400);
    return () => clearTimeout(h);
  }, [merchant?.lat, merchant?.lng, area?.id]);

  const loadOrders = useCallback(async () => {
    if (!uid) return;
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const { data } = await supabase
      .from('orders')
      .select('*')
      .eq('merchant_id', uid)
      .gte('created_at', start.toISOString())
      .order('created_at', { ascending: false });
    setOrders((data as Order[]) ?? []);
  }, [uid]);

  useEffect(() => {
    loadOrders();
    if (!uid) return;
    const ch = supabase
      .channel(`merchant-orders:${uid}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders', filter: `merchant_id=eq.${uid}` }, loadOrders)
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [uid, loadOrders]);

  const request = async () => {
    if (!merchant || !uid) return;
    // Say what's missing instead of a grey button nobody can explain.
    const missing = !merchant.is_approved ? t('merchant.pending')
      : !customerName.trim() ? t('merchant.customerName')
      : customerPhone.replace(/\D/g, '').length < 7 ? t('merchant.customerPhone')
      : !area ? t('addresses.pickArea')
      : !Number.isFinite(invoiceAmount) ? `${t('merchant.invoice')} — ${t('merchant.invoiceHint')}`
      : null;
    if (missing) return setError(!merchant.is_approved ? missing : !area && missing === t('addresses.pickArea') ? t('kitchen.deliver.addressWeak') : t('merchant.fillIn', { field: missing }));
    const to = { latitude: Number(area!.center_lat), longitude: Number(area!.center_lng) };
    setLoading(true);
    setError(null);
    const { error: err } = await supabase.from('orders').insert({
      client_id: uid,
      service_type: 'PICKUP_DROPOFF',
      pickup_address: merchant.address,
      pickup_lat: Number(merchant.lat),
      pickup_lng: Number(merchant.lng),
      dropoff_address: [details.trim(), areaLabel(area!, lang)].filter(Boolean).join('، '),
      dropoff_lat: to.latitude,
      dropoff_lng: to.longitude,
      recipient_name: customerName.trim(),
      recipient_phone: customerPhone.trim(),
      item_price_amount: invoiceAmount,
      item_currency: currency,
      package_notes: notes.trim() || null,
      payment_method: 'CASH',
    });
    setLoading(false);
    if (err) return setError(t(`errors.${rpcErrorKey(err.message)}`));
    setCustomerName('');
    setCustomerPhone('');
    setArea(null);
    setDetails('');
    setInvoice('');
    setNotes('');
  };

  return (
    <SafeAreaView className="flex-1 bg-cream">
      <KeyboardAvoidingView behavior="padding" className="flex-1">
        <ScrollView contentContainerClassName="p-4 gap-4 pb-28" keyboardShouldPersistTaps="handled">
          <View>
            <Text className="text-2xl font-black text-navy">{merchant?.business_name}</Text>
            <Text className="text-sm text-gray-500">📍 {merchant?.address}</Text>
          </View>

          {merchant && !merchant.is_approved ? (
            <View className="rounded-2xl bg-brand-light p-4">
              <Text className="font-bold text-navy">{t('merchant.pending')}</Text>
            </View>
          ) : null}

          <Card>
            <Text className="mb-3 text-lg font-black text-navy">{t('merchant.requestTitle')}</Text>
            <Field label={`${t('merchant.customerName')} *`} value={customerName} onChangeText={setCustomerName} />
            <Field label={`${t('merchant.customerPhone')} *`} value={customerPhone} onChangeText={setCustomerPhone} keyboardType="phone-pad" placeholder={"\u200E70 123 456"} />
            <Text className="mb-2 text-xs text-gray-500">📲 {t('wa.recipientNotice')}</Text>
            <AreaPicker value={area} onChange={(z) => { setArea(z); setError(null); }} />
            <Field label={t('kitchen.deliver.buildingFloor')} value={details} onChangeText={setDetails} />
            <Text className="mb-1.5 text-sm font-semibold text-navy-soft">{t('merchant.invoice')} *</Text>
            <Row className="mb-1 gap-2">
              <View className="flex-1">
                <Field value={invoice} onChangeText={setInvoice} keyboardType="decimal-pad" placeholder="0" className="mb-0" />
              </View>
              <Chip label="$ USD" active={currency === 'USD'} onPress={() => setCurrency('USD')} />
              <Chip label="ل.ل LBP" active={currency === 'LBP'} onPress={() => setCurrency('LBP')} />
            </Row>
            <Text className="mb-3 text-xs text-gray-500">{t('merchant.invoiceHint')}</Text>
            <Field label={t('merchant.notes')} value={notes} onChangeText={setNotes} />
            {quote ? (
              <View className="mb-3 rounded-2xl bg-brand-light px-4 py-3">
                <Text className="text-center font-black text-navy">
                  {t('merchant.feeOnAccount', { fee: formatLbp(quote.delivery_fee_lbp, lang) })}
                </Text>
              </View>
            ) : null}
            {error ? <Text className="mb-2 text-center font-semibold text-danger">{error}</Text> : null}
            <Button title={`🏍️ ${t('merchant.requestNow')}`} onPress={request} loading={loading} />
          </Card>

          <LaundryOrders />

          <Text className="text-lg font-black text-navy">{t('merchant.live')}</Text>
          {orders.length === 0 ? <Text className="text-gray-500">{t('merchant.none')}</Text> : null}
          {orders.map((o) => (
            <Card key={o.id} className="gap-1">
              <Row className="justify-between">
                <Text className="font-bold text-navy">👤 {o.recipient_name} · {o.recipient_phone}</Text>
                <StatusPill label={t(`status.${o.status}`)} tone={o.status === 'COMPLETED' ? 'success' : o.status === 'CANCELLED' ? 'danger' : 'brand'} />
              </Row>
              <Text numberOfLines={1} className="text-sm text-gray-500">↓ {o.dropoff_address}</Text>
              <Text className="text-sm font-bold text-navy">
                💵 {formatGoods(Number(o.item_price_amount), o.item_currency, lang)} · 🧾 {formatLbp(o.delivery_fee_lbp, lang)}
              </Text>
              <Text className="text-xs text-gray-400">
                {formatTime(o.created_at, lang)}{o.logged_by_driver ? ` · ${t('merchant.loggedByDriver')}` : ''}
              </Text>
            </Card>
          ))}
        </ScrollView>
        <SupportFab context={merchant?.business_name ?? 'shop'} />
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
