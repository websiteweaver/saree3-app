import { useCallback, useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { formatTime } from '@/lib/format';
import { rpcErrorKey, supabase } from '@/lib/supabase';
import { useI18n } from '@/providers/LanguageProvider';

type Msg = { id: number; from_place: boolean; body: string; created_at: string };

/** WhatsApp-style chat between a customer and a place (pharmacy…). `side` = who is looking. */
export function PlaceChat({ chatId, side, initial = '' }: { chatId: string; side: 'client' | 'place'; initial?: string }) {
  const { t, lang } = useI18n();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState(initial);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const scroll = useRef<ScrollView>(null);

  const load = useCallback(async () => {
    const { data } = await supabase.from('place_messages').select('id, from_place, body, created_at').eq('chat_id', chatId).order('id');
    setMsgs((data as Msg[]) ?? []);
    supabase.rpc('read_place_chat', { p_chat: chatId });
  }, [chatId]);

  useEffect(() => {
    load();
    const ch = supabase.channel(`place-chat:${chatId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'place_messages', filter: `chat_id=eq.${chatId}` }, load)
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [chatId, load]);

  const send = async () => {
    const body = text.trim();
    if (!body) return;
    setSending(true); setError('');
    const { error: e } = await supabase.rpc('send_place_message', { p_chat: chatId, p_body: body });
    setSending(false);
    if (e) return setError(t(`errors.${rpcErrorKey(e.message)}`));
    setText('');
    load();
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} className="flex-1">
      <ScrollView ref={scroll} className="flex-1" contentContainerClassName="gap-2 p-4"
        onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}>
        {!msgs.length ? <Text className="mt-6 text-center text-gray-500">{t(side === 'client' ? 'placeChat.emptyClient' : 'placeChat.emptyPlace')}</Text> : null}
        {msgs.map((m) => {
          const mine = (side === 'place') === m.from_place;
          return (
            <View key={m.id} className={`max-w-[80%] rounded-2xl px-3 py-2 ${mine ? 'self-end bg-brand' : 'self-start bg-white'}`}>
              <Text className="text-base text-navy-deep">{m.body}</Text>
              <Text className="mt-0.5 text-[10px] text-navy/60">{formatTime(m.created_at, lang)}</Text>
            </View>
          );
        })}
      </ScrollView>
      {error ? <Text className="px-4 text-xs text-danger">{error}</Text> : null}
      <View className="flex-row items-end gap-2 border-t border-black/10 bg-cream p-3">
        <TextInput value={text} onChangeText={setText} multiline maxLength={1000} placeholder={t('placeChat.placeholder')}
          className="max-h-32 flex-1 rounded-2xl bg-white px-4 py-3 text-navy" />
        <Pressable onPress={send} disabled={sending || !text.trim()} accessibilityRole="button" accessibilityLabel={t('placeChat.send')}
          className={`h-12 w-12 items-center justify-center rounded-full ${text.trim() ? 'bg-brand' : 'bg-gray-300'}`}>
          <Text className="text-xl">{sending ? '…' : '➤'}</Text>
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}
