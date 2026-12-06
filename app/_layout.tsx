import '../global.css';
import { withErrorTracking } from '@/lib/sentry'; // first, so errors while starting up are caught too
import '@/lib/location-task'; // defines the background GPS task before anything else runs

import * as Notifications from 'expo-notifications';
import * as Updates from 'expo-updates';
import { router, Stack, usePathname } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, type ReactNode } from 'react';
import { AppState, Platform, useWindowDimensions, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { BrandIntro } from '@/components/BrandIntro';
import { AuthProvider, useAuth } from '@/providers/AuthProvider';
import { CartProvider } from '@/providers/CartProvider';
import { AppearanceProvider, useAppearance } from '@/providers/AppearanceProvider';
import { LanguageProvider } from '@/providers/LanguageProvider';

type PushData = { type?: string; orderId?: string; restaurantId?: string; placeId?: string; toPlace?: boolean };

/** Opens the screen a notification is about. */
function openFromNotification(data: PushData, role?: string | null) {
  // Offers and new stores: open the restaurant it's about, or the home screen.
  if (data?.type === 'PROMO') {
    if (data.restaurantId) return router.push({ pathname: '/client/restaurant/[id]', params: { id: data.restaurantId } });
    return router.push('/client');
  }
  // Team alerts that are not about one order (daily report, stuck orders, missing menus).
  if (data?.type === 'MENU_MISSING') return router.push('/admin/restaurants');
  if (data?.type === 'STUCK_ORDERS') return router.push('/admin/orders');
  if (data?.type === 'HEALTH') return router.push('/admin');
  if (!data?.orderId) return;
  if (data.type === 'ORDER_OFFER') return role === 'driver' ? router.push('/driver') : undefined;
  if (data.type === 'ADMIN_ORDER') return router.push('/admin/orders');
  if (data.type === 'RESTAURANT_ORDER') return router.push('/restaurant');
  if (data.type === 'PLACE_CHAT') return data.toPlace ? router.push('/restaurant/chats') : router.push({ pathname: '/client/chat/[place]', params: { place: String(data.placeId) } });
  if (data.type === 'SWAP_ANSWER' || data.type === 'DRIVER_ORDER_STATUS') return router.push({ pathname: '/driver/job/[id]', params: { id: data.orderId } });
  // Shops' own orders live in the shop portal, not the customer screens.
  if (data.type === 'ORDER_STATUS' && role === 'company') return router.push('/merchant');
  if (data.type === 'ORDER_STATUS' || data.type === 'SWAP') return router.push({ pathname: '/client/track/[id]', params: { id: data.orderId } });
  if (data.type === 'ORDER_MESSAGE') {
    if (role === 'driver') return router.push({ pathname: '/driver/job/[id]', params: { id: data.orderId } });
    if (role === 'company') return router.push('/merchant');
    return router.push({ pathname: '/client/track/[id]', params: { id: data.orderId } });
  }
}

// Not on the web: expo-notifications has no "last response" there and the hook throws (blank page).
function NotificationRouter() {
  return Platform.OS === 'web' ? null : <NativeNotificationRouter />;
}

function NativeNotificationRouter() {
  const { profile, loading } = useAuth();
  const pathname = usePathname();
  const pathRef = useRef(pathname);
  pathRef.current = pathname;
  const startedAt = useRef(Date.now());
  // The last tapped notification, whether the app was open, in the background or closed.
  // (A listener alone misses the tap that launches the app from closed: Android phones such as Infinix
  // then opened the app on its home screen instead of the order or offer.)
  const last = Notifications.useLastNotificationResponse();
  const handled = useRef<string | null>(null);
  useEffect(() => {
    if (Platform.OS === 'web' || !last || loading) return;
    if (last.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const key = `${last.notification.request.identifier}:${last.notification.date}`;
    if (handled.current === key) return;
    handled.current = key;
    const data = (last.notification.request.content.data ?? {}) as PushData;
    const open = () => {
      try { openFromNotification(data, profile?.role); } catch { /* the app is still starting: stay on home */ }
    };
    // Started by the tap (closed app): the start screen may redirect to the role's home after the
    // first attempt, so go again if we are still where we began.
    const cold = Date.now() - startedAt.current < 30000;
    // A moment for the app's screens to be ready before navigating (cold start).
    setTimeout(() => {
      const before = pathRef.current;
      open();
      if (cold) setTimeout(() => { if (pathRef.current === before) open(); }, 1800);
    }, cold ? 1200 : 300);
  }, [last, loading, profile?.role]);
  return null;
}

/**
 * Keeps the app current without the Play Store: when the app opens or comes
 * back to the screen it quietly downloads any new update, and the next time
 * it's opened the new version runs. Never interrupts someone mid-order.
 */
/**
 * Updates install themselves (EAS Update, no store, no button):
 * - checked on open, whenever the app comes back, and every 15 minutes while it
 *   stays open (captains keep it open all day);
 * - a new version found within 30 s of opening restarts the app straight away,
 *   while the logo animation is still on screen;
 * - otherwise it is downloaded quietly and switched in the next time the app
 *   comes back to the front, so nobody loses what they're typing.
 * Carts, offline captain steps and sign-in are all kept on the phone.
 */
function UpdateChecker() {
  useEffect(() => {
    if (Platform.OS === 'web' || __DEV__ || !Updates.isEnabled) return;
    const openedAt = Date.now();
    let busy = false;
    let ready = false;
    const apply = () => Updates.reloadAsync().catch(() => {});
    const check = async () => {
      if (busy || ready) return;
      busy = true;
      try {
        const res = await Updates.checkForUpdateAsync();
        if (res.isAvailable) {
          const got = await Updates.fetchUpdateAsync();
          if (got.isNew) {
            ready = true;
            if (Date.now() - openedAt < 30000) apply();
          }
        }
      } catch {
        // offline or the update server is unreachable: try again next time
      } finally {
        busy = false;
      }
    };
    check();
    const timer = setInterval(check, 15 * 60 * 1000);
    const sub = AppState.addEventListener('change', (st) => {
      if (st !== 'active') return;
      if (ready) apply();
      else check();
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, []);
  return null;
}

/**
 * On a computer the app sits in a phone-width column in the middle of the
 * screen, the way people expect a delivery app to look on desktop. The admin
 * dashboard keeps the full width; phones and tablets are untouched.
 */
function DesktopFrame({ children }: { children: ReactNode }) {
  const { width } = useWindowDimensions();
  const path = usePathname();
  const framed = Platform.OS === 'web' && width >= 768 && !path.startsWith('/admin');
  if (!framed) return <>{children}</>;
  return (
    <View style={{ flex: 1, backgroundColor: '#050505', alignItems: 'center', justifyContent: 'center' }}>
      <View
        style={{
          width: 440,
          height: '100%',
          maxHeight: 920,
          overflow: 'hidden',
          borderRadius: width >= 900 ? 28 : 0,
          shadowColor: '#F86205',
          shadowOpacity: 0.25,
          shadowRadius: 40,
        }}
      >
        {children}
      </View>
    </View>
  );
}

function ThemedStatusBar() {
  const { dark } = useAppearance();
  return <StatusBar style={dark ? 'light' : 'dark'} />;
}

function ThemedStack() {
  const { colors } = useAppearance();
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }} />;
}

function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <AppearanceProvider>
        <LanguageProvider>
          <AuthProvider>
            <CartProvider>
            <ThemedStatusBar />
            <NotificationRouter />
            <UpdateChecker />
            {/* The logo animation plays once, on this phone's first open. */}
            <DesktopFrame>
              <BrandIntro>
                <ThemedStack />
              </BrandIntro>
            </DesktopFrame>
            </CartProvider>
          </AuthProvider>
        </LanguageProvider>
        </AppearanceProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

export default withErrorTracking(RootLayout);
