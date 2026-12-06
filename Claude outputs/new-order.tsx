import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AddressDetails, missingParts, type AddressRequired } from '@/components/AddressDetails';
import { SupportFab } from '@/components/SupportFab';
import { PaymentPicker } from '@/components/PaymentPicker';
import { PriceBreakdown } from '@/components/PriceBreakdown';
import { SchedulePicker } from '@/components/SchedulePicker';
import { Button, Card, Chip, Field, Row } from '@/components/ui';
import { listAddresses, nearestSaved, partsFromSaved, partsLine, rememberAddress, type AddressParts } from '@/lib/addresses';
import { isMachineAddress } from '@/lib/geocode';
import { newRequestId } from '@/lib/id';
import { rpcErrorKey, supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/AuthProvider';
import { useI18n } from '@/providers/LanguageProvider';
import type { Currency, PaymentMethod, Quote, ServiceType } from '@/types/db';

const digits = (s: string) => s.replace(/\D/g, '');

type PartParams = { Street?: string; Bldg?: string; Floor?: string; Apt?: string; Lm?: string };

/** Details from a saved place if the map sent them; otherwise the street the pin landed on (never a plus code). */
function initialParts(p: PartParams, line?: string): AddressParts {
  const street = p.Street ?? (isMachineAddress(line) ? '' : (line ?? ''));
  return { street, building: p.Bldg ?? '', floor: p.Floor ?? '', apartment: p.Apt ?? '', landmark: p.Lm ?? '' };
}

export default function NewOrder() {
  const { t, lang } = useI18n();
  const { session, settings } = useAuth();
  const params = useLocalSearchParams<{
    service: ServiceType; pLat: string; pLng: string; pAddr: string; dLat: string; dLng: string; dAddr: string;
    // Filled in by the voice assistant; the customer still checks and confirms.
    notes?: string; store?: string; goods?: string; gcur?: string; rname?: string; rphone?: string;
    // Set when the customer repeats a past order.
    repeatOf?: string;
    // Building / floor / flat of a saved place (see client/index).
    pStreet?: string; pBldg?: string; pFloor?: string; pApt?: string; pLm?: string;
    dStreet?: string; dBldg?: string; dFloor?: string; dApt?: string; dLm?: string;
    // Store order with one stop: the pin is the delivery point, the shop is named below.
    oneStop?: string;
  }>();
  const service = params.service ?? 'PICKUP_DROPOFF';
  // URGENT = urgent moto ride: a captain drives the customer. No goods, no recipient.
  const isRide = service === 'URGENT';
  const coords = useMemo(
    () => ({ pLat: Number(params.pLat), pLng: Number(params.pLng), dLat: Number(params.dLat), dLng: Number(params.dLng) }),
    [params.pLat, params.pLng, params.dLat, params.dLng],
  );

  const [notes, setNotes] = useState(params.notes ?? '');
  const [storeName, setStoreName] = useState(params.store ?? '');
  const [goods, setGoods] = useState(params.goods ?? '');
  const [currency, setCurrency] = useState<Currency>(params.gcur === 'LBP' ? 'LBP' : 'USD');
  const [recipientName, setRecipientName] = useState(params.rname ?? '');
  const [recipientPhone, setRecipientPhone] = useState(params.rphone ?? '');
  const [promoInput, setPromoInput] = useState('');
  const [promo, setPromo] = useState('');
  const [payment, setPayment] = useState<PaymentMethod>('CASH');
  const [payerPhone, setPayerPhone] = useState('');
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scheduledFor, setScheduledFor] = useState<Date | null>(null);
  // Street, building, floor… for each end. A restaurant/shop pickup already has its address.
  const pickupForm = service !== 'STORE_ORDER';
  const oneStop = service === 'STORE_ORDER' && params.oneStop === '1';
  const [pParts, setPParts] = useState<AddressParts>(() =>
    initialParts({ Street: params.pStreet, Bldg: params.pBldg, Floor: params.pFloor, Apt: params.pApt, Lm: params.pLm }, params.pAddr));
  const [dParts, setDParts] = useState<AddressParts>(() =>
    initialParts({ Street: params.dStreet, Bldg: params.dBldg, Floor: params.dFloor, Apt: params.dApt, Lm: params.dLm }, params.dAddr));
  const [pHint, setPHint] = useState<string | null>(null);
  const [dHint, setDHint] = useState<string | null>(null);
  const pickupReq: AddressRequired = service === 'PICKUP_DROPOFF' ? { street: true, building: true } : { street: true };
  const dropoffReq: AddressRequired = isRide ? { street: true } : { street: true, building: true, floor: true };

  // Ordering to a place used before? Fill its building/floor/flat from the customer's places.
  useEffect(() => {
    if (!session) return;
    listAddresses(session.user.id).then((list) => {
      const fill = (
        lat: number, lng: number, had: boolean,
        set: (f: (p: AddressParts) => AddressParts) => void, hint: (h: string) => void,
      ) => {
        if (had) return null;
        const a = nearestSaved(list, lat, lng);
        if (!a) return null;
        const saved = partsFromSaved(a);
        set((p) => ({
          street: p.street || saved.street,
          building: p.building || saved.building,
          floor: p.floor || saved.floor,
          apartment: p.apartment || saved.apartment,
          landmark: p.landmark || saved.landmark,
        }));
        hint(t('client.addressFromSaved', { name: a.title }));
        return a;
      };
      if (pickupForm) fill(coords.pLat, coords.pLng, params.pBldg != null, setPParts, setPHint);
      const d = fill(coords.dLat, coords.dLng, params.dBldg != null, setDParts, setDHint);
      if (d && !isRide) {
        setRecipientName((v) => v || d.recipient_name || '');
        setRecipientPhone((v) => v || d.recipient_phone || '');
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.user.id]);
  // Made once, when this screen opens: the same order can't be booked twice.
  const requestId = useRef(newRequestId());

  const goodsAmount = goods.trim() === '' ? NaN : Number(goods.replace(/[^\d.]/g, ''));

  // Live quote from the server (same function the order insert uses).
  useEffect(() => {
    const handle = setTimeout(async () => {
      setQuoting(true);
      const { data, error: err } = await supabase
        .rpc('quote_order', {
          p_service_type: service,
          p_pickup_lat: coords.pLat,
          p_pickup_lng: coords.pLng,
          p_dropoff_lat: coords.dLat,
          p_dropoff_lng: coords.dLng,
          p_item_amount: !isRide && Number.isFinite(goodsAmount) ? goodsAmount : 0,
          p_item_currency: currency,
          p_promo_code: promo || null,
        })
        .single();
      setQuoting(false);
      if (!err) setQuote(data as Quote);
    }, 350);
    return () => clearTimeout(handle);
  }, [service, isRide, coords, goodsAmount, currency, promo]);

  // Everything needed to take the order is required.
  const missing = {
    pickupAddress: pickupForm && Object.values(missingParts(pParts, pickupReq)).some(Boolean),
    dropoffAddress: Object.values(missingParts(dParts, dropoffReq)).some(Boolean),
    notes: !isRide && !notes.trim(),
    storeName: service === 'STORE_ORDER' && !storeName.trim(),
    goods: !isRide && (!Number.isFinite(goodsAmount) || goodsAmount < 0),
    recipientName: !isRide && !recipientName.trim(),
    recipientPhone: !isRide && digits(recipientPhone).length < 7,
    payerPhone: payment !== 'CASH' && digits(payerPhone).length < 7,
  };
  const valid = !Object.values(missing).some(Boolean);

  const submit = async () => {
    if (!session) return;
    if (!valid) {
      setShowErrors(true);
      setError(t('client.fillRequired'));
      return;
    }
    setSubmitting(true);
    setError(null);
    const { data, error: err } = await supabase
      .from('orders')
      .insert({
        client_id: session.user.id,
        service_type: service,
        pickup_address: pickupForm ? partsLine(pParts, lang) : oneStop ? storeName.trim() : params.pAddr,
        pickup_lat: coords.pLat,
        pickup_lng: coords.pLng,
        dropoff_address: partsLine(dParts, lang),
        dropoff_lat: coords.dLat,
        dropoff_lng: coords.dLng,
        package_notes: notes.trim() || null,
        store_name: service === 'STORE_ORDER' ? storeName.trim() : null,
        item_price_amount: isRide ? 0 : goodsAmount,
        item_currency: currency,
        recipient_name: isRide ? null : recipientName.trim(),
        recipient_phone: isRide ? null : recipientPhone.trim(),
        promo_code: promo || null,
        payment_method: payment,
        payer_wallet_phone: payment !== 'CASH' ? payerPhone.trim() : null,
        scheduled_for: scheduledFor ? scheduledFor.toISOString() : null,
        client_request_id: requestId.current,
        repeat_of: params.repeatOf || null,
      })
      .select('id')
      .single();
    setSubmitting(false);
    if (err) {
      // The same request id already booked an order — a double tap, or a retry
      // after a dropped connection. Open that order instead of making a second.
      if ((err as { code?: string }).code === '23505') {
        const { data: existing } = await supabase
          .from('orders')
          .select('id')
          .eq('client_id', session.user.id)
          .eq('client_request_id', requestId.current)
          .maybeSingle();
        if (existing?.id) {
          router.replace({ pathname: '/client/track/[id]', params: { id: existing.id } });
          return;
        }
      }
      setError(t(`errors.${rpcErrorKey(err.message)}`));
      return;
    }
    // Keep these addresses in the customer's places: next time it's one tap, already filled in.
    const uid = session.user.id;
    (async () => {
      await rememberAddress(uid, dParts, coords.dLat, coords.dLng, isRide ? undefined : { name: recipientName, phone: recipientPhone });
      if (pickupForm) await rememberAddress(uid, pParts, coords.pLat, coords.pLng);
    })();
    router.replace({ pathname: '/client/track/[id]', params: { id: data.id } });
  };

  const req = (label: string) => `${label} *`;
  const errText = (on: boolean) =>
    showErrors && on ? <Text className="-mt-2 mb-2 text-xs font-bold text-danger">{t('client.required')}</Text> : null;

  const whenLabel = scheduledFor
    ? scheduledFor.toLocaleString(lang === 'ar' ? 'ar-LB' : 'en-GB', {
        weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
      })
    : '';
  const notesLabel = service === 'STORE_ORDER' ? t('client.buyNotes') : t('client.packageNotes');
  const goodsLabel = service === 'STORE_ORDER' ? t('client.itemPriceStore') : t('client.itemPriceCollect');

  return (
    <SafeAreaView className="flex-1 bg-cream">
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} className="flex-1">
        <Row className="justify-between px-4 py-2">
          <Pressable onPress={() => router.back()} className="p-2">
            <Text className="text-lg font-bold text-navy">{t('common.back')}</Text>
          </Pressable>
          <Text className="text-lg font-black text-navy">{t(`services.${service}`)}</Text>
          <View className="w-12" />
        </Row>

        <ScrollView contentContainerClassName="p-4 gap-4 pb-28" keyboardShouldPersistTaps="handled">
          {pickupForm ? (
            <AddressDetails
              title={t(isRide ? 'client.pickupRideTitle' : 'client.pickupTitle')}
              dot="pickup"
              value={pParts}
              onChange={setPParts}
              required={pickupReq}
              showErrors={showErrors}
              savedHint={pHint}
            />
          ) : oneStop ? null : (
            <Card>
              <Row className="gap-3">
                <View className="h-3 w-3 rounded-full bg-brand" />
                <Text className="flex-1 text-sm text-navy" numberOfLines={2}>{params.store ? `${params.store} · ` : ''}{params.pAddr}</Text>
              </Row>
            </Card>
          )}
          <AddressDetails
            title={t(isRide ? 'client.dropoffRideTitle' : service === 'STORE_ORDER' ? 'client.deliveryLocation' : 'client.dropoffTitle')}
            dot="dropoff"
            value={dParts}
            onChange={setDParts}
            required={dropoffReq}
            showErrors={showErrors}
            savedHint={dHint}
          />

          {isRide ? (
            <Card>
              <Text className="mb-2 text-base font-bold text-navy">🏍️ {t('ride.details')}</Text>
              <Text className="mb-3 text-sm text-navy-soft">{t('ride.notice')}</Text>
              <Field label={t('ride.notes')} value={notes} onChangeText={setNotes} multiline placeholder={t('ride.notesPlaceholder')} />
            </Card>
          ) : (
          <Card>
            <Text className="mb-3 text-base font-bold text-navy">{t('client.details')}</Text>
            {service === 'STORE_ORDER' ? (
              <>
                <Field label={req(t('client.storeName'))} value={storeName} onChangeText={setStoreName} />
                {errText(missing.storeName)}
              </>
            ) : null}
            <Field
              label={req(notesLabel)}
              value={notes}
              onChangeText={setNotes}
              multiline
              placeholder={service === 'STORE_ORDER' ? t('client.buyNotesPlaceholder') : t('client.packageNotesPlaceholder')}
            />
            {errText(missing.notes)}

            <Text className="mb-1.5 text-sm font-semibold text-navy-soft">{req(goodsLabel)}</Text>
            <Row className="mb-1 gap-2">
              <View className="flex-1">
                <Field value={goods} onChangeText={setGoods} keyboardType="decimal-pad" placeholder="0" className="mb-0" />
              </View>
              <Chip label="$ USD" active={currency === 'USD'} onPress={() => setCurrency('USD')} />
              <Chip label="ل.ل LBP" active={currency === 'LBP'} onPress={() => setCurrency('LBP')} />
            </Row>
            <Text className="mb-3 text-xs text-gray-500">{t('client.itemPriceHint')}</Text>
            {errText(missing.goods)}

            <Field label={req(t('client.recipientName'))} value={recipientName} onChangeText={setRecipientName} />
            {errText(missing.recipientName)}
            <Field label={req(t('client.recipientPhone'))} value={recipientPhone} onChangeText={setRecipientPhone} keyboardType="phone-pad" placeholder="70 123 456" />
            {errText(missing.recipientPhone)}
            <Text className="mb-2 text-xs text-gray-500">📲 {t('wa.recipientNotice')}</Text>
          </Card>
          )}

          {settings?.scheduling_enabled !== false ? (
            <Card>
              <Text className="mb-3 text-base font-bold text-navy">{t('schedule.when')}</Text>
              <SchedulePicker
                value={scheduledFor}
                onChange={setScheduledFor}
                minMinutes={settings?.schedule_min_minutes ?? 30}
                maxDays={settings?.schedule_max_days ?? 7}
              />
            </Card>
          ) : null}

          <Card>
            <Text className="mb-3 text-base font-bold text-navy">{req(t('client.paymentMethod'))}</Text>
            <PaymentPicker
              value={payment}
              onChange={setPayment}
              businessNumber={(payment === 'OMT' ? settings?.omt_number : settings?.whish_number) ?? '81865658'}
              payerPhone={payerPhone}
              onPayerPhone={setPayerPhone}
              showErrors={showErrors}
            />
          </Card>

          <Card>
            <Row className="gap-2">
              <View className="flex-1">
                <Field placeholder={t('client.promoCode')} value={promoInput} onChangeText={setPromoInput} autoCapitalize="characters" className="mb-0" />
              </View>
              <Button title={t('client.apply')} variant="navy" onPress={() => setPromo(promoInput.trim().toUpperCase())} className="h-12" />
            </Row>
            {quote?.promo_error ? <Text className="mt-2 text-sm text-danger">{t(`client.promoErrors.${quote.promo_error}`)}</Text> : null}
          </Card>

          {quote ? (
            <PriceBreakdown
              ride={isRide}
              itemAmount={!isRide && Number.isFinite(goodsAmount) ? goodsAmount : 0}
              itemCurrency={currency}
              itemPriceLbp={quote.item_price_lbp}
              deliveryFee={quote.delivery_fee_lbp}
              discount={quote.discount_lbp}
              discountReason={quote.discount_reason}
              total={quote.total_lbp}
              distanceKm={quote.distance_km}
              usdRate={settings?.usd_rate_lbp}
              loading={quoting}
            />
          ) : null}

          {error ? <Text className="text-center font-semibold text-danger">{error}</Text> : null}
          <Button
            title={scheduledFor ? t('schedule.bookFor', { when: whenLabel }) : t('client.placeOrder')}
            onPress={submit}
            loading={submitting}
            disabled={!quote || quoting || (showErrors && !valid)}
          />
        </ScrollView>
      </KeyboardAvoidingView>
      <SupportFab aboveNavBar context="new order" />
    </SafeAreaView>
  );
}
