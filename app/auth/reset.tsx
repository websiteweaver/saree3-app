import { router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, ScrollView, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Field } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { useI18n } from '@/providers/LanguageProvider';
import { cleanEmail } from '@/lib/email';

/** Password reset with a 6-digit code sent by email (the Supabase "Reset password" template must include {{ .Token }}). */
export default function Reset() {
  const { t } = useI18n();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const addr = cleanEmail(email);

  const send = async () => {
    setLoading(true);
    setError(null);
    const { error: err } = await supabase.auth.resetPasswordForEmail(addr);
    setLoading(false);
    if (err) setError(err.message);
    else setStep('code');
  };

  const save = async () => {
    setLoading(true);
    setError(null);
    const { error: vErr } = await supabase.auth.verifyOtp({ email: addr, token: code, type: 'recovery' });
    if (vErr) {
      setLoading(false);
      setError(vErr.message);
      return;
    }
    const { error: uErr } = await supabase.auth.updateUser({ password });
    setLoading(false);
    if (uErr) setError(uErr.message);
    else router.replace('/');
  };

  return (
    <SafeAreaView className="flex-1 bg-cream">
      <KeyboardAvoidingView behavior="padding" className="flex-1">
      <ScrollView contentContainerClassName="p-6 gap-2" keyboardShouldPersistTaps="handled">
        <Text className="mb-4 text-3xl font-black text-navy">{t('auth.resetTitle')}</Text>
        {step === 'email' ? (
          <>
            <Field label={t('auth.email')} value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} />
            <Button title={t('auth.sendCode')} onPress={send} loading={loading} disabled={!addr.includes('@')} />
          </>
        ) : (
          <>
            <Text className="mb-3 text-gray-500">{t('auth.codeSent', { email: addr })}</Text>
            <Field label={t('auth.codeLabel')} value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={6} textContentType="oneTimeCode" />
            <Field label={t('auth.newPassword')} value={password} onChangeText={setPassword} secureTextEntry />
            <Button title={t('auth.savePassword')} onPress={save} loading={loading} disabled={code.length < 6 || password.length < 8} />
          </>
        )}
        {error ? <Text className="mt-3 text-center text-danger">{error}</Text> : null}
        <Button title={t('common.back')} variant="ghost" onPress={() => router.back()} />
      </ScrollView>
    </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
