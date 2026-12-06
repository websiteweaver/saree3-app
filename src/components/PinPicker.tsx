import * as Location from 'expo-location';
import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { BEIRUT_CENTER, inLebanon, type LatLng } from '@/lib/geo';
import { isMachineAddress, reverseGeocode } from '@/lib/geocode';
import { useI18n } from '@/providers/LanguageProvider';
import { AppMap } from './AppMap';

export type PinValue = LatLng & { address: string };

async function describe(p: LatLng): Promise<string> {
  // Street, area, city — never a Google plus code like "VFQW+C5X" (see lib/geocode).
  const line = await reverseGeocode(p).catch(() => '');
  return isMachineAddress(line) ? '' : line;
}

/** Compact map with a fixed centre pin. Reports the centre + a suggested address. */
export function PinPicker({ hint, onChange, height = 220, start }: { hint: string; onChange: (v: PinValue) => void; height?: number; start?: LatLng | null }) {
  const { t } = useI18n();
  const [centerOn, setCenterOn] = useState<LatLng | null>(start ?? null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (start) return;
    (async () => {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!perm.granted) return;
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const me = { latitude: pos.coords.latitude, longitude: pos.coords.longitude };
      if (inLebanon(me)) setCenterOn(me); // abroad: stay on Beirut
    })();
  }, []);

  const onRegion = (c: LatLng) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => onChange({ ...c, address: await describe(c) }), 400);
  };

  return (
    <View style={{ height }} className="mb-3 overflow-hidden rounded-2xl">
      <AppMap className="flex-1" initialRegion={{ ...(start ?? BEIRUT_CENTER), latitudeDelta: 0.02, longitudeDelta: 0.02 }} centerOn={centerOn} onRegionChangeComplete={onRegion} showsUserLocation />
      <View pointerEvents="none" className="absolute inset-0 items-center justify-center">
        <Text className="mb-7 text-3xl">📍</Text>
      </View>
      <View pointerEvents="none" className="absolute left-2 right-2 top-2 items-center">
        <Text className="rounded-full bg-navy-deep/80 px-3 py-1 text-xs font-bold text-white">{hint}</Text>
      </View>
      <Pressable
        onPress={async () => {
          const pos = await Location.getCurrentPositionAsync({});
          setCenterOn({ latitude: pos.coords.latitude, longitude: pos.coords.longitude });
        }}
        className="absolute bottom-2 right-2 rounded-full bg-white px-3 py-1.5"
      >
        <Text className="text-xs font-bold text-navy">📍 {t('client.useMyLocation')}</Text>
      </Pressable>
    </View>
  );
}
