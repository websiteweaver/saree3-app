import { Tabs } from 'expo-router';
import { Text } from 'react-native';
import { useI18n } from '@/providers/LanguageProvider';

const icon = (e: string) => ({ focused }: { focused: boolean }) => (
  <Text style={{ fontSize: 22, opacity: focused ? 1 : 0.5 }}>{e}</Text>
);

export default function MerchantLayout() {
  const { t } = useI18n();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: '#161616',
        tabBarInactiveTintColor: '#8A8A8A',
        tabBarStyle: { height: 64, paddingBottom: 8, borderTopWidth: 0 },
        tabBarLabelStyle: { fontWeight: '700' },
      }}
    >
      <Tabs.Screen name="index" options={{ title: t('merchant.tabs.home'), tabBarIcon: icon('🏍️') }} />
      <Tabs.Screen name="statement" options={{ title: t('merchant.tabs.statement'), tabBarIcon: icon('📑') }} />
      <Tabs.Screen name="settings" options={{ title: t('merchant.tabs.settings'), tabBarIcon: icon('⚙️') }} />
    </Tabs>
  );
}
