import { Linking, Platform } from 'react-native';
import type { LatLng } from './geo';

/** One-tap turn-by-turn navigation in Google Maps (falls back to the browser). */
export async function openGoogleMaps({ latitude, longitude }: LatLng) {
  const native =
    Platform.OS === 'ios'
      ? `comgooglemaps://?daddr=${latitude},${longitude}&directionsmode=driving`
      : `google.navigation:q=${latitude},${longitude}&mode=l`; // l = two-wheeler
  const web = `https://www.google.com/maps/dir/?api=1&destination=${latitude},${longitude}&travelmode=driving`;
  if (Platform.OS !== 'web' && (await Linking.canOpenURL(native))) return Linking.openURL(native);
  return Linking.openURL(web);
}

export async function openWaze({ latitude, longitude }: LatLng) {
  const url = `https://waze.com/ul?ll=${latitude},${longitude}&navigate=yes`;
  return Linking.openURL(url);
}

export const callPhone = (phone: string) => Linking.openURL(`tel:${phone}`);

export function openWhatsApp(phoneE164NoPlus: string, text = '') {
  const url = `https://wa.me/${phoneE164NoPlus.replace(/\D/g, '')}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
  return Linking.openURL(url);
}
