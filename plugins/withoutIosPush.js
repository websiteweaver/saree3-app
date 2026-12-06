// Temporary iPhone build without push notifications.
// Used only when the build runs with SAREE3_IOS_NO_PUSH=1 (Apple hasn't enabled the
// Push Notifications capability for the app yet). Removes the push entitlement that
// expo-notifications adds, so the provisioning profile doesn't need it.
// The app still works; it just can't receive order alerts until a normal build.
const { withEntitlementsPlist, withInfoPlist } = require('expo/config-plugins');

module.exports = function withoutIosPush(config) {
  config = withEntitlementsPlist(config, (c) => {
    delete c.modResults['aps-environment'];
    return c;
  });
  config = withInfoPlist(config, (c) => {
    const modes = c.modResults.UIBackgroundModes;
    if (Array.isArray(modes)) c.modResults.UIBackgroundModes = modes.filter((m) => m !== 'remote-notification');
    return c;
  });
  return config;
};
