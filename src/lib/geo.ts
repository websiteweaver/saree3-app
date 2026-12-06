export type LatLng = { latitude: number; longitude: number };

export const BEIRUT_CENTER: LatLng = { latitude: 33.8886, longitude: 35.4955 };

/** Inside Lebanon (a loose box around the border). Someone ordering from abroad starts the map in Beirut. */
export const inLebanon = (p: LatLng) => p.latitude > 33.0 && p.latitude < 34.75 && p.longitude > 35.05 && p.longitude < 36.7;

export const BEIRUT_REGION = {
  ...BEIRUT_CENTER,
  latitudeDelta: 0.06,
  longitudeDelta: 0.06,
};

export const LEBANON_REGION = {
  latitude: 33.87,
  longitude: 35.86,
  latitudeDelta: 1.9,
  longitudeDelta: 1.4,
};

export function haversineKm(a: LatLng, b: LatLng): number {
  const R = 6371;
  const dLat = ((b.latitude - a.latitude) * Math.PI) / 180;
  const dLng = ((b.longitude - a.longitude) * Math.PI) / 180;
  const lat1 = (a.latitude * Math.PI) / 180;
  const lat2 = (b.latitude * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export const toLatLng = (lat: number | null | undefined, lng: number | null | undefined): LatLng | null =>
  lat == null || lng == null ? null : { latitude: Number(lat), longitude: Number(lng) };

/** Region that fits every given point with padding. */
export function regionFor(points: LatLng[], pad = 1.6) {
  if (!points.length) return BEIRUT_REGION;
  const lats = points.map((p) => p.latitude);
  const lngs = points.map((p) => p.longitude);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  return {
    latitude: (minLat + maxLat) / 2,
    longitude: (minLng + maxLng) / 2,
    latitudeDelta: Math.max((maxLat - minLat) * pad, 0.01),
    longitudeDelta: Math.max((maxLng - minLng) * pad, 0.01),
  };
}
