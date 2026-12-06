import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Linking, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { Kpi, PageHeader } from '@/components/admin';
import { Card, Chip, Field, Row, StatusPill } from '@/components/ui';
import { formatTime } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { useI18n } from '@/providers/LanguageProvider';

/** Shops and restaurants found on Google Maps, invited to join SAREE3 (migration 048). */
type Lead = {
  id: number; name: string; category: string | null; kind: string; city: string | null; address: string | null;
  phone: string | null; wa_phone: string | null; email: string | null; website: string | null; maps_url: string | null;
  rating: number | null; reviews: number; status: Status; wa_sent_at: string | null; email_sent_at: string | null;
  replied_at: string | null; last_reply: string | null; error: string | null; contact_id: number | null;
};
type Status = 'new' | 'sent' | 'failed' | 'replied' | 'interested' | 'not_interested' | 'joined' | 'opted_out' | 'skip';

const STATUSES: Status[] = ['new', 'sent', 'replied', 'interested', 'joined', 'not_interested', 'opted_out', 'failed', 'skip'];
const TONE: Record<Status, 'navy' | 'brand' | 'success' | 'danger' | 'muted'> = {
  new: 'navy', sent: 'brand', failed: 'danger', replied: 'success', interested: 'success',
  not_interested: 'muted', joined: 'success', opted_out: 'muted', skip: 'muted',
};

const FROM_EMAIL = 'appsaree3@gmail.com';

/** The invitation as a normal WhatsApp message, sent by hand from the team's phone: free, no template. */
function waFree(lead: Lead) {
  const text = [
    `مرحبا ${lead.name} 👋`,
    'معكن فريق سريع، تطبيق توصيل لبناني 🛵',
    'حابين نضيفكن على التطبيق: التسجيل مجاني، وأول شهر بلا أي عمولة.',
    'بتستلموا الطلبات على تطبيق خاص فيكن، وكباتنتنا بيوصّلوها للزباين.',
    'مهتمين؟ ردّوا بـ «نعم» ومنحكيكن بالتفاصيل.',
  ].join('\n');
  const phone = (lead.wa_phone ?? '').replace(/\D/g, '');
  const waMe = `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
  // Android browser: open WhatsApp Business (the team's 81 number) directly, not the personal WhatsApp.
  // In the installed app Android asks "WhatsApp or WhatsApp Business": pick Business + "Always".
  if (Platform.OS === 'web' && typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent)) {
    return `intent://send?phone=${phone}&text=${encodeURIComponent(text)}#Intent;scheme=whatsapp;package=com.whatsapp.w4b;S.browser_fallback_url=${encodeURIComponent(waMe)};end`;
  }
  // iPhone / computer: wa.me opens WhatsApp; on iPhone choose WhatsApp Business if asked.
  return waMe;
}

/** The invitation email, opened in Gmail as appsaree3@gmail.com so it is sent from there. */
function gmailCompose(lead: Lead) {
  const su = `انضموا لسريع مجاناً · Join SAREE3 for free · ${lead.name}`;
  const body = [
    `مرحبا فريق ${lead.name}،`,
    '',
    'معكن فريق سريع (SAREE3)، تطبيق توصيل لبناني.',
    'حابين نضيفكن على التطبيق:',
    '• التسجيل مجاني',
    '• أول شهر بلا أي عمولة',
    '• بتستلموا الطلبات على تطبيق خاص فيكن (قبول، رفض، وقت التحضير)',
    '• كباتنتنا بيوصّلوا الطلبات للزباين',
    '',
    'إذا مهتمين، ردّوا على هالإيميل أو احكونا واتساب على 81 865 658.',
    '',
    '— — —',
    '',
    `Hi ${lead.name} team,`,
    '',
    'This is the SAREE3 team, a Lebanese delivery app.',
    'We would love to list you on the app:',
    '• Joining is free',
    '• No commission for the first month',
    '• You get orders in your own app (accept, reject, set the prep time)',
    '• Our captains deliver them to your customers',
    '',
    'Interested? Reply to this email or message us on WhatsApp: +961 81 865 658.',
    '',
    'فريق سريع · The SAREE3 team',
    'https://app.saree3-app.com',
  ].join('\n');
  const q = new URLSearchParams({ authuser: FROM_EMAIL, view: 'cm', fs: '1', to: lead.email ?? '', su, body });
  return `https://mail.google.com/mail/?${q.toString()}`;
}

