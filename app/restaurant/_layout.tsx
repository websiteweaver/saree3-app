import { Tabs } from 'expo-router';
import { Text, View } from 'react-native';
import { SwipeBack } from '@/components/SwipeBack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppearance } from '@/providers/AppearanceProvider';
import { useI18n } from '@/providers/LanguageProvider';

const icon = (e: string) => ({ focused }: { focused: boolean }) => (
  <Text style={{ fontSize: 22, opacity: focused ? 1 : 0.5 }}>{e}</Text>
);

/** Restaurant app: live orders (accept / reject / ready), the menu, settings. */
export default function RestaurantLayout() {
  const { t } = useI18n();
  const { colors } = useAppearance();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1 }}>
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.text,
        tabBarInactiveTintColor: '#8A8A8A',
        tabBarStyle: { height: 64 + insets.bottom, paddingBottom: 8 + insets.bottom, borderTopWidth: 0, backgroundColor: colors.surface },
        tabBarLabelStyle: { fontWeight: '700' },
      }}
    >
      <Tabs.Screen name="index" options={{ title: t('kitchen.tabs.orders'), tabBarIcon: icon('🧾') }} />
      <Tabs.Screen name="chats" options={{ title: t('kitchen.tabs.chats'), tabBarIcon: icon('💬') }} />
      <Tabs.Screen name="deliver" options={{ title: t('kitchen.tabs.deliver'), tabBarIcon: icon('🏍️') }} />
      <Tabs.Screen name="menu" options={{ title: t('kitchen.tabs.menu'), tabBarIcon: icon('🍽️') }} />
      <Tabs.Screen name="offers" options={{ title: t('kitchen.tabs.offers'), tabBarIcon: icon('🔥') }} />
      <Tabs.Screen name="import-menu" options={{ href: null }} />
      <Tabs.Screen name="settings" options={{ title: t('kitchen.tabs.settings'), tabBarIcon: icon('⚙️') }} />
    </Tabs>
    <SwipeBack home="/restaurant" mains={['/restaurant', '/restaurant/chats', '/restaurant/deliver', '/restaurant/menu', '/restaurant/offers', '/restaurant/settings']} />
    </View>
  );
}
