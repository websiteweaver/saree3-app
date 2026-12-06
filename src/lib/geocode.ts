// Turning place names into pins, and pins into addresses — without a paid key.
//
// Two sources, in this order:
//   1. The phone's own geocoder (expo-location). Free, fast, no network policy
//      to worry about, but it can't do "search as you type" well and it isn't
//      available on the web.
//   2. Photon — an open-source geocoder running on OpenStreetMap data. The
//      public instance is free and allows autocomplete; set
//      EXPO_PUBLIC_GEOCODER_URL to our own instance before we get busy.
//
// Nothing here is required for an order: the customer can always just move the
// map and drop a pin, which is what most people in Lebanon do anyway.
import * as Location from 'expo-location';
import { Platform } from 'react-native';
import type { LatLng } from './geo';

export type Place = {
  id: string;
  label: string;
  detail: string;
  latitude: number;
  longitude: number;
};

// `||`, not `??`: an empty EXPO_PUBLIC_GEOCODER_URL= in .env means "use the default".
const BASE = ((process.env.EXPO_PUBLIC_GEOCODER_URL ?? '').trim() || 'https://photon.komoot.io').replace(/\/$/, '');
/** Keep results in and around Lebanon. */
const BBOX = { minLng: 35.0, minLat: 33.0, maxLng: 36.7, maxLat: 34.75 };
const TIMEOUT_MS = 6000;

const coords = (p: LatLng) => `${p.latitude.toFixed(5)}, ${p.longitude.toFixed(5)}`;

async function getJson(url: string): Promise<any | null> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: stop.signal, headers: { Accept: 'application/json' } });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

type Feature = {
  geometry?: { coordinates?: [number, number] };
  properties?: Record<string, string | undefined>;
};

function toPlace(f: Feature, i: number): Place | null {
  const c = f.geometry?.coordinates;
  if (!c || c.length < 2) return null;
  const p = f.properties ?? {};
  const label = p.name || p.street || p.district || p.city || p.county || '';
  if (!label) return null;
  const detail = [p.street && p.name !== p.street ? p.street : null, p.district, p.city, p.state]
    .filter(Boolean)
    .filter((v, idx, a) => a.indexOf(v) === idx)
    .join('، ');
  return { id: `${p.osm_id ?? i}-${c[0]}-${c[1]}`, label, detail, longitude: c[0], latitude: c[1] };
}

/** Search places by name. Returns [] rather than throwing when the geocoder is unreachable. */
export async function searchPlaces(query: string, near?: LatLng | null, lang: 'ar' | 'en' | 'fr' = 'en'): Promise<Place[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const params = new URLSearchParams({ q, limit: '20', lang: lang === 'ar' ? 'default' : lang });
  params.set('bbox', `${BBOX.minLng},${BBOX.minLat},${BBOX.maxLng},${BBOX.maxLat}`);
  // Closest first: the customer's spot, or Beirut when we don't know it.
  const c = near ?? { latitude: 33.8938, longitude: 35.5018 };
  params.set('lat', String(c.latitude));
  params.set('lon', String(c.longitude));
  const json = await getJson(`${BASE}/api/?${params.toString()}`);
  const features: Feature[] = json?.features ?? [];
  // The box around Lebanon also touches Syria and northern Israel: keep Lebanese places only.
  return features
    .filter((f) => (f.properties?.countrycode ?? 'LB').toUpperCase() === 'LB')
    .map(toPlace)
    .filter((p): p is Place => !!p)
    .slice(0, 8);
}

// Google "plus codes" like VFMM+7J4. Android's geocoder returns one as the
// place "name" when a pin isn't on a named building. Nobody can read them.
const PLUS_CODE = /^[23456789CFGHJMPQRVWX]{2,8}\+[23456789CFGHJMPQRVWX]{0,3}\b/i;
const COORDS = /^-?\d{1,3}\.\d+,\s*-?\d{1,3}\.\d+$/;

export const isPlusCode = (s?: string | null) => !!s && PLUS_CODE.test(s.trim());

/** True for text a person can't use as an address (plus codes, raw coordinates, nothing). */
export function isMachineAddress(s?: string | null): boolean {
  const v = (s ?? '').trim();
  return !v || PLUS_CODE.test(v) || COORDS.test(v);
}

const human = (parts: (string | null | undefined)[]) =>
  parts
    .map((v) => (v ?? '').trim())
    .filter((v) => v && !isPlusCode(v) && !/^\d+$/.test(v)) // drop plus codes and bare house numbers
    .filter((v, i, a) => a.indexOf(v) === i)
    .join('، ');

/** Describe a dropped pin: street, area, city. Falls back to the coordinates, never a plus code. */
export async function reverseGeocode(point: LatLng): Promise<string> {
  if (Platform.OS !== 'web') {
    try {
      // The phone's geocoder sometimes never answers: give up after 3 s and use Photon.
      const [r] = await Promise.race([
        Location.reverseGeocodeAsync(point),
        new Promise<never>((_, no) => setTimeout(() => no(new Error('timeout')), 3000)),
      ]);
      if (r) {
        const line = human([r.street, r.name, r.district ?? r.subregion, r.city]);
        if (line) return line;
      }
    } catch {
      // fall through to Photon
    }
  }
  const json = await getJson(`${BASE}/reverse?lat=${point.latitude}&lon=${point.longitude}&lang=en`);
  const place = (json?.features ?? []).map(toPlace).find((p: Place | null): p is Place => !!p);
  const line = place ? human([place.label, ...place.detail.split('، ')]) : '';
  return line || coords(point);
}

export const coordsLabel = coords;

/** A typed address → a map point (for when nobody moved the pin). Searches near Beirut; null if nothing found. */
export async function pointFromAddress(text: string, near?: LatLng | null): Promise<LatLng | null> {
  const q = text.trim();
  if (q.length < 3) return null;
  // Only a match inside the service area (Greater Beirut, 9 km around the centre, like the server's
  // region_for): «طريق الجديده» once matched a village 28 km away and the order was refused as out of area.
  const inArea = (p: LatLng) => {
    const a = ((p.latitude - 33.8886) * Math.PI) / 180;
    const b = ((p.longitude - 35.4955) * Math.PI) / 180 * Math.cos((33.8886 * Math.PI) / 180);
    return 6371 * Math.hypot(a, b) <= 8.5;
  };
  // People write the final ة as ه (and the other way round): try both spellings.
  const variants = [q, q.replace(/ه(?=\s|$)/g, 'ة'), q.replace(/ة(?=\s|$)/g, 'ه')].filter((v, i, a) => a.indexOf(v) === i);
  for (const v of variants) {
    const found = await searchPlaces(/beirut|بيروت/i.test(v) ? v : `${v}, Beirut`, near ?? null, 'en').catch(() => []);
    const p = found.find(inArea);
    if (p) return { latitude: p.latitude, longitude: p.longitude };
  }
  return null;
}
