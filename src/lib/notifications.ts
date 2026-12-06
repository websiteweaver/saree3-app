import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { supabase } from './supabase';

// Show alerts even when the app is open (drivers need to hear new orders).
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

export async function ensureAndroidChannels() {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync('dispatch', {
    name: 'New orders',
    importance: Notifications.AndroidImportance.MAX,
    sound: 'default',
    vibrationPattern: [0, 400, 200, 400, 200, 400],
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    bypassDnd: true,
  });
  await Notifications.setNotificationChannelAsync('orders', {
    name: 'Order updates',
    importance: Notifications.AndroidImportance.HIGH,
    sound: 'default',
  });
  await Notifications.setNotificationChannelAsync('promos', {
    name: 'Offers & promotions',
    importance: Notifications.AndroidImportance.DEFAULT,
  });
}

/** Asks permission, fetches the Expo push token and stores it for this user. */
/** This phone's push token, so signing out can stop pushes for that account. */
export let lastToken: string | null = null;

export async function registerForPushNotifications(userId: string): Promise<string | null> {
  if (Platform.OS === 'web' || !Device.isDevice) return null;
  await ensureAndroidChannels();

  const current = await Notifications.getPermissionsAsync();
  let granted = current.granted;
  if (!granted) granted = (await Notifications.requestPermissionsAsync()).granted;
  if (!granted) return null;

  const projectId =
    Constants.expoConfig?.extra?.eas?.projectId ?? (Constants as { easConfig?: { projectId?: string } }).easConfig?.projectId;
  if (!projectId) {
    console.warn('SAREE3: EAS_PROJECT_ID missing — push notifications disabled');
    return null;
  }

  const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
  // Through a function: the same phone may have belonged to another account before.
  const { error } = await supabase.rpc('register_push_token', { p_token: token, p_platform: Platform.OS });
  if (error) {
    // Older backend without the function: fall back to the direct write.
    await supabase.from('push_tokens').upsert({ token, user_id: userId, platform: Platform.OS, updated_at: new Date().toISOString() });
  }
  lastToken = token;
  return token;
}

/** Loud local alert used when an offer arrives over realtime while the app is open. */
export function ringNewOffer(title: string, body: string, orderId: string) {
  if (Platform.OS === 'web') return;
  return Notifications.scheduleNotificationAsync({
    content: { title, body, sound: 'default', data: { type: 'ORDER_OFFER', orderId } },
    trigger: Platform.OS === 'android' ? { channelId: 'dispatch' } : null,
  });
}

/** Restaurant app: a new order arrived while the orders screen is open. */
export function ringRestaurantOrder(title: string, body: string, orderId: string) {
  if (Platform.OS === 'web') return;
  return Notifications.scheduleNotificationAsync({
    content: { title, body, sound: 'default', data: { type: 'RESTAURANT_ORDER', orderId } },
    trigger: Platform.OS === 'android' ? { channelId: 'dispatch' } : null,
  });
}
