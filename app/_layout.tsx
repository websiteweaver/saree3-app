import '../global.css';
import '@/lib/location-task'; // defines the background GPS task before anything else runs

import * as Notifications from 'expo-notifications';
import { router, Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Platform } from 'react-native';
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

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <LanguageProvider>
          <AuthProvider>
            <StatusBar style="dark" />
            <NotificationRouter />
            {/* The logo animation plays once, on this phone's first open. */}
            <BrandIntro>
              <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: '#F5F5F5' } }} />
            </BrandIntro>
          </AuthProvider>
        </LanguageProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
