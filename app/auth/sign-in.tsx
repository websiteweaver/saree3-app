import { Link, router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Field, Wordmark } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { useI18n } from '@/providers/LanguageProvider';

/** Email + password sign-in. */
export default function SignIn() {
  const { t, lang, setLanguage } = useI18n();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const signIn = async () => {
    setLoading(true);
    setError(null);
    const { error: err } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
    setLoading(false);
    if (err) setError(err.message);
    else router.replace('/');
  };

  return (
    <View className="flex-1 bg-navy-deep">
      <SafeAreaView className="flex-1">
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} className="flex-1">
          <ScrollView contentContainerClassName="flex-grow justify-between">
            <Pressable onPress={() => setLanguage(lang === 'ar' ? 'en' : 'ar')} className="self-end px-5 py-3">
              <Text className="font-bold text-white">{lang === 'ar' ? 'English' : 'العربية'}</Text>
            </Pressable>
            <View className="items-center px-6 py-8">
              <Wordmark light size="lg" />
              <Text className="mt-3 text-center text-white/60">{t('brand.services')}</Text>
            </View>
            <View className="rounded-t-[32px] bg-white p-6 pb-10">
              <Text className="mb-5 text-2xl font-black text-navy">{t('auth.signIn')}</Text>
              <Field label={t('auth.email')} value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" textContentType="emailAddress" />
              <Field label={t('auth.password')} value={password} onChangeText={setPassword} secureTextEntry autoComplete="password" textContentType="password" />
              <Button title={t('auth.signIn')} onPress={signIn} loading={loading} disabled={!email.includes('@') || password.length < 6} />
              {error ? <Text className="mt-3 text-center text-danger">{error}</Text> : null}
              <Link href="/auth/reset" asChild>
                <Pressable className="mt-4 items-center"><Text className="font-semibold text-navy-soft">{t('auth.forgot')}</Text></Pressable>
              </Link>
              <View className="mt-6 items-center gap-2">
                <Text className="text-gray-500">{t('auth.noAccount')}</Text>
                <Button title={t('auth.signUp')} variant="outline" onPress={() => router.push('/auth/sign-up')} className="w-full" />
              </View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}
