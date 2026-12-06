import * as Location from 'expo-location';
import { useEffect, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import type { AreaOption } from '@/components/AddressDetails';
import { Row } from '@/components/ui';
import { BEIRUT_CENTER, haversineKm, type LatLng } from '@/lib/geo';
import { supabase } from '@/lib/supabase';
import { useI18n } from '@/providers/LanguageProvider';

export const areaLabel = (z: AreaOption, lang: string) => (lang === 'ar' ? z.name_ar : z.name_en);

/** "My location": read the GPS, use it as the real pin and pick the nearest area from the list.
 *  Same service limit as the server (9 km around Beirut centre). */
export function LocateButton({ areas, onFound }: { areas: AreaOption[]; onFound: (z: AreaOption, pin: LatLng) => void }) {
  const { t, textStart } = useI18n();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const go = async () => {
    if (busy || !areas.length) return;
    setBusy(true);
    setMsg(null);
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') throw new Error('denied');
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const pin = { latitude: pos.coords.latitude, longitude: pos.coords.longitude };
      if (haversineKm(pin, BEIRUT_CENTER) > 9) { setMsg(t('client.locateOutside')); return; }
      let best = areas[0];
      let bestKm = Infinity;
      for (const z of areas) {
        const km = haversineKm(pin, { latitude: Number(z.center_lat), longitude: Number(z.center_lng) });
        if (km < bestKm) { best = z; bestKm = km; }
      }
      onFound(best, pin);
    } catch {
      setMsg(t('client.locateFail'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <View className="mb-2">
      <Pressable onPress={go} disabled={busy} className="self-start rounded-full border border-brand bg-brand-light px-4 py-2.5" accessibilityRole="button">
        <Text className="font-bold text-navy-deep">{busy ? '…' : `📍 ${t('client.useMyLocation')}`}</Text>
      </Pressable>
      {msg ? <Text className={`mt-1 text-xs font-bold text-danger ${textStart}`}>{msg}</Text> : null}
    </View>
  );
}

/** The delivery area is picked from a list (Beirut + Greater Beirut): nobody types a street. */
export function AreaPicker({ value, onChange, fallbackLabel, defaultOpen = false, hideLocate = false }: { value: AreaOption | null; onChange: (z: AreaOption, pin?: LatLng) => void; fallbackLabel?: string; defaultOpen?: boolean; hideLocate?: boolean }) {
  const { t, lang, textStart } = useI18n();
  const [areas, setAreas] = useState<AreaOption[]>([]);
  const [open, setOpen] = useState(defaultOpen);
  const [filter, setFilter] = useState('');
  useEffect(() => {
    supabase.from('zones').select('id,name_en,name_ar,region,center_lat,center_lng')
      .eq('is_active', true).in('region', ['BEIRUT', 'GREATER_BEIRUT']).order('name_en')
      .then(({ data }) => setAreas((data ?? []) as AreaOption[]));
  }, []);
  return (
    <View className="mb-1">
      <Text className={`mb-1.5 text-sm font-semibold text-navy-soft ${textStart}`}>{t('addresses.pickArea')} *</Text>
      {hideLocate ? null : <LocateButton areas={areas} onFound={(z, pin) => { onChange(z, pin); setOpen(false); }} />}
      <Pressable onPress={() => setOpen((o) => !o)} className="mb-2 rounded-xl border border-navy/15 bg-white px-3 py-3" accessibilityRole="button">
        <Text className={`${value || fallbackLabel ? 'font-bold text-navy' : 'text-gray-400'} ${textStart}`}>{value ? areaLabel(value, lang) : fallbackLabel || t('addresses.pickArea')}</Text>
      </Pressable>
      {open ? (
        <View className="mb-3 rounded-xl border border-navy/10 bg-white p-2">
          <TextInput
            value={filter}
            onChangeText={setFilter}
            placeholder={`🔍 ${t('addresses.pickArea')}`}
            placeholderTextColor="#9CA3AF"
            className={`mb-2 rounded-lg bg-cream px-3 py-2 text-navy ${textStart}`}
          />
          {(['BEIRUT', 'GREATER_BEIRUT'] as const).map((g) => {
            const f = filter.trim().toLowerCase();
            const list = areas.filter((z) => z.region === g && (!f || z.name_ar.toLowerCase().includes(f) || z.name_en.toLowerCase().includes(f)));
            if (!list.length) return null;
            return (
              <View key={g} className="mb-2">
                <Text className={`px-1 pb-1 text-xs font-bold text-gray-500 ${textStart}`}>{t(g === 'BEIRUT' ? 'client.areaBeirut' : 'client.areaGreater')}</Text>
                <Row className="flex-wrap gap-2">
                  {list.map((z) => {
                    const on = value?.id === z.id;
                    return (
                      <Pressable key={z.id} onPress={() => { onChange(z); setOpen(false); setFilter(''); }}
                        className={`rounded-full border px-3 py-2 ${on ? 'border-brand bg-brand' : 'border-navy/15 bg-white'}`} accessibilityRole="button">
                        <Text className={`text-sm font-bold ${on ? 'text-white' : 'text-navy'}`}>{areaLabel(z, lang)}</Text>
                      </Pressable>
                    );
                  })}
                </Row>
              </View>
            );
          })}
        </View>
      ) : null}
      <Text className={`mb-3 text-xs text-gray-500 ${textStart}`}>{t('kitchen.deliver.areaTip')}</Text>
    </View>
  );
}
