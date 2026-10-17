import { useEffect, useRef, useState } from 'react';
import { Linking, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { formatTime } from '@/lib/format';
import { rpcErrorKey, supabase } from '@/lib/supabase';
import { useI18n } from '@/providers/LanguageProvider';
import type { OrderMessage, QuickKey } from '@/types/db';
import { Button, Card, Row } from './ui';

const QUICK: QuickKey[] = ['ARRIVED_DROPOFF', 'CANT_FIND', 'LATE', 'NO_ANSWER'];

/**
 * Order conversation without phone numbers.
 * - Captain: quick replies + free text, delivered to the recipient on WhatsApp by SAREE3.
 * - Sender / shop: sees the thread and can message the captain.
 */
export function OrderChat({ orderId, mode, active }: { orderId: string; mode: 'driver' | 'client'; active: boolean }) {
  const { t, lang } = useI18n();
  const [messages, setMessages] = useState<OrderMessage[]>([]);
  const [text, setText] = useState('');
  const [sending, setSending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const scroll = useRef<ScrollView>(null);

  useEffect(() => {
    let alive = true;
    supabase
      .from('order_messages')
      .select('*')
      .eq('order_id', orderId)
      .order('created_at', { ascending: true })
      .then(({ data }) => alive && setMessages((data as OrderMessage[]) ?? []));
    const ch = supabase
      .channel(`chat:${orderId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'order_messages', filter: `order_id=eq.${orderId}` }, (p) => {
        const row = p.new as OrderMessage;
        setMessages((list) => {
          const i = list.findIndex((m) => m.id === row.id);
          if (i === -1) return [...list, row];
          const copy = list.slice();
          copy[i] = row;
          return copy;
        });
      })
      .subscribe();
    return () => {
      alive = false;
      supabase.removeChannel(ch);
    };
  }, [orderId]);

  const send = async (body: string, quick?: QuickKey) => {
    if (!body.trim()) return;
    setSending(quick ?? 'text');
    setError(null);
    const { error: err } = await supabase.rpc('send_order_message', { p_order_id: orderId, p_body: body.trim(), p_quick_key: quick ?? null });
    setSending(null);
    if (err) return setError(t(`errors.${rpcErrorKey(err.message)}`));
    if (!quick) setText('');
  };

  const mine = (m: OrderMessage) => (mode === 'driver' ? m.sender === 'driver' : m.sender === 'client');

  return (
    <Card className="gap-3">
      <View>
        <Text className="text-base font-black text-navy">💬 {mode === 'driver' ? t('chat.captainTitle') : t('chat.clientTitle')}</Text>
        <Text className="mt-0.5 text-xs text-gray-500">{mode === 'driver' ? t('chat.captainHint') : t('chat.clientHint')}</Text>
      </View>

      <ScrollView
        ref={scroll}
        className="max-h-72"
        contentContainerClassName="gap-2"
        onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}
      >
        {messages.length === 0 ? <Text className="py-2 text-center text-sm text-gray-400">{t('chat.empty')}</Text> : null}
        {messages.map((m) => (
          <View key={m.id} className={`max-w-[85%] rounded-2xl px-3 py-2 ${mine(m) ? 'self-end bg-navy' : 'self-start bg-cream'}`}>
            {!mine(m) ? <Text className="text-[11px] font-bold text-brand-ink">{t(`chat.from.${m.sender}`)}</Text> : null}
            <Text className={mine(m) ? 'text-white' : 'text-navy'}>{m.shared_lat ? t('chat.openLocation') : m.body}</Text>
            {m.shared_lat != null && m.shared_lng != null ? (
              <Pressable onPress={() => Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${m.shared_lat},${m.shared_lng}`)}>
                <Text className="mt-1 font-bold text-brand-ink underline">Google Maps ↗</Text>
              </Pressable>
            ) : null}
            <Text className={`mt-0.5 text-[10px] ${mine(m) ? 'text-white/60' : 'text-gray-400'}`}>
              {formatTime(m.created_at, lang)}
              {m.sender === 'driver' && m.wa_status ? ` · ${t(`chat.wa.${m.wa_status}`)}` : ''}
            </Text>
          </View>
        ))}
      </ScrollView>

      {active ? (
        <>
          {mode === 'driver' ? (
            <View className="flex-row flex-wrap gap-2">
              {QUICK.map((k) => (
                <Pressable
                  key={k}
                  disabled={!!sending}
                  onPress={() => send(t(`chat.quick.${k}`), k)}
                  className={`rounded-full border border-navy/15 bg-white px-3 py-2 ${sending === k ? 'opacity-50' : ''}`}
                >
                  <Text className="text-xs font-semibold text-navy">{t(`chat.quick.${k}`)}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          <Row className="gap-2">
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder={t('chat.placeholder')}
              placeholderTextColor="#9CA3AF"
              maxLength={500}
              className="h-12 flex-1 rounded-2xl bg-cream px-4 text-navy"
              onSubmitEditing={() => send(text)}
              returnKeyType="send"
            />
            <Button title={t('chat.send')} variant="navy" className="h-12" loading={sending === 'text'} disabled={!text.trim()} onPress={() => send(text)} />
          </Row>
        </>
      ) : null}
      {error ? <Text className="text-center text-sm font-semibold text-danger">{error}</Text> : null}
      <Text className="text-center text-[11px] text-gray-400">{t('chat.privacy')}</Text>
    </Card>
  );
}
