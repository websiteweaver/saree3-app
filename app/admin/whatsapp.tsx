import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Pressable, ScrollView, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { Kpi, PageHeader } from '@/components/admin';
import { Button, Chip, Row, StatusPill } from '@/components/ui';
import { formatTime } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { useI18n } from '@/providers/LanguageProvider';
import type { Contact, WaMessage } from '@/types/db';

type Filter = 'all' | 'human' | 'subscribed';
type Audience = { opted_in: number; opted_out: number; total: number; sent_last_24h: number; daily_limit: number };

const windowOpen = (c: Contact | null) => !!c?.last_inbound_at && Date.now() - new Date(c.last_inbound_at).getTime() < 23.5 * 3600e3;
const pretty = (p: string) => (p.startsWith('961') ? `+961 ${p.slice(3)}` : p);

/** WhatsApp inbox: who SAREE3 talks to, consent state, AI conversations and human takeover. */
export default function AdminWhatsApp() {
  const { t, lang } = useI18n();
  const { width } = useWindowDimensions();
  const wide = width >= 1100;
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [stats, setStats] = useState<Audience | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [messages, setMessages] = useState<WaMessage[]>([]);
  const [reply, setReply] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scroll = useRef<ScrollView>(null);
  const [rereading, setRereading] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // A menu photo that failed to read: read it again (WhatsApp keeps the photo ~30 days).
  const reread = async (messageId: number) => {
    setRereading(messageId);
    setError(null);
    setNotice(null);
    const { data, error: err } = await supabase.functions.invoke('wa-reprocess', { body: { message_id: messageId } });
    setRereading(null);
    if (err || (data as any)?.error) {
      let msg = (data as any)?.error ?? err?.message ?? 'error';
      try { msg = (await (err as any)?.context?.json?.())?.error ?? msg; } catch { /* keep msg */ }
      setError(String(msg));
    } else {
      setNotice(t('wa.admin.rereadDone', { n: (data as any)?.dishes ?? 0 }));
    }
  };

  // WhatsApp messages Meta charges this month (marketing, or order updates to people without the app).
  const [paid, setPaid] = useState<{ paid: number; marketing: number; utility: number } | null>(null);
  const load = useCallback(async () => {
    const [{ data: c }, { data: s }] = await Promise.all([
      supabase.from('contacts').select('*').order('needs_human', { ascending: false }).order('last_inbound_at', { ascending: false, nullsFirst: false }).limit(300),
      supabase.rpc('marketing_audience_count').maybeSingle(),
    ]);
    setContacts((c as Contact[]) ?? []);
    setStats((s as Audience) ?? null);
    const { data: p } = await supabase.rpc('wa_paid_this_month').maybeSingle();
    setPaid((p as { paid: number; marketing: number; utility: number }) ?? null);
  }, []);

  useEffect(() => {
    load();
    const ch = supabase
      .channel('admin-contacts')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'contacts' }, () => load())
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [load]);

  useEffect(() => {
    if (!selectedId) return;
    supabase
      .from('wa_messages')
      .select('*')
      .eq('contact_id', selectedId)
      .order('created_at', { ascending: false })
      .limit(100)
      .then(({ data }) => setMessages(((data as WaMessage[]) ?? []).reverse()));
    const ch = supabase
      .channel(`admin-wa:${selectedId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'wa_messages', filter: `contact_id=eq.${selectedId}` }, (p) => {
        const row = p.new as WaMessage;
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
      supabase.removeChannel(ch);
    };
  }, [selectedId]);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase().replace(/\s/g, '');
    return contacts.filter((c) => {
      if (filter === 'human' && !c.needs_human) return false;
      if (filter === 'subscribed' && !c.marketing_opt_in) return false;
      if (!needle) return true;
      return c.phone.includes(needle.replace(/^\+/, '')) || (c.name ?? '').toLowerCase().replace(/\s/g, '').includes(needle);
    });
  }, [contacts, filter, q]);

  const selected = contacts.find((c) => c.id === selectedId) ?? null;
  const paused = !!selected?.bot_paused_until && new Date(selected.bot_paused_until) > new Date();

  const update = async (patch: Partial<Contact>) => {
    if (!selected) return;
    await supabase.from('contacts').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', selected.id);
    load();
  };

  const send = async () => {
    if (!selected || !reply.trim()) return;
    setSending(true);
    setError(null);
    const { data, error: err } = await supabase.functions.invoke('wa-admin-reply', { body: { contact_id: selected.id, body: reply.trim() } });
    setSending(false);
    if (err || data?.error) {
      let code = data?.error ?? 'GENERIC';
      try {
        const body = await (err as { context?: Response })?.context?.json();
        if (body?.error) code = body.error;
      } catch {}
      setError(code === 'WINDOW_CLOSED' ? t('errors.WINDOW_CLOSED') : String(code));
      return;
    }
    setReply('');
    load();
  };

  const list = (
    <View className={wide ? 'w-[380px] border-e border-navy/5 bg-white' : 'bg-white'}>
      <View className="gap-2 p-3">
        <TextInput value={q} onChangeText={setQ} placeholder={t('wa.admin.search')} placeholderTextColor="#9CA3AF" className="h-11 rounded-xl bg-cream px-3 text-navy" />
        <Row className="gap-2">
          <Chip label={t('wa.admin.all')} active={filter === 'all'} onPress={() => setFilter('all')} />
          <Chip label={`🙋 ${t('wa.admin.needsHuman')}`} active={filter === 'human'} onPress={() => setFilter('human')} />
          <Chip label={`🎁 ${t('wa.admin.subscribed')}`} active={filter === 'subscribed'} onPress={() => setFilter('subscribed')} />
        </Row>
      </View>
      <ScrollView className={wide ? 'flex-1' : 'max-h-80'}>
        {shown.map((c) => (
          <Pressable key={c.id} onPress={() => setSelectedId(c.id)} className={`border-b border-navy/5 px-4 py-3 ${c.id === selectedId ? 'bg-brand/10' : ''}`}>
            <Row className="justify-between">
              <Text className="flex-1 font-bold text-navy" numberOfLines={1}>{c.name || pretty(c.phone)}</Text>
              {c.needs_human ? <StatusPill label="🙋" tone="danger" /> : null}
              {c.marketing_opt_in ? <StatusPill label="🎁" tone="success" /> : null}
              {c.opted_out_at ? <StatusPill label="⛔" tone="muted" /> : null}
            </Row>
            <Text className="text-xs text-gray-500">
              {pretty(c.phone)} · {c.source}{c.last_inbound_at ? ` · ${formatTime(c.last_inbound_at, lang)}` : ''}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );

  const chat = selected ? (
    <View className="flex-1 bg-cream">
      <View className="gap-2 border-b border-navy/5 bg-white p-4">
        <Row className="flex-wrap justify-between gap-2">
          <View>
            <Text className="text-lg font-black text-navy">{selected.name || pretty(selected.phone)}</Text>
            <Text className="text-xs text-gray-500">
              {pretty(selected.phone)} · {t('wa.admin.source')}: {selected.source} · {t('wa.admin.ordersReceived')}: {selected.orders_received}
            </Text>
          </View>
          <Row className="flex-wrap gap-2">
            {paused ? (
              <Button title={t('wa.admin.resumeBot')} variant="outline" className="h-10" onPress={() => update({ bot_paused_until: null })} />
            ) : (
              <Button title={t('wa.admin.pauseBot')} variant="navy" className="h-10" onPress={() => update({ bot_paused_until: new Date(Date.now() + 12 * 3600e3).toISOString(), needs_human: false })} />
            )}
            {selected.marketing_opt_in ? (
              <Button title={t('wa.admin.removeOffers')} variant="ghost" className="h-10" onPress={() => update({ marketing_opt_in: false })} />
            ) : null}
          </Row>
        </Row>
        {paused ? <StatusPill label={t('wa.admin.botPaused')} tone="brand" /> : null}
      </View>
      <ScrollView ref={scroll} className="flex-1" contentContainerClassName="gap-2 p-4" onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}>
        {messages.map((m) => (
          <View key={m.id} className={`max-w-[80%] rounded-2xl px-3 py-2 ${m.direction === 'out' ? 'self-end bg-[#D9FDD3]' : 'self-start bg-[#FFFFFF]'}`}>
            {m.direction === 'out' ? (
              <Text className="text-[11px] font-bold text-gray-500">
                {m.author === 'agent' ? '🤖 AI' : m.author === 'admin' ? '🙋 SAREE3' : m.author === 'driver' ? '🏍️ Captain' : '⚙️'}{m.template ? ` · ${m.template}` : ''}
              </Text>
            ) : null}
            <Text style={{ color: '#111B21' }}>{m.body}</Text>
            {m.direction === 'in' && m.kind === 'media' && m.meta?.media_id ? (
              <Pressable onPress={() => reread(m.id)} disabled={rereading === m.id} className="mt-1 self-start rounded-full bg-brand px-3 py-1">
                <Text className="text-xs font-bold text-white">{rereading === m.id ? '…' : t('wa.admin.rereadMenu')}</Text>
              </Pressable>
            ) : null}
            {m.lat != null && m.lng != null ? (
              <Text className="text-xs font-bold text-brand-ink" onPress={() => Linking.openURL(`https://maps.google.com/?q=${m.lat},${m.lng}`)}>
                📍 {t('wa.admin.openMap')}
              </Text>
            ) : null}
            {m.meta?.intent ? (
              <Text className="mt-1 text-[11px] text-gray-500">
                {[
                  m.meta.intent,
                  m.meta.entities?.company_name,
                  m.meta.entities?.pickup && m.meta.entities?.dropoff ? `${m.meta.entities.pickup} → ${m.meta.entities.dropoff}` : null,
                  m.meta.distance_km ? `${m.meta.distance_km} km` : null,
                  m.meta.fare_lbp ? `${Number(m.meta.fare_lbp).toLocaleString('en-US')} LBP` : null,
                  m.meta.entities?.payment_method,
                ].filter(Boolean).join(' · ')}
              </Text>
            ) : null}
            <Text className="mt-0.5 text-[10px] text-gray-400">
              {formatTime(m.created_at, lang)}{m.direction === 'out' && m.status ? ` · ${m.status}` : ''}{m.error ? ` · ${m.error}` : ''}
            </Text>
          </View>
        ))}
      </ScrollView>
      <View className="gap-2 border-t border-navy/5 bg-white p-3">
        {!windowOpen(selected) ? <Text className="text-xs text-gray-500">{t('wa.admin.windowClosed')}</Text> : null}
        <Row className="gap-2">
          <TextInput
            value={reply}
            onChangeText={setReply}
            editable={windowOpen(selected)}
            placeholder={t('wa.admin.replyPlaceholder')}
            placeholderTextColor="#9CA3AF"
            className="h-12 flex-1 rounded-2xl bg-cream px-4 text-navy"
          />
          <Button title={t('chat.send')} className="h-12" loading={sending} disabled={!reply.trim() || !windowOpen(selected)} onPress={send} />
        </Row>
        {error ? <Text className="text-sm font-semibold text-danger">{error}</Text> : null}
        {notice ? <Text className="text-sm font-semibold text-success">{notice}</Text> : null}
      </View>
    </View>
  ) : (
    <View className="flex-1 items-center justify-center p-10">
      <Text className="text-gray-400">{t('wa.admin.pick')}</Text>
    </View>
  );

  return (
    <View className="flex-1">
      <PageHeader title={`💬 ${t('wa.admin.title')}`} />
      <Row className="flex-wrap gap-3 p-4">
        <Kpi label={t('wa.admin.contacts')} value={stats?.total ?? '—'} />
        <Kpi label={t('wa.admin.optedIn')} value={stats?.opted_in ?? '—'} tone="success" />
        <Kpi label={t('wa.admin.optedOut')} value={stats?.opted_out ?? '—'} />
        <Kpi label={t('wa.admin.sentToday')} value={stats ? `${stats.sent_last_24h} / ${stats.daily_limit}` : '—'} tone="brand" />
        <Kpi label={t('wa.admin.paidMonth')} value={paid ? String(paid.paid) : '—'} tone={paid && paid.paid > 0 ? 'brand' : 'success'} />
      </Row>
      {wide ? (
        <Row className="mx-4 mb-4 flex-1 items-stretch overflow-hidden rounded-2xl">
          {list}
          {chat}
        </Row>
      ) : (
        <ScrollView contentContainerClassName="gap-3 px-4 pb-6">
          {list}
          <View className="h-[560px] overflow-hidden rounded-2xl">{chat}</View>
        </ScrollView>
      )}
    </View>
  );
}
