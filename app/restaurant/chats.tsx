import { useCallback, useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PlaceChat } from '@/components/PlaceChat';
import { formatTime } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { useI18n } from '@/providers/LanguageProvider';

type Row = { chat_id: string; client_name: string | null; last_body: string | null; last_at: string; unread: number };

/** The place's inbox: customers asking prices / availability. Tap one to answer. */
export default function RestaurantChats() {
  const { t, lang, textStart } = useI18n();
  const [rows, setRows] = useState<Row[]>([]);
  const [open, setOpen] = useState<Row | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const { data } = await supabase.rpc('place_inbox');
    setRows((data as Row[]) ?? []);
  }, []);
  useEffect(() => {
    load();
    const ch = supabase.channel('place-inbox').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'place_messages' }, load).subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [load]);

  if (open) {
    return (
      <SafeAreaView edges={['top']} className="flex-1 bg-cream">
        <View className="flex-row items-center gap-3 border-b border-black/10 px-4 py-3">
          <Pressable onPress={() => { setOpen(null); load(); }} className="h-10 w-10 items-center justify-center rounded-full bg-white">
            <Text className="text-lg text-navy">{lang === 'ar' ? '→' : '←'}</Text>
          </Pressable>
          <Text className="flex-1 text-lg font-black text-navy">💬 {open.client_name ?? t('placeChat.customer')}</Text>
        </View>
        <PlaceChat chatId={open.chat_id} side="place" />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={['top']} className="flex-1 bg-cream">
      <ScrollView contentContainerClassName="gap-3 p-4 pb-24"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}>
        <Text className={`text-2xl font-black text-navy ${textStart}`}>💬 {t('placeChat.inboxTitle')}</Text>
        <Text className={`text-sm text-gray-500 ${textStart}`}>{t('placeChat.inboxHint')}</Text>
        {!rows.length ? <Text className={`mt-6 text-gray-500 ${textStart}`}>{t('placeChat.inboxEmpty')}</Text> : null}
        {rows.map((r) => (
          <Pressable key={r.chat_id} onPress={() => setOpen(r)} className="flex-row items-center gap-3 rounded-2xl bg-white p-4">
            <View className="flex-1">
              <Text className={`font-bold text-navy ${textStart}`}>{r.client_name ?? t('placeChat.customer')}</Text>
              <Text numberOfLines={1} className={`text-sm text-gray-500 ${textStart}`}>{r.last_body ?? ''}</Text>
            </View>
            <View className="items-end gap-1">
              <Text className="text-[10px] text-gray-400">{formatTime(r.last_at, lang)}</Text>
              {r.unread ? <View className="min-w-6 items-center rounded-full bg-brand px-2"><Text className="text-xs font-black text-navy-deep">{r.unread}</Text></View> : null}
            </View>
          </Pressable>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}
