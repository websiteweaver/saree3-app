import { Tabs } from 'expo-router';
import { Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useI18n } from '@/providers/LanguageProvider';

const icon = (e: string) => ({ focused }: { focused: boolean }) => (
  <Text style={{ fontSize: 22, opacity: focused ? 1 : 0.5 }}>{e}</Text>
);

export default function ClientLayout() {
  const { t } = useI18n();
  // Keep the tabs above Android's on-screen buttons / gesture bar.
  const insets = useSafeAreaInsets();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: '#161616',
        tabBarInactiveTintColor: '#8A8A8A',
        tabBarStyle: { height: 64 + insets.bottom, paddingBottom: 8 + insets.bottom, borderTopWidth: 0 },
        tabBarLabelStyle: { fontWeight: '700' },
      }}
    >
      <Tabs.Screen name="index" options={{ title: t('client.tabs.home'), tabBarIcon: icon('🏍️') }} />
      <Tabs.Screen name="search" options={{ title: t('client.tabs.search'), tabBarIcon: icon('🔍') }} />
      <Tabs.Screen name="assistant" options={{ title: t('client.tabs.assistant'), tabBarIcon: icon('🎤') }} />
      <Tabs.Screen name="orders" options={{ title: t('client.tabs.orders'), tabBarIcon: icon('🧾') }} />
      <Tabs.Screen name="settings" options={{ title: t('client.tabs.settings'), tabBarIcon: icon('⚙️') }} />
      <Tabs.Screen name="restaurants" options={{ href: null }} />
      <Tabs.Screen name="restaurant/[id]" options={{ href: null, tabBarStyle: { display: 'none' } }} />
      <Tabs.Screen name="addresses" options={{ href: null, tabBarStyle: { display: 'none' } }} />
      <Tabs.Screen name="new-order" options={{ href: null, tabBarStyle: { display: 'none' } }} />
      <Tabs.Screen name="track/[id]" options={{ href: null, tabBarStyle: { display: 'none' } }} />
    </Tabs>
  );
}
