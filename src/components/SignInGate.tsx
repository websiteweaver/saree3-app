import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '@/providers/AuthProvider';
import { useI18n } from '@/providers/LanguageProvider';
import { Button, Wordmark } from './ui';

/** Guests can look around; ordering, chats and their account need signing in first. */
export function SignInGate({ children }: { children: ReactNode }) {
  const { session, loading } = useAuth();
  const { t } = useI18n();
  if (loading) return null;
  if (session) return <>{children}</>;
  return (
    <SafeAreaView className="flex-1 bg-cream">
      <View className="flex-1 items-center justify-center gap-3 p-6">
        <Wordmark size="lg" />
        <Text className="mt-4 text-center text-2xl font-black text-navy">{t('guest.title')}</Text>
        <Text className="mb-4 text-center text-base text-gray-500">{t('guest.body')}</Text>
        <Button className="w-full" title={t('auth.signIn')} onPress={() => router.push('/auth/sign-in')} />
        <Button className="w-full" variant="outline" title={t('auth.signUp')} onPress={() => router.push('/auth/sign-up')} />
        <Button className="w-full" variant="ghost" title={t('guest.keepBrowsing')} onPress={() => router.replace('/client')} />
      </View>
    </SafeAreaView>
  );
}
