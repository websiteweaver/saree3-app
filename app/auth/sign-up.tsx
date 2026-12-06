import { router } from 'expo-router';
import { useState, useRef } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AreaPicker, areaLabel } from '@/components/AreaPicker';
import type { AreaOption } from '@/components/AddressDetails';
import type { PinValue } from '@/components/PinPicker';
import { Button, Chip, Field, Row } from '@/components/ui';
import { PhoneField } from '@/components/PhoneField';
import { phoneLooksValid, toE164 } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import { pickDocument, uploadMedia } from '@/lib/uploads';
import { useI18n } from '@/providers/LanguageProvider';
import { cleanEmail } from '@/lib/email';
import { isMachineAddress } from '@/lib/geocode';

type AccountType = 'client' | 'driver' | 'company';
type Step = 'type' | 'form' | 'verify' | 'docs';

const TYPES: { id: AccountType; icon: string; title: string; desc: string }[] = [
  { id: 'client', icon: '🛍️', title: 'auth.typeClient', desc: 'auth.typeClientDesc' },
  { id: 'driver', icon: '🏍️', title: 'auth.typeDriver', desc: 'auth.typeDriverDesc' },
  { id: 'company', icon: '🏪', title: 'auth.typeCompany', desc: 'auth.typeCompanyDesc' },
];

const DOCS = [
  { key: 'id_document_path', label: 'auth.docId' },
  { key: 'license_path', label: 'auth.docLicense' },
  { key: 'vehicle_registration_path', label: 'auth.docRegistration' },
] as const;

