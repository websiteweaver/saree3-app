// Android 9 and older only let the camera save a photo with WRITE_EXTERNAL_STORAGE.
// We block storage access for everyone else (Google Play photo policy), so this adds
// it back just for those old phones: maxSdkVersion 28 means Android 10+ never sees it.
const { withAndroidManifest } = require('expo/config-plugins');

module.exports = function withOldAndroidCamera(config) {
  return withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;
    manifest.$ = { ...manifest.$, 'xmlns:tools': 'http://schemas.android.com/tools' };
    const perms = (manifest['uses-permission'] ??= []);
    const name = 'android.permission.WRITE_EXTERNAL_STORAGE';
    // Drop any earlier entry (including a tools:node="remove" block) and add the capped one.
    manifest['uses-permission'] = perms.filter((p) => p.$['android:name'] !== name);
    manifest['uses-permission'].push({
      $: { 'android:name': name, 'android:maxSdkVersion': '28', 'tools:replace': 'android:maxSdkVersion' },
    });
    return cfg;
  });
};