export default function AdminPartners() {
  const { t, lang } = useI18n();
  const [leads, setLeads] = useState<Lead[]>([]);
  const [kind, setKind] = useState<string>('ALL');
  const [status, setStatus] = useState<Status | 'ALL'>('ALL');
  const [search, setSearch] = useState('');
  const [perDay, setPerDay] = useState(20);
  const [result, setResult] = useState('');
  const [manualOpened, setManualOpened] = useState<Set<number>>(new Set());
  const [emailOpened, setEmailOpened] = useState<Set<number>>(new Set());

  const load = useCallback(async () => {
    const all: Lead[] = [];
    for (let from = 0; ; from += 1000) {
      const { data } = await supabase.from('partner_leads').select('*').order('reviews', { ascending: false }).range(from, from + 999);
      all.push(...((data as Lead[]) ?? []));
      if (!data || data.length < 1000) break;
    }
    setLeads(all);
    const { data: s } = await supabase.from('app_settings').select('partner_invites_per_day').eq('id', 1).maybeSingle();
    if (s) setPerDay((s as { partner_invites_per_day: number }).partner_invites_per_day);
  }, []);
  useEffect(() => { load(); }, [load]);

  const kinds = useMemo(() => ['ALL', ...Array.from(new Set(leads.map((l) => l.kind))).sort()], [leads]);
  const sentToday = useMemo(() => leads.filter((l) => l.wa_sent_at && Date.now() - new Date(l.wa_sent_at).getTime() < 864e5).length, [leads]);
  const left = Math.max(0, perDay - sentToday);
  const availableManualSlots = Math.max(0, left - manualOpened.size);
  const shown = useMemo(() => {
    const s = search.trim().toLowerCase();
    return leads.filter((l) => (kind === 'ALL' || l.kind === kind) && (status === 'ALL' || l.status === status)
      && (!s || `${l.name} ${l.city ?? ''} ${l.category ?? ''} ${l.phone ?? ''}`.toLowerCase().includes(s)));
  }, [leads, kind, status, search]);
  const count = (st: Status) => leads.filter((l) => l.status === st).length;
  

  const setLeadStatus = async (lead: Lead, st: Status) => {
    await supabase.from('partner_leads').update({ status: st, updated_at: new Date().toISOString() }).eq('id', lead.id);
    load();
  };

  const openFreeWhatsApp = async (lead: Lead) => {
  if (!lead.wa_phone) return;
  if (!manualOpened.has(lead.id) && availableManualSlots <= 0) return;

  try {
    await Linking.openURL(waFree(lead));
    setManualOpened((previous) => new Set(previous).add(lead.id));
  } catch {
    setResult('Could not open WhatsApp.');
  }
};

const markFreeSent = async (lead: Lead) => {
  const now = new Date().toISOString();

  const { data, error } = await supabase
    .from('partner_leads')
    .update({
      status: 'sent',
      wa_sent_at: now,
      updated_at: now,
    })
    .eq('id', lead.id)
    .eq('status', 'new')
    .select('id')
    .maybeSingle();

  if (error || !data) {
    setResult(error?.message ?? 'Lead was not marked sent; its status may have changed.');
    await load();
    return;
  }

  setManualOpened((previous) => {
    const next = new Set(previous);
    next.delete(lead.id);
    return next;
  });

  await load();
};

const confirmFreeSent = (lead: Lead) => {
  Alert.alert(
    'Confirm message sent',
    'Only mark this lead sent if you actually sent the WhatsApp message.',
    [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Yes, I sent it',
        onPress: () => void markFreeSent(lead),
      },
    ],
  );
};

  const openEmail = async (lead: Lead) => {
  try {
    await Linking.openURL(gmailCompose(lead));
    setEmailOpened((previous) => new Set(previous).add(lead.id));
    setResult('Email opened. Send it, then return and tap “Mark email sent”.');
  } catch {
    setResult('Could not open email.');
  }
};

