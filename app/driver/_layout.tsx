import { Tabs } from 'expo-router';
import { Text, View } from 'react-native';
import { SwipeBack } from '@/components/SwipeBack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useI18n } from '@/providers/LanguageProvider';

const icon = (e: string) => ({ focused }: { focused: boolean }) => (
  <Text style={{ fontSize: 22, opacity: focused ? 1 : 0.5 }}>{e}</Text>
);

export default function DriverLayout() {
  const { t } = useI18n();
  // Keep the tabs above Android's on-screen buttons / gesture bar.
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1 }}>
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: '#F86205', // orange: readable on the black bar
        tabBarStyle: { height: 64 + insets.bottom, paddingBottom: 8 + insets.bottom, backgroundColor: '#0A0A0A', borderTopWidth: 0 },
        tabBarInactiveTintColor: '#8A8A8A',
        tabBarLabelStyle: { fontWeight: '700' },
      }}
    >
      <Tabs.Screen name="index" options={{ title: t('driver.tabs.home'), tabBarIcon: icon('🏍️') }} />
      <Tabs.Screen name="wallet" options={{ title: t('driver.tabs.wallet'), tabBarIcon: icon('💰') }} />
      <Tabs.Screen name="history" options={{ title: t('driver.tabs.history'), tabBarIcon: icon('🧾') }} />
      <Tabs.Screen name="settings" options={{ title: t('driver.tabs.settings'), tabBarIcon: icon('⚙️') }} />
      <Tabs.Screen name="job/[id]" options={{ href: null, tabBarStyle: { display: 'none' } }} />
      <Tabs.Screen name="log-order" options={{ href: null, tabBarStyle: { display: 'none' } }} />
    </Tabs>
    <SwipeBack home="/driver" mains={['/driver', '/driver/wallet', '/driver/history', '/driver/settings']} />
    </View>
  );
}
