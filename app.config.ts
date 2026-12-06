// eslint-disable-next-line @typescript-eslint/no-require-imports
const { existsSync } = require('fs') as { existsSync: (p: string) => boolean };
import type { ExpoConfig, ConfigContext } from 'expo/config';

// ── EDIT ME ───────────────────────────────────────────────────────────────
// Paste the project ID that `eas init` prints (expo.dev → your project → Project ID).
// `||` not `??`: an empty EAS_PROJECT_ID= line in .env must not wipe out the real ID.
const EAS_PROJECT_ID = process.env.EAS_PROJECT_ID?.trim() || '84607126-a1e2-44e3-9546-3245d5cb6f17';
// ──────────────────────────────────────────────────────────────────────────
// Maps are MapLibre + OpenStreetMap (open source) — no map key of any kind.
// Firebase config for Android push (EAS "file" env var GOOGLE_SERVICES_JSON, or a local file).
const GOOGLE_SERVICES = process.env.GOOGLE_SERVICES_JSON?.trim() || (existsSync('./google-services.json') ? './google-services.json' : undefined);

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: 'SAREE3 سريع',
  slug: 'saree3',
  scheme: 'saree3',
  // The version people see in the stores. Raise it for every store release
  // (1.1.1 = the iPhone build with push notifications back on; 1.1.2 = new categories,
  // area list, "my location" button).
  version: '1.1.2',
  // Over-the-air updates (EAS Update) reach every phone with the same runtime version,
  // without a store release. Raise this one (1.1.0 → 1.2.0…) only when a build adds
  // native code (a new library, a new permission), so an update never lands on an app
  // it doesn't fit. 1.1.1 only turns push back on, so it stays 1.1.0 and the phones
  // that already have 1.1.0 keep getting updates.
  runtimeVersion: '1.1.0',
  updates: {
    url: `https://u.expo.dev/${EAS_PROJECT_ID}`,
    checkAutomatically: 'ON_LOAD',
    fallbackToCacheTimeout: 0, // never make anyone wait for a download at launch
  },
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'automatic', // lets "Same as phone" follow the phone's dark mode
  ios: {
    bundleIdentifier: 'lb.saree3.app',
    supportsTablet: false,
    config: { usesNonExemptEncryption: false }, // HTTPS only → no export-compliance paperwork
    infoPlist: {
      NSLocationWhenInUseUsageDescription:
        'SAREE3 uses your location to set pickup points and show nearby drivers.',
      // No background location on iPhone (App Review 2.5.4): captains on iPhone share their
      // location while the app is open; Android captains keep background tracking.
      UIBackgroundModes: ['remote-notification'],
    },
  },
  android: {
    package: 'lb.saree3.app',
    googleServicesFile: GOOGLE_SERVICES,
    adaptiveIcon: {
      backgroundColor: '#050505',
      foregroundImage: './assets/android-icon-foreground.png',
      backgroundImage: './assets/android-icon-background.png',
      monochromeImage: './assets/android-icon-monochrome.png',
    },
    permissions: [
      'ACCESS_COARSE_LOCATION',
      'ACCESS_FINE_LOCATION',
      'ACCESS_BACKGROUND_LOCATION',
      'FOREGROUND_SERVICE',
      'FOREGROUND_SERVICE_LOCATION',
      'POST_NOTIFICATIONS',
      'VIBRATE',
    ],
    // Receipts use the Android photo picker, so no broad media-library access is needed
    // (avoids Google Play's "Photo and video permissions" declaration).
    blockedPermissions: [
      'android.permission.READ_MEDIA_IMAGES',
      'android.permission.READ_MEDIA_VIDEO',
      'android.permission.READ_EXTERNAL_STORAGE',
      // WRITE_EXTERNAL_STORAGE is added back only for Android ≤ 9, where the camera needs it
      // (plugins/withOldAndroidCamera.js).
    ],
  },
  web: {
    favicon: './assets/favicon.png',
    name: 'SAREE3 سريع',
    shortName: 'SAREE3',
    themeColor: '#0a0a0a',
    backgroundColor: '#0a0a0a',
  },
  plugins: [
    // Temporary iPhone build without push (Apple hasn't enabled the capability yet):
    // run the build with SAREE3_IOS_NO_PUSH=1. Listed first on purpose: Expo runs the
    // plugins' file changes last-to-first, so this one goes after expo-notifications.
    // Normal builds don't use this.
    ...(process.env.SAREE3_IOS_NO_PUSH === '1' ? ['./plugins/withoutIosPush'] : []),
    'expo-router',
    './plugins/withOldAndroidCamera',
    [
      'expo-splash-screen',
      {
        image: './assets/splash-icon.png',
        imageWidth: 300,
        resizeMode: 'contain',
        backgroundColor: '#050505',
      },
    ],
    [
      'expo-audio',
      { microphonePermission: 'SAREE3 uses the microphone when you talk to the assistant instead of typing.', enableBackgroundPlayback: false },
    ],
    [
      'expo-image-picker',
      {
        photosPermission: 'SAREE3 needs your photos to attach payment receipts.',
        cameraPermission: 'SAREE3 drivers take a photo of each package as proof of delivery.',
        microphonePermission: 'Used when recording a short proof-of-delivery video.',
      },
    ],
    [
      'expo-speech-recognition',
      {
        microphonePermission: 'SAREE3 listens when you talk to the assistant instead of typing.',
        speechRecognitionPermission: 'SAREE3 turns what you say to the assistant into text.',
        androidSpeechServicePackages: ['com.google.android.googlequicksearchbox', 'com.google.android.as', 'com.google.android.tts'],
      },
    ],
    'expo-localization',
    'expo-secure-store',
    [
      'expo-location',
      {
        isAndroidBackgroundLocationEnabled: true,
        isAndroidForegroundServiceEnabled: true,
        isIosBackgroundLocationEnabled: false,
      },
    ],
    [
      'expo-notifications',
      {
        color: '#F86205',
        sounds: [],
      },
    ],
    '@maplibre/maplibre-react-native',
    'expo-asset',
    ['expo-video', { supportsBackgroundPlayback: false, supportsPictureInPicture: false }],
  ],
  // Arabic is a first-class language: allow the OS to flip layouts to RTL.
  extra: {
    supportsRTL: true,
    eas: { projectId: EAS_PROJECT_ID || undefined },
    supabaseUrl: process.env.EXPO_PUBLIC_SUPABASE_URL,
    supabaseAnonKey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY,
  },
  // Name under the icon, per phone language. CFBundleDisplayName is iPhone-only;
  // on Android the same job is done by app_name. Mixing them up makes Android's
  // release check (lint "ExtraTranslation") fail the whole build.
  locales: {
    ar: { ios: { CFBundleDisplayName: 'سريع' }, android: { app_name: 'سريع' } },
    en: { ios: { CFBundleDisplayName: 'SAREE3' }, android: { app_name: 'SAREE3' } },
  },
  experiments: { typedRoutes: true },
});
