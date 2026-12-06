import { getLocales } from 'expo-localization';
import { useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Modal, Pressable, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { COUNTRIES, type Country, countryByIso, countryName, flag, joinPhone, LEBANON, parsePhone } from '@/lib/phone';
import { useI18n } from '@/providers/LanguageProvider';
import { Label } from './ui';

type Props = {
  label?: string;
  /** "+<code><number>", or an old Lebanese number without a code */
  value: string | null | undefined;
  onChange: (value: string) => void;
  /** Country picked when the field is empty: "device" = where the phone is set up (the person's own number). */
  defaultCountry?: 'LB' | 'device';
  placeholder?: string;
  className?: string;
  dark?: boolean;
};

const deviceCountry = (): Country => countryByIso(getLocales()[0]?.regionCode) ?? LEBANON;

/** A phone number from any country: tap the flag to choose the country, its code goes in by itself. */
export function PhoneField({ label, value, onChange, defaultCountry = 'LB', placeholder, className = '', dark }: Props) {
  const { t, lang } = useI18n();
  const fallback = useMemo(() => (defaultCountry === 'device' ? deviceCountry() : LEBANON), [defaultCountry]);
  const start = parsePhone(value, fallback);
  const [country, setCountry] = useState<Country>(start.country);
  const [local, setLocal] = useState(start.local);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const sent = useRef(value ?? '');

  // A number filled in from outside (saved place, profile): show it.
  useEffect(() => {
    if ((value ?? '') === sent.current) return;
    const p = parsePhone(value, country);
    sent.current = value ?? '';
    if (value) setCountry(p.country);
    setLocal(p.local);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const emit = (c: Country, l: string) => {
    const v = joinPhone(c, l);
    sent.current = v;
    onChange(v);
  };

  const list = useMemo(() => {
    const s = q.trim().toLowerCase().replace(/^\+/, '');
    if (!s) return COUNTRIES;
    return COUNTRIES.filter((c) => c.dial.startsWith(s) || [c.en, c.ar, c.fr, c.iso].some((n) => n.toLowerCase().includes(s)));
  }, [q]);

  return (
    <View className={`mb-3 ${className}`}>
      {label ? <Label>{label}</Label> : null}
      {/* Numbers always read left to right, even in Arabic. */}
      <View style={{ flexDirection: 'row', direction: 'ltr' }} className="gap-2">
        <Pressable
          onPress={() => setOpen(true)}
          accessibilityRole="button"
          accessibilityLabel={countryName(country, lang)}
          className={`min-h-12 flex-row items-center gap-1 rounded-2xl border px-3 ${dark ? 'border-white/20 bg-glass/10' : 'border-navy/10 bg-cream'}`}
        >
          <Text className="text-xl">{flag(country.iso)}</Text>
          <Text className={`text-base font-bold ${dark ? 'text-white' : 'text-navy'}`}>+{country.dial}</Text>
          <Text className={dark ? 'text-white/60' : 'text-navy/50'}>▾</Text>
        </Pressable>
        <TextInput
          value={local}
          onChangeText={(v) => { setLocal(v); emit(country, v); }}
          keyboardType="phone-pad"
          placeholder={placeholder ?? (country.iso === 'LB' ? '70 123 456' : '')}
          placeholderTextColor="#8A8A8A"
          style={{ textAlign: 'left', writingDirection: 'ltr' }}
          className={`min-h-12 flex-1 rounded-2xl border px-4 py-3 text-base ${dark ? 'border-white/20 bg-glass/10 text-white' : 'border-navy/10 bg-cream text-navy'}`}
        />
      </View>

      <Modal visible={open} animationType="slide" onRequestClose={() => setOpen(false)}>
        <SafeAreaView className="flex-1 bg-white">
          <View className="flex-row items-center gap-2 border-b border-navy/10 p-3">
            <TextInput
              value={q}
              onChangeText={setQ}
              autoFocus
              placeholder={t('phone.searchCountry')}
              placeholderTextColor="#8A8A8A"
              className="min-h-12 flex-1 rounded-2xl bg-cream px-4 text-base text-navy"
            />
            <Pressable onPress={() => setOpen(false)} className="px-3 py-2">
              <Text className="font-bold text-navy">{t('common.close')}</Text>
            </Pressable>
          </View>
          <FlatList
            data={list}
            keyExtractor={(c) => c.iso}
            keyboardShouldPersistTaps="handled"
            renderItem={({ item }) => (
              <Pressable
                onPress={() => { setCountry(item); setOpen(false); setQ(''); emit(item, local); }}
                className={`flex-row items-center gap-3 border-b border-navy/5 px-4 py-3 ${item.iso === country.iso ? 'bg-brand-light' : ''}`}
              >
                <Text className="text-2xl">{flag(item.iso)}</Text>
                <Text className="flex-1 text-base text-navy">{countryName(item, lang)}</Text>
                <Text className="text-base font-bold text-navy/70">+{item.dial}</Text>
              </Pressable>
            )}
          />
        </SafeAreaView>
      </Modal>
    </View>
  );
}
