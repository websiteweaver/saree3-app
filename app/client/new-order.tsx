import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { uploadMedia, type PickedMedia } from '@/lib/uploads';
import { DeliveryHints } from '@/components/DeliveryHints';
import { AddressDetails, missingParts, type AddressRequired, type AreaOption } from '@/components/AddressDetails';
import { SupportFab } from '@/components/SupportFab';
import { PaymentPicker } from '@/components/PaymentPicker';
import { PhoneField } from '@/components/PhoneField';
import { parsePhone, toE164 } from '@/lib/phone';
import { PriceBreakdown } from '@/components/PriceBreakdown';
import { SchedulePicker } from '@/components/SchedulePicker';
import { openNow } from '@/lib/hours';
import { Button, Card, Chip, Field, Row } from '@/components/ui';
import { listAddresses, nearestSaved, partsFromSaved, partsLine, realPart, rememberAddress, type AddressParts } from '@/lib/addresses';
import { isMachineAddress } from '@/lib/geocode';
import { newRequestId } from '@/lib/id';
import { formatLbp, formatUsd } from '@/lib/format';
import { itemName } from '@/lib/restaurants';
import { perDollar, pointsDiscount, pointsOn, usePoints } from '@/lib/points';
import { rpcErrorKey, supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/AuthProvider';
import { cartItemsJson, useCart } from '@/providers/CartProvider';
import { useI18n } from '@/providers/LanguageProvider';
import type { Currency, PaymentMethod, Quote, ServiceType } from '@/types/db';
import { SignInGate } from '@/components/SignInGate';

const digits = (s: string) => s.replace(/\D/g, '');

type PartParams = { Street?: string; Bldg?: string; Floor?: string; Apt?: string; Lm?: string };

/** Details from a saved place if the map sent them; otherwise the street the pin landed on (never a plus code). */
function initialParts(p: PartParams, line?: string): AddressParts {
  const street = p.Street ?? (isMachineAddress(line) ? '' : (line ?? ''));
  return { street, building: realPart(p.Bldg), floor: realPart(p.Floor), apartment: realPart(p.Apt), landmark: realPart(p.Lm) };
}

function NewOrder() {
  const { t, lang, textStart } = useI18n();
  const { session, settings, profile } = useAuth();
  const cart = useCart();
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
    // "1" = the items come from the cart (client/cart).
    cart?: string;
  }>();
  const service = params.service ?? 'PICKUP_DROPOFF';
  // URGENT = urgent moto ride: a captain drives the customer. No goods, no recipient.
  const isRide = service === 'URGENT';
  // The drop-off can be re-pinned right here when it was left on the pickup (people type the
  // address and skip the map — one customer retried 30 times on Nov 11 without knowing why).
  const [dPin, setDPin] = useState<{ latitude: number; longitude: number } | null>(null);
  // Pickup pin from the picked area, only when the map sent none.
  const [pPin, setPPin] = useState<{ latitude: number; longitude: number } | null>(null);
  const coords = useMemo(
    () => ({ pLat: pPin?.latitude ?? Number(params.pLat), pLng: pPin?.longitude ?? Number(params.pLng), dLat: dPin?.latitude ?? Number(params.dLat), dLng: dPin?.longitude ?? Number(params.dLng) }),
    [params.pLat, params.pLng, params.dLat, params.dLng, dPin, pPin],
  );
  const pinOnPickup = useMemo(() => {
    const a = ((coords.dLat - coords.pLat) * Math.PI) / 180;
    const b = ((coords.dLng - coords.pLng) * Math.PI) / 180 * Math.cos((coords.pLat * Math.PI) / 180);
    return Number.isFinite(a) && Number.isFinite(b) && 6371 * Math.hypot(a, b) < 0.1;
  }, [coords]);

  const [notes, setNotes] = useState(params.notes ?? '');
  const [storeName, setStoreName] = useState(params.store ?? '');
  // Buy for me: what kind of place (market, shop…); only a guide for the captain.
  const [storeKind, setStoreKind] = useState<string | null>(null);
  const [goods, setGoods] = useState(params.goods ?? '');
  const [currency, setCurrency] = useState<Currency>(params.gcur === 'LBP' ? 'LBP' : 'USD');
  const [recipientName, setRecipientName] = useState(params.rname ?? '');
  const [recipientPhone, setRecipientPhone] = useState(params.rphone ?? '');
  const [promoInput, setPromoInput] = useState('');
  const [promo, setPromo] = useState('');
  const [payment, setPayment] = useState<PaymentMethod>('CASH');
  // Cash: what the customer will pay with ("$100"), so the captain brings change.
  const [changeFor, setChangeFor] = useState('');
  const [payerPhone, setPayerPhone] = useState('');
  // A gift: the sender pays now (Whish/OMT), the person receiving it pays nothing.
  const [gift, setGift] = useState(false);
  const [hintPhoto, setHintPhoto] = useState<PickedMedia | null>(null);
  const [hintVoice, setHintVoice] = useState<PickedMedia | null>(null);
  // Paying from abroad = the account's own number is foreign: no cash on delivery, Whish
  // first, with how to send it from abroad. (Not the phone's region setting: many phones in
  // Lebanon are set to another region, which hid cash from people ordering at home.)
  const abroad = useMemo(() => {
    const own = profile?.phone_number ? parsePhone(profile.phone_number).country.iso : null;
    return !!own && own !== 'LB';
  }, [profile?.phone_number]);
  useEffect(() => { if (abroad) setPayment((m) => (m === 'CASH' ? 'WHISH' : m)); }, [abroad]);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scheduledFor, setScheduledFor] = useState<Date | null>(null);
  const fromCart = service === 'STORE_ORDER' && params.cart === '1' && !!cart.place && cart.count > 0;
  // The place is closed right now: the order is a pre-order for when it opens.
  const placeClosed = fromCart && !!cart.place && !openNow(cart.place);
  // Points: whole dollars off the delivery fee (the server applies the same rule).
  const canUsePoints = pointsOn(settings) && profile?.role !== 'company';
  const { balance } = usePoints(canUsePoints);
  const [usePts, setUsePts] = useState(false);
  // Street, building, floor… for each end. A restaurant/shop pickup already has its address.
  const pickupForm = service !== 'STORE_ORDER';
  const oneStop = service === 'STORE_ORDER' && params.oneStop === '1';
  // Buy for me (no menu): the customer rarely knows the price, so the amount is an optional estimate.
  const isBudget = oneStop;
  const [pParts, setPParts] = useState<AddressParts>(() =>
    initialParts({ Street: params.pStreet, Bldg: params.pBldg, Floor: params.pFloor, Apt: params.pApt, Lm: params.pLm }, params.pAddr));
  const [dParts, setDParts] = useState<AddressParts>(() =>
    initialParts({ Street: params.dStreet, Bldg: params.dBldg, Floor: params.dFloor, Apt: params.dApt, Lm: params.dLm }, params.dAddr));
  const [pHint, setPHint] = useState<string | null>(null);
  const [dHint, setDHint] = useState<string | null>(null);
  // The drop-off area is picked from a list (nobody has to type a street); it sets the street line and, when
  // the map pin was left on the pickup, the pin too.
  const [areas, setAreas] = useState<AreaOption[]>([]);
  useEffect(() => {
    supabase
      .from('zones')
      .select('id,name_en,name_ar,region,center_lat,center_lng')
      .eq('is_active', true)
      .in('region', ['BEIRUT', 'GREATER_BEIRUT'])
      .order('name_en')
      .then(({ data }) => setAreas((data ?? []) as AreaOption[]));
  }, []);
  const [dPicked, setDPicked] = useState(!!(params.dStreet || params.dAddr));
  const dChosen = dPicked || dHint != null;
  // Building and floor are optional: a museum, a park or a house has none. The area is what counts.
  const pickupReq: AddressRequired = { street: true };
  const dropoffReq: AddressRequired = { street: true };

  // Ordering to a place used before? Fill its building/floor/flat from the customer's places.
  useEffect(() => {
    if (!session) return;
    listAddresses(session.user.id).then((list) => {
      const fill = (
        lat: number, lng: number, had: boolean,
        set: (f: (p: AddressParts) => AddressParts) => void, hint: (h: string) => void,
      ) => {
        if (had) return null;
        // GPS indoors drifts: a pin within ~80 m of a saved place is that place.
        const a = nearestSaved(list, lat, lng, 80);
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
  // Buying or ordering food is almost always for themselves: start with their own name and number
  // (once the profile has loaded — it often arrives after this screen opens).
  useEffect(() => {
    if (service !== 'STORE_ORDER' || !profile) return;
    setRecipientName((v) => v || profile.full_name || '');
    setRecipientPhone((v) => v || profile.phone_number || '');
  }, [service, profile?.full_name, profile?.phone_number]);
  // Whish/OMT pay from the account's own phone number: nothing to type.
  useEffect(() => {
    if (profile?.phone_number) setPayerPhone((v) => v || String(profile.phone_number));
  }, [profile?.phone_number]);
  // Paid with Whish/OMT before? Start with that method again.
  useEffect(() => {
    if (!session) return;
    supabase
      .from('orders')
      .select('payment_method, payer_wallet_phone')
      .eq('client_id', session.user.id)
      .not('payer_wallet_phone', 'is', null)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
      .then(({ data }) => {
        if (data?.payment_method && data.payment_method !== 'CASH') setPayment((m) => (m === 'CASH' ? data.payment_method : m));
        // The account's own number pays by default; the last wallet number only when the account has none.
        if (!profile?.phone_number && data?.payer_wallet_phone) setPayerPhone((v) => v || String(data.payer_wallet_phone));
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.user.id]);

  // Made once, when this screen opens: the same order can't be booked twice.
  const requestId = useRef(newRequestId());

  const goodsAmount = goods.trim() === '' ? NaN : Number(goods.replace(/[^\d.]/g, ''));
  // "450000" with $ selected is almost always lira (nobody sends $450,000 with a captain): switch to L.L.
  const [autoLbp, setAutoLbp] = useState(false);
  useEffect(() => {
    if (currency === 'USD' && Number.isFinite(goodsAmount) && goodsAmount >= 10000) { setCurrency('LBP'); setAutoLbp(true); }
  }, [goodsAmount, currency]);

  // Restaurant first-order offer (e.g. Layla's Bite 20% off the food). The server applies it on insert.
  const [offerPct, setOfferPct] = useState(0);
  const offerPlace = fromCart ? cart.place?.id : undefined;
  useEffect(() => {
    if (!offerPlace || !session?.user.id) { setOfferPct(0); return; }
    supabase.rpc('my_first_order_offer', { p_restaurant: offerPlace }).then(({ data }) => setOfferPct(Number(data ?? 0)));
  }, [offerPlace, session?.user.id]);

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
    dropoffAddress: Object.values(missingParts(dParts, dropoffReq)).some(Boolean) || !dChosen,
    // Ordering from the menu (cart): the dishes are the order, so notes are optional.
    notes: !isRide && !fromCart && !notes.trim(),
    storeName: service === 'STORE_ORDER' && !storeName.trim(),
    goods: !isRide && !isBudget && (!Number.isFinite(goodsAmount) || goodsAmount < 0),
    recipientName: !isRide && !recipientName.trim(),
    recipientPhone: !isRide && digits(recipientPhone).length < 7,
    payerPhone: payment !== 'CASH' && digits(payerPhone).length < 7,
  };
  const valid = !Object.values(missing).some(Boolean);

  // Nobody has to drag the map: when the drop-off pin was left on the pickup, the typed street finds
  // the place by itself (the captain goes by the written address and calls anyway).
  // An old "fill in the required fields" / server message goes away once the form changes.
  useEffect(() => { setError(null); }, [dParts, recipientName, recipientPhone, payment, payerPhone, coords.dLat, coords.dLng]);
  const submit = async () => {
    if (!session) return;
    if (placeClosed && !scheduledFor) { setError(t('schedule.pickForClosed')); return; }
    if (!valid) {
      setShowErrors(true);
      // Say exactly which boxes are still empty, not just "fill everything".
      const names = [
        (missing.pickupAddress || missing.dropoffAddress) && t('addresses.pickArea'),
        missing.storeName && t('client.storeName'),
        missing.notes && notesLabel,
        missing.goods && goodsLabel,
        missing.recipientName && t('client.recipientName'),
        missing.recipientPhone && t('client.recipientPhone'),
      ].filter(Boolean);
      setError(names.length ? `${t('client.fillRequired')}\n${names.join(' • ')}` : t('client.fillRequired'));
      return;
    }
    setSubmitting(true);
    setError(null);
    // Photo / voice note for the driver: best effort, the order goes ahead even if an upload fails.
    const up = async (m: PickedMedia | null, name: string) => {
      if (!m) return null;
      try { return await uploadMedia('address-hints', session.user.id, name, m); } catch { return null; }
    };
    const [hintPhotoPath, hintVoicePath] = await Promise.all([up(hintPhoto, 'photo'), up(hintVoice, 'voice')]);
    const { data, error: err } = await supabase
      .from('orders')
      .insert({
        dropoff_hint_photo: hintPhotoPath,
        dropoff_hint_voice: hintVoicePath,
        client_id: session.user.id,
        service_type: service,
        pickup_address: pickupForm ? partsLine(pParts, lang) : oneStop ? storeName.trim() : params.pAddr,
        pickup_lat: coords.pLat,
        pickup_lng: coords.pLng,
        dropoff_address: partsLine(dParts, lang),
        dropoff_lat: coords.dLat,
        dropoff_lng: coords.dLng,
        package_notes: [
          (gift ? `🎁 هدية · Gift${notes.trim() ? ` — ${notes.trim()}` : ''}` : notes.trim()),
          isBudget && storeKind ? `🏷️ ${t(`client.storeKinds.${storeKind}`)}` : '',
          payment === 'CASH' && !gift && !abroad && changeFor.trim() ? `💵 ${t('client.changeForNote', { amount: changeFor.trim() })}` : '',
        ].filter(Boolean).join(' · ') || null,
        store_name: service === 'STORE_ORDER' ? storeName.trim() : null,
        is_budget: isBudget,
        item_price_amount: isRide || !Number.isFinite(goodsAmount) ? 0 : goodsAmount,
        item_currency: currency,
        recipient_name: isRide ? null : recipientName.trim(),
        recipient_phone: isRide ? null : recipientPhone.trim(),
        promo_code: promo || null,
        payment_method: (gift || abroad) && payment === 'CASH' ? 'WHISH' : payment,
        payer_wallet_phone: payment !== 'CASH' ? payerPhone.trim() : null,
        scheduled_for: scheduledFor ? scheduledFor.toISOString() : null,
        client_request_id: requestId.current,
        repeat_of: params.repeatOf || null,
        restaurant_id: fromCart ? cart.place!.id : null,
        cart_items: fromCart ? cartItemsJson(cart.lines) : null,
        if_unavailable: fromCart ? cart.ifUnavailable : null,
        use_points: usePts && pts.dollars > 0,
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
    if (fromCart) cart.clear();
    // Keep these addresses in the customer's places: next time it's one tap, already filled in.
    const uid = session.user.id;
    (async () => {
      // No number on the account yet and they ordered for themselves: keep it for next time.
      if (!isRide && !profile?.phone_number && recipientName.trim() === (profile?.full_name ?? '').trim() && digits(recipientPhone).length >= 7) {
        await supabase.from('profiles').update({ phone_number: toE164(recipientPhone) }).eq('id', uid);
      }
      await rememberAddress(uid, dParts, coords.dLat, coords.dLng, isRide ? undefined : { name: recipientName, phone: recipientPhone });
      if (pickupForm) await rememberAddress(uid, pParts, coords.pLat, coords.pLng);
    })();
    router.replace({ pathname: '/client/track/[id]', params: { id: data.id } });
  };

  const pts = pointsDiscount(balance ?? 0, quote ? quote.delivery_fee_lbp - quote.discount_lbp : 0, settings);
  const ptsOff = usePts ? pts.lbp : 0;
  const foodOff = quote && offerPct > 0 && !isRide
    ? Math.min(Math.round((quote.item_price_lbp * offerPct) / 100 / 1000) * 1000, quote.item_price_lbp)
    : 0;

  const req = (label: string) => `${label} *`;
  const errText = (on: boolean) =>
    showErrors && on ? <Text className="-mt-2 mb-2 text-xs font-bold text-danger">{t('client.required')}</Text> : null;

  const whenLabel = scheduledFor
    ? scheduledFor.toLocaleString(lang === 'ar' ? 'ar-LB' : lang === 'fr' ? 'fr-LB' : 'en-GB', {
        weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
      })
    : '';
  const notesLabel = service === 'STORE_ORDER' ? t('client.buyNotes') : t('client.packageNotes');
  // Buy for me (no menu): the customer rarely knows the price, so the amount is a MAXIMUM BUDGET.
  const goodsLabel = isBudget ? t('client.budgetLabel') : service === 'STORE_ORDER' ? t('client.itemPriceStore') : t('client.itemPriceCollect');

  return (
    <SafeAreaView className="flex-1 bg-cream">
      <KeyboardAvoidingView behavior="padding" className="flex-1">
        <Row className="justify-between px-4 py-2">
          <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/client'))} className="p-2">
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
              areas={areas}
              onArea={(z, pin) => {
                if (pin) { setPPin(pin); return; }
                if (!Number.isFinite(Number(params.pLat)) || !Number.isFinite(Number(params.pLng))) {
                  setPPin({ latitude: Number(z.center_lat), longitude: Number(z.center_lng) });
                }
              }}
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
            areas={areas}
            onArea={(z, pin) => {
              setDPicked(true);
              if (pin) { setDPin(pin); return; }
              // Keep a pin the customer dropped on the map; only fall back to the area's centre.
              const dl = Number(params.dLat), dg = Number(params.dLng);
              const km = 6371 * Math.hypot(((dl - Number(params.pLat)) * Math.PI) / 180, ((dg - Number(params.pLng)) * Math.PI) / 180 * Math.cos((Number(params.pLat) * Math.PI) / 180));
              const mapPin = Number.isFinite(km) && km >= 0.1;
              if (!mapPin) setDPin({ latitude: Number(z.center_lat), longitude: Number(z.center_lng) });
            }}
            chosen={dChosen}
          />

          {!isRide ? <DeliveryHints photo={hintPhoto} voice={hintVoice} onPhoto={setHintPhoto} onVoice={setHintVoice} /> : null}

          {isRide ? (
            <Card>
              <Text className="mb-2 text-base font-bold text-navy">🏍️ {t('ride.details')}</Text>
              <Text className="mb-3 text-sm text-navy-soft">{t('ride.notice')}</Text>
              <Field label={t('ride.notes')} value={notes} onChangeText={setNotes} multiline placeholder={t('ride.notesPlaceholder')} />
            </Card>
          ) : (
          <Card>
            <Text className="mb-3 text-base font-bold text-navy">{t('client.details')}</Text>
            {fromCart ? (
              <Text className="mb-3 text-sm font-bold text-brand-ink">{t('cart.fromCart', { n: cart.count, name: storeName })}</Text>
            ) : null}
            {fromCart ? (
              // A restaurant basket: shown, not editable here, so the captain gets exactly what's in the cart.
              <View className="mb-3 gap-2 rounded-2xl bg-cream p-3">
                {cart.lines.map((l) => (
                  <Row key={l.id} className="items-center justify-between gap-3">
                    <Text className={`flex-1 text-sm font-semibold text-navy ${textStart}`}>{l.qty}× {itemName(l, lang)}</Text>
                    <Text className="text-sm font-bold text-navy">{formatLbp(Number(l.price_lbp) * l.qty, lang)}</Text>
                  </Row>
                ))}
                {cart.note.trim() ? <Text className={`text-xs text-gray-500 ${textStart}`}>📝 {cart.note.trim()}</Text> : null}
                <Pressable onPress={() => router.push('/client/cart')} accessibilityRole="button" className="self-start">
                  <Text className="text-sm font-bold text-brand-ink">✏️ {t('cart.editInCart')}</Text>
                </Pressable>
              </View>
            ) : (
              <>
                {service === 'STORE_ORDER' ? (
                  <>
                    {oneStop ? (
                      <>
                        <Text className="mb-1.5 text-sm font-semibold text-navy-soft">{t('client.storeKindTitle')}</Text>
                        <Row className="mb-3 flex-wrap gap-2">
                          {(['market', 'shop', 'restaurant', 'bakery', 'other'] as const).map((k) => (
                            <Chip key={k} label={t(`client.storeKinds.${k}`)} active={storeKind === k} onPress={() => setStoreKind(storeKind === k ? null : k)} />
                          ))}
                        </Row>
                      </>
                    ) : null}
                    <Field label={req(t('client.storeName'))} value={storeName} onChangeText={setStoreName} placeholder={oneStop ? t('client.storeNamePlaceholder') : undefined} />
                    {errText(missing.storeName)}
                  </>
                ) : null}
                <Field
                  label={fromCart ? notesLabel : req(notesLabel)}
                  value={notes}
                  onChangeText={setNotes}
                  multiline
                  placeholder={service === 'STORE_ORDER' ? t('client.buyNotesPlaceholder') : t('client.packageNotesPlaceholder')}
                />
                {errText(missing.notes)}

                <Text className="mb-1.5 text-sm font-semibold text-navy-soft">{isBudget ? goodsLabel : req(goodsLabel)}</Text>
                <Row className="mb-1 gap-2">
                  <View className="flex-1">
                    <Field value={goods} onChangeText={setGoods} keyboardType="decimal-pad" placeholder="0" className="mb-0" />
                  </View>
                  <Chip label="$ USD" active={currency === 'USD'} onPress={() => setCurrency('USD')} />
                  <Chip label="ل.ل LBP" active={currency === 'LBP'} onPress={() => setCurrency('LBP')} />
                </Row>
                {autoLbp && currency === 'LBP' ? <Text className="mb-1 text-xs font-bold text-brand-ink">💱 {t('client.switchedToLbp')}</Text> : null}
                <Text className={`mb-3 text-xs text-gray-500 ${textStart}`}>{isBudget ? t('client.budgetHint') : t('client.itemPriceHint')}</Text>
                {errText(missing.goods)}
              </>
            )}

            {service === 'PICKUP_DROPOFF' && profile?.full_name && recipientName !== profile.full_name ? (
              <Pressable
                onPress={() => {
                  setRecipientName(profile.full_name);
                  if (profile.phone_number) setRecipientPhone(profile.phone_number);
                }}
                className="mb-2 self-start rounded-full bg-brand-light px-3 py-1.5"
              >
                <Text className="text-sm font-bold text-brand-ink">👤 {t('client.forMe')}</Text>
              </Pressable>
            ) : null}
            <Field label={req(t('client.recipientName'))} value={recipientName} onChangeText={setRecipientName} />
            {errText(missing.recipientName)}
            <PhoneField label={req(t('client.recipientPhone'))} value={recipientPhone} onChange={setRecipientPhone} />
            {errText(missing.recipientPhone)}
            <Text className={`mb-2 text-xs text-gray-500 ${textStart}`}>📲 {t('wa.recipientNotice')}</Text>
            <Pressable
              onPress={() => {
                const on = !gift;
                setGift(on);
                if (on && payment === 'CASH') setPayment('WHISH');
              }}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: gift }}
              className={`mt-1 rounded-2xl border-2 p-3 ${gift ? 'border-brand bg-brand-light' : 'border-navy/10 bg-cream'}`}
            >
              <Text className="font-bold text-navy">{gift ? '☑️' : '⬜'} 🎁 {t('gift.toggle')}</Text>
              <Text className={`mt-1 text-xs text-gray-500 ${textStart}`}>{t('gift.hint')}</Text>
            </Pressable>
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
                hours={fromCart ? cart.place : null}
                forceLater={placeClosed}
              />
            </Card>
          ) : null}

          <Card>
            <Text className="mb-3 text-base font-bold text-navy">{req(t('client.paymentMethod'))}</Text>
            <PaymentPicker
              value={payment}
              onChange={setPayment}
              noCash={gift || abroad}
              abroad={abroad}
              businessNumber={(payment === 'OMT' ? settings?.omt_number : settings?.whish_number) ?? '81865658'}
              payerPhone={payerPhone}
              onPayerPhone={setPayerPhone}
              showErrors={showErrors}
            />
            {payment === 'CASH' && !gift && !abroad ? (
              <Field
                label={t('client.changeFor')}
                placeholder={t('client.changeForHint')}
                value={changeFor}
                onChangeText={setChangeFor}
                className="mb-0 mt-3"
              />
            ) : null}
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

          {canUsePoints && balance != null && balance > 0 && !isRide ? (
            <Card>
              {pts.dollars > 0 ? (
                <Pressable onPress={() => setUsePts((v) => !v)} accessibilityRole="switch" accessibilityState={{ checked: usePts }}>
                  <Row className="items-center gap-3">
                    <View className={`h-7 w-12 justify-center rounded-full px-1 ${usePts ? 'bg-brand' : 'bg-navy/15'}`}>
                      <View className={`h-5 w-5 rounded-full bg-white ${usePts ? 'self-end' : 'self-start'}`} />
                    </View>
                    <View className="flex-1">
                      <Text className="text-base font-bold text-navy">⭐ {t('points.use')}</Text>
                      <Text className="text-sm text-navy-soft">{t('points.useSub', { points: pts.points, usd: formatUsd(pts.lbp) })}</Text>
                    </View>
                  </Row>
                </Pressable>
              ) : (
                <Text className="text-sm text-navy-soft">⭐ {t('points.notEnough', { n: perDollar(settings), points: balance })}</Text>
              )}
            </Card>
          ) : null}

          {quote ? (
            <PriceBreakdown
              ride={isRide}
              itemAmount={!isRide && Number.isFinite(goodsAmount) ? goodsAmount : 0}
              itemCurrency={currency}
              itemPriceLbp={quote.item_price_lbp}
              deliveryFee={quote.delivery_fee_lbp}
              discount={quote.discount_lbp + ptsOff}
              discountReason={quote.discount_lbp ? quote.discount_reason : ptsOff ? 'POINTS' : quote.discount_reason}
              total={quote.total_lbp - ptsOff - foodOff}
              foodDiscount={foodOff}
              foodDiscountPct={offerPct}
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

export default function NewOrderScreen() {
  return (
    <SignInGate>
      <NewOrder />
    </SignInGate>
  );
}
