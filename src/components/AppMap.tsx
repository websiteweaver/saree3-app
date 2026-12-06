import {
  Camera,
  type CameraRef,
  GeoJSONSource,
  Layer,
  Map,
  Marker,
  UserLocation,
} from '@maplibre/maplibre-react-native';
import { useEffect, useMemo, useRef } from 'react';
import { Text, View } from 'react-native';
import { basemap, MAP_ATTRIBUTION, MAP_MAX_ZOOM, zoomForDelta } from '@/lib/basemap';
import { BEIRUT_REGION } from '@/lib/geo';
import { MARKER_COLORS, MARKER_EMOJI, type AppMapProps } from './AppMap.types';

export * from './AppMap.types';

/**
 * The phone map: MapLibre drawing OpenStreetMap.
 *
 * Open source and key-free — no Google Maps SDK and no billing account. It
 * needs a development build (Expo Go doesn't carry the MapLibre native code),
 * which SAREE3 already uses for background location and push.
 */
export function AppMap({
  initialRegion = BEIRUT_REGION,
  markers = [],
  polylines = [],
  fitTo,
  centerOn,
  showsUserLocation,
  onRegionChangeComplete,
  className = 'flex-1',
}: AppMapProps) {
  const camera = useRef<CameraRef>(null);
  const fitKey = fitTo?.map((p) => `${p.latitude.toFixed(4)},${p.longitude.toFixed(4)}`).join('|');

  useEffect(() => {
    if (!fitTo?.length) return;
    const lats = fitTo.map((p) => p.latitude);
    const lngs = fitTo.map((p) => p.longitude);
    camera.current?.fitBounds(
      [Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)],
      { padding: { top: 120, right: 60, bottom: 320, left: 60 }, duration: 600 },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey]);

  useEffect(() => {
    if (!centerOn) return;
    camera.current?.flyTo({ center: [centerOn.longitude, centerOn.latitude], zoom: 16, duration: 600 });
  }, [centerOn?.latitude, centerOn?.longitude]);

  // One GeoJSON source per line keeps the route redraws cheap.
  const lines = useMemo(
    () =>
      polylines.map((l) => ({
        id: l.id,
        color: l.color ?? '#F86205',
        width: l.width ?? 5,
        dashed: !!l.dashed,
        shape: {
          type: 'Feature' as const,
          properties: {},
          geometry: {
            type: 'LineString' as const,
            coordinates: l.coordinates.map((c) => [c.longitude, c.latitude] as [number, number]),
          },
        },
      })),
    [polylines],
  );

  return (
    <View className={className}>
      <Map
        style={{ flex: 1 }}
        mapStyle={basemap}
        attribution={false}
        logo={false}
        compass={false}
        scaleBar={false}
        touchRotate={false}
        touchPitch={false}
        onRegionDidChange={(e) =>
          onRegionChangeComplete?.({ latitude: e.nativeEvent.center[1], longitude: e.nativeEvent.center[0] })
        }
      >
        <Camera
          ref={camera}
          initialViewState={{
            center: [initialRegion.longitude, initialRegion.latitude],
            zoom: zoomForDelta(initialRegion.latitudeDelta),
          }}
          maxZoom={MAP_MAX_ZOOM}
        />

        {showsUserLocation ? <UserLocation accuracy /> : null}

        {lines.map((l) => (
          <GeoJSONSource key={l.id} id={`line-${l.id}`} data={l.shape}>
            <Layer
              id={`line-${l.id}-layer`}
              type="line"
              layout={{ 'line-cap': 'round', 'line-join': 'round' }}
              paint={{
                'line-color': l.color,
                'line-width': l.width,
                'line-opacity': l.dashed ? 0.75 : 1,
                ...(l.dashed ? { 'line-dasharray': [2, 1.6] } : {}),
              }}
            />
          </GeoJSONSource>
        ))}

        {markers.map((m) => (
          <Marker
            key={m.id}
            id={m.id}
            lngLat={[m.coordinate.longitude, m.coordinate.latitude]}
            onPress={m.onPress ? () => m.onPress?.() : undefined}
          >
            <View
              accessibilityLabel={[m.title, m.description].filter(Boolean).join(' · ') || undefined}
              style={{ backgroundColor: MARKER_COLORS[m.kind] }}
              className="h-10 w-10 items-center justify-center rounded-full border-[3px] border-navy-deep"
            >
              <Text className="text-lg">{MARKER_EMOJI[m.kind]}</Text>
            </View>
          </Marker>
        ))}
      </Map>

      {/* OpenStreetMap's licence asks for credit wherever the map is shown. */}
      <View className="absolute bottom-1 left-1 rounded bg-glass/75 px-1.5 py-0.5">
        <Text className="text-[9px] text-navy-deep/70">{MAP_ATTRIBUTION}</Text>
      </View>
    </View>
  );
}
