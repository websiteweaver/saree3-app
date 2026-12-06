import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Linking, Platform, ScrollView, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { openWhatsApp } from '@/lib/deeplinks';
import { prettyPhone } from '@/lib/phone';
import { useMyRestaurants } from '@/lib/restaurantApp';
import { supabase } from '@/lib/supabase';
import { useAppearance } from '@/providers/AppearanceProvider';
import { useAuth } from '@/providers/AuthProvider';
import { useI18n } from '@/providers/LanguageProvider';
import type { Language } from '@/types/db';
import { Button, Card, Chip, Row, Wordmark } from './ui';

export function SettingsScreen() {
  const { t, lang, setLanguage } = useI18n();
  const { session, profile, settings, signOut, refresh } = useAuth();
  const { places } = useMyRestaurants(session?.user.id);
  const { pref, setPref, colors } = useAppearance();
  const [offers, setOffers] = useState(!!profile?.whatsapp_offers);
  const [deleting, setDeleting] = useState(false);
  const privacyUrl = process.env.EXPO_PUBLIC_PRIVACY_URL?.trim() || 'https://saree3-app.com/privacy.html';

  const deleteAccount = async () => {
    setDeleting(true);
    const { data, error } = await supabase.functions.invoke('delete-account', { method: 'POST' });
    setDeleting(false);
    if (error || !data?.deleted) {
      let code = 'GENERIC';
      try {
        const body = await (error as { context?: Response })?.context?.json();
        if (body?.error) code = body.error;
      } catch {}
      const msg = t(`errors.${code}`);
      Platform.OS === 'web' ? window.alert(msg) : Alert.alert(msg);
      return;
    }
    await signOut();
    router.replace('/auth/sign-in');
  };

  const confirmDelete = () => {
    if (Platform.OS === 'web') {
      if (window.confirm(`${t('common.deleteTitle')}\n\n${t('common.deleteBody')}`)) deleteAccount();
      return;
    }
    Alert.alert(t('common.deleteTitle'), t('common.deleteBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('common.deleteConfirm'), style: 'destructive', onPress: deleteAccount },
    ]);
  };
  // Pushes and WhatsApp messages follow the language saved on the account.
  const changeLanguage = (l: Language) => {
    setLanguage(l);
    // Pushes and WhatsApp messages come in Arabic or English; French accounts get English.
    if (profile) supabase.from('profiles').update({ language: l === 'ar' ? 'ar' : 'en' }).eq('id', profile.id).then(() => {}, () => {});
  };

  return (
    <SafeAreaView className="flex-1 bg-cream">
      <ScrollView contentContainerClassName="p-5 gap-4">
        <View className="items-center py-4">
          <Wordmark />
        </View>
        <Card>
          <Text className="text-lg font-bold text-navy">{profile?.full_name}</Text>
          <Text className="text-gray-500">{prettyPhone(profile?.phone_number)}</Text>
        </Card>
        <Card>
          <Text className="mb-3 font-bold text-navy">{t('common.language')}</Text>
          <Row className="gap-2">
            <Chip label="العربية" active={lang === 'ar'} onPress={() => changeLanguage('ar')} />
            <Chip label="English" active={lang === 'en'} onPress={() => changeLanguage('en')} />
            <Chip label="Français" active={lang === 'fr'} onPress={() => changeLanguage('fr')} />
          </Row>
        </Card>
        <Card>
          <Text className="mb-3 font-bold text-navy">{t('common.appearance')}</Text>
          <Row className="flex-wrap gap-2">
            <Chip label={`📱 ${t('common.themeSystem')}`} active={pref === 'system'} onPress={() => setPref('system')} />
            <Chip label={`☀️ ${t('common.themeLight')}`} active={pref === 'light'} onPress={() => setPref('light')} />
            <Chip label={`🌙 ${t('common.themeDark')}`} active={pref === 'dark'} onPress={() => setPref('dark')} />
          </Row>
        </Card>
        {profile && profile.role !== 'driver' ? (
          <Card>
            <Row className="justify-between gap-3">
              <View className="flex-1">
                <Text className="font-bold text-navy">📲 {t('wa.offersToggle')}</Text>
                <Text className="mt-0.5 text-xs text-gray-500">{t('wa.offersHint')}</Text>
              </View>
              <Switch
                value={offers}
                trackColor={{ true: '#F86205', false: colors.track }}
                onValueChange={async (v) => {
                  setOffers(v);
                  const { error } = await supabase.from('profiles').update({ whatsapp_offers: v }).eq('id', profile.id);
                  if (error) setOffers(!v);
                  else refresh();
                }}
              />
            </Row>
          </Card>
        ) : null}
        {places.length ? (
          <Row className="gap-2">
            <View className="flex-1">
              <Button title={`🍳 ${t('kitchen.open_dashboard')}`} variant="navy" onPress={() => router.replace('/restaurant')} />
            </View>
            <View className="flex-1">
              <Button title={`🛒 ${t('kitchen.orderAsCustomer')}`} variant="outline" onPress={() => router.replace('/client')} />
            </View>
          </Row>
        ) : null}
        {profile?.role === 'client' ? (
          <Button
            title={`⭐ ${t('addresses.title2')}`}
            variant="outline"
            onPress={() => router.push('/client/addresses')}
          />
        ) : null}
        <Button
          title={`💬 ${t('common.support')}`}
          variant="navy"
          onPress={() => openWhatsApp(
            profile?.role === 'driver' || profile?.role === 'company'
              ? settings?.dispatch_whatsapp ?? '96181865658'
              : settings?.support_whatsapp ?? '96176358880',
            'SAREE3 support',
          )}
        />
        <Button
          title={t('common.signOut')}
          variant="outline"
          onPress={async () => {
            await signOut();
            router.replace('/auth/sign-in');
          }}
        />
        <Button title={t('common.privacy')} variant="ghost" onPress={() => Linking.openURL(privacyUrl)} />
        <Button title={t('common.deleteAccount')} variant="ghost" onPress={confirmDelete} loading={deleting} />
        <Text className="text-center text-xs text-gray-400">{t('brand.tagline')}</Text>
      </ScrollView>
    </SafeAreaView>
  );
}
