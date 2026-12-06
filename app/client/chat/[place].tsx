import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PlaceChat } from '@/components/PlaceChat';
import { SignInGate } from '@/components/SignInGate';
import { restaurantName } from '@/lib/restaurants';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/AuthProvider';
import { useI18n } from '@/providers/LanguageProvider';
import type { Restaurant } from '@/types/db';

/** The customer's chat with one place (pharmacy: "how much is this?", "do you have it?"). */
export default function ClientPlaceChat() {
  const { place, q } = useLocalSearchParams<{ place: string; q?: string }>();
  const { t, lang } = useI18n();
  const { session } = useAuth();
  const [chatId, setChatId] = useState<string | null>(null);
  const [info, setInfo] = useState<Restaurant | null>(null);

  useEffect(() => {
    if (!place) return;
    supabase.from('restaurants').select('*').eq('id', place).maybeSingle().then(({ data }) => setInfo((data as Restaurant) ?? null));
    if (session) supabase.rpc('open_place_chat', { p_restaurant: place }).then(({ data }) => setChatId((data as string) ?? null));
  }, [place, session?.user.id]);

  return (
    <SafeAreaView edges={['top', 'bottom']} className="flex-1 bg-cream">
      <View className="flex-row items-center gap-3 border-b border-black/10 px-4 py-3">
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/client'))} className="h-10 w-10 items-center justify-center rounded-full bg-white">
          <Text className="text-lg text-navy">{lang === 'ar' ? '→' : '←'}</Text>
        </Pressable>
        <View className="flex-1">
          <Text className="text-lg font-black text-navy" numberOfLines={1}>💬 {info ? restaurantName(info, lang) : ''}</Text>
          <Text className="text-xs text-gray-500">{t('placeChat.subtitle')}</Text>
        </View>
      </View>
      <SignInGate>{chatId ? <PlaceChat chatId={chatId} side="client" initial={q ?? ''} /> : <View className="flex-1" />}</SignInGate>
    </SafeAreaView>
  );
}