/** Sign up: pick client / driver / company → fill the form → confirm email code → (drivers) documents. */
export default function SignUp() {
  const { t, lang } = useI18n();
  const [step, setStep] = useState<Step>('type');
  const [type, setType] = useState<AccountType>('client');
  const [fullName, setFullName] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [contactName, setContactName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [vehicle, setVehicle] = useState<'motorcycle' | 'car'>('motorcycle');
  const [plate, setPlate] = useState('');
  const [address, setAddress] = useState('');
  // The address the pin filled in by itself: moving the pin replaces it, a typed one is kept.
  const autoAddress = useRef('');
  const [pin, setPin] = useState<PinValue | null>(null);
  const [shopArea, setShopArea] = useState<AreaOption | null>(null);
  const [placeKind, setPlaceKind] = useState<'restaurant' | 'bakery' | 'butcher' | 'shop' | 'laundry'>('restaurant');
  const [code, setCode] = useState('');
  const [offers, setOffers] = useState(false);
  const [uploaded, setUploaded] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const addr = cleanEmail(email);
  const phoneOk = phoneLooksValid(phone);
  const valid =
    /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(addr) &&
    phoneOk &&
    password.length >= 8 &&
    (type === 'company' ? businessName.trim() && contactName.trim() && address.trim() && pin : fullName.trim());

  const finish = () => router.replace('/');

  // Optional WhatsApp offers consent, saved once the account exists and is signed in.
  const saveOffers = async () => {
    if (!offers || type === 'driver') return;
    const { data } = await supabase.auth.getUser();
    if (data.user) await supabase.from('profiles').update({ whatsapp_offers: true }).eq('id', data.user.id);
  };

  const submit = async () => {
    setLoading(true);
    setError(null);
    const { data, error: err } = await supabase.auth.signUp({
      email: addr,
      password,
      options: {
        data: {
          account_type: type,
          language: lang === 'ar' ? 'ar' : 'en',
          full_name: type === 'company' ? contactName.trim() : fullName.trim(),
          phone_number: toE164(phone),
          vehicle_type: type === 'driver' ? vehicle : undefined,
          plate_number: type === 'driver' ? plate.trim() : undefined,
          business_name: type === 'company' ? businessName.trim() : undefined,
          place_kind: type === 'company' ? placeKind : undefined,
          contact_name: type === 'company' ? contactName.trim() : undefined,
          address: type === 'company' ? address.trim() : undefined,
          lat: type === 'company' && pin ? String(pin.latitude.toFixed(6)) : undefined,
          lng: type === 'company' && pin ? String(pin.longitude.toFixed(6)) : undefined,
        },
      },
    });
    setLoading(false);
    if (err) return setError(err.message);
    // If email confirmation is off, Supabase signs the user in immediately.
    if (data.session) {
      await saveOffers();
      return type === 'driver' ? setStep('docs') : finish();
    }
    setStep('verify');
  };

  const verify = async () => {
    setLoading(true);
    setError(null);
    const { error: err } = await supabase.auth.verifyOtp({ email: addr, token: code, type: 'signup' });
    setLoading(false);
    if (err) return setError(err.message);
    await saveOffers();
    if (type === 'driver') setStep('docs');
    else finish();
  };

  const uploadDoc = async (key: (typeof DOCS)[number]['key']) => {
    const media = await pickDocument();
    if (!media) return;
    const { data } = await supabase.auth.getUser();
    if (!data.user) return;
    const path = await uploadMedia('driver-docs', data.user.id, key, media);
    await supabase.from('drivers').update({ [key]: path }).eq('id', data.user.id);
    setUploaded((u) => ({ ...u, [key]: true }));
  };

  return (
    <SafeAreaView className="flex-1 bg-cream">
      <KeyboardAvoidingView behavior="padding" className="flex-1">
        <ScrollView contentContainerClassName="p-6 gap-3 pb-12" keyboardShouldPersistTaps="handled">
          <Row className="justify-between">
            <Pressable onPress={() => (step === 'form' ? setStep('type') : router.back())} className="py-2">
              <Text className="text-lg font-bold text-navy">{t('common.back')}</Text>
            </Pressable>
          </Row>

          {step === 'type' ? (
            <>
              <Text className="mb-2 text-3xl font-black text-navy">{t('auth.chooseType')}</Text>
              {TYPES.map((o) => (
                <Pressable
                  key={o.id}
                  onPress={() => {
                    setType(o.id);
                    setStep('form');
                  }}
                  className="rounded-3xl border-2 border-navy/10 bg-white p-5 active:border-brand"
                >
                  <Row className="gap-4">
                    <Text className="text-4xl">{o.icon}</Text>
                    <View className="flex-1">
                      <Text className="text-lg font-black text-navy">{t(o.title)}</Text>
                      <Text className="mt-1 text-sm text-gray-500">{t(o.desc)}</Text>
                    </View>
                  </Row>
                </Pressable>
              ))}
              <Button title={`${t('auth.haveAccount')} ${t('auth.signIn')}`} variant="ghost" onPress={() => router.replace('/auth/sign-in')} />
            </>
          ) : null}

          {step === 'form' ? (
            <>
              <Text className="mb-2 text-2xl font-black text-navy">{t(TYPES.find((x) => x.id === type)!.title)}</Text>
              {type === 'company' ? (
                <>
                  <Text className="font-semibold text-navy-soft">{t('auth.placeKind')} *</Text>
                  <Row className="mb-2 flex-wrap gap-2">
                    {(['restaurant', 'bakery', 'butcher', 'shop', 'laundry'] as const).map((k) => (
                      <Chip key={k} label={t(`auth.kind.${k}`)} active={placeKind === k} onPress={() => setPlaceKind(k)} />
                    ))}
                  </Row>
                  <Field label={`${t('auth.businessName')} *`} value={businessName} onChangeText={setBusinessName} />
                  <Field label={`${t('auth.contactName')} *`} value={contactName} onChangeText={setContactName} />
                  <Field label={`${t('auth.officialEmail')} *`} value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} />
                </>
              ) : (
                <>
                  <Field label={`${t('auth.nameLabel')} *`} value={fullName} onChangeText={setFullName} />
                  <Field label={`${t('auth.email')} *`} value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} />
                </>
              )}
              <PhoneField label={`${t('auth.phoneLabel')} *`} value={phone} onChange={setPhone} />

              {type === 'driver' ? (
                <>
                  <Text className="font-semibold text-navy-soft">{t('auth.vehicle')} *</Text>
                  <Row className="mb-2 gap-2">
                    <Chip label={`🏍️ ${t('auth.motorcycle')}`} active={vehicle === 'motorcycle'} onPress={() => setVehicle('motorcycle')} />
                    <Chip label={`🚗 ${t('auth.car')}`} active={vehicle === 'car'} onPress={() => setVehicle('car')} />
                  </Row>
                  <Field label={t('auth.plate')} value={plate} onChangeText={setPlate} autoCapitalize="characters" placeholder="AA 3798" />
                </>
              ) : null}

              {type === 'company' ? (
                <>
                  <Field label={`${t('auth.address')} *`} value={address} onChangeText={setAddress} multiline />
                  {/* The shop's place: pick its area from the list or tap "My location". No map, no moving a pin. */}
                  <AreaPicker
                    value={shopArea}
                    onChange={(z, p) => {
                      setShopArea(z);
                      const addr = areaLabel(z, lang);
                      setPin({ latitude: p?.latitude ?? Number(z.center_lat), longitude: p?.longitude ?? Number(z.center_lng), address: addr });
                      if (!address.trim() || address === autoAddress.current || isMachineAddress(address)) {
                        autoAddress.current = addr;
                        setAddress(addr);
                      }
                    }}
                  />
                </>
              ) : null}

              {type !== 'driver' ? (
                <Row className="justify-between gap-3 rounded-2xl bg-white p-3">
                  <View className="flex-1">
                    <Text className="font-semibold text-navy">📲 {t('wa.offersToggle')}</Text>
                    <Text className="text-xs text-gray-500">{t('wa.offersHint')}</Text>
                  </View>
                  <Switch value={offers} onValueChange={setOffers} trackColor={{ true: '#F86205', false: '#D6D6D6' }} />
                </Row>
              ) : null}
              <Field label={`${t('auth.password')} *`} value={password} onChangeText={setPassword} secureTextEntry placeholder={t('auth.passwordHint')} />
              <Button title={t('auth.signUp')} onPress={submit} loading={loading} disabled={!valid} />
            </>
          ) : null}

          {step === 'verify' ? (
            <>
              <Text className="text-3xl font-black text-navy">{t('auth.verifyTitle')}</Text>
              <Text className="mb-2 text-gray-500">{t('auth.codeSent', { email: addr })}</Text>
              <Field label={t('auth.codeLabel')} value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={6} textContentType="oneTimeCode" />
              <Button title={t('auth.verify')} onPress={verify} loading={loading} disabled={code.length < 6} />
            </>
          ) : null}

          {step === 'docs' ? (
            <>
              <Text className="text-3xl font-black text-navy">{t('auth.docsTitle')}</Text>
              <Text className="mb-2 text-gray-500">{t('auth.docsBody')}</Text>
              {DOCS.map((d) => (
                <Button
                  key={d.key}
                  title={uploaded[d.key] ? `${t(d.label)} · ${t('auth.uploaded')}` : `📎 ${t(d.label)}`}
                  variant={uploaded[d.key] ? 'navy' : 'outline'}
                  onPress={() => uploadDoc(d.key)}
                />
              ))}
              <Button title={t('common.continue')} onPress={finish} className="mt-2" />
              <Button title={t('auth.skip')} variant="ghost" onPress={finish} />
            </>
          ) : null}

          {step === 'form' && email.trim() && !/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(addr) ? <Text className="text-center font-semibold text-danger">{t('auth.emailInvalid')}</Text> : null}
          {step === 'form' && phone.trim() && !phoneOk ? <Text className="text-center font-semibold text-danger">{t('auth.phoneInvalid')}</Text> : null}
          {step === 'form' && password.length > 0 && password.length < 8 ? <Text className="text-center font-semibold text-danger">{t('auth.passwordShort')}</Text> : null}
          {error ? <Text className="text-center font-semibold text-danger">{error}</Text> : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
