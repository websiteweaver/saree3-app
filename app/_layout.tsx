import '../global.css';
import '@/lib/location-task'; // defines the background GPS task before anything else runs

import * as Notifications from 'expo-notifications';
import * as Updates from 'expo-updates';
import { router, Stack, usePathname } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, type ReactNode } from 'react';
import { AppState, Platform, useWindowDimensions, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { BrandIntro } from '@/components/BrandIntro';
import { AuthProvider, useAuth } from '@/providers/AuthProvider';
import { LanguageProvider } from '@/providers/LanguageProvider';

function NotificationRouter() {
  const { profile } = useAuth();
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const sub = Notifications.addNotificationResponseReceivedListener((res) => {
      const data = res.notification.request.content.data as { type?: string; orderId?: string };
      if (!data?.orderId) return;
      if (data.type === 'ORDER_OFFER' && profile?.role === 'driver') router.push('/driver');
      if (data.type === 'ORDER_STATUS') router.push({ pathname: '/client/track/[id]', params: { id: data.orderId } });
      if (data.type === 'ORDER_MESSAGE') {
        if (profile?.role === 'driver') router.push({ pathname: '/driver/job/[id]', params: { id: data.orderId } });
        else if (profile?.role === 'company') router.push('/merchant');
        else router.push({ pathname: '/client/track/[id]', params: { id: data.orderId } });
      }
    });
    return () => sub.remove();
  }, [profile?.role]);
  return null;
}

/**
 * Keeps the app current without the Play Store: when the app opens or comes
 * back to the screen it quietly downloads any new update, and the next time
 * it's opened the new version runs. Never interrupts someone mid-order.
 */
function UpdateChecker() {
  useEffect(() => {
    if (Platform.OS === 'web' || __DEV__ || !Updates.isEnabled) return;
    let busy = false;
    const check = async () => {
      if (busy) return;
      busy = true;
      try {
        const res = await Updates.checkForUpdateAsync();
        if (res.isAvailable) await Updates.fetchUpdateAsync();
      } catch {
        // offline or the update server is unreachable: try again next time
      } finally {
        busy = false;
      }
    };
    check();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') check();
    });
    return () => sub.remove();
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
          backgroundColor: '#F5F5F5',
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

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <LanguageProvider>
          <AuthProvider>
            <StatusBar style="dark" />
            <NotificationRouter />
            <UpdateChecker />
            {/* The logo animation plays once, on this phone's first open. */}
            <DesktopFrame>
              <BrandIntro>
                <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: '#F5F5F5' } }} />
              </BrandIntro>
            </DesktopFrame>
          </AuthProvider>
        </LanguageProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
