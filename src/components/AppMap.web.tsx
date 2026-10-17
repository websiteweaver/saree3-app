import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { createElement, useEffect, useRef } from 'react';
import { View } from 'react-native';
import { basemap, MAP_ATTRIBUTION, MAP_MAX_ZOOM, zoomForDelta } from '@/lib/basemap';
import { BEIRUT_REGION } from '@/lib/geo';
import { MARKER_COLORS, MARKER_EMOJI, type AppMapProps } from './AppMap.types';

export * from './AppMap.types';

const LINE_SOURCE = 'saree3-lines';

// Arabic street and area names need this to join their letters and run right
// to left in the browser (the phones do it natively). Loaded once, lazily —
// only when a label actually contains Arabic.
let rtlRequested = false;
function ensureArabicLabels() {
  if (rtlRequested) return;
  rtlRequested = true;
  try {
    const status = maplibregl.getRTLTextPluginStatus?.();
    if (status && status !== 'unavailable') return;
    void Promise.resolve(
      maplibregl.setRTLTextPlugin('https://unpkg.com/@mapbox/mapbox-gl-rtl-text@0.3.0/dist/mapbox-gl-rtl-text.js', true),
    ).catch(() => {});
  } catch {
    // labels fall back to unjoined letters; the map itself still works
  }
}

/**
 * The web map (admin panel and the company portal): MapLibre GL drawing
 * OpenStreetMap — the same open-source map the phones use, no Google key.
 */
export function AppMap({
  initialRegion = BEIRUT_REGION,
  markers = [],
  polylines = [],
  fitTo,
  centerOn,
  onRegionChangeComplete,
  className = 'flex-1',
}: AppMapProps) {
  const host = useRef<HTMLDivElement | null>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const pins = useRef(new Map<string, maplibregl.Marker>());
  const ready = useRef(false);
  const onMove = useRef(onRegionChangeComplete);
  onMove.current = onRegionChangeComplete;

  // Create the map once.
  useEffect(() => {
    if (!host.current || map.current) return;
    ensureArabicLabels();
    const m = new maplibregl.Map({
      container: host.current,
      style: basemap as maplibregl.StyleSpecification | string,
      center: [initialRegion.longitude, initialRegion.latitude],
      zoom: zoomForDelta(initialRegion.latitudeDelta),
      maxZoom: MAP_MAX_ZOOM,
      attributionControl: false,
      pitchWithRotate: false,
      dragRotate: false,
    });
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    // OpenFreeMap's style doesn't carry its own credit line, so always add ours.
    m.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: MAP_ATTRIBUTION }), 'bottom-left');
    m.on('load', () => {
      m.addSource(LINE_SOURCE, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      m.addLayer({
        id: `${LINE_SOURCE}-layer`,
        type: 'line',
        source: LINE_SOURCE,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': ['get', 'width'],
          'line-dasharray': ['case', ['get', 'dashed'], ['literal', [2, 1.6]], ['literal', [1, 0]]],
        },
      });
      ready.current = true;
      m.resize();
    });
    m.on('moveend', () => {
      const c = m.getCenter();
      onMove.current?.({ latitude: c.lat, longitude: c.lng });
    });
    map.current = m;
    return () => {
      m.remove();
      map.current = null;
      ready.current = false;
      pins.current.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Routes.
  const lineKey = polylines.map((l) => `${l.id}:${l.coordinates.length}`).join('|');
  useEffect(() => {
    const m = map.current;
    const paint = () => {
      const src = m?.getSource(LINE_SOURCE) as maplibregl.GeoJSONSource | undefined;
      src?.setData({
        type: 'FeatureCollection',
        features: polylines.map((l) => ({
          type: 'Feature',
          properties: { color: l.color ?? '#F86205', width: l.width ?? 5, dashed: !!l.dashed },
          geometry: { type: 'LineString', coordinates: l.coordinates.map((c) => [c.longitude, c.latitude]) },
        })),
      });
    };
    if (!m) return;
    if (ready.current) paint();
    else m.once('load', paint);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lineKey]);

  // Markers: reuse the DOM node for a marker we already drew, so the pins don't flicker.
  const markerKey = markers
    .map((m) => `${m.id}:${m.kind}:${m.coordinate.latitude.toFixed(5)},${m.coordinate.longitude.toFixed(5)}`)
    .join('|');
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const seen = new Set<string>();
    markers.forEach((mk) => {
      seen.add(mk.id);
      let pin = pins.current.get(mk.id);
      if (!pin) {
        const el = document.createElement('div');
        el.style.cssText =
          'width:40px;height:40px;border-radius:9999px;border:3px solid #0A0A0A;display:flex;align-items:center;justify-content:center;font-size:18px;box-shadow:0 2px 6px rgba(0,0,0,.25);cursor:pointer';
        pin = new maplibregl.Marker({ element: el }).setLngLat([mk.coordinate.longitude, mk.coordinate.latitude]).addTo(m);
        pins.current.set(mk.id, pin);
      }
      const el = pin.getElement();
      el.style.background = MARKER_COLORS[mk.kind];
      el.textContent = MARKER_EMOJI[mk.kind];
      el.title = [mk.title, mk.description].filter(Boolean).join(' · ');
      el.onclick = mk.onPress ? () => mk.onPress?.() : null;
      pin.setLngLat([mk.coordinate.longitude, mk.coordinate.latitude]);
    });
    pins.current.forEach((pin, id) => {
      if (seen.has(id)) return;
      pin.remove();
      pins.current.delete(id);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [markerKey]);

  // Camera.
  const fitKey = fitTo?.map((p) => `${p.latitude.toFixed(4)},${p.longitude.toFixed(4)}`).join('|');
  useEffect(() => {
    const m = map.current;
    if (!m || !fitTo?.length) return;
    const b = new maplibregl.LngLatBounds();
    fitTo.forEach((p) => b.extend([p.longitude, p.latitude]));
    m.fitBounds(b, { padding: 80, maxZoom: 16, duration: 600 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey]);

  useEffect(() => {
    if (centerOn) map.current?.flyTo({ center: [centerOn.longitude, centerOn.latitude], zoom: 16 });
  }, [centerOn?.latitude, centerOn?.longitude]);

  return (
    <View className={className}>
      {createElement('div', { ref: host, style: { width: '100%', height: '100%' } })}
    </View>
  );
}
