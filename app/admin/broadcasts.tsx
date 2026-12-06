import { useCallback, useEffect, useState } from 'react';
import { ScrollView, Switch, Text, View } from 'react-native';
import { PageHeader } from '@/components/admin';
import { Button, Card, Chip, Field, Row } from '@/components/ui';
import { formatTime } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { useI18n } from '@/providers/LanguageProvider';

type Broadcast = { id: number; audience: string; title_ar: string; body_ar: string; sent_count: number | null; wa_sent_count: number | null; send_whatsapp: boolean; created_at: string };
type Audience = { opted_in: number; sent_last_24h: number; daily_limit: number };

export default function AdminBroadcasts() {
  const { t, lang } = useI18n();
  const [audience, setAudience] = useState<'ALL' | 'CLIENTS' | 'DRIVERS'>('CLIENTS');
  const [titleAr, setTitleAr] = useState('');
  const [bodyAr, setBodyAr] = useState('');
  const [titleEn, setTitleEn] = useState('');
  const [bodyEn, setBodyEn] = useState('');
  const [sending, setSending] = useState(false);
  const [history, setHistory] = useState<Broadcast[]>([]);
  const [sendPush, setSendPush] = useState(true);
  const [sendWa, setSendWa] = useState(true);
  const [wa, setWa] = useState<Audience | null>(null);

  const load = useCallback(async () => {
    const { data } = await supabase.from('broadcasts').select('*').order('created_at', { ascending: false }).limit(30);
    setHistory((data as Broadcast[]) ?? []);
    const { data: a } = await supabase.rpc('marketing_audience_count').maybeSingle();
    setWa((a as Audience) ?? null);
  }, []);
  useEffect(() => { load(); }, [load]);

  const send = async () => {
    setSending(true);
    const { data: session } = await supabase.auth.getSession();
    const { data, error } = await supabase
      .from('broadcasts')
      .insert({ audience, title_ar: titleAr, body_ar: bodyAr, title_en: titleEn || null, body_en: bodyEn || null, send_push: sendPush, send_whatsapp: sendWa && audience !== 'DRIVERS', created_by: session.session?.user.id })
      .select('id')
      .single();
    if (!error && data) await supabase.functions.invoke('broadcast', { body: { broadcast_id: data.id } });
    setSending(false);
    setTitleAr(''); setBodyAr(''); setTitleEn(''); setBodyEn('');
    load();
  };

  return (
    <View className="flex-1">
      <PageHeader title={t('admin.nav.broadcasts')} />
      <ScrollView contentContainerClassName="gap-4 p-4">
        <Card>
          <Text className="mb-3 text-lg font-black text-navy">{t('admin.newBroadcast')}</Text>
          <Row className="mb-3 gap-2">
            {(['CLIENTS', 'DRIVERS', 'ALL'] as const).map((a) => (
              <Chip key={a} label={t(`admin.audiences.${a}`)} active={audience === a} onPress={() => setAudience(a)} />
            ))}
          </Row>
          <Field label="العنوان (عربي)" value={titleAr} onChangeText={setTitleAr} placeholder="🎁 توصيلتك التانية مجاناً" />
          <Field label="النص (عربي)" value={bodyAr} onChangeText={setBodyAr} multiline placeholder="بدك وقتك ما يضيع؟ ما إلك إلا سريع" />
          <Field label="Title (English, optional)" value={titleEn} onChangeText={setTitleEn} />
          <Field label="Body (English, optional)" value={bodyEn} onChangeText={setBodyEn} multiline />
          <Row className="justify-between py-2">
            <Text className="flex-1 font-semibold text-navy">🔔 {t('wa.broadcast.push')}</Text>
            <Switch value={sendPush} onValueChange={setSendPush} trackColor={{ true: '#F86205', false: '#D6D6D6' }} />
          </Row>
          {audience !== 'DRIVERS' ? (
            <View className="mb-3">
              <Row className="justify-between py-2">
                <Text className="flex-1 font-semibold text-navy">💬 {t('wa.broadcast.whatsapp')}</Text>
                <Switch value={sendWa} onValueChange={setSendWa} trackColor={{ true: '#25D366', false: '#D6D6D6' }} />
              </Row>
              {wa ? (
                <Text className="text-xs text-gray-500">
                  {t('wa.broadcast.audience', { n: String(wa.opted_in), left: String(Math.max(0, wa.daily_limit - wa.sent_last_24h)), limit: String(wa.daily_limit) })}
                </Text>
              ) : null}
              <Text className="text-xs text-gray-500">{t('wa.broadcast.note')}</Text>
              {sendWa ? (
                <Text className="mt-1 text-xs font-bold text-danger">⚠️ {t('wa.broadcast.costWarning', { n: String(wa?.opted_in ?? 0) })}</Text>
              ) : null}
            </View>
          ) : null}
          <Button title={`📣 ${t('admin.send')}`} onPress={send} loading={sending} disabled={!titleAr || !bodyAr || (!sendPush && !(sendWa && audience !== 'DRIVERS'))} />
        </Card>
        {history.map((b) => (
          <View key={b.id} className="rounded-2xl bg-white p-4">
            <Text className="font-bold text-navy">{b.title_ar}</Text>
            <Text className="text-sm text-gray-600">{b.body_ar}</Text>
            <Text className="mt-1 text-xs text-gray-400">
              {t(`admin.audiences.${b.audience}`)} · {t('wa.broadcast.result', { push: String(b.sent_count ?? 0), wa: String(b.wa_sent_count ?? 0) })} · {formatTime(b.created_at, lang)}
            </Text>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}
