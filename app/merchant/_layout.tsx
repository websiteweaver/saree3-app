import { Tabs } from 'expo-router';
import { Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppearance } from '@/providers/AppearanceProvider';
import { useI18n } from '@/providers/LanguageProvider';

const icon = (e: string) => ({ focused }: { focused: boolean }) => (
  <Text style={{ fontSize: 22, opacity: focused ? 1 : 0.5 }}>{e}</Text>
);

export default function MerchantLayout() {
  const { t } = useI18n();
  const { colors } = useAppearance();
  // Keep the tabs above Android's on-screen buttons / gesture bar (same as the client and driver tabs).
  const insets = useSafeAreaInsets();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.text,
        tabBarInactiveTintColor: '#8A8A8A',
        tabBarStyle: { height: 64 + insets.bottom, paddingBottom: 8 + insets.bottom, borderTopWidth: 0, backgroundColor: colors.surface },
        tabBarLabelStyle: { fontWeight: '700' },
      }}
    >
      <Tabs.Screen name="index" options={{ title: t('merchant.tabs.home'), tabBarIcon: icon('🏍️') }} />
      <Tabs.Screen name="statement" options={{ title: t('merchant.tabs.statement'), tabBarIcon: icon('📑') }} />
      <Tabs.Screen name="settings" options={{ title: t('merchant.tabs.settings'), tabBarIcon: icon('⚙️') }} />
    </Tabs>
  );
}