const markEmailSent = async (lead: Lead) => {
  const now = new Date().toISOString();
  const { error } = await supabase
    .from('partner_leads')
    .update({ email_sent_at: now, updated_at: now })
    .eq('id', lead.id);

  if (error) {
    setResult(error.message);
    return;
  }

  setEmailOpened((previous) => {
    const next = new Set(previous);
    next.delete(lead.id);
    return next;
  });
  await load();
};

  const savePerDay = async (n: number) => {
    const v = Math.max(0, Math.min(200, n));
    setPerDay(v);
    await supabase.from('app_settings').update({ partner_invites_per_day: v }).eq('id', 1);
  };

  return (
    <View className="flex-1">
      <PageHeader title={t('admin.nav.partners')} />
      <ScrollView contentContainerClassName="gap-4 p-4">
        <Row className="flex-wrap gap-3">
          <Kpi label={t('partners.total')} value={leads.length} />
          <Kpi label={t('partners.status.sent')} value={count('sent')} tone="brand" />
          <Kpi label={t('partners.status.replied')} value={count('replied') + count('interested')} tone="success" />
          <Kpi label={t('partners.status.joined')} value={count('joined')} tone="success" />
        </Row>

        <Card>
          <Text className="mb-1 text-lg font-black text-navy">💬 {t('partners.inviteTitle')}</Text>
          <Text className="mb-3 text-sm text-gray-600">{t('partners.inviteHint')}</Text>
          <Row className="mb-3 items-center gap-2">
            <Text className="flex-1 text-sm font-semibold text-navy">{t('partners.perDay', { n: String(perDay), left: String(left) })}</Text>
            <Chip label="−5" onPress={() => savePerDay(perDay - 5)} />
            <Chip label="+5" onPress={() => savePerDay(perDay + 5)} />
          </Row>
          <Text className="text-sm text-gray-600">
  Open a lead’s WhatsApp chat, send the message manually, then mark it sent.
  Remaining slots to open today: {availableManualSlots}.
</Text>
{result ? <Text className="mt-2 text-sm font-semibold text-navy">{result}</Text> : null}
        </Card>

        <Field placeholder={t('partners.search')} value={search} onChangeText={setSearch} />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2">
          {kinds.map((k) => <Chip key={k} label={k === 'ALL' ? t('partners.all') : k} active={kind === k} onPress={() => setKind(k)} />)}
        </ScrollView>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2">
          <Chip label={t('partners.all')} active={status === 'ALL'} onPress={() => setStatus('ALL')} />
          {STATUSES.map((st) => <Chip key={st} label={`${t(`partners.status.${st}`)} · ${count(st)}`} active={status === st} onPress={() => setStatus(st)} />)}
        </ScrollView>

        <Text className="text-xs text-gray-500">{t('partners.showing', { n: String(Math.min(shown.length, 300)), total: String(shown.length) })}</Text>
        {shown.slice(0, 300).map((l) => (
          <View key={l.id} className="rounded-2xl bg-white p-4">
            <Row className="items-start justify-between gap-2">
              <View className="flex-1">
                <Text className="font-bold text-navy">{l.name}</Text>
                <Text className="text-xs text-gray-500">
                  {[l.category, l.city, l.rating ? `⭐ ${l.rating} (${l.reviews})` : null].filter(Boolean).join(' · ')}
                </Text>
                <Text className="text-xs text-gray-500">
                  {l.phone ? `📞 ${l.phone}${l.wa_phone ? ' · WhatsApp' : ''}` : t('partners.noPhone')}{l.email ? ` · ✉️ ${l.email}` : ''}
                </Text>
                {l.wa_sent_at ? <Text className="text-xs text-gray-400">💬 {formatTime(l.wa_sent_at, lang)}</Text> : null}
                {l.email_sent_at ? <Text className="text-xs text-gray-400">✉️ {formatTime(l.email_sent_at, lang)}</Text> : null}
                {l.last_reply ? <Text className="mt-1 text-sm text-navy">↩️ {l.last_reply}</Text> : null}
                {l.error ? <Text className="mt-1 text-xs text-red-600">{l.error}</Text> : null}
              </View>
              <StatusPill label={t(`partners.status.${l.status}`)} tone={TONE[l.status]} />
            </Row>
            <Row className="mt-3 flex-wrap gap-2">
             {l.status === 'new' && l.wa_phone &&
  (manualOpened.has(l.id) || availableManualSlots > 0) ? (
    <Chip
      label={manualOpened.has(l.id) ? '🆓 Reopen WhatsApp' : '🆓 Open WhatsApp'}
      onPress={() => openFreeWhatsApp(l)}
    />
  ) : null}

{l.status === 'new' && manualOpened.has(l.id) ? (
  <Chip label="✓ Confirm sent…" onPress={() => confirmFreeSent(l)} />
) : null}
              {l.email && !emailOpened.has(l.id) ? (<Chip label={`✉️ ${t('partners.email')}
              `} onPress={() => openEmail(l)} />
) : null}
{l.email && emailOpened.has(l.id) ? ( 
 <Chip label="✓ Mark email sent"onPress={() => markEmailSent(l)} />
) : null}
              {l.maps_url ? <Chip label="📍 Maps" onPress={() => Linking.openURL(l.maps_url!)} /> : null}
              {l.website ? <Chip label="🌐" onPress={() => Linking.openURL(l.website!)} /> : null}
              {l.phone ? <Chip label="📞" onPress={() => Linking.openURL(`tel:${l.phone!.replace(/\s/g, '')}`)} /> : null}
              {['sent', 'replied'].includes(l.status) ? <Chip label={`👍 ${t('partners.status.interested')}`} onPress={() => setLeadStatus(l, 'interested')} /> : null}
              {['replied', 'interested'].includes(l.status) ? <Chip label={`✅ ${t('partners.status.joined')}`} onPress={() => setLeadStatus(l, 'joined')} /> : null}
              {['new', 'sent', 'replied', 'interested'].includes(l.status) ? <Chip label={`✖ ${t('partners.status.not_interested')}`} onPress={() => setLeadStatus(l, 'not_interested')} /> : null}
              {l.status === 'new' ? <Chip label={t('partners.status.skip')} onPress={() => setLeadStatus(l, 'skip')} /> : null}
            </Row>
          </View>
        ))}
        {!shown.length ? (
          <Pressable onPress={load}><Text className="text-center text-gray-500">{t('partners.empty')}</Text></Pressable>
        ) : null}
      </ScrollView>
    </View>
  );
}
