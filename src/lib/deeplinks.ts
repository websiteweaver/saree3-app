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

/**
 * Opens a payment app. Android: the Play Store "launch" link opens the app directly
 * (its store page when missing). iPhone: Whish and OMT have no reliable link into their
 * apps (their web links open the website), so their App Store page opens, where the
 * button says "Open". Whish Pay payment links will replace this for Whish.
 */
async function openPaymentApp(androidPackage: string, iosAppId: string) {
  const play = `https://play.google.com/store/apps/details?id=${androidPackage}`;
  try {
    if (Platform.OS === 'android') return await Linking.openURL(`market://launch?id=${androidPackage}`);
    if (Platform.OS === 'ios') return await Linking.openURL(`https://apps.apple.com/app/id${iosAppId}`);
    return await Linking.openURL(play);
  } catch {
    try {
      await Linking.openURL(play);
    } catch {}
  }
}

/** Whish Money (money.whish.android / App Store 1284243483). */
export const openWhishApp = () => openPaymentApp('money.whish.android', '1284243483');

/** OMT Pay (com.tedmob.omt / App Store 1401392516). */
export const openOmtApp = () => openPaymentApp('com.tedmob.omt', '1401392516');

export function openWhatsApp(phoneE164NoPlus: string, text = '') {
  const url = `https://wa.me/${phoneE164NoPlus.replace(/\D/g, '')}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
  return Linking.openURL(url);
}
