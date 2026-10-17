import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Field } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/AuthProvider';
import { useI18n } from '@/providers/LanguageProvider';

/** Fallback for accounts created without a name (e.g. by an admin). */
export default function Onboarding() {
  const { t, lang } = useI18n();
  const { session, refresh } = useAuth();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [loading, setLoading] = useState(false);

  const save = async () => {
    if (!session) return;
    setLoading(true);
    await supabase.from('profiles').update({ full_name: name.trim(), phone_number: phone.trim() || null, language: lang }).eq('id', session.user.id);
    await refresh();
    setLoading(false);
    router.replace('/');
  };

  return (
    <SafeAreaView className="flex-1 bg-cream">
      <ScrollView contentContainerClassName="p-6">
        <Text className="mb-6 text-3xl font-black text-navy">{t('auth.welcome')}</Text>
        <Field label={t('auth.nameLabel')} value={name} onChangeText={setName} autoFocus />
        <Field label={t('auth.phoneLabel')} value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
        <Button title={t('common.continue')} onPress={save} loading={loading} disabled={name.trim().length < 2} className="mt-4" />
      </ScrollView>
    </SafeAreaView>
  );
}
