// The map SAREE3 draws on.
//
// Open source, the same pieces Fleetbase uses: MapLibre draws the map and the
// map data is OpenStreetMap. No Google key, no billing account, no sign-up.
//
// Tiles come from OpenFreeMap by default: free, no key, no registration, and
// commercial use allowed with no limit on map views. Nothing to set up.
//   https://openfreemap.org
//
// To use another source later, set ONE of these in .env / Expo's env vars:
//   EXPO_PUBLIC_MAP_STYLE_URL  a vector style URL (another OpenFreeMap style,
//                              a paid provider, or our own tile server)
//   EXPO_PUBLIC_MAP_TILES_URL  a raster template like https://…/{z}/{x}/{y}.png
// The credit line on the map is part of the OpenStreetMap licence: it stays.
import type { StyleSpecification } from '@maplibre/maplibre-gl-style-spec';

/** Empty values in .env count as "not set" — `??` would keep the empty string. */
const env = (v: string | undefined) => (v ?? '').trim();

export const DEFAULT_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';

const TILES_URL = env(process.env.EXPO_PUBLIC_MAP_TILES_URL);

/** Raster tiles only when someone asks for them; otherwise a vector style. */
export const USING_RASTER = TILES_URL.length > 0;

export const MAP_STYLE_URL = USING_RASTER ? '' : env(process.env.EXPO_PUBLIC_MAP_STYLE_URL) || DEFAULT_STYLE_URL;

export const MAP_ATTRIBUTION =
  env(process.env.EXPO_PUBLIC_MAP_ATTRIBUTION) ||
  (USING_RASTER ? '© OpenStreetMap' : '© OpenFreeMap © OpenMapTiles © OpenStreetMap');

export const MAP_MAX_ZOOM = 19;

const rasterStyle: StyleSpecification = {
  version: 8,
  sources: {
    osm: {
      type: 'raster',
      tiles: [TILES_URL],
      tileSize: 256,
      maxzoom: MAP_MAX_ZOOM,
      attribution: MAP_ATTRIBUTION,
    },
  },
  layers: [
    { id: 'background', type: 'background', paint: { 'background-color': '#eceae6' } },
    { id: 'osm', type: 'raster', source: 'osm', paint: { 'raster-saturation': -0.25 } },
  ],
};

/** What both the phone map and the web map render. */
export const basemap: string | StyleSpecification = USING_RASTER ? rasterStyle : MAP_STYLE_URL;

/** Rough metres-per-pixel zoom for a latitude span, so old region props still work. */
export function zoomForDelta(latitudeDelta: number): number {
  const z = Math.log2(360 / Math.max(latitudeDelta, 0.0005)) - 1;
  return Math.min(MAP_MAX_ZOOM, Math.max(4, z));
}
