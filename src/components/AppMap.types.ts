import type { LatLng } from '@/lib/geo';

export type MarkerKind = 'pickup' | 'dropoff' | 'driver' | 'driverIdle' | 'driverBusy' | 'order';

export type MapMarker = {
  id: string;
  coordinate: LatLng;
  kind: MarkerKind;
  title?: string;
  description?: string;
  onPress?: () => void;
};

export type MapPolyline = {
  id: string;
  coordinates: LatLng[];
  color?: string;
  width?: number;
  dashed?: boolean;
};

export type AppMapProps = {
  initialRegion?: { latitude: number; longitude: number; latitudeDelta: number; longitudeDelta: number };
  markers?: MapMarker[];
  polylines?: MapPolyline[];
  /** Re-fit the camera whenever this list changes (by value). */
  fitTo?: LatLng[];
  /** Imperatively centre on a point when it changes. */
  centerOn?: LatLng | null;
  showsUserLocation?: boolean;
  onRegionChangeComplete?: (center: LatLng) => void;
  className?: string;
};

export const MARKER_COLORS: Record<MarkerKind, string> = {
  pickup: '#F86205',
  dropoff: '#161616',
  driver: '#1F9D55',
  driverIdle: '#1F9D55',
  driverBusy: '#F86205',
  order: '#D24F00',
};

export const MARKER_EMOJI: Record<MarkerKind, string> = {
  pickup: '📦',
  dropoff: '🏁',
  driver: '🏍️',
  driverIdle: '🏍️',
  driverBusy: '🏍️',
  order: '📍',
};
