import { Tabs } from 'expo-router';
import { Text, View } from 'react-native';
import { SwipeBack } from '@/components/SwipeBack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ASSISTANT_HIDDEN } from '@/lib/restaurants';
import { useAppearance } from '@/providers/AppearanceProvider';
import { useI18n } from '@/providers/LanguageProvider';

const icon = (e: string) => ({ focused }: { focused: boolean }) => (
  <Text style={{ fontSize: 22, opacity: focused ? 1 : 0.5 }}>{e}</Text>
);

export default function ClientLayout() {
  const { t } = useI18n();
  const { colors } = useAppearance();
  // Keep the tabs above Android's on-screen buttons / gesture bar.
  const insets = useSafeAreaInsets();

  return (
    <View style={{ flex: 1 }}>
    <Tabs
      // Back goes to the screen you came from (e.g. the restaurants list), not always to Home.
      backBehavior="history"
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.text,
        tabBarInactiveTintColor: '#8A8A8A',
        tabBarStyle: { height: 64 + insets.bottom, paddingBottom: 8 + insets.bottom, borderTopWidth: 0, backgroundColor: colors.surface },
        tabBarLabelStyle: { fontWeight: '700' },
      }}
    >
      <Tabs.Screen name="index" options={{ title: t('client.tabs.home'), tabBarIcon: icon('🏠') }} />
      <Tabs.Screen name="search" options={{ title: t('client.tabs.search'), tabBarIcon: icon('🔍') }} />
      <Tabs.Screen name="assistant" options={ASSISTANT_HIDDEN ? { href: null } : { title: t('client.tabs.assistant'), tabBarIcon: icon('🎤') }} />
      <Tabs.Screen name="orders" options={{ title: t('client.tabs.orders'), tabBarIcon: icon('🧾') }} />
      <Tabs.Screen name="settings" options={{ title: t('client.tabs.settings'), tabBarIcon: icon('⚙️') }} />
      <Tabs.Screen name="send" options={{ href: null, tabBarStyle: { display: 'none' } }} />
      <Tabs.Screen name="restaurants" options={{ href: null }} />
      <Tabs.Screen name="restaurant/[id]" options={{ href: null, tabBarStyle: { display: 'none' } }} />
      <Tabs.Screen name="addresses" options={{ href: null, tabBarStyle: { display: 'none' } }} />
      <Tabs.Screen name="new-order" options={{ href: null, tabBarStyle: { display: 'none' } }} />
      <Tabs.Screen name="track/[id]" options={{ href: null, tabBarStyle: { display: 'none' } }} />
      <Tabs.Screen name="cart" options={{ href: null, tabBarStyle: { display: 'none' } }} />
      <Tabs.Screen name="chat/[place]" options={{ href: null, tabBarStyle: { display: 'none' } }} />
      <Tabs.Screen name="favourites" options={{ href: null }} />
      <Tabs.Screen name="points" options={{ href: null }} />
    </Tabs>
    <SwipeBack home="/client" mains={['/client', '/client/search', '/client/orders', '/client/settings', '/client/assistant']} />
    </View>
  );
}
