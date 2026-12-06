/**
 * Driver GPS streaming.
 *
 * While ONLINE the driver's position is pushed to `drivers.current_lat/lng`
 * every ~5–10 s. Battery-friendly: "idle" mode (waiting for orders) uses balanced
 * accuracy and a larger distance filter; "active" mode (on a job) uses high accuracy.
 *
 * This module must be imported once at app start (app/_layout.tsx) so the
 * background task is defined before the OS wakes the app.
 */
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';
import { supabase } from './supabase';

export const LOCATION_TASK = 'saree3-driver-location';

type Mode = 'idle' | 'active';

let lastSentAt = 0;
const MIN_INTERVAL_MS = 5000;

async function pushLocation(loc: Location.LocationObject) {
  const now = Date.now();
  if (now - lastSentAt < MIN_INTERVAL_MS) return;
  lastSentAt = now;

  const { data } = await supabase.auth.getSession();
  const uid = data.session?.user.id;
  if (!uid) return;

  await supabase
    .from('drivers')
    .update({
      current_lat: Number(loc.coords.latitude.toFixed(6)),
      current_lng: Number(loc.coords.longitude.toFixed(6)),
      heading: loc.coords.heading != null && loc.coords.heading >= 0 ? Math.round(loc.coords.heading) : null,
    })
    .eq('id', uid);
}

if (Platform.OS !== 'web') {
  TaskManager.defineTask<{ locations: Location.LocationObject[] }>(LOCATION_TASK, async ({ data, error }) => {
    if (error || !data?.locations?.length) return;
    await pushLocation(data.locations[data.locations.length - 1]);
  });
}

const OPTIONS: Record<Mode, Location.LocationTaskOptions> = {
  idle: {
    accuracy: Location.Accuracy.Balanced,
    timeInterval: 10000,
    // 0, not a distance: a captain parked at a hotspot must keep reporting in,
    // or dispatch stops seeing them after 3 minutes.
    distanceInterval: 0,
    deferredUpdatesInterval: 10000,
  },
  active: {
    accuracy: Location.Accuracy.High,
    timeInterval: 5000,
    distanceInterval: 10,
  },
};

export async function requestDriverLocationPermissions(): Promise<'granted' | 'foreground-only' | 'denied'> {
  const fg = await Location.requestForegroundPermissionsAsync();
  if (!fg.granted) return 'denied';
  if (Platform.OS === 'web') return 'granted';
  // iPhone: "while using the app" only (no background location mode, App Review 2.5.4).
  if (Platform.OS === 'ios') return 'foreground-only';
  const bg = await Location.requestBackgroundPermissionsAsync();
  return bg.granted ? 'granted' : 'foreground-only';
}

let foregroundSub: Location.LocationSubscription | null = null;

/** Returns 'foreground-only' when location stops with the screen locked (the caller warns). */
export async function startDriverTracking(mode: Mode = 'idle'): Promise<'granted' | 'foreground-only' | 'web'> {
  if (Platform.OS === 'web') {
    // Website: the browser's location, while the tab stays open.
    const fg = await Location.requestForegroundPermissionsAsync();
    if (!fg.granted) throw new Error('locationDenied');
    lastSentAt = 0;
    await pushLocation(await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
    foregroundSub?.remove();
    foregroundSub = await Location.watchPositionAsync(OPTIONS[mode], pushLocation);
    return 'web';
  }
  const perm = await requestDriverLocationPermissions();
  if (perm === 'denied') throw new Error('locationDenied');

  // Send one fix immediately so dispatch can see the driver right away.
  const first = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
  lastSentAt = 0;
  await pushLocation(first);

  if (perm === 'granted') {
    if (await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK)) {
      await Location.stopLocationUpdatesAsync(LOCATION_TASK);
    }
    await Location.startLocationUpdatesAsync(LOCATION_TASK, {
      ...OPTIONS[mode],
      pausesUpdatesAutomatically: false,
      activityType: Location.ActivityType.AutomotiveNavigation,
      showsBackgroundLocationIndicator: true,
      foregroundService: {
        notificationTitle: 'SAREE3 · سريع',
        notificationBody: 'You are online — receiving orders nearby',
        notificationColor: '#F86205',
        killServiceOnDestroy: false,
      },
    });
  } else {
    // Background permission refused: stream while the app is open.
    foregroundSub?.remove();
    foregroundSub = await Location.watchPositionAsync(OPTIONS[mode], pushLocation);
  }
  return perm;
}

export async function stopDriverTracking() {
  foregroundSub?.remove();
  foregroundSub = null;
  if (Platform.OS === 'web') return;
  if (await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK)) {
    await Location.stopLocationUpdatesAsync(LOCATION_TASK);
  }
}
