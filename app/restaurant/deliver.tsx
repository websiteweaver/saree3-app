import { useCallback, useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { AreaOption } from '@/components/AddressDetails';
import { AreaPicker, areaLabel } from '@/components/AreaPicker';
import { CaptainContact } from '@/components/CaptainContact';
import { Button, Card, Chip, Field, Row, StatusPill } from '@/components/ui';
import { formatGoods, formatLbp, formatTime } from '@/lib/format';
import { useMyRestaurants } from '@/lib/restaurantApp';
import { restaurantName } from '@/lib/restaurants';
import { rpcErrorKey, supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/AuthProvider';
import { useI18n } from '@/providers/LanguageProvider';
import type { Currency, Order, Quote } from '@/types/db';

function Step({ n, title }: { n: number; title: string }) {
  const { textStart } = useI18n();
  return (
    <Row className="mb-3 mt-3 items-center gap-2">
      <View className="h-7 w-7 items-center justify-center rounded-full bg-brand"><Text className="font-black text-white">{n}</Text></View>
      <Text className={`text-base font-black text-navy ${textStart}`}>{title}</Text>
    </Row>
  );
}

/** A customer ordered from the restaurant directly (phone, Instagram…): book a SAREE3 captain for it.
 *  Pickup is the restaurant; the captain collects the bill + delivery fee from the customer. */
export default function RestaurantDeliver() {
  const { t, lang, textStart } = useI18n();
  const { session, settings } = useAuth();
  const { places } = useMyRestaurants(session?.user.id);
  const place = places[0] ?? null;
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  // The customer's area comes from a list (no street typed); the place and details go in the notes.
  const [area, setArea] = useState<AreaOption | null>(null);
  // Building and floor, only when the customer is in a building.
  const [details, setDetails] = useState('');
  const [bill, setBill] = useState('');
  const [currency, setCurrency] = useState<Currency>('USD');
  const [notes, setNotes] = useState('');
  const [quote, setQuote] = useState<Quote | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const billAmount = bill.trim() === '' ? NaN : Number(bill.replace(/[^\d.]/g, ''));
  const start = place?.lat ? { latitude: Number(place.lat), longitude: Number(place.lng) } : null;

  // The price follows the area picked (its centre is where the captain heads; he calls the customer).
  useEffect(() => {
    if (!start || !area) { setQuote(null); return; }
    const h = setTimeout(async () => {
      const { data } = await supabase.rpc('quote_order', {
        p_service_type: 'PICKUP_DROPOFF', p_pickup_lat: start.latitude, p_pickup_lng: start.longitude,
        p_dropoff_lat: Number(area.center_lat), p_dropoff_lng: Number(area.center_lng), p_item_amount: 0, p_item_currency: 'LBP',
      }).single();
      setQuote((data as Quote) ?? null);
    }, 400);
    return () => clearTimeout(h);
  }, [start?.latitude, start?.longitude, area?.id]);

  const load = useCallback(async () => {
    if (!place) return;
    const since = new Date(Date.now() - 24 * 3600e3).toISOString();
    const { data } = await supabase.from('orders').select('*').eq('sent_by_restaurant_id', place.id)
      .gte('created_at', since).order('created_at', { ascending: false });
    setOrders((data as Order[]) ?? []);
  }, [place?.id]);
  useEffect(() => {
    load();
    if (!place) return;
    const ch = supabase.channel(`kitchen-deliveries:${place.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders', filter: `sent_by_restaurant_id=eq.${place.id}` }, load)
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [place?.id, load]);

  // Problems pop up (not only as red text) so nobody taps a button that "does nothing".
  const fail = (msg: string) => {
    setError(msg);
    if (Platform.OS !== 'web') Alert.alert('🏍️', msg);
  };

  const request = async () => {
    if (!place || !start) return fail(t('kitchen.notLinked'));
    const missing = !name.trim() ? t('merchant.customerName')
      : phone.replace(/\D/g, '').length < 7 ? t('merchant.customerPhone')
      : !area ? t('addresses.pickArea')
      : !Number.isFinite(billAmount) ? `${t('merchant.invoice')} — ${t('merchant.invoiceHint')}`
      : null;
    if (missing) return fail(missing === t('addresses.pickArea') ? t('kitchen.deliver.addressWeak') : t('merchant.fillIn', { field: missing }));
    setLoading(true); setError(null); setSent(false);
    const to = { latitude: Number(area!.center_lat), longitude: Number(area!.center_lng) };
    const { error: err } = await supabase.rpc('restaurant_request_delivery', {
      p_restaurant: place.id, p_name: name.trim(), p_phone: phone.trim(), p_address: [details.trim(), areaLabel(area!, lang)].filter(Boolean).join('، '),
      p_lat: to.latitude, p_lng: to.longitude, p_amount: billAmount, p_currency: currency, p_notes: notes.trim() || null,
    });
    setLoading(false);
    if (err) return fail(t(`errors.${rpcErrorKey(err.message)}`));
    setName(''); setPhone(''); setArea(null); setDetails(''); setBill(''); setNotes(''); setSent(true);
    load();
  };

  return (
    <SafeAreaView edges={['top']} className="flex-1 bg-cream">
      <KeyboardAvoidingView behavior="padding" className="flex-1">
        <ScrollView contentContainerClassName="gap-4 p-4 pb-28" keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}>
          <View>
            <Text className={`text-2xl font-black text-navy ${textStart}`}>{place ? restaurantName(place, lang) : ''}</Text>
            <Text className={`text-sm text-gray-500 ${textStart}`}>{t('kitchen.deliver.hint')}</Text>
          </View>

          <Card className="gap-1">
            <Step n={1} title={t('kitchen.deliver.stepCustomer')} />
            <Field label={`${t('merchant.customerName')} *`} value={name} onChangeText={setName} />
            <Field label={`${t('merchant.customerPhone')} *`} value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder={"\u200E70 123 456"} />

            <Step n={2} title={t('kitchen.deliver.stepAddress')} />
            <AreaPicker value={area} onChange={(z) => { setArea(z); setError(null); }} defaultOpen hideLocate />
            <Field label={t('kitchen.deliver.buildingFloor')} value={details} onChangeText={setDetails} />
            <Field label={t('merchant.notes')} value={notes} onChangeText={setNotes} placeholder={t('kitchen.deliver.notesHint')} />

            <Step n={3} title={t('kitchen.deliver.stepOrder')} />
            <Text className={`mb-1.5 text-sm font-semibold text-navy-soft ${textStart}`}>{t('kitchen.deliver.bill')} *</Text>
            <Row className="mb-1 gap-2">
              <View className="flex-1"><Field value={bill} onChangeText={setBill} keyboardType="decimal-pad" placeholder="0" className="mb-0" /></View>
              <Chip label="$ USD" active={currency === 'USD'} onPress={() => setCurrency('USD')} />
              <Chip label="ل.ل LBP" active={currency === 'LBP'} onPress={() => setCurrency('LBP')} />
            </Row>
            <Text className={`mb-4 text-xs text-gray-500 ${textStart}`}>{t('merchant.invoiceHint')}</Text>

            <View className="mb-3 gap-1 rounded-2xl bg-navy-deep px-4 py-4">
              {quote ? (
                <>
                  <Row className="items-center justify-between">
                    <Text className="text-sm font-semibold text-white/70">{t('kitchen.deliver.feeTitle')}</Text>
                    <Text className="text-lg font-black text-white">{formatLbp(quote.delivery_fee_lbp, lang)}</Text>
                  </Row>
                  {Number.isFinite(billAmount) ? (
                    <Row className="items-center justify-between border-t border-white/10 pt-2">
                      <Text className="text-sm font-semibold text-white/70">{t('kitchen.deliver.customerPays')}</Text>
                      <Text className="text-lg font-black text-brand">{formatLbp(Math.round((currency === 'USD' ? billAmount * (settings?.usd_rate_lbp ?? 89500) : billAmount) + quote.delivery_fee_lbp), lang)}</Text>
                    </Row>
                  ) : null}
                  <Text className={`text-xs text-white/60 ${textStart}`}>{t('kitchen.deliver.feeNote', { km: Number(quote.distance_km).toFixed(1) })}</Text>
                </>
              ) : (
                <Text className="text-center font-semibold text-white/80">{t('kitchen.deliver.feeHint')}</Text>
              )}
            </View>

            {error ? <Text className="mb-2 text-center font-semibold text-danger">{error}</Text> : null}
            {sent ? <Text className="mb-2 text-center font-semibold text-success">✅ {t('kitchen.deliver.sent')}</Text> : null}
            <Button title={`🏍️ ${t('merchant.requestNow')}`} onPress={request} loading={loading} />
          </Card>

          <Text className={`text-lg font-black text-navy ${textStart}`}>{t('merchant.live')}</Text>
          {!orders.length ? <Text className={`text-gray-500 ${textStart}`}>{t('merchant.none')}</Text> : null}
          {orders.map((o) => (
            <Card key={o.id} className="gap-1">
              <Row className="justify-between">
                <Text className="font-bold text-navy">👤 {o.recipient_name} · {o.recipient_phone}</Text>
                <StatusPill label={t(`status.${o.status}`)} tone={o.status === 'COMPLETED' ? 'success' : o.status === 'CANCELLED' ? 'danger' : 'brand'} />
              </Row>
              <Text numberOfLines={1} className="text-sm text-gray-500">↓ {o.dropoff_address}</Text>
              <Text className="text-sm font-bold text-navy">
                💵 {formatGoods(Number(o.item_price_amount), o.item_currency, lang)} · 🏍️ {formatLbp(o.delivery_fee_lbp, lang)}
              </Text>
              <Text className="text-xs text-gray-400">{formatTime(o.created_at, lang)}</Text>
              <CaptainContact order={o} chat />
            </Card>
          ))}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
