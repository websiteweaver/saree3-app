import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { AreaOption } from '@/components/AddressDetails';
import { AreaPicker, areaLabel } from '@/components/AreaPicker';
import { Button, Card, Chip, Field, Row } from '@/components/ui';
import { startDriverTracking } from '@/lib/location-task';
import { rpcErrorKey, supabase } from '@/lib/supabase';
import { useI18n } from '@/providers/LanguageProvider';
import type { Currency, Merchant, Order } from '@/types/db';

/** Driver at a shop counter logs the order himself; it's assigned to him and billed to the shop's account. */
export default function LogShopOrder() {
  const { t, lang } = useI18n();
  const [shops, setShops] = useState<Merchant[]>([]);
  const [shopId, setShopId] = useState<string | null>(null);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  // The customer's area comes from a list (no street typed); building/floor are optional.
  const [area, setArea] = useState<AreaOption | null>(null);
  const [details, setDetails] = useState('');
  const [invoice, setInvoice] = useState('');
  const [currency, setCurrency] = useState<Currency>('USD');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    supabase.from('merchants').select('*').eq('is_approved', true).order('business_name').then(({ data }) => setShops((data as Merchant[]) ?? []));
  }, []);

  const amount = invoice.trim() === '' ? NaN : Number(invoice.replace(/[^\d.]/g, ''));
  const valid = shopId && customerName.trim() && customerPhone.replace(/\D/g, '').length >= 7 && area && Number.isFinite(amount);
  const shop = shops.find((s) => s.id === shopId);

  const save = async () => {
    if (!area || !shopId) return;
    setLoading(true);
    setError(null);
    const { data, error: err } = await supabase
      .rpc('driver_log_merchant_order', {
        p_merchant_id: shopId,
        p_dropoff_address: [details.trim(), areaLabel(area, lang)].filter(Boolean).join('، '),
        p_dropoff_lat: Number(area.center_lat),
        p_dropoff_lng: Number(area.center_lng),
        p_recipient_name: customerName.trim(),
        p_recipient_phone: customerPhone.trim(),
        p_item_amount: amount,
        p_item_currency: currency,
        p_notes: notes.trim() || null,
      })
      .single();
    setLoading(false);
    if (err) return setError(t(`errors.${rpcErrorKey(err.message)}`));
    startDriverTracking('active').catch(() => {});
    router.replace({ pathname: '/driver/job/[id]', params: { id: (data as Order).id } });
  };

  return (
    <SafeAreaView className="flex-1 bg-cream">
      <KeyboardAvoidingView behavior="padding" className="flex-1">
        <ScrollView contentContainerClassName="p-4 gap-3 pb-12" keyboardShouldPersistTaps="handled">
          <Row className="justify-between">
            <Pressable onPress={() => router.back()} className="py-2"><Text className="text-lg font-bold text-navy">{t('common.back')}</Text></Pressable>
            <Text className="text-lg font-black text-navy">{t('driver.logShopOrder')}</Text>
            <View className="w-12" />
          </Row>
          <Card>
            <Text className="mb-2 font-semibold text-navy-soft">{t('driver.chooseShop')} *</Text>
            <View className="flex-row flex-wrap gap-2">
              {shops.map((s) => (
                <Chip key={s.id} label={s.business_name} active={shopId === s.id} onPress={() => setShopId(s.id)} />
              ))}
            </View>
            {shop ? <Text className="mt-2 text-xs text-gray-500">📍 {shop.address}</Text> : null}
          </Card>
          <Card>
            <Field label={`${t('merchant.customerName')} *`} value={customerName} onChangeText={setCustomerName} />
            <Field label={`${t('merchant.customerPhone')} *`} value={customerPhone} onChangeText={setCustomerPhone} keyboardType="phone-pad" />
            <Text className="mb-2 text-xs text-gray-500">📲 {t('wa.recipientNotice')}</Text>
            <AreaPicker value={area} onChange={setArea} />
            <Field label={t('kitchen.deliver.buildingFloor')} value={details} onChangeText={setDetails} />
            <Text className="mb-1.5 text-sm font-semibold text-navy-soft">{t('merchant.invoice')} *</Text>
            <Row className="mb-3 gap-2">
              <View className="flex-1"><Field value={invoice} onChangeText={setInvoice} keyboardType="decimal-pad" placeholder="0" className="mb-0" /></View>
              <Chip label="$" active={currency === 'USD'} onPress={() => setCurrency('USD')} />
              <Chip label="ل.ل" active={currency === 'LBP'} onPress={() => setCurrency('LBP')} />
            </Row>
            <Field label={t('merchant.notes')} value={notes} onChangeText={setNotes} />
          </Card>
          {error ? <Text className="text-center font-semibold text-danger">{error}</Text> : null}
          <Button title={t('common.confirm')} onPress={save} loading={loading} disabled={!valid} />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
