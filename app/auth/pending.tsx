import { Redirect, router } from 'expo-router';
import { Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Wordmark } from '@/components/ui';
import { openWhatsApp } from '@/lib/deeplinks';
import { useAuth } from '@/providers/AuthProvider';
import { useI18n } from '@/providers/LanguageProvider';

export default function Pending() {
  const { t } = useI18n();
  const { settings, profile } = useAuth();
  if (profile?.role === 'driver') return <Redirect href="/driver" />; // approved live via realtime
  return (
    <SafeAreaView className="flex-1 bg-navy-deep">
      <View className="flex-1 items-center justify-center p-8">
        <Wordmark light size="md" />
        <Text className="mt-10 text-6xl">🕐</Text>
        <Text className="mt-6 text-center text-2xl font-black text-white">{t('auth.pendingTitle')}</Text>
        <Text className="mt-3 text-center leading-6 text-white/70">{t('auth.pendingBody')}</Text>
      </View>
      <View className="gap-3 p-6">
        <Button title={t('auth.continueAsClient')} onPress={() => router.replace('/client')} />
        <Button
          title={`💬 ${t('common.support')}`}
          variant="outline"
          onPress={() => openWhatsApp(settings?.dispatch_whatsapp ?? '96181865658')}
        />
      </View>
    </SafeAreaView>
  );
}
